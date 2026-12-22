import { Inject, Injectable, Optional } from '@nestjs/common';
import { InvalidChatResponseError } from '../../common/exceptions/domain-exceptions.js';
import type { ChatConfig } from '../../models/chat-config.js';
import { validateChatConfig } from '../../models/chat-config.js';
import type { ChatRequest } from '../../models/chat-request.js';
import {
  validateChatResponse,
  type ChatResponse,
} from '../../models/chat-response.js';
import type { ConversationState } from '../../models/conversation.js';
import type { Message } from '../../models/message.js';
import type { Suggestion } from '../../models/suggestion.js';
import {
  appendMessage,
  getHistoryIds,
  getOrCreateActiveConversation,
  transitionConversationState,
} from '../../repositories/conversation-repository.js';
import {
  getActiveSuggestions,
  replaceActiveSuggestions,
} from '../../repositories/suggestion-repository.js';
import {
  AIError,
  avaliarEAtualizarMemoria,
  buildContext,
  injetarMemoriasNoContexto,
  recuperarMemoriaRelevante,
  getProvider,
  sendToAI,
  withHostContext,
} from '../ai/index.js';
import type { AIProvider } from '../ai/provider.js';
import { isHostContextEnabled } from '../host/host-context.config.js';
import { HostContextService } from '../host/host-context.service.js';
import {
  HostToolCatalogService,
  type HostToolCatalogResult,
} from '../host/host-tool-catalog.service.js';
import { HostToolExecutionService } from '../host/host-tool-execution.service.js';
import type { ToolCall } from '../../models/tool-call.js';
import type { ToolResult } from '../../../../packages/sdk/contracts/resolution.js';
import { registrarMensagemRecebida } from '../../utils/message-log.js';
import type {
  IAOrchestrator,
  ToolCallPlanner,
} from '../../../../packages/omnia-ai/orchestration/index.js';
import type { AIOrchestrationResponse } from '../../../../packages/sdk/contracts/index.js';
import {
  hasAuthenticatedHostIdentity,
  type RequestIdentity,
} from '../../middleware/identity.js';
import {
  DEFAULT_AGENT_CONFIG,
  defaultAgentConfig,
  type AgentConfigValues,
} from '../../../../packages/sdk/src/agent-config.js';
import { resolverAgentConfig } from '../knowledge/agent-config.js';

type OnDelta = (delta: string) => void | Promise<void>;
type OnStarted = (conversationId: string) => void | Promise<void>;

const TRIVIAL_MEMORY_PATTERN =
  /^(?:oi|ol[aá]|e\s*a[ií]|bom\s*dia|boa\s*tarde|boa\s*noite|ok|okay|certo|entendi|obrigad[oa]|valeu|tchau)[.!?,\s]*$/iu;

export function resolverKnowledgeHostId(
  identity: RequestIdentity,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (identity.userId === 'anonymous') return undefined;

  const deploymentMode = env.KNOWLEDGE_HOST_DEPLOYMENT_MODE;
  if (deploymentMode === 'shared') {
    const authorized = identity.knowledgeHostId?.trim();
    return authorized && isValidKnowledgeHostId(authorized)
      ? authorized
      : undefined;
  }

  if (deploymentMode === 'exclusive') {
    const configured = env.KNOWLEDGE_HOST_ID?.trim();
    const deploymentId = env.KNOWLEDGE_HOST_DEPLOYMENT_ID?.trim();
    const ingressRestricted = env.KNOWLEDGE_HOST_INGRESS_RESTRICTED === '1';
    if (
      !configured ||
      !isValidKnowledgeHostId(configured) ||
      !deploymentId ||
      !ingressRestricted
    ) {
      return undefined;
    }
    const authenticatedHostId =
      identity.knowledgeHostId ?? identity.hostAccount?.hostId;
    if (authenticatedHostId !== configured) return undefined;
    return configured;
  }

  return undefined;
}

function isValidKnowledgeHostId(value: string): boolean {
  return /^host_[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value);
}

/** Resolves active base/release identifiers only from trusted backend identity and configuration. */
export async function resolverSnapshotKnowledge(
  identity: RequestIdentity,
): Promise<{
  publications: import('../../../../packages/sdk/contracts/knowledge-request.js').ResolvedKnowledgePublication[];
  mandatoryGuidance: import('../../../../packages/sdk/contracts/knowledge-request.js').ResolvedMandatoryGuidance;
}> {
  const authorizedHostId = resolverKnowledgeHostId(identity);
  const { resolveKnowledgeSnapshot } =
    await import('../../../../packages/knowledge/rag/publication-resolver.js');
  try {
    if (authorizedHostId && identity.integrationId) {
      const { getPool } = await import('../../db/client.js');
      const mismatch = await getPool().query(
        'select 1 from knowledge_hosts where host_id=$1 and tenant_id is distinct from $2',
        [authorizedHostId, identity.tenantId],
      );
      if (mismatch.rowCount) throw new Error('Host fora do tenant.');
    }
    return await resolveKnowledgeSnapshot({
      authorizedHostId,
      privatePolicy: identity.knowledgePolicy,
    });
  } catch (cause) {
    throw new AIError(
      'O snapshot de Knowledge autorizado não pôde ser validado; a chamada ao modelo foi bloqueada.',
      undefined,
      { code: 'knowledge_snapshot_unavailable', retryable: true, cause },
    );
  }
}

/**
 * Resultado centralizado do processamento de uma mensagem de chat.
 * Tanto o fluxo HTTP (`MessagesController`) quanto o fluxo SSE (`SseService`)
 * consomem esse resultado, evitando duplicação da lógica de processamento.
 */
export interface MessageProcessingResult {
  message_id: string;
  request_id: string;
  ai_response: string;
  state: ConversationState;
  suggestions: Suggestion[];
  config: ChatConfig;
  conversation_id: string;
}

export interface MessageProcessingRepositories {
  getOrCreateActiveConversation?: typeof getOrCreateActiveConversation;
  getHistoryIds?: typeof getHistoryIds;
  appendMessage?: typeof appendMessage;
  transitionConversationState?: typeof transitionConversationState;
  getActiveSuggestions?: typeof getActiveSuggestions;
  replaceActiveSuggestions?: typeof replaceActiveSuggestions;
}

export interface MessageProcessingDependencies {
  orchestrator?: IAOrchestrator;
  repositories?: MessageProcessingRepositories;
  aiProvider?: AIProvider;
  resolveKnowledgeSnapshot?: typeof resolverSnapshotKnowledge;
  resolveAgentConfig?: (
    identity: RequestIdentity,
  ) => Promise<AgentConfigValues>;
}

export const KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE =
  'Não consegui consultar a base de conhecimento neste momento. Tente novamente em instantes.';

export type DeterministicKnowledgeFallback =
  | { kind: 'insufficient_evidence'; text: string }
  | { kind: 'retrieval_failure'; text: string };

/**
 * Decisão determinística de fallback para a camada de conhecimento.
 * - Evidência insuficiente (`empty`) usa a mensagem configurada pelo agente;
 * - Falha/invalidez da recuperação recebe uma mensagem operacional distinta;
 * - Conversa geral (`direct`) e falha do modelo não passam por aqui.
 * Nenhum fallback simula transferência humana ou inventa citações.
 */
export function resolveKnowledgeFallback(
  aiResponse: Pick<AIOrchestrationResponse, 'knowledgeRetrieval'>,
  config: AgentConfigValues,
  messageId?: string,
): DeterministicKnowledgeFallback | null {
  const retrieval = aiResponse.knowledgeRetrieval;
  if (!retrieval) return null;
  if (messageId && retrieval.requestId && retrieval.requestId !== messageId) {
    return {
      kind: 'retrieval_failure',
      text: KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE,
    };
  }
  if (retrieval.status === 'empty') {
    return {
      kind: 'insufficient_evidence',
      text:
        config.insufficientEvidenceMessage ||
        DEFAULT_AGENT_CONFIG.insufficientEvidenceMessage,
    };
  }
  if (retrieval.status === 'failed' || retrieval.status === 'invalid') {
    return {
      kind: 'retrieval_failure',
      text: KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE,
    };
  }
  return null;
}

/**
 * Serviço centralizado de processamento de mensagens de chat.
 *
 * Responsabilidades:
 * - recuperar memórias relevantes do usuário (I.A [10]);
 * - recuperar ou criar a conversa ativa do usuário;
 * - montar o contexto enviado à IA, incluindo memórias;
 * - persistir a mensagem do usuário e a resposta da IA;
 * - controlar os estados da conversa;
 * - resolver as sugestões da conversa;
 * - avaliar e atualizar memória permanente sem bloquear a resposta (I.A [11]);
 * - transmitir deltas incrementais da resposta da IA (quando fornecido `onDelta`);
 * - suportar cancelamento via `AbortSignal`.
 */
@Injectable()
export class MessageProcessingService {
  private orchestratorPromise: Promise<IAOrchestrator> | null = null;
  private readonly injectedOrchestrator?: IAOrchestrator;
  private readonly repositories?: MessageProcessingRepositories;
  private readonly aiProvider?: AIProvider;
  private readonly resolveSnapshot: typeof resolverSnapshotKnowledge;
  private readonly resolveAgentConfig: (
    identity: RequestIdentity,
  ) => Promise<AgentConfigValues>;

  constructor(
    @Inject(HostContextService)
    private readonly hostContext: HostContextService,
    @Optional()
    deps?: MessageProcessingDependencies,
    @Optional()
    @Inject(HostToolCatalogService)
    private readonly hostToolCatalog?: HostToolCatalogService,
    @Optional()
    @Inject(HostToolExecutionService)
    private readonly hostToolExecution?: HostToolExecutionService,
  ) {
    this.injectedOrchestrator = deps?.orchestrator;
    this.repositories = deps?.repositories;
    this.aiProvider = deps?.aiProvider;
    this.resolveSnapshot =
      deps?.resolveKnowledgeSnapshot ?? resolverSnapshotKnowledge;
    this.resolveAgentConfig = deps?.resolveAgentConfig ?? resolverAgentConfig;
  }

  private async getOrchestrator(): Promise<IAOrchestrator> {
    if (this.injectedOrchestrator) {
      return this.injectedOrchestrator;
    }
    if (!this.orchestratorPromise) {
      this.orchestratorPromise = (async () => {
        const provider = this.aiProvider ?? (await getProvider());
        const toolPlanner = provider.createToolCall
          ? {
              createToolCall: (
                input: Parameters<ToolCallPlanner['createToolCall']>[0],
              ) =>
                provider.createToolCall!({
                  message: input.need.goal,
                  tool: input.tool,
                  conversationId: input.conversationId,
                  requestId: input.requestId,
                  previousMessages: input.previousMessages,
                  hostContext: input.hostContext,
                  signal: input.signal,
                }),
            }
          : undefined;
        const module =
          await import('../../../../packages/omnia-ai/orchestration/index.js');
        return new module.IAOrchestrator(toolPlanner);
      })();
    }
    return this.orchestratorPromise;
  }

  /**
   * Verifica se o sinal de abort foi acionado. Lança um `AbortError` quando
   * o processamento deve ser cancelado (cliente desconectado).
   */
  private throwIfAborted(signal: AbortSignal | undefined): void {
    if (signal?.aborted) {
      const error = new Error('Operação cancelada pelo cliente');
      error.name = 'AbortError';
      throw error;
    }
  }

  /**
   * Processa uma mensagem de chat do ponto de vista da persistência e da IA.
   */
  async processMessage(
    userId: string,
    request: ChatRequest,
    tenant?: string,
    onDelta?: OnDelta,
    signal?: AbortSignal,
    onStarted?: OnStarted,
    identity?: RequestIdentity,
  ): Promise<MessageProcessingResult> {
    if (
      identity &&
      (identity.userId !== userId || identity.tenantId !== tenant)
    ) {
      throw new AIError(
        'A identidade confiável não corresponde ao usuário do processamento.',
        undefined,
        {
          code: 'identity_mismatch',
          retryable: false,
        },
      );
    }
    const chatConfig = this.resolveConfig(request.config);

    this.throwIfAborted(signal);

    const message: Message = {
      message_id: request.message_id,
      message: request.message,
      metadata: request.metadata,
      origin: request.origin,
      date: request.date || new Date().toISOString(),
    };

    registrarMensagemRecebida({
      origin: message.origin,
      userId,
      messageId: message.message_id,
      language: chatConfig.language,
      tone: chatConfig.tone,
      responseLength: chatConfig.response_length,
    });

    const getActiveConv =
      this.repositories?.getOrCreateActiveConversation ??
      getOrCreateActiveConversation;
    const loadHistoryIds = this.repositories?.getHistoryIds ?? getHistoryIds;
    const saveMessage = this.repositories?.appendMessage ?? appendMessage;
    const setConvState =
      this.repositories?.transitionConversationState ??
      transitionConversationState;
    const loadSuggestions =
      this.repositories?.getActiveSuggestions ?? getActiveSuggestions;
    const saveSuggestions =
      this.repositories?.replaceActiveSuggestions ?? replaceActiveSuggestions;

    const conversation = await getActiveConv(userId);

    this.throwIfAborted(signal);

    let stateStarted = false;
    if (onStarted) {
      await setConvState(userId, 'streaming');
      stateStarted = true;
      this.throwIfAborted(signal);
      await onStarted(conversation.id);
    }

    // O Host só é consultado quando a identidade foi autenticada como integração.
    const hostEnabled =
      isHostContextEnabled() && hasAuthenticatedHostIdentity(identity);
    let hostCatalog: HostToolCatalogResult | undefined;
    const hostIdentity = identity ?? { userId, tenantId: tenant };
    let hostContext;
    if (hostEnabled) {
      if (this.hostToolCatalog) {
        hostCatalog = await this.hostToolCatalog.getAvailableTools({
          identity: hostIdentity,
          conversationId: conversation.id,
          signal,
        });
        hostContext = hostCatalog;
      } else {
        hostContext = await this.hostContext.load(
          hostIdentity,
          conversation.id,
          signal,
        );
      }
    }

    this.throwIfAborted(signal);

    const memórias = await recuperarMemoriaRelevante(userId, request.message);

    const historyIds = await loadHistoryIds(userId);
    const contextoBase = withHostContext(
      buildContext(
        conversation.id,
        conversation.state,
        conversation.messages,
        historyIds,
      ),
      hostContext?.chat_context,
    );
    const contextoComMemoria = injetarMemoriasNoContexto(
      contextoBase,
      memórias,
    );

    // Configuração editorial do agente/Host da identidade verificada deste
    // turno. A resolução é feita a cada mensagem para que alterações do painel
    // valham imediatamente, sem cache entre agentes ou tenants.
    let agentConfig: AgentConfigValues;
    try {
      agentConfig = await this.resolveAgentConfig(hostIdentity);
    } catch {
      agentConfig = defaultAgentConfig();
    }

    await saveMessage(message, 'user', conversation.id);
    if (!stateStarted) {
      await setConvState(userId, 'streaming');
    }

    // A orientação integral é obrigatória. Se publicação/hash/fonte não puder
    // ser resolvida, a requisição falha antes de chamar o provider.
    const knowledgeSnapshot = await this.resolveSnapshot(
      identity ?? { userId },
    );
    const { publications, mandatoryGuidance } = knowledgeSnapshot;
    const hasPrivateKnowledge = publications.some(
      (publication) => publication.scope === 'host',
    );

    const orchestrator = await this.getOrchestrator();
    let aiResponse: AIOrchestrationResponse;

    let verifiedNotice: string | undefined;
    let toolResultsForProvider: ToolResult[] | undefined;
    try {
      aiResponse = await orchestrator.processar({
        historyIds,
        config: chatConfig,
        hostContext: hostContext?.chat_context,
        availableTools: hostCatalog?.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.input_schema,
        })),
        relevantMemories: memórias,
        message,
        conversationId: conversation.id,
        previousMessages: conversation.messages.map((m) => ({
          role: m.role,
          content: m.message,
        })),
        knowledgeRequest: {
          requestId: message.message_id,
          query: request.message,
          publications,
          mandatoryGuidance,
          userId,
          tenantId: tenant,
        },
        userId,
        tenantId: tenant,
        signal,
      });
      if (
        aiResponse.decision?.capability === 'tool' &&
        (!aiResponse.toolCall || !hostCatalog || !this.hostToolExecution)
      ) {
        if (identity?.integrationId) {
          verifiedNotice =
            'Não consegui validar a solicitação. Nenhuma operação foi enviada. Confira os dados e tente novamente.';
        } else {
          throw new AIError(
            'Não foi possível planejar a consulta ao Host.',
            undefined,
            { code: 'tool_planning_failed', retryable: false },
          );
        }
      }
      if (
        identity?.integrationId &&
        aiResponse.decision?.capability === 'clarification' &&
        !aiResponse.toolCall
      )
        verifiedNotice =
          'Não executei nenhuma operação. Confira as permissões e especifique o que deseja fazer.';
      if (aiResponse.toolCall && hostCatalog && this.hostToolExecution) {
        this.throwIfAborted(signal);
        const call = aiResponse.toolCall;

        const execution = await this.hostToolExecution.executeToolCall({
          identity: hostIdentity,
          conversationId: conversation.id,
          catalog: hostCatalog,
          requestId: request.request_id,
          toolCall: call as ToolCall,
          signal,
        });
        const toolResult: ToolResult = execution.success
          ? { tool_call_id: call.id, success: true, output: execution.output }
          : {
              tool_call_id: call.id,
              success: false,
              error: {
                code: execution.code,
                message: 'A ferramenta não pôde ser executada.',
              },
            };
        if (
          identity?.integrationId &&
          execution.success &&
          execution.output &&
          typeof execution.output === 'object' &&
          !Array.isArray(execution.output) &&
          execution.output.confirmation_required === true
        )
          verifiedNotice =
            'A operação aguarda sua confirmação no sistema de origem. Nenhuma alteração foi feita.';
        if (identity?.integrationId && !execution.success)
          verifiedNotice = execution.host_called
            ? 'O sistema de origem não confirmou a operação. Verifique o estado antes de tentar novamente.'
            : 'Operação recusada. Confira os dados e as permissões.';
        this.throwIfAborted(signal);
        aiResponse = await orchestrator.processar({
          historyIds,
          config: chatConfig,
          hostContext: hostContext?.chat_context,
          relevantMemories: memórias,
          message,
          conversationId: conversation.id,
          previousMessages: conversation.messages.map((m) => ({
            role: m.role,
            content: m.message,
          })),
          availableTools: hostCatalog.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.input_schema,
          })),
          pendingToolCall: call,
          toolResults: [toolResult],
          resolutionIteration: 2,
          userId,
          tenantId: tenant,
          signal,
        });
        const interpretations = aiResponse.toolInterpretations;
        const interpretation = interpretations?.[0];
        if (
          interpretations?.length !== 1 ||
          !interpretation ||
          interpretation.toolCallId !== call.id ||
          aiResponse.toolCall ||
          (toolResult.success
            ? !['success', 'empty'].includes(interpretation.status)
            : interpretation.status !== 'error')
        ) {
          throw new AIError(
            'Resultado de ferramenta sem interpretação correlacionada.',
            undefined,
            { code: 'invalid_tool_result', retryable: false },
          );
        }
        toolResultsForProvider = [toolResult];
      }
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError') ||
        error instanceof AIError ||
        hostCatalog !== undefined
      ) {
        throw error;
      }
      if (hasPrivateKnowledge) {
        throw new AIError(
          'Não foi possível recuperar a base de conhecimento privada deste sistema.',
          undefined,
          { code: 'knowledge_retrieval_failed', retryable: true, cause: error },
        );
      }

      // Falha na recuperação sem publicação privada: não chama o modelo com
      // contexto vazio; o fallback operacional é distinto de "sem evidência".
      console.warn(
        '[Knowledge] Recuperação falhou; aplicando fallback operacional sem contexto.',
        error instanceof Error ? error.name : 'UnknownError',
      );
      aiResponse = {
        response: '',
        suggestions: [],
        knowledgeContext: undefined,
        knowledgeSources: undefined,
        knowledgeStats: undefined,
        knowledgeRetrieval: {
          requestId: message.message_id,
          status: 'failed',
          error: 'A camada de conhecimento não concluiu a recuperação.',
        },
      };
    }

    // Fallback determinístico da camada de conhecimento. Publicação privada
    // selecionada nunca é descartada silenciosamente: a falha bloqueia o turno.
    const deterministicFallback = verifiedNotice
      ? null
      : resolveKnowledgeFallback(aiResponse, agentConfig, message.message_id);
    if (
      deterministicFallback?.kind === 'retrieval_failure' &&
      hasPrivateKnowledge
    ) {
      throw new AIError(
        'Não foi possível recuperar a base de conhecimento privada deste sistema.',
        undefined,
        { code: 'knowledge_retrieval_failed', retryable: true },
      );
    }

    // O Knowledge já devolve o contexto montado (cabeçalho, numeração,
    // orçamento de caracteres e truncamento). Repassamos esse texto
    // diretamente ao prompt, sem remontá-lo a partir das fontes.
    const contextoComConhecimento: typeof contextoComMemoria = {
      ...contextoComMemoria,
      knowledge_context: aiResponse.knowledgeContext ?? '',
      mandatory_guidance: mandatoryGuidance,
      tool_results: toolResultsForProvider,
      agent_config: agentConfig,
    };

    this.throwIfAborted(signal);
    const notice = verifiedNotice ?? deterministicFallback?.text;
    if (notice) await onDelta?.(notice);
    const provedorResposta = notice
      ? { response: notice, suggestions: null }
      : await sendToAI(
          {
            message,
            context: contextoComConhecimento,
            config: chatConfig,
            tenant,
            onDelta,
            signal,
          },
          this.aiProvider,
        );

    this.throwIfAborted(signal);
    const aiMessage: Message = {
      message_id: `${message.message_id}-ai`,
      message: provedorResposta.response,
      date: new Date().toISOString(),
      origin: 'ai',
    };
    await saveMessage(aiMessage, 'assistant', conversation.id);

    const suggestions =
      provedorResposta.suggestions === null
        ? await loadSuggestions(userId)
        : await saveSuggestions(userId, provedorResposta.suggestions);

    await setConvState(userId, 'success');

    // I.A [11] — Avaliar memória permanente sem bloquear o retorno HTTP/SSE.
    if (!hostContext && !TRIVIAL_MEMORY_PATTERN.test(request.message.trim())) {
      void avaliarEAtualizarMemoria(
        userId,
        request.message,
        provedorResposta.response,
        contextoComConhecimento,
        chatConfig,
        tenant,
        this.aiProvider,
      ).catch(() => undefined);
    }

    return {
      message_id: message.message_id,
      request_id: request.request_id,
      ai_response: provedorResposta.response,
      state: 'success',
      suggestions,
      config: chatConfig,
      conversation_id: conversation.id,
    };
  }

  /**
   * Executa o fluxo REST completo: processa a mensagem, valida o contrato
   * `ChatResponse` e garante a transição para `error` em qualquer falha.
   */
  async processRestMessage(
    userId: string,
    request: ChatRequest,
    tenant?: string,
    signal?: AbortSignal,
    identity?: RequestIdentity,
  ): Promise<ChatResponse> {
    try {
      const result = await this.processMessage(
        userId,
        request,
        tenant,
        undefined,
        signal,
        undefined,
        identity,
      );

      const candidateResponse: ChatResponse = {
        request_id: request.request_id,
        conversation_id: result.conversation_id,
        message_id: result.message_id,
        ai_response: result.ai_response,
        state: result.state,
        suggestions: result.suggestions,
        config: result.config,
      };

      const responseValidation = validateChatResponse(candidateResponse);
      if (!responseValidation.ok) {
        throw new InvalidChatResponseError(
          responseValidation.issues,
          userId,
          request.request_id.length,
        );
      }

      return responseValidation.data;
    } catch (error) {
      await this.transitionToError(userId);
      throw error;
    }
  }

  /**
   * Transita a conversa para o estado de erro.
   * Não lança exceção: usado para tratamento centralizado de falhas.
   */
  async transitionToError(userId: string): Promise<void> {
    const setConvState =
      this.repositories?.transitionConversationState ??
      transitionConversationState;
    await setConvState(userId, 'error').catch(() => {
      // Estado já pode estar em error; não propaga.
    });
  }

  private resolveConfig(config: unknown): ChatConfig {
    const validation = validateChatConfig(config);
    if (!validation.ok) {
      throw new AIError(validation.error);
    }
    return validation.config;
  }
}

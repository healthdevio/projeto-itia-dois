import {
  validateChatResponse,
  type ChatResponse,
} from '../../models/chat-response.js';
import { InvalidChatResponseError } from '../../common/exceptions/domain-exceptions.js';
import { Injectable, Optional } from '@nestjs/common';
import type { ChatConfig } from '../../models/chat-config.js';
import type { ChatRequest } from '../../models/chat-request.js';
import type { ConversationState } from '../../models/conversation.js';
import type { Message } from '../../models/message.js';
import type { Suggestion } from '../../models/suggestion.js';
import { validateChatConfig } from '../../models/chat-config.js';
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
  streamAI,
  avaliarEAtualizarMemoria,
  buildContext,
  injetarMemoriasNoContexto,
  recuperarMemoriaRelevante,
  sendToAI,
  withHostContext,
  type AIResponse,
} from '../ai/index.js';
import type { AIProvider } from '../ai/provider.js';
import { isHostContextEnabled } from '../host/host-context.config.js';
import { HostContextService } from '../host/host-context.service.js';
import { registrarMensagemRecebida } from '../../utils/message-log.js';
import type { IAOrchestrator } from '../../../../packages/omnia-ai/orchestration/index.js';
import type { RequestIdentity } from '../../middleware/identity.js';

type OnDelta = (delta: string) => void | Promise<void>;
type OnStarted = (conversationId: string) => void | Promise<void>;

export function resolverKnowledgeHostId(
  identity: RequestIdentity,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (identity.userId === 'anonymous') return undefined;

  const deploymentMode = env.KNOWLEDGE_HOST_DEPLOYMENT_MODE;
  if (deploymentMode === 'shared') {
    const authorized = identity.knowledgeHostId?.trim();
    return authorized && isValidKnowledgeHostId(authorized) ? authorized : undefined;
  }

  if (deploymentMode === 'exclusive') {
    const configured = env.KNOWLEDGE_HOST_ID?.trim();
    const deploymentId = env.KNOWLEDGE_HOST_DEPLOYMENT_ID?.trim();
    const ingressRestricted = env.KNOWLEDGE_HOST_INGRESS_RESTRICTED === '1';
    if (!configured || !isValidKnowledgeHostId(configured) || !deploymentId || !ingressRestricted) {
      return undefined;
    }
    if (identity.knowledgeHostId && identity.knowledgeHostId !== configured) return undefined;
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
  const { resolveKnowledgeSnapshot } = await import(
    '../../../../packages/knowledge/rag/publication-resolver.js'
  );
  try {
    return await resolveKnowledgeSnapshot({ authorizedHostId });
  } catch (cause) {
    throw new AIError(
      'A Base Global obrigatória não pôde ser validada; a chamada ao modelo foi bloqueada.',
      undefined,
      { code: 'mandatory_guidance_unavailable', retryable: true, cause },
    );
  }
}

/**
 * Resultado centralizado do processamento de uma mensagem de chat.
 *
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
 * - avaliar e atualizar memória permanente após a resposta (I.A [11]).
 * - transmitir deltas incrementais da resposta da IA (quando fornecido `onDelta`);
 * - suportar cancelamento via `AbortSignal`.
 *
 * Não lida com transporte (HTTP nem SSE): apenas com a lógica de processamento.
 * Os componentes de transporte (`MessagesController`, `SseService`) ficam
 * responsáveis por expor esse processamento nos seus respectivos canais.
 */
@Injectable()
export class MessageProcessingService {
  private orchestratorPromise: Promise<IAOrchestrator> | null = null;
  private readonly injectedOrchestrator?: IAOrchestrator;
  private readonly repositories?: MessageProcessingRepositories;
  private readonly aiProvider?: AIProvider;
  private readonly resolveSnapshot: typeof resolverSnapshotKnowledge;

  constructor(
    private readonly hostContext: HostContextService,
    @Optional()
    deps?: MessageProcessingDependencies,
  ) {
    this.injectedOrchestrator = deps?.orchestrator;
    this.repositories = deps?.repositories;
    this.aiProvider = deps?.aiProvider;
    this.resolveSnapshot = deps?.resolveKnowledgeSnapshot ?? resolverSnapshotKnowledge;
  }

  private async getOrchestrator(): Promise<IAOrchestrator> {
    if (this.injectedOrchestrator) {
      return this.injectedOrchestrator;
    }
    if (!this.orchestratorPromise) {
      this.orchestratorPromise =
        import('../../../../packages/omnia-ai/orchestration/index.js').then(
          (module) => new module.IAOrchestrator(),
        );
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
   *
   * Pressupõe que `request` já foi validado (config e campos obrigatórios)
   * pelo componente de transporte que chamou este serviço.
   *
   * @param userId identificador do usuário autenticado (isolamento obrigatório)
   * @param request dados da requisição de chat já validados
   * @param tenant tenant opcional para seleção de prompt
   * @param onDelta callback opcional para deltas incrementais da resposta da IA
   * @param signal sinal de abort para cancelamento na desconexão do cliente
   * @returns resultado estruturado com resposta da IA, estado e sugestões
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
    if (identity && identity.userId !== userId) {
      throw new AIError('A identidade confiável não corresponde ao usuário do processamento.', undefined, {
        code: 'identity_mismatch',
        retryable: false,
      });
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

    // O contexto do Host é carregado antes de gravar a mensagem: uma falha
    // explícita não pode ser substituída por um contexto vazio.
    const hostContext = isHostContextEnabled()
      ? await this.hostContext.load(
          { userId, tenantId: tenant },
          conversation.id,
        )
      : undefined;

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

    await saveMessage(message, 'user', conversation.id);
    if (!stateStarted) {
      await setConvState(userId, 'streaming');
    }

    // A orientação integral é obrigatória. Se publicação/hash/fonte não puder
    // ser resolvida, a requisição falha antes de chamar o provider.
    const knowledgeSnapshot = await this.resolveSnapshot(identity ?? { userId });
    const { publications, mandatoryGuidance } = knowledgeSnapshot;

    const orchestrator = await this.getOrchestrator();
    let aiResponse;
    try {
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
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError') ||
        error instanceof AIError
      ) {
        throw error;
      }
      // Knowledge indisponível ou erro na recuperação: não bloqueia a IA.
      console.warn(
        '[Knowledge] Recuperação ignorada devido a erro: %s',
        error instanceof Error ? error.message : String(error),
      );
      aiResponse = {
        response: '',
        suggestions: [],
        knowledgeContext: undefined,
        knowledgeSources: undefined,
        knowledgeStats: undefined,
      };
    }

    // O Knowledge já devolve o contexto montado (cabeçalho, numeração,
    // orçamento de caracteres e truncamento). Repassamos esse texto
    // diretamente ao prompt, sem remontá-lo a partir das fontes.
    const contextoComConhecimento: typeof contextoComMemoria = {
      ...contextoComMemoria,
      knowledge_context: aiResponse.knowledgeContext ?? '',
      mandatory_guidance: mandatoryGuidance,
    };

    const aiRequest = {
      message,
      context: contextoComConhecimento,
      config: chatConfig,
      tenant,
      signal,
    };
    let provedorResposta: AIResponse;
    if (onDelta) {
      let resultadoFinal: AIResponse | undefined;
      for await (const evento of streamAI(aiRequest, this.aiProvider)) {
        if (evento.type === 'delta') {
          await onDelta(evento.text);
        } else {
          resultadoFinal = evento.result;
        }
      }
      if (!resultadoFinal) {
        throw new AIError(
          'O stream da IA terminou sem evento final',
          undefined,
          {
            code: 'stream_missing_done',
          },
        );
      }
      provedorResposta = resultadoFinal;
    } else {
      provedorResposta = await sendToAI(aiRequest, this.aiProvider);
    }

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

    // I.A [11] — Avaliar e atualizar memória permanente após a resposta da IA.
    await avaliarEAtualizarMemoria(
      userId,
      request.message,
      provedorResposta.response,
      contextoComConhecimento,
      chatConfig,
      tenant,
    );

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

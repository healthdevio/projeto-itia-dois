import type {
  AIOrchestrationRequest,
  AIOrchestrationResponse,
} from '../../sdk/contracts/index.js';
import {
  InvalidKnowledgeResponseError,
  RagOrchestrator,
} from './rag-orchestrator.js';
import {
  assessResolution,
  controlContinuation,
  decideCapability,
  identifyUserNeed,
  interpretKnowledge,
  interpretToolResult,
  type ToolCallRequest,
  type AvailableTool,
} from './resolution.js';

export interface ToolCallPlanner {
  createToolCall(input: {
    need: ReturnType<typeof identifyUserNeed>;
    tool: AvailableTool;
    conversationId: string;
    requestId: string;
    previousMessages: AIOrchestrationRequest['previousMessages'];
    hostContext?: AIOrchestrationRequest['hostContext'];
    signal?: AbortSignal;
  }): Promise<ToolCallRequest | undefined>;
}

/**
 * Orquestrador principal de inteligência artificial da Omnia IA.
 *
 * Coordena o processamento de mensagens: monta o contexto (histórico,
 * memória, preferências, host e conhecimento) e aciona o Knowledge quando
 * necessário. A geração da resposta continua a cargo do Chat Back, que
 * encaminha o contexto ao provedor de IA selecionado.
 *
 * Não é um simples encaminhador: decide quais componentes participarão de
 * cada processamento e compõe a resposta padronizada devolvida ao Chat Back.
 */
export class IAOrchestrator {
  private readonly rag = new RagOrchestrator();

  constructor(private readonly toolPlanner?: ToolCallPlanner) {}

  async processar(
    request: AIOrchestrationRequest,
  ): Promise<AIOrchestrationResponse> {
    const need = identifyUserNeed(
      request.message.message,
      request.previousMessages,
    );
    const decision = decideCapability({
      need,
      knowledgeAvailable: Boolean(
        request.knowledgeRequest?.publications?.length,
      ),
      tools: request.availableTools ?? [],
    });
    const requestId =
      request.knowledgeRequest?.requestId ?? request.message.message_id;
    let knowledgeContext: string | undefined;
    let knowledgeSources: AIOrchestrationResponse['knowledgeSources'];
    let knowledgeStats: AIOrchestrationResponse['knowledgeStats'];
    let knowledgeInterpretation: AIOrchestrationResponse['knowledgeInterpretation'];
    let knowledgeRetrieval: AIOrchestrationResponse['knowledgeRetrieval'];
    let toolCall: ToolCallRequest | undefined;

    if (
      decision.capability === 'tool' &&
      decision.toolName &&
      this.toolPlanner &&
      !request.pendingToolCall &&
      !request.toolResults?.length
    ) {
      const tool = (request.availableTools ?? []).find(
        (item) => item.name === decision.toolName,
      );
      if (tool) {
        const planned = await this.toolPlanner.createToolCall({
          need,
          tool,
          conversationId: request.conversationId,
          requestId,
          previousMessages: request.previousMessages,
          hostContext: request.hostContext,
          signal: request.signal,
        });
        if (
          planned &&
          planned.tool_name === tool.name &&
          planned.context.conversation_id === request.conversationId &&
          planned.id.trim() &&
          isArgumentsValid(tool.input_schema, planned.arguments)
        ) {
          toolCall = planned;
        }
      }
    }

    if (decision.capability === 'rag' && request.knowledgeRequest) {
      // O RagOrchestrator devolve o contrato do Knowledge; a interpretação
      // elimina duplicatas e trechos de baixa similaridade antes do prompt.
      try {
        const resultado = await this.rag.retrieve(request.knowledgeRequest);
        knowledgeInterpretation = interpretKnowledge(
          requestId,
          resultado.sources,
          0.35,
          resultado.stats.maxContextChars,
        );
        knowledgeContext = knowledgeInterpretation.context;
        knowledgeSources = knowledgeInterpretation.relevantSources;
        knowledgeStats = resultado.stats;
        knowledgeRetrieval = {
          requestId,
          status: knowledgeInterpretation.useful ? 'success' : 'empty',
        };
      } catch (error) {
        if (request.signal?.aborted) throw error;
        knowledgeRetrieval = {
          requestId,
          status:
            error instanceof InvalidKnowledgeResponseError
              ? 'invalid'
              : 'failed',
          error: request.signal?.aborted
            ? 'A recuperação foi cancelada.'
            : error instanceof InvalidKnowledgeResponseError
              ? 'A camada de conhecimento retornou uma resposta inválida.'
              : 'A camada de conhecimento não concluiu a recuperação.',
        };
      }
    }

    const toolInterpretations = (request.toolResults ?? []).map((result) =>
      request.pendingToolCall
        ? interpretToolResult(request.pendingToolCall, result)
        : {
            toolCallId: result.tool_call_id,
            status: 'invalid' as const,
            summary: 'Resultado recebido sem uma Tool Call de origem.',
            useful: false,
          },
    );
    const resolution = assessResolution({
      need,
      result: '',
      knowledge: knowledgeInterpretation,
      tool: toolInterpretations.at(-1),
    });
    const continuation = controlContinuation(
      resolution,
      request.resolutionIteration ?? 1,
    );

    return {
      response: '',
      suggestions: [],
      knowledgeContext,
      knowledgeSources,
      knowledgeStats,
      need,
      decision,
      knowledgeInterpretation,
      knowledgeRetrieval,
      toolInterpretations,
      toolCall,
      resolution,
      continuation,
    };
  }
}

function isArgumentsValid(
  schema: unknown,
  args: Record<string, unknown>,
): boolean {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema))
    return false;
  const definition = schema as {
    type?: unknown;
    required?: unknown;
    properties?: unknown;
    additionalProperties?: unknown;
  };
  if (
    definition.type !== 'object' ||
    !args ||
    typeof args !== 'object' ||
    Array.isArray(args)
  )
    return false;
  const properties =
    definition.properties && typeof definition.properties === 'object'
      ? (definition.properties as Record<string, { type?: unknown }>)
      : {};
  if (
    Array.isArray(definition.required) &&
    definition.required.some((key) => typeof key !== 'string' || !(key in args))
  )
    return false;
  if (
    definition.additionalProperties === false &&
    Object.keys(args).some((key) => !(key in properties))
  )
    return false;
  return Object.entries(args).every(([key, value]) => {
    const type = properties[key]?.type;
    if (type === 'string') return typeof value === 'string';
    if (type === 'number' || type === 'integer')
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (type !== 'integer' || Number.isInteger(value))
      );
    if (type === 'boolean') return typeof value === 'boolean';
    if (type === 'array') return Array.isArray(value);
    if (type === 'object')
      return (
        Boolean(value) && typeof value === 'object' && !Array.isArray(value)
      );
    return true;
  });
}

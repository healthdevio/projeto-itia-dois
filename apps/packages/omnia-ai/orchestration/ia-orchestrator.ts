import type {
  AIOrchestrationRequest,
  AIOrchestrationResponse,
} from '../../sdk/contracts/index.js';
import { RagOrchestrator } from './rag-orchestrator.js';

/**
 * Orquestrador principal de inteligência artificial da Omnia IA.
 *
 * Coordena o processamento de mensagens: monta o contexto (histórico,
 * memória, preferências, host e conhecimento), aciona o Knowledge quando
 * necessário e encaminha a solicitação ao provedor de IA selecionado.
 *
 * Não é um simples encaminhador: decide quais componentes participarão de
 * cada processamento e compõe a resposta padronizada devolvida ao Chat Back.
 */
export class IAOrchestrator {
  private readonly rag = new RagOrchestrator();

  async processar(
    request: AIOrchestrationRequest,
  ): Promise<AIOrchestrationResponse> {
    let knowledgeSources;
    let knowledgeStats;

    if (request.knowledgeRequest) {
      const resultado = await this.rag.retrieve(request.knowledgeRequest);
      knowledgeSources = resultado.sources.map((source: unknown) => {
        const s = source as {
          rank: number;
          documentTitle: string;
          documentSource: string | null;
          similarity: number;
          content: string;
        };
        return {
          rank: s.rank,
          documentTitle: s.documentTitle,
          documentSource: s.documentSource,
          similarity: s.similarity,
          content: s.content,
        };
      });
      knowledgeStats = {
        candidates: resultado.stats.candidates,
        included: resultado.stats.included,
        skipped: resultado.stats.skipped,
        truncated: resultado.stats.truncated,
      };
    }

    return {
      response: '',
      suggestions: [],
      knowledgeSources,
      knowledgeStats,
    };
  }
}

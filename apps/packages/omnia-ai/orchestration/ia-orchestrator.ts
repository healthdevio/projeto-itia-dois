import type {
  AIOrchestrationRequest,
  AIOrchestrationResponse,
} from '../../sdk/contracts/index.js';
import { RagOrchestrator } from './rag-orchestrator.js';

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

  async processar(
    request: AIOrchestrationRequest,
  ): Promise<AIOrchestrationResponse> {
    if (!request.knowledgeRequest) {
      return {
        response: '',
        suggestions: [],
      };
    }

    // O RagOrchestrator devolve o contrato completo do Knowledge. Repassamos
    // contexto, fontes e estatísticas sem reduzi-los, para que o consumidor
    // tenha acesso ao mesmo resultado produzido pelo pacote `knowledge`.
    const resultado = await this.rag.retrieve(request.knowledgeRequest);

    return {
      response: '',
      suggestions: [],
      knowledgeContext: resultado.context,
      knowledgeSources: resultado.sources,
      knowledgeStats: resultado.stats,
    };
  }
}

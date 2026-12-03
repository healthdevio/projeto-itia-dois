import type {
  AIProviderRequest,
  AIProviderResponse,
  AIProvider,
} from '../../../chat-back/src/services/ai/provider.js';

/**
 * Interface de provedor de IA consumida pela Omnia IA.
 *
 * Abstrai a comunicação com diferentes provedores (NVIDIA, Echo, etc.)
 * sem expor detalhes de implementação ao Chat Back.
 */
export interface IAProvider {
  readonly name: string;
  respond(request: AIProviderRequest): Promise<AIProviderResponse>;
  describe(): string;
}

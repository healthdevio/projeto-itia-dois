import type {
  AIProviderRequest,
  AIProviderResponse,
} from '../../../chat-back/src/services/ai/provider.js';
import { IAProvider } from './ia-provider.js';

/**
 * Roteador de provedores da Omnia IA.
 *
 * Seleciona o provedor de IA apropriado com base na configuração,
 * tenant ou usuário. Por enquanto delega para os provedores existentes
 * (NVIDIA e Echo) do Chat Back, permitindo migração futura para o
 * Vercel AI SDK sem alterar o contrato com o Chat Back.
 */
export class ProviderRouter {
  private providers: Map<string, IAProvider> = new Map();

  register(name: string, provider: IAProvider): void {
    this.providers.set(name, provider);
  }

  resolve(name?: string): IAProvider | undefined {
    if (!name) {
      return this.providers.values().next().value;
    }
    return this.providers.get(name);
  }

  list(): string[] {
    return Array.from(this.providers.keys());
  }
}

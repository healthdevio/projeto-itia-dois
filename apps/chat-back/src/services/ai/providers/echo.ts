import { readSuggestions } from '../../../models/suggestion.js';
import { formatChatConfig } from '../../../models/chat-config.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
} from '../provider.js';

export interface EchoProviderOptions {
  /** Tamanho do fragmento em pontos de código Unicode. */
  fragmentSize?: number;
}

export function createEchoProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: EchoProviderOptions = {},
): AIProvider {
  const fragmentSize = options.fragmentSize ?? 16;
  if (!Number.isSafeInteger(fragmentSize) || fragmentSize <= 0) {
    throw new RangeError('fragmentSize deve ser um inteiro positivo');
  }
  const noSuggestions =
    env.AI_NO_SUGGESTIONS === '1' ||
    env.AI_NO_SUGGESTIONS?.toLowerCase() === 'true';
  return {
    name: 'echo',
    describe: () => 'texto fixo, sem chamar modelo',
    async respond({
      message,
      config,
      onDelta,
    }: AIProviderRequest): Promise<AIProviderResponse> {
      const response = `[echo] Recebi: "${message}" (${formatChatConfig(config)})`;
      const codePoints = Array.from(response);
      for (let index = 0; index < codePoints.length; index += fragmentSize) {
        await onDelta?.(codePoints.slice(index, index + fragmentSize).join(''));
      }
      if (noSuggestions) return { response, suggestions: null };
      return {
        response,
        suggestions: readSuggestions([
          'Ver meus detalhes',
          'Falar com o suporte',
        ]),
      };
    },
  };
}

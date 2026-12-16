import type { ResolvedPromptTemplate } from '../../../../models/prompt-template.js';
import {
  readSuggestions,
  type Suggestion,
} from '../../../../models/suggestion.js';
import { extractJsonArray, toSuggestionPrompt } from '../../prompt.js';
import type { ChatMessage } from '../../provider.js';
import { SUGGESTIONS_MAX_TOKENS } from './config.js';
import { createAbortError, isCallerAbort } from './http-errors.js';

export type CompletionFn = (
  messages: ChatMessage[],
  maxTokens: number,
  signal?: AbortSignal,
) => Promise<string>;

export async function generateFollowUpSuggestions(
  complete: CompletionFn,
  prompt: string,
  reply: string,
  template: ResolvedPromptTemplate,
  noSuggestions: boolean,
  signal?: AbortSignal,
): Promise<Suggestion[] | null> {
  if (noSuggestions) return null;

  try {
    const raw = await complete(
      [
        {
          role: 'user',
          content: toSuggestionPrompt(reply, prompt, template),
        },
      ],
      SUGGESTIONS_MAX_TOKENS,
      signal,
    );
    const parsed = extractJsonArray(raw);
    if (!parsed) return [];
    return readSuggestions(parsed);
  } catch (error) {
    if (isCallerAbort(error, signal)) {
      throw createAbortError(error);
    }
    return [];
  }
}

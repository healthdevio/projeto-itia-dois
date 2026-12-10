import { Injectable, Logger } from '@nestjs/common';
import type { Suggestion } from '../../models/suggestion.js';
import {
  addActiveSuggestions,
  clearActiveSuggestions,
  getActiveSuggestions,
} from '../../repositories/suggestion-repository.js';
import { sanitizeForLog } from '../../utils/sanitize-for-log.js';

@Injectable()
export class SuggestionsService {
  private readonly logger = new Logger(SuggestionsService.name);

  listActive(userId: string): Promise<Suggestion[]> {
    return getActiveSuggestions(userId);
  }

  async add(userId: string, incoming: Suggestion[]): Promise<Suggestion[]> {
    const suggestions = await addActiveSuggestions(userId, incoming);
    this.logger.log(
      JSON.stringify({
        event: 'suggestions.added',
        userId: sanitizeForLog(userId),
        addedCount: incoming.length,
        totalActive: suggestions.length,
      }),
    );
    return suggestions;
  }

  clear(userId: string): Promise<number> {
    return clearActiveSuggestions(userId);
  }
}

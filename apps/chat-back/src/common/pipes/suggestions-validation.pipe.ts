import { Injectable, PipeTransform } from '@nestjs/common';
import { ContractValidationError } from '../../models/contract-validation.js';
import {
  validateSuggestions,
  type Suggestion,
} from '../../models/suggestion.js';

@Injectable()
export class SuggestionsValidationPipe implements PipeTransform<
  unknown,
  Suggestion[]
> {
  transform(value: unknown): Suggestion[] {
    const result = validateSuggestions(value);
    if (!result.ok) {
      throw new ContractValidationError('Suggestions', [
        {
          path: '',
          code: 'invalid_suggestions',
          message: result.error,
        },
      ]);
    }
    return result.suggestions;
  }
}

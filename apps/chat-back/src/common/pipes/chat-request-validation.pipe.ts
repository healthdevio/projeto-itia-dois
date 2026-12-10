import { Injectable, PipeTransform } from '@nestjs/common';
import {
  validateChatRequest,
  type ValidatedChatRequest,
} from '../../models/chat-request.js';
import { ContractValidationError } from '../../models/contract-validation.js';

@Injectable()
export class ChatRequestValidationPipe implements PipeTransform<
  unknown,
  ValidatedChatRequest
> {
  transform(value: unknown): ValidatedChatRequest {
    const result = validateChatRequest(value);
    if (!result.ok) {
      throw new ContractValidationError('ChatRequest', result.issues);
    }
    return result.data;
  }
}

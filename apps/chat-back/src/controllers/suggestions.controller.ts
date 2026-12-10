import { Body, Controller, Delete, Get, Inject, Post } from '@nestjs/common';
import { Identity } from '../common/decorators/identity.decorator.js';
import { SuggestionsValidationPipe } from '../common/pipes/suggestions-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { Suggestion } from '../models/suggestion.js';
import { SuggestionsService } from '../services/suggestions/suggestions.service.js';

interface SuggestionsResponseData {
  suggestions: Suggestion[];
}

@Controller('api/suggestions')
export class SuggestionsController {
  constructor(
    @Inject(SuggestionsService)
    private readonly suggestionsService: SuggestionsService,
  ) {}

  @Get()
  async list(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<SuggestionsResponseData>> {
    const suggestions = await this.suggestionsService.listActive(
      identity.userId,
    );
    return { success: true, data: { suggestions } };
  }

  @Post()
  async add(
    @Identity() identity: RequestIdentity,
    @Body(SuggestionsValidationPipe) incoming: Suggestion[],
  ): Promise<ApiResponse<SuggestionsResponseData>> {
    const suggestions = await this.suggestionsService.add(
      identity.userId,
      incoming,
    );
    return { success: true, data: { suggestions } };
  }

  @Delete()
  async clear(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<{ deleted: number }>> {
    const deleted = await this.suggestionsService.clear(identity.userId);
    return { success: true, data: { deleted } };
  }
}

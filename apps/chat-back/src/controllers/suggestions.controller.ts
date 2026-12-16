import { Body, Controller, Delete, Get, Inject, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Identity } from '../common/decorators/identity.decorator.js';
import { SuggestionsValidationPipe } from '../common/pipes/suggestions-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { Suggestion } from '../models/suggestion.js';
import { SuggestionsService } from '../services/suggestions/suggestions.service.js';
import {
  ApiEnvelopeDto,
  ApiErrorDto,
  DeletedSuggestionsDataDto,
  SuggestionDto,
  SuggestionInputDto,
  SuggestionsDataDto,
} from '../openapi/api-docs.dto.js';

interface SuggestionsResponseData {
  suggestions: Suggestion[];
}

@Controller('api/suggestions')
@ApiTags('Sugestões')
@ApiExtraModels(
  ApiEnvelopeDto,
  ApiErrorDto,
  SuggestionDto,
  SuggestionInputDto,
  SuggestionsDataDto,
  DeletedSuggestionsDataDto,
)
export class SuggestionsController {
  constructor(
    @Inject(SuggestionsService)
    private readonly suggestionsService: SuggestionsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar sugestões ativas da sessão.' })
  @ApiOkResponse({
    description: 'Lista de sugestões ativas.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(SuggestionsDataDto) } },
        },
      ],
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao consultar sugestões.',
    type: ApiErrorDto,
  })
  async list(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<SuggestionsResponseData>> {
    const suggestions = await this.suggestionsService.listActive(
      identity.userId,
    );
    return { success: true, data: { suggestions } };
  }

  @Post()
  @ApiOperation({ summary: 'Adicionar sugestões à sessão.' })
  @ApiBody({
    description:
      'Aceita uma sugestão ou uma coleção. Cada texto deve ter entre 1 e 500 caracteres; são permitidas até 8 sugestões por requisição.',
    schema: {
      oneOf: [
        {
          type: 'object',
          required: ['text'],
          properties: {
            text: { type: 'string', minLength: 1, maxLength: 500 },
            suggestion_id: { type: 'string', maxLength: 128 },
          },
        },
        {
          type: 'object',
          required: ['suggestions'],
          properties: {
            suggestions: {
              type: 'array',
              minItems: 1,
              maxItems: 8,
              items: {
                oneOf: [
                  { type: 'string', minLength: 1, maxLength: 500 },
                  { $ref: getSchemaPath(SuggestionInputDto) },
                ],
              },
            },
          },
        },
      ],
    },
  })
  @ApiCreatedResponse({
    description: 'Sugestões ativas após a inclusão.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(SuggestionsDataDto) } },
        },
      ],
    },
  })
  @ApiBadRequestResponse({
    description: 'Formato ou quantidade de sugestões inválidos.',
    type: ApiErrorDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao salvar sugestões.',
    type: ApiErrorDto,
  })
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
  @ApiOperation({ summary: 'Remover todas as sugestões ativas da sessão.' })
  @ApiOkResponse({
    description: 'Quantidade removida.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: {
            data: { $ref: getSchemaPath(DeletedSuggestionsDataDto) },
          },
        },
      ],
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao remover sugestões.',
    type: ApiErrorDto,
  })
  async clear(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<{ deleted: number }>> {
    const deleted = await this.suggestionsService.clear(identity.userId);
    return { success: true, data: { deleted } };
  }
}

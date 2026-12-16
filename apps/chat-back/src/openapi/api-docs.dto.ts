import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  ChatConfig,
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationMessage,
  ConversationView,
  Message,
  Suggestion,
} from '../../../packages/sdk/src/contracts.js';

export class MessageDto implements Message {
  @ApiProperty({
    description: 'Identificador da mensagem.',
    example: 'msg-123',
  })
  message_id!: string;

  @ApiProperty({
    description: 'Conteúdo textual da mensagem.',
    example: 'Olá!',
  })
  message!: string;

  @ApiPropertyOptional({
    description: 'Data da mensagem no formato definido pelo cliente.',
    example: '2026-12-16T12:00:00.000Z',
  })
  date?: string;

  @ApiPropertyOptional({
    description: 'Metadados opacos enviados pelo cliente.',
  })
  metadata?: string;

  @ApiProperty({ description: 'Origem da mensagem.', example: 'chat-omnia' })
  origin!: string;
}

export class ChatConfigInputDto {
  @ApiPropertyOptional({
    description: 'Idioma da resposta.',
    enum: ['pt-BR', 'en-US'],
  })
  language?: ChatConfig['language'];

  @ApiPropertyOptional({
    description: 'Tom da resposta.',
    enum: ['formal', 'neutral', 'informal'],
  })
  tone?: ChatConfig['tone'];

  @ApiPropertyOptional({
    description: 'Extensão da resposta.',
    enum: ['short', 'standard', 'detailed'],
  })
  response_length?: ChatConfig['response_length'];
}

export class ChatRequestDto extends MessageDto implements ChatRequest {
  @ApiProperty({
    description: 'Identificador de correlação da requisição.',
    example: 'req-123',
  })
  request_id!: string;

  @ApiPropertyOptional({ description: 'Identificador de conversa existente.' })
  conversation_id?: string;

  @ApiPropertyOptional({
    description:
      'Preferências parciais; os valores omitidos recebem os padrões do servidor.',
    type: ChatConfigInputDto,
  })
  config?: ChatConfigInputDto;
}

export class SuggestionDto implements Suggestion {
  @ApiProperty({
    description: 'Identificador da sugestão.',
    example: 'suggestion-1',
  })
  suggestion_id!: string;

  @ApiProperty({
    description: 'Texto apresentado como sugestão.',
    example: 'Resuma os pontos principais.',
  })
  text!: string;
}

export class SuggestionInputDto {
  @ApiPropertyOptional({
    description: 'Identificador opcional; o servidor cria um quando omitido.',
  })
  suggestion_id?: string;

  @ApiProperty({ description: 'Texto da sugestão, entre 1 e 500 caracteres.' })
  text!: string;
}

export class ChatConfigDto implements ChatConfig {
  @ApiProperty({ enum: ['pt-BR', 'en-US'] })
  language!: ChatConfig['language'];

  @ApiProperty({ enum: ['formal', 'neutral', 'informal'] })
  tone!: ChatConfig['tone'];

  @ApiProperty({ enum: ['short', 'standard', 'detailed'] })
  response_length!: ChatConfig['response_length'];
}

export class ChatResponseDto implements ChatResponse {
  @ApiProperty() request_id!: string;
  @ApiProperty() conversation_id!: string;
  @ApiProperty() message_id!: string;
  @ApiProperty() ai_response!: string;
  @ApiProperty({ enum: ['idle', 'streaming', 'success', 'error'] })
  state!: ChatResponse['state'];
  @ApiProperty({ type: [SuggestionDto] }) suggestions!: SuggestionDto[];
  @ApiProperty({ type: ChatConfigDto }) config!: ChatConfigDto;
}

export class ConversationMessageDto
  extends MessageDto
  implements ConversationMessage
{
  @ApiProperty({ enum: ['user', 'assistant'] })
  role!: ConversationMessage['role'];
}

export class ConversationDto implements Conversation {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['idle', 'streaming', 'success', 'error'] })
  state!: Conversation['state'];
  @ApiProperty({ type: [ConversationMessageDto] })
  messages!: ConversationMessageDto[];
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}

export class ConversationViewDto implements ConversationView {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['idle', 'streaming', 'success', 'error'] })
  state!: ConversationView['state'];
  @ApiProperty({ type: [ConversationMessageDto] })
  messages!: ConversationMessageDto[];
  @ApiProperty({ type: ConversationDto }) active_conversation!: ConversationDto;
  @ApiProperty({ type: [ConversationDto] }) history!: ConversationDto[];
}

export class ApiEnvelopeDto<T> {
  @ApiProperty({ example: true }) success!: boolean;
  data!: T;
  @ApiPropertyOptional({
    description: 'Mensagem de erro em respostas malsucedidas.',
  })
  error?: string;
}

export class ApiErrorDto {
  @ApiProperty({ example: false }) success!: false;
  @ApiProperty({ description: 'Descrição segura do erro.' }) error!: string;
}

export class SuggestionsDataDto {
  @ApiProperty({ type: [SuggestionDto] }) suggestions!: SuggestionDto[];
}

export class DeletedSuggestionsDataDto {
  @ApiProperty({
    description: 'Quantidade de sugestões removidas.',
    example: 3,
  })
  deleted!: number;
}

export class SseMessageAcceptedDto {
  @ApiProperty() connectionId!: string;
  @ApiProperty() request_id!: string;
}

export class SseConnectionDataDto {
  @ApiProperty() connectionId!: string;
}

export class HealthStatusDto {
  @ApiProperty({ enum: ['ok', 'degraded'] }) status!: 'ok' | 'degraded';
  @ApiProperty({ example: 'chat-ai-core' }) service!: string;
  @ApiProperty({ enum: ['up', 'down'] }) database!: 'up' | 'down';
  @ApiProperty({ format: 'date-time' }) timestamp!: string;
}

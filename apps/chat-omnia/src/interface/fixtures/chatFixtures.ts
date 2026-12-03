import type { LoadedData } from '../../hooks/useChatData';
import type { ChatMessage } from '../messages/MessageItem';
import type { Conversation, Suggestion } from '../../types/chat-contracts';
import type { MessageFeedbackState } from '../../hooks/useMessageFeedback';

export const mensagensExemplo: ChatMessage[] = [
  {
    message_id: 'msg-user-1',
    author: 'user',
    content: 'Como posso organizar meu dia?',
  },
  {
    message_id: 'msg-omnia-1',
    author: 'omnia',
    content:
      'Comece priorizando até três tarefas importantes e reserve intervalos entre elas.',
  },
];

export const mensagensLongas: ChatMessage[] = Array.from(
  { length: 12 },
  (_, index) => ({
    message_id: `msg-${index + 1}`,
    author: index % 2 === 0 ? 'user' : 'omnia',
    content:
      index % 2 === 0
        ? 'Tenho uma dúvida sobre como planejar uma rotina equilibrada.'
        : 'Uma rotina equilibrada combina prioridades claras, pausas e espaço para ajustes conforme o seu dia muda.',
  }),
);

export const sugestoesExemplo: LoadedData<Suggestion> = {
  status: 'ready',
  items: [
    { suggestion_id: 'sug-1', text: 'Criar uma lista de prioridades' },
    { suggestion_id: 'sug-2', text: 'Sugerir uma pausa' },
  ],
};

export const sugestoesVazias: LoadedData<Suggestion> = {
  status: 'ready',
  items: [],
};
export const sugestoesCarregando: LoadedData<Suggestion> = {
  status: 'loading',
  items: [],
};
export const sugestoesErro: LoadedData<Suggestion> = {
  status: 'error',
  items: [],
};

export const conversasExemplo: Conversation[] = [
  {
    id: 'conv-demo-1',
    state: 'success',
    created_at: '2026-11-30T09:00:00.000Z',
    updated_at: '2026-11-30T09:05:00.000Z',
    messages: [
      {
        message_id: 'hist-msg-1',
        role: 'user',
        message: 'Quero organizar minhas tarefas.',
        origin: 'frontend',
      },
      {
        message_id: 'hist-msg-2',
        role: 'assistant',
        message: 'Vamos começar pelas prioridades.',
        origin: 'assistant',
      },
    ],
  },
];

export const historicoExemplo: LoadedData<Conversation> = {
  status: 'ready',
  items: conversasExemplo,
};
export const historicoVazio: LoadedData<Conversation> = {
  status: 'ready',
  items: [],
};
export const historicoCarregando: LoadedData<Conversation> = {
  status: 'loading',
  items: [],
};
export const historicoErro: LoadedData<Conversation> = {
  status: 'error',
  items: [],
};

export const feedbackVazio: Record<string, MessageFeedbackState> = {};
export const feedbackPositivo: Record<string, MessageFeedbackState> = {
  'msg-omnia-1': { status: 'selected', rating: 'positive' },
};

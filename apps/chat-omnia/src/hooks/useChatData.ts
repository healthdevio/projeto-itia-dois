import { useCallback, useEffect, useRef, useState } from 'react';

import type { ChatDataSource } from '../transport/ChatDataSource';
import type { Conversation, Suggestion } from '../types/chat-contracts';

export type LoadStatus = 'loading' | 'ready' | 'error';

export interface LoadedData<T> {
  status: LoadStatus;
  items: T[];
  error?: string;
}

const INITIAL_SUGGESTIONS: LoadedData<Suggestion> = {
  status: 'loading',
  items: [],
};

const INITIAL_HISTORY: LoadedData<Conversation> = {
  status: 'loading',
  items: [],
};

export function useChatData(source: ChatDataSource) {
  const [suggestions, setSuggestions] =
    useState<LoadedData<Suggestion>>(INITIAL_SUGGESTIONS);
  const [history, setHistory] =
    useState<LoadedData<Conversation>>(INITIAL_HISTORY);
  const [activeConversation, setActiveConversation] =
    useState<Conversation | null>(null);
  const montado = useRef(true);
  const carregandoSugestoes = useRef(false);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  useEffect(() => {
    let ativo = true;
    const controller = new AbortController();

    source
      .getSuggestions(controller.signal)
      .then((items) => {
        if (ativo) setSuggestions({ status: 'ready', items });
      })
      .catch(() => {
        if (ativo) {
          setSuggestions({
            status: 'error',
            items: [],
            error: 'Não foi possível carregar as sugestões.',
          });
        }
      });

    source
      .getCurrentConversation(controller.signal)
      .then((view) => {
        if (!ativo) return;
        setActiveConversation(view.active_conversation);
        setHistory({ status: 'ready', items: view.history });
      })
      .catch(() => {
        if (ativo) {
          setHistory({
            status: 'error',
            items: [],
            error: 'Não foi possível carregar o histórico.',
          });
        }
      });

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [source]);

  /** Recarrega sugestões para permitir recuperação após falha de leitura. */
  const reloadSuggestions = useCallback(async () => {
    if (carregandoSugestoes.current) return;
    carregandoSugestoes.current = true;
    if (montado.current) {
      setSuggestions((previous) => ({ ...previous, status: 'loading' }));
    }
    try {
      const items = await source.getSuggestions();
      if (montado.current) setSuggestions({ status: 'ready', items });
    } catch {
      if (montado.current) {
        setSuggestions({
          status: 'error',
          items: [],
          error: 'Não foi possível carregar as sugestões.',
        });
      }
    } finally {
      carregandoSugestoes.current = false;
    }
  }, [source]);

  /** Recarrega conversas anteriores e expõe erro para permitir nova tentativa. */
  const reloadHistory = useCallback(async () => {
    if (montado.current) {
      setHistory((previous) => ({ ...previous, status: 'loading' }));
    }
    try {
      const items = await source.getHistory();
      if (montado.current) setHistory({ status: 'ready', items });
    } catch {
      if (montado.current) {
        setHistory({
          status: 'error',
          items: [],
          error: 'Não foi possível carregar o histórico.',
        });
      }
    }
  }, [source]);

  const updateSuggestions = useCallback((items: Suggestion[]) => {
    if (montado.current) {
      setSuggestions({ status: 'ready', items });
    }
  }, []);

  return {
    suggestions,
    history,
    activeConversation,
    reloadSuggestions,
    reloadHistory,
    updateSuggestions,
  };
}

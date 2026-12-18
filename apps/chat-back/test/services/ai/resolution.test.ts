import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  assessResolution,
  controlContinuation,
  decideCapability,
  identifyUserNeed,
  interpretKnowledge,
  interpretToolResult,
  type ToolCallRequest,
} from '../../../../packages/omnia-ai/orchestration/resolution.js';

void describe('fluxo de resolução da Omnia IA', () => {
  void it('distingue consultas, criação, edição e operações indisponíveis', () => {
    const tools = [
      ['list_items', 'Lista itens pendentes'],
      ['create_item', 'Crie um item pendente'],
      ['update_item', 'Atualize o título do item'],
    ].map(([name, description]) => ({
      name,
      description,
      input_schema: { type: 'object' },
    }));
    const choose = (message: string) =>
      decideCapability({
        need: identifyUserNeed(message),
        knowledgeAvailable: false,
        tools,
      });
    assert.equal(choose('Quais meus itens pendentes?').toolName, 'list_items');
    assert.equal(choose('Adicione um item').toolName, 'create_item');
    assert.equal(choose('Altere o título do item').toolName, 'update_item');
    assert.equal(choose('Apague um item').capability, 'clarification');
    assert.equal(choose('Como criar um item?').toolName, undefined);
  });
  void it('identifica mensagens dependentes do contexto e pede esclarecimento', () => {
    const need = identifyUserNeed('E isso? ', [
      { role: 'assistant', content: 'Confira o relatório.' },
    ]);
    assert.equal(need.ambiguous, true);
    assert.deepEqual(need.missingInformation, [
      'Esclarecer a que a mensagem se refere',
    ]);
    assert.equal(need.context.length, 1);
    assert.equal(
      decideCapability({ need, knowledgeAvailable: true, tools: [] })
        .capability,
      'clarification',
    );
  });

  void it('escolhe resposta direta se a necessidade não exige outra capacidade', () => {
    const need = identifyUserNeed('Explique o que é uma variável.');
    assert.equal(
      decideCapability({ need, knowledgeAvailable: true, tools: [] })
        .capability,
      'direct',
    );
  });

  void it('seleciona uma ferramenta compatível com a intenção e catálogo', () => {
    const need = identifyUserNeed('Busque clientes pelo nome');
    const decision = decideCapability({
      need,
      knowledgeAvailable: false,
      tools: [
        {
          name: 'search_customers',
          description: 'Busca clientes pelo nome',
          input_schema: { type: 'object' },
        },
      ],
    });
    assert.equal(decision.capability, 'tool');
    assert.equal(decision.toolName, 'search_customers');
  });

  void it('filtra fontes pouco relevantes e duplicadas preservando origem e correlação', () => {
    const sources = [
      {
        rank: 1,
        chunkId: 'a',
        documentId: 'd',
        knowledgeBaseId: 'k',
        knowledgeBaseName: 'Base',
        documentTitle: 'Manual',
        documentSource: 'manual.pdf',
        chunkIndex: 0,
        similarity: 0.9,
        content: 'Regra útil',
        chars: 10,
        truncated: false,
      },
      {
        rank: 2,
        chunkId: 'b',
        documentId: 'd',
        knowledgeBaseId: 'k',
        knowledgeBaseName: 'Base',
        documentTitle: 'Manual',
        documentSource: 'manual.pdf',
        chunkIndex: 1,
        similarity: 0.8,
        content: ' regra   útil ',
        chars: 12,
        truncated: false,
      },
      {
        rank: 3,
        chunkId: 'c',
        documentId: 'e',
        knowledgeBaseId: 'k',
        knowledgeBaseName: 'Base',
        documentTitle: 'Outro',
        documentSource: null,
        chunkIndex: 0,
        similarity: 0.1,
        content: 'Pouco relevante',
        chars: 15,
        truncated: false,
      },
    ];
    const result = interpretKnowledge('message-1', sources);
    assert.equal(result.requestId, 'message-1');
    assert.equal(result.relevantSources.length, 1);
    assert.match(result.context, /manual\.pdf/);
  });

  void it('limita o texto de conhecimento ao orçamento informado', () => {
    const source = {
      rank: 1,
      chunkId: 'a',
      documentId: 'd',
      knowledgeBaseId: 'k',
      knowledgeBaseName: 'Base',
      documentTitle: 'Manual',
      documentSource: null,
      chunkIndex: 0,
      similarity: 0.9,
      content: 'Conteúdo longo recuperado',
      chars: 25,
      truncated: false,
    };
    const result = interpretKnowledge('message-2', [source], 0.35, 48);
    assert.equal(result.context.length, 48);
  });

  void it('detecta resultado de ferramenta inválido, vazio e falho', () => {
    const call: ToolCallRequest = {
      id: 'call-1',
      tool_name: 'search',
      arguments: {},
      context: { conversation_id: 'conversation-1' },
    };
    assert.equal(
      interpretToolResult(call, {
        tool_call_id: 'other',
        success: true,
        output: 'ok',
      }).status,
      'invalid',
    );
    assert.equal(
      interpretToolResult(call, {
        tool_call_id: 'call-1',
        success: true,
        output: '',
      }).status,
      'empty',
    );
    assert.equal(
      interpretToolResult(call, {
        tool_call_id: 'call-1',
        success: false,
        error: { code: 'timeout', message: 'timeout' },
      }).status,
      'error',
    );
  });

  void it('avalia resultados e encerra ou limita a continuidade', () => {
    const need = identifyUserNeed('Explique a regra.');
    const noResult = assessResolution({ need, result: '' });
    assert.equal(noResult.status, 'unresolved');
    assert.equal(controlContinuation(noResult, 1, 2).action, 'continue');
    assert.equal(controlContinuation(noResult, 2, 2).action, 'stop');
    const candidate = assessResolution({ need, result: 'A regra é ...' });
    assert.equal(candidate.status, 'partial');
    const resolved = assessResolution({
      need,
      result: 'A regra é ...',
      sufficient: true,
    });
    assert.equal(resolved.status, 'resolved');
    assert.equal(controlContinuation(resolved, 1).action, 'finalize');
  });
});

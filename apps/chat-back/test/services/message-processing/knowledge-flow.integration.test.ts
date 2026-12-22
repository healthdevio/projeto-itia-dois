import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import type {
  Conversation,
  ConversationState,
} from '../../../src/models/conversation.js';
import type { Message } from '../../../src/models/message.js';
import type { Suggestion } from '../../../src/models/suggestion.js';
import type { HostContextService } from '../../../src/services/host/host-context.service.js';
import { MessageProcessingService } from '../../../src/services/message-processing/message-processing.service.js';
import { createNvidiaProvider } from '../../../src/services/ai/providers/nvidia.js';
import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import { loadCanonicalGuidance } from '../../../../packages/knowledge/canonical/source.js';
import { assertDisposableKnowledgeDatabase } from '../../../../packages/knowledge/test-utils/isolation.js';

const complementText =
  'Conteúdo complementar da Base Global recuperável por RAG: manual de atendimento Omnia.';
const vector = Array.from({ length: 2048 }, (_, index) =>
  index === 0 ? 1 : 0,
);

test(
  'turno REST e SSE entrega a mesma release integral ao payload do provider e mantém RAG complementar',
  {
    skip:
      process.env.KNOWLEDGE_TEST_DATABASE !== '1' ||
      !process.env.KNOWLEDGE_TEST_DATABASE_NONCE,
    timeout: 60000,
  },
  async () => {
    await assertDisposableKnowledgeDatabase();
    const [
      { closeDb, db },
      schema,
      { validateKnowledgeRelease },
      { publishKnowledgeRelease },
      { resolveKnowledgeSnapshot },
    ] = await Promise.all([
      import('../../../../packages/knowledge/src/db/index.js'),
      import('../../../../packages/knowledge/src/db/schema.js'),
      import('../../../../packages/knowledge/ingestion/release-pipeline.js'),
      import('../../../../packages/knowledge/rag/release-publisher.js'),
      import('../../../../packages/knowledge/rag/publication-resolver.js'),
    ]);
    const {
      knowledgeBaseReleases,
      knowledgeBases,
      knowledgeChunks,
      knowledgeDocuments,
    } = schema;
    const previousEnv = { ...process.env };
    const payloads: Array<{
      stream: boolean;
      messages: Array<{ role: string; content: string }>;
    }> = [];
    let server: Server | undefined;
    try {
      server = createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(
          Buffer.concat(chunks).toString('utf8'),
        ) as Record<string, unknown>;
        if (request.url === '/v1/embeddings') {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: [{ embedding: vector }] }));
          return;
        }
        assert.equal(request.url, '/chat/completions');
        const messages = body.messages as Array<{
          role: string;
          content: string;
        }>;
        payloads.push({ stream: body.stream === true, messages });
        if (body.stream === true) {
          response.writeHead(200, { 'content-type': 'text/event-stream' });
          response.end(
            'data: {"choices":[{"delta":{"content":"resposta","finish_reason":null}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          );
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            choices: [{ message: { content: 'resposta REST' } }],
          }),
        );
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const origin = `http://127.0.0.1:${address.port}`;
      Object.assign(process.env, {
        DATABASE_URL: process.env.DATABASE_URL,
        NVIDIA_API_KEY: 'local-test-only',
        NVIDIA_BASE_URL: origin,
        NVIDIA_EMBEDDING_BASE_URL: `${origin}/v1`,
        NVIDIA_MODEL: 'local-test-model',
        NVIDIA_CONTEXT_WINDOW_TOKENS: '200000',
        NVIDIA_MAX_INPUT_TOKENS: '180000',
        NVIDIA_MAX_OUTPUT_TOKENS: '20000',
        NVIDIA_TOKEN_BUDGET_METHOD:
          'utf8-bytes-plus-verified-template-overhead-v1',
        NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '256',
        NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '16',
        NVIDIA_REASONING_MODE: 'disabled',
        NVIDIA_REASONING_BUDGET_TOKENS: '0',
        NVIDIA_EMBEDDING_MODEL: 'local-test-embedding',
        HOST_CONTEXT_ENABLED: '0',
        AI_NO_SUGGESTIONS: '1',
        AI_PROVIDER: 'nvidia',
      });

      const source = await loadCanonicalGuidance();
      const [base] = await db
        .insert(knowledgeBases)
        .values({ name: 'Global integração', scope: 'global', hostId: null })
        .returning();
      assert.ok(base);
      const [release] = await db
        .insert(knowledgeBaseReleases)
        .values({ knowledgeBaseId: base.id, version: 'integration-1' })
        .returning();
      assert.ok(release);
      const metadata = {
        __omnia_knowledge_ingestion: {
          chunker: 'lossless-v1',
          maxChunkChars: Math.max(4000, source.text.length),
          embeddingModel: 'local-test-embedding',
        },
      };
      const [mandatory] = await db
        .insert(knowledgeDocuments)
        .values({
          knowledgeBaseId: base.id,
          releaseId: release.id,
          sourceKey: 'omnia/global/core-guidance',
          role: 'mandatory_global_guidance',
          sourceVersion: 'canonical-integration-1',
          contentHash: source.sha256,
          title: 'Orientação Global obrigatória',
          metadata,
          content: source.text,
        })
        .returning();
      const [complement] = await db
        .insert(knowledgeDocuments)
        .values({
          knowledgeBaseId: base.id,
          releaseId: release.id,
          sourceKey: 'omnia/global/manual-atendimento',
          role: 'complementary',
          sourceVersion: 'manual-1',
          contentHash: createHash('sha256')
            .update(complementText)
            .digest('hex'),
          title: 'Manual complementar',
          metadata,
          content: complementText,
        })
        .returning();
      assert.ok(mandatory && complement);
      await db.insert(knowledgeChunks).values([
        {
          documentId: mandatory.id,
          content: source.text,
          chunkIndex: 0,
          metadata: { category: 'mandatory_global_guidance' },
          embedding: vector,
        },
        {
          documentId: complement.id,
          content: complementText,
          chunkIndex: 0,
          metadata: { category: 'complementary' },
          embedding: vector,
        },
      ]);
      const manifest = await validateKnowledgeRelease(release.id);
      await publishKnowledgeRelease(base.id, release.id);
      const snapshot = await resolveKnowledgeSnapshot();
      assert.equal(snapshot.mandatoryGuidance.contentHash, source.sha256);
      assert.equal(snapshot.mandatoryGuidance.releaseId, release.id);
      assert.equal(manifest.length, 64);
      assert.deepEqual(
        snapshot.publications.map((publication) => publication.releaseId),
        [release.id],
      );

      const repositories = {
        getOrCreateActiveConversation: async (
          userId: string,
        ): Promise<Conversation> => ({
          id: `conversation-${userId}`,
          state: 'idle',
          messages: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
        getHistoryIds: async () => [],
        appendMessage: async (
          message: Message,
          role: 'user' | 'assistant',
        ) => ({ ...message, role }),
        transitionConversationState: async (
          _userId: string,
          _state: ConversationState,
        ) => undefined,
        getActiveSuggestions: async () => [] as Suggestion[],
        replaceActiveSuggestions: async (
          _userId: string,
          suggestions: Suggestion[],
        ) => suggestions,
      };
      // Memory evaluation runs after the response. Keep the synthetic provider
      // and its budget alive until both background requests have finished.
      const provider = createNvidiaProvider(process.env);
      const respond = provider.respond.bind(provider);
      let evaluations = 0;
      let resolveDrained!: () => void;
      const drained = new Promise<void>((resolve) => {
        resolveDrained = resolve;
      });
      const service = new MessageProcessingService(
        { load: async () => undefined } as unknown as HostContextService,
        {
          repositories,
          aiProvider: {
            ...provider,
            async respond(request) {
              const result = await respond(request);
              if (
                request.message.includes('criar | atualizar | ignorar') &&
                ++evaluations === 2
              )
                resolveDrained();
              return result;
            },
          },
        },
      );
      const baseRequest = {
        request_id: 'knowledge-integration',
        message_id: 'knowledge-integration-message',
        message: 'Segundo o manual, quais são as orientações?',
        origin: 'frontend' as const,
        config: DEFAULT_CHAT_CONFIG,
      };
      await service.processRestMessage('integration-user', baseRequest);
      const deltas: string[] = [];
      await service.processMessage(
        'integration-user-sse',
        {
          ...baseRequest,
          request_id: 'knowledge-sse',
          message_id: 'knowledge-sse-message',
        },
        undefined,
        async (delta) => {
          deltas.push(delta);
        },
      );
      assert.deepEqual(deltas, ['resposta']);
      await drained;

      for (const payload of payloads.filter((item) =>
        item.messages.some(
          (message) =>
            message.role === 'user' && message.content.includes('manual'),
        ),
      )) {
        assert.ok(
          payload.messages.some(
            (message) =>
              message.role === 'system' && message.content === source.text,
          ),
          'Markdown canônico integral deve estar no payload final',
        );
        assert.ok(
          payload.messages.some(
            (message) =>
              message.role === 'system' &&
              message.content.includes(complementText),
          ),
          'Documento global complementar continua recuperável',
        );
        const mandatoryOccurrences = payload.messages.filter(
          (message) => message.content === source.text,
        ).length;
        assert.equal(
          mandatoryOccurrences,
          1,
          'Chunk obrigatório não deve ser acrescentado outra vez pelo RAG',
        );
        const userContent = payload.messages.find(
          (message) => message.role === 'user',
        )?.content;
        assert.ok(userContent);
      }
      assert.ok(
        payloads.some(
          (item) =>
            !item.stream &&
            item.messages.some((message) => message.content === source.text),
        ),
      );
      assert.ok(
        payloads.some(
          (item) =>
            item.stream &&
            item.messages.some((message) => message.content === source.text),
        ),
      );
      const stored = await db
        .select({
          releaseId: knowledgeDocuments.releaseId,
          sourceVersion: knowledgeDocuments.sourceVersion,
          contentHash: knowledgeDocuments.contentHash,
        })
        .from(knowledgeDocuments)
        .where(eq(knowledgeDocuments.id, mandatory.id));
      assert.equal(stored[0]?.releaseId, snapshot.mandatoryGuidance.releaseId);
      assert.equal(
        stored[0]?.sourceVersion,
        snapshot.mandatoryGuidance.sourceVersion,
      );
      assert.equal(
        stored[0]?.contentHash,
        snapshot.mandatoryGuidance.contentHash,
      );
    } finally {
      if (server)
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      for (const key of Object.keys(process.env))
        if (!(key in previousEnv)) delete process.env[key];
      Object.assign(process.env, previousEnv);
      const { closeDatabase } = await import('../../../src/db/client.js');
      await closeDatabase();
      await closeDb();
    }
  },
);

import { realpath, stat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { closeDb, db } from '../../../packages/knowledge/src/db/index.js';
import {
  knowledgeBases,
  knowledgeBaseReleases,
} from '../../../packages/knowledge/src/db/schema.js';
import {
  createKnowledgeBase,
  createCandidateRelease,
  processReleaseDocuments,
  validateKnowledgeRelease,
  publishValidatedRelease,
  rollbackKnowledgeRelease,
} from '../../../packages/knowledge/ingestion/release-pipeline.js';
import { verifyKnowledgeReleaseIntegrity } from '../../../packages/knowledge/rag/release-integrity.js';
import { resolveKnowledgeSnapshot } from '../../../packages/knowledge/rag/publication-resolver.js';
import { retrieveRagContext } from '../../../packages/knowledge/rag/rag-flow.js';

const MAX_DOCUMENT_BYTES = 1_000_000;
const HOST_ID = /^host_[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/;
const VERSION = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const KEY = /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,127}$/;
type Args = Record<string, string | boolean>;
class UsageError extends Error {}

function parseArgs(argv: string[]): { command: string; args: Args } {
  const [command, ...rest] = argv;
  if (!command) throw new UsageError('Comando obrigatório.');
  const args: Args = {};
  for (let i = 0; i < rest.length; i++) {
    const item = rest[i]!;
    if (!item.startsWith('--')) throw new UsageError('Argumento inválido.');
    const key = item.slice(2);
    if (!/^[a-z][a-z-]{0,31}$/.test(key) || key in args)
      throw new UsageError('Argumento duplicado ou inválido.');
    if (rest[i + 1] && !rest[i + 1]!.startsWith('--')) args[key] = rest[++i]!;
    else args[key] = true;
  }
  return { command, args };
}
function required(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !value.trim())
    throw new UsageError(`--${key} obrigatório.`);
  return value.trim();
}
function log(event: string, data: Record<string, unknown> = {}) {
  console.log(
    JSON.stringify({
      component: 'knowledge-admin',
      event,
      at: new Date().toISOString(),
      ...data,
    }),
  );
}
async function baseForHost(hostId: string) {
  if (!HOST_ID.test(hostId)) throw new Error('Host ID inválido.');
  const [base] = await db
    .select()
    .from(knowledgeBases)
    .where(
      and(eq(knowledgeBases.scope, 'host'), eq(knowledgeBases.hostId, hostId)),
    )
    .limit(1);
  if (!base)
    throw new Error('Base privada não encontrada para o Host informado.');
  return base;
}
async function assertReleaseOwnedBy(releaseId: string, baseId: string) {
  const [release] = await db
    .select({
      id: knowledgeBaseReleases.id,
      status: knowledgeBaseReleases.status,
    })
    .from(knowledgeBaseReleases)
    .where(
      and(
        eq(knowledgeBaseReleases.id, releaseId),
        eq(knowledgeBaseReleases.knowledgeBaseId, baseId),
      ),
    )
    .limit(1);
  if (!release)
    throw new Error(
      'Release inexistente ou fora do escopo da base autorizada.',
    );
  return release;
}
function assertAllowedArgs(command: string, args: Args) {
  const allowed: Record<string, string[]> = {
    'global-check': [],
    list: [],
    'host-status': ['host'],
    'create-host': ['host', 'name'],
    prepare: [
      'host',
      'version',
      'file',
      'source-key',
      'source-version',
      'title',
      'dry-run',
    ],
    validate: ['host', 'release'],
    query: ['host', 'query'],
    publish: ['host', 'release', 'confirm'],
    integrity: ['host', 'release'],
    rollback: ['host', 'release', 'confirm'],
  };
  const accepted = allowed[command];
  if (!accepted) throw new UsageError('Comando desconhecido. Use help.');
  if (Object.keys(args).some((key) => !accepted.includes(key)))
    throw new UsageError('Argumento não aceito para o comando.');
}
async function run() {
  const { command, args } = parseArgs(process.argv.slice(2));
  if (args.help === true || command === 'help') {
    log('help', {
      commands: [
        'global-check',
        'list',
        'host-status',
        'create-host',
        'prepare',
        'query',
        'validate',
        'publish',
        'integrity',
        'rollback',
      ],
    });
    return;
  }
  assertAllowedArgs(command, args);
  switch (command) {
    case 'global-check': {
      const snapshot = await resolveKnowledgeSnapshot();
      log('global-valid', {
        releaseId: snapshot.mandatoryGuidance.releaseId,
        contentHash: snapshot.mandatoryGuidance.contentHash,
      });
      break;
    }
    case 'list': {
      const rows = await db
        .select({
          id: knowledgeBases.id,
          name: knowledgeBases.name,
          scope: knowledgeBases.scope,
          hostId: knowledgeBases.hostId,
        })
        .from(knowledgeBases)
        .orderBy(knowledgeBases.scope, knowledgeBases.hostId);
      log('bases', { bases: rows });
      break;
    }
    case 'host-status': {
      const hostId = required(args, 'host');
      const base = await baseForHost(hostId);
      const releases = await db
        .select({
          id: knowledgeBaseReleases.id,
          version: knowledgeBaseReleases.version,
          status: knowledgeBaseReleases.status,
          manifestHash: knowledgeBaseReleases.manifestHash,
        })
        .from(knowledgeBaseReleases)
        .where(eq(knowledgeBaseReleases.knowledgeBaseId, base.id));
      log('host-status', { hostId, baseId: base.id, releases });
      break;
    }
    case 'create-host': {
      const hostId = required(args, 'host');
      if (!HOST_ID.test(hostId)) throw new Error('Host ID inválido.');
      const name = required(args, 'name');
      if (name.length > 120) throw new Error('Nome excede 120 caracteres.');
      const [existing] = await db
        .select()
        .from(knowledgeBases)
        .where(
          and(
            eq(knowledgeBases.scope, 'host'),
            eq(knowledgeBases.hostId, hostId),
          ),
        )
        .limit(1);
      if (existing && existing.name !== name)
        throw new Error('Host já possui uma base com outro nome.');
      const base =
        existing ??
        (await createKnowledgeBase({ name, scope: 'host', hostId }));
      log(existing ? 'host-base-exists' : 'host-base-created', {
        hostId,
        baseId: base.id,
      });
      break;
    }
    case 'prepare': {
      const hostId = required(args, 'host');
      const version = required(args, 'version');
      const file = required(args, 'file');
      const sourceKey = required(args, 'source-key');
      const sourceVersion = required(args, 'source-version');
      const title = required(args, 'title');
      if (
        !HOST_ID.test(hostId) ||
        !VERSION.test(version) ||
        !KEY.test(sourceKey) ||
        !VERSION.test(sourceVersion) ||
        title.length > 200
      )
        throw new Error('Host, versão, source key ou título inválido.');
      const path = await realpath(resolve(file));
      const info = await stat(path);
      if (!info.isFile() || info.size < 1 || info.size > MAX_DOCUMENT_BYTES)
        throw new Error(
          'O documento precisa ser arquivo regular de 1 byte a 1 MB.',
        );
      if (args['dry-run'] === true) {
        log('prepare-dry-run', {
          hostId,
          version,
          sourceKey,
          bytes: info.size,
        });
        break;
      }
      const base = await baseForHost(hostId);
      const [existing] = await db
        .select()
        .from(knowledgeBaseReleases)
        .where(
          and(
            eq(knowledgeBaseReleases.knowledgeBaseId, base.id),
            eq(knowledgeBaseReleases.version, version),
          ),
        )
        .limit(1);
      const release =
        existing ?? (await createCandidateRelease(base.id, version));
      if (release.status !== 'building')
        throw new Error('A versão existente não está em estado building.');
      const bytes = await readFile(path);
      if (bytes.length !== info.size || bytes.length > MAX_DOCUMENT_BYTES)
        throw new Error(
          'O documento mudou durante a leitura ou excedeu o limite.',
        );
      const result = await processReleaseDocuments(base.id, release.id, [
        {
          sourceKey,
          role: 'complementary',
          sourceVersion,
          title,
          sourceBytes: bytes,
        },
      ]);
      log('document-prepared', {
        hostId,
        releaseId: release.id,
        sourceKey,
        chunks: result[0]?.chunks,
        unchanged: result[0]?.unchanged,
      });
      break;
    }
    case 'validate': {
      const hostId = required(args, 'host');
      const releaseId = required(args, 'release');
      const base = await baseForHost(hostId);
      const release = await assertReleaseOwnedBy(releaseId, base.id);
      const hash =
        release.status === 'building'
          ? await validateKnowledgeRelease(releaseId)
          : release.status === 'validated'
            ? (await verifyKnowledgeReleaseIntegrity(releaseId, base.id))
                .manifestHash
            : (() => {
                throw new Error(
                  'Somente releases building ou validated podem ser validadas.',
                );
              })();
      const verified = await verifyKnowledgeReleaseIntegrity(
        releaseId,
        base.id,
      );
      log('release-validated', {
        hostId,
        releaseId,
        manifestHash: hash,
        verified: verified.manifestHash === hash,
      });
      break;
    }
    case 'query': {
      const hostId = required(args, 'host');
      const query = required(args, 'query');
      if (!HOST_ID.test(hostId) || query.length > 4000)
        throw new Error('Host inválido ou consulta excede 4000 caracteres.');
      const snapshot = await resolveKnowledgeSnapshot({
        authorizedHostId: hostId,
        privatePolicy: 'required',
      });
      const result = await retrieveRagContext(query, {
        publications: snapshot.publications,
      });
      log('query-complete', {
        hostId,
        sourceCount: result.sources.length,
        sources: result.sources.map(({ documentTitle, rank, similarity }) => ({
          documentTitle,
          rank,
          similarity,
        })),
        includedChunks: result.stats.included,
      });
      break;
    }
    case 'publish': {
      const hostId = required(args, 'host');
      const releaseId = required(args, 'release');
      if (args.confirm !== true) throw new Error('Publicação exige --confirm.');
      const base = await baseForHost(hostId);
      const release = await assertReleaseOwnedBy(releaseId, base.id);
      await verifyKnowledgeReleaseIntegrity(releaseId, base.id);
      if (release.status === 'published') {
        log('release-already-active', { hostId, releaseId });
        break;
      }
      await publishValidatedRelease(base.id, releaseId);
      log('release-published', { hostId, releaseId });
      break;
    }
    case 'integrity': {
      const hostId = required(args, 'host');
      const releaseId = required(args, 'release');
      const base = await baseForHost(hostId);
      await assertReleaseOwnedBy(releaseId, base.id);
      log('release-integrity-valid', {
        hostId,
        ...(await verifyKnowledgeReleaseIntegrity(releaseId, base.id)),
      });
      break;
    }
    case 'rollback': {
      const hostId = required(args, 'host');
      const releaseId = required(args, 'release');
      if (args.confirm !== true) throw new Error('Rollback exige --confirm.');
      const base = await baseForHost(hostId);
      const release = await assertReleaseOwnedBy(releaseId, base.id);
      await verifyKnowledgeReleaseIntegrity(releaseId, base.id);
      if (release.status === 'published') {
        log('release-already-active', { hostId, releaseId });
        break;
      }
      await rollbackKnowledgeRelease(base.id, releaseId);
      log('release-rolled-back', { hostId, releaseId });
      break;
    }
    default:
      throw new UsageError('Comando desconhecido. Use help.');
  }
}

try {
  await run();
} catch (error) {
  const usage = error instanceof UsageError;
  const message = usage
    ? error.message
    : 'Operação não concluída. Verifique argumentos, conexão e integridade.';
  console.error(
    JSON.stringify({
      component: 'knowledge-admin',
      event: 'failed',
      message: message.slice(0, 240),
    }),
  );
  process.exitCode = usage ? 2 : 1;
} finally {
  await closeDb();
}

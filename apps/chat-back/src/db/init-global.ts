import { initializeGlobalGuidance } from '../../../packages/knowledge/canonical/initialize.js';
import { closeDb } from '../../../packages/knowledge/src/db/index.js';

try {
  console.log(await initializeGlobalGuidance());
} catch (error) {
  // Never print SQL parameters, credentials or source bytes.
  const message = error instanceof Error ? error.message : '';
  console.error(
    '[Knowledge]',
    /^(Configure NVIDIA_API_KEY|A Base Global tem outras|Falha na API de embeddings da NVIDIA|Envio de embedding bloqueado|Hash divergente|Já existe uma publicação)/.test(
      message,
    )
      ? message
      : 'Falha ao inicializar a Base Global. Verifique a conexão, as migrations e a fonte aprovada.',
  );
  process.exitCode = 1;
} finally {
  await closeDb();
}

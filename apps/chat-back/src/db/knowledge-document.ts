import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Read one verified regular file through the same handle used for validation. */
export async function readBoundedRegularFile(
  inputPath: string,
  maxBytes: number,
): Promise<Buffer> {
  const path = await realpath(resolve(inputPath));
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
  );

  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size < 1 || before.size > maxBytes) {
      throw new Error(
        'O documento precisa ser arquivo regular dentro do limite.',
      );
    }

    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (
      bytes.length !== before.size ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs
    ) {
      throw new Error(
        'O documento mudou durante a leitura ou excedeu o limite.',
      );
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

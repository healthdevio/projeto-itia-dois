import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sdkRoot = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env.npm_execpath;

test('packed SDK installs for an external consumer with runtime and TypeScript entry points', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'chat-omnia-sdk-consumer-'));
  try {
    const packedOutput = JSON.parse(
      execFileSync(
        process.execPath,
        [
          npmCli,
          'pack',
          '--cache',
          join(temp, 'npm-cache'),
          '--json',
          '--pack-destination',
          temp,
        ],
        { cwd: sdkRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ),
    );
    // `npm pack --json` devolve array em versões antigas e objeto indexado pelo
    // nome do pacote em versões recentes.
    const packed = Array.isArray(packedOutput)
      ? packedOutput[0]
      : Object.values(packedOutput)[0];
    assert.ok(packed?.filename, 'npm pack deve informar o tarball gerado');
    const tarball = join(temp, packed.filename);
    execFileSync(
      process.execPath,
      [
        npmCli,
        'install',
        '--offline',
        '--cache',
        join(temp, 'npm-cache'),
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        tarball,
      ],
      { cwd: temp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const runtime = await awaitImportCheck(temp);
    assert.equal(runtime.clientName, 'ChatOmniaClient');
    assert.equal(runtime.hostAdapterName, 'defineHostAdapter');
    assert.equal(runtime.rootClientName, 'ChatOmniaClient');
    assert.equal(runtime.rootHostAdapterName, 'defineHostAdapter');

    const packageJson = JSON.parse(
      readFileSync(
        join(temp, 'node_modules/@projeto-chat-omnia/sdk/package.json'),
        'utf8',
      ),
    );
    for (const subpath of ['.', './client', './host']) {
      const target = packageJson.exports[subpath];
      assert.ok(target?.types, `${subpath} types export`);
      assert.ok(target?.import, `${subpath} JavaScript export`);
      assert.ok(
        readFileSync(
          join(temp, 'node_modules/@projeto-chat-omnia/sdk', target.types),
          'utf8',
        ).length > 0,
        `${subpath} declaration file exists`,
      );
    }

    writeFileSync(
      join(temp, 'consumer.mts'),
      `import { ChatOmniaClient, type ChatRequest } from '@projeto-chat-omnia/sdk/client';
import { defineHostAdapter } from '@projeto-chat-omnia/sdk/host';
import { ChatOmniaClient as RootClient } from '@projeto-chat-omnia/sdk';
const request: ChatRequest = { request_id: 'r', message_id: 'm', message: 'oi', origin: 'host' };
const client = new ChatOmniaClient({ baseUrl: 'https://api.example.test' });
const rootClient = new RootClient({ baseUrl: 'https://api.example.test' });
const adapter = defineHostAdapter({ loadConversationContext: async () => ({ chat_context: {}, tools: [] }), executeTool: async () => null });
void [request, client, rootClient, adapter];
`,
    );
    const tsc = join(
      dirname(dirname(require.resolve('typescript'))),
      'bin/tsc',
    );
    execFileSync(
      process.execPath,
      [
        tsc,
        '--noEmit',
        '--strict',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        '--skipLibCheck',
        'consumer.mts',
      ],
      { cwd: temp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

async function awaitImportCheck(workingDirectory) {
  writeFileSync(
    join(workingDirectory, 'runtime-consumer.mjs'),
    `import { ChatOmniaClient } from '@projeto-chat-omnia/sdk/client';
import { defineHostAdapter } from '@projeto-chat-omnia/sdk/host';
import { ChatOmniaClient as RootClient, defineHostAdapter as rootAdapter } from '@projeto-chat-omnia/sdk';
console.log(JSON.stringify({ clientName: ChatOmniaClient.name, hostAdapterName: defineHostAdapter.name, rootClientName: RootClient.name, rootHostAdapterName: rootAdapter.name }));
`,
  );
  return JSON.parse(
    execFileSync(process.execPath, ['runtime-consumer.mjs'], {
      cwd: workingDirectory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

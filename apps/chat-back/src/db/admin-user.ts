import { closeDatabase } from './client.js';
import {
  disableAccount,
  provisionAccount,
} from '../services/knowledge/admin-session.js';

const [command, login, tenant, role] = process.argv.slice(2);
async function readSecret() {
  if (!process.stdin.isTTY) throw Error('TTY');
  process.stdin.setEncoding('utf8');
  process.stderr.write('Senha (15 a 256 caracteres, sem eco): ');
  process.stdin.setRawMode(true);
  try {
    let password = '';
    for await (const chunk of process.stdin.iterator({
      destroyOnReturn: false,
    })) {
      for (const ch of String(chunk)) {
        if (ch === '\u0003' || ch === '\u0004') throw Error('Cancelado');
        if (ch === '\r' || ch === '\n') return password;
        if (ch === '\u007f' || ch === '\b') password = password.slice(0, -1);
        else if (ch >= ' ') password += ch;
      }
    }
    throw Error('Entrada encerrada');
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stderr.write('\n');
  }
}
try {
  if (!process.env.ADMIN_PANEL_ORIGIN)
    throw Error('Configure ADMIN_PANEL_ORIGIN');
  if (command === 'disable' && login) await disableAccount(login);
  else if (
    (command === 'create' || command === 'reset') &&
    login &&
    tenant &&
    role
  ) {
    const password = await readSecret();
    if (password !== (await readSecret())) throw Error('Confirmação');
    await provisionAccount(
      { login, tenant, role, password },
      command === 'reset',
    );
  } else throw Error('Uso');
  console.log('Conta atualizada.');
} catch {
  console.error(
    'Operação não concluída. Confira a configuração, o login, o tenant e a senha. Uso: create|reset LOGIN TENANT admin|editor|viewer ou disable LOGIN.',
  );
  process.exitCode = 1;
} finally {
  await closeDatabase();
}

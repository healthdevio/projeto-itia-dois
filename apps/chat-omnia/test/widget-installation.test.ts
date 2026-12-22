import test from 'node:test';
import assert from 'node:assert/strict';
import { snippet } from '../src/embed/installation.ts';

test('gera apenas atributos públicos, escapa HTML e exige agente e origem válidos', () => {
  const site = 'https://site.test',
    chat = 'https://chat.test';
  const item = {
    id: 'ea4cfcf3-1242-4517-9167-638965cbd521',
    name: 'Ajuda',
    system: 'portal',
    hostName: 'Loja',
    origins: [site],
    active: true,
    published: true,
    requiresPublication: true,
    apiKey: 'private',
  };
  const options = {
    theme: 'light',
    position: 'bottom-left',
    label: 'Abrir',
    title: '"><script>',
  };
  const code = snippet(item, site, chat, options);
  assert.ok(code.includes('data-agent-id="' + item.id + '"'));
  assert.ok(code.includes('&quot;&gt;&lt;script&gt;'));
  assert.doesNotMatch(code, /private|apiKey|tenant|token/);
  for (const bad of [
    { id: 'a' },
    { published: false },
    { active: false },
    { origins: [] },
  ])
    assert.equal(snippet({ ...item, ...bad }, site, chat, options), '');
  for (const bad of [
    { title: '' },
    { theme: 'sepia' },
    { label: 'x'.repeat(81) },
    { position: 'top' },
  ])
    assert.equal(snippet(item, site, chat, { ...options, ...bad }), '');
  assert.equal(snippet(item, site, 'http://chat.test', options), '');
});

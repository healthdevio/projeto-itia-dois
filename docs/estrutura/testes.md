# Testes automatizados

Suíte do Backend: `apps/chat-back/test/`, **122 testes**, rodar com `node --test`
via `tsx`. Sem framework novo — `node:test` e `node:assert` já vêm no Node.
Há ainda **1 teste e2e** (`test/app.e2e-spec.ts`) rodado pelo Vitest com
`supertest`, em processo separado.

```bash
cd apps/chat-back
npm test        # 122 testes unitários/de integração sem banco
npm run test:e2e  # 1 teste e2e (Sobe o Nest com um app de teste)
```

## Configuração

Scripts no `package.json`:

```json
"typecheck": "tsc --noEmit -p tsconfig.build.json",
"test": "tsx --test \"test/**/*.test.ts\"",
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

O `tsconfig.build.json` estende o `tsconfig.json` e restringe `include` a
`src/main.ts` e `src/db/migrate.ts`; é o typecheck de produção do `npm run
typecheck`. O `tsconfig.json` não tem `include`, então sozinho ele cobre todos os
`.ts` do diretório — inclusive os testes. Para checar src e test juntos:

```bash
npx tsc --noEmit -p tsconfig.test.json
```

O `tsconfig.test.json` existe para isso, mas **nenhum script o usa hoje**. E
`tsx` **não verifica tipos**: um teste com erro de tipo passa no `npm test` e só
quebra no `tsc`. Por isso o typecheck de produção não substitui uma checagem
periódica dos testes.

## O que está coberto

### `readSuggestions` tolera, `validateSuggestions` recusa

É a distinção que os testes fixam, e ela é intencional no desenho:

|                       | Entrada malformada   | Quem chama                 |
| --------------------- | -------------------- | -------------------------- |
| `readSuggestions`     | descarta em silêncio | a **AI**, na resposta      |
| `validateSuggestions` | `400` com o índice   | a **interface**, no `POST` |

Uma sugestão ruim da AI não pode derrubar a resposta que veio junto. Uma
sugestão ruim da interface precisa de erro, porque quem chamou está esperando uma
gravação.

## O que NÃO está coberto

**Nada que toque o Postgres.** Os testes de rota exercitam só o que a rota decide
antes de gravar: identidade e validação de corpo. Os 122 testes rodam sem banco.

O caminho com banco continua no harness local:

```bash
npm run smoke
```

Ele sobe o Backend contra um Postgres de verdade e exercita o fluxo ponta a ponta.
É git-ignored (regras locais de ignore do backend), porque guarda a `NVIDIA_API_KEY` de
quem roda.

Se a CI precisar cobrir o caminho com banco, o caminho é um serviço Postgres
(`pgvector/pgvector:pg16`) no runner e rodar o smoke contra ele.

## Bug encontrado pelos testes

`buildContext` devolvia a **mesma array** de `history_ids` que recebia. O teste
`copia a lista de ids do histórico` pegou:

```js
assert.notEqual(context.history_ids, ids);
```

Corrigido em `src/services/ai/context.ts`:

```diff
-    history_ids: historyIds,
+    history_ids: [...historyIds],
```

Sem isso, uma alteração posterior na lista do chamador apareceria no contexto já
entregue ao provider e registrado no log.

## Escrever um teste novo

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { validateChatConfig } from '../../src/models/chat-config.js';

void describe('validateChatConfig', () => {
  void it('completa com o default quando o config não vem', () => {
    const result = validateChatConfig(undefined);

    assert.equal(result.ok, true);
  });
});
```

Quatro pontos:

**`void` em `describe`/`it`.** As duas funções do `node:test` devolvem
`Promise<void>`. Sem `await` nem `void`, a regra `no-floating-promises` do oxlint
(feita para pegar promessa que pode rejeitar sem tratamento) aponta erro. O
`void` marca a intenção: quem espera a suíte é o runner, não a próxima linha.

**Import com `.js`.** Mesmo importando `.ts`, a extensão é `.js` — é assim que o
`tsconfig` (`moduleResolution: nodenext`) resolve.

**Nome do teste em português, descrevendo o comportamento.** Não
`test validateChatConfig 1`.

**Teste de rota sem banco.** Se a resposta não puder ser decidida antes do banco,
use `assert.notEqual(response.status, 401)` para provar que a falha foi adiante —
foi assim que os testes de identidade verificam que ela vem antes do acesso ao
banco.

> **Estado temporário de autenticação:** as rotas da API estão públicas e usam a identidade compartilhada `anonymous`. Restrinja o acesso à API até a nova autenticação ser implementada.

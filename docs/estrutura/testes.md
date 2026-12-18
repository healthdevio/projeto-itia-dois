# Testes automatizados

Suíte do Backend: `apps/chat-back/test/`, rodar com `node --test`
via `tsx`. Sem framework novo — `node:test` e `node:assert` já vêm no Node.
Há ainda **1 teste e2e** (`test/app.e2e-spec.ts`) rodado pelo Vitest com
`supertest`, em processo separado.

```bash
# Na raiz do repositório
npm test          # suíte unitária/de integração do backend
npm run test:e2e  # teste e2e do backend

# Ou diretamente no backend
cd apps/chat-back
npm test          # testes unitários e de integração
npm run test:e2e  # 1 teste e2e (sobe o Nest com um app de teste)
```

## Configuração

Scripts no `package.json`:

```json
{
"typecheck": "tsc --noEmit -p tsconfig.build.json",
"test": "tsx --test \"test/**/*.test.ts\"",
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
}
```

O script de typecheck do Core usa `tsconfig.build.json` e inclui src/**/*.ts, excluindo testes. Para validar também os testes em apps/chat-back execute o comando abaixo. Ambas as configurações usam a raiz do monorepo para permitir imports entre pacotes.

```bash
npx tsc --noEmit -p tsconfig.test.json
```

O `tsconfig.test.json` existe para isso, mas **nenhum script o usa hoje**. E
`tsx` **não verifica tipos**: um teste com erro de tipo passa no `npm test` e só
quebra no `tsc`. Por isso o typecheck de produção não substitui uma checagem
periódica dos testes.

## O que está coberto

| Arquivo                                   | Cobre                                                           |
| ----------------------------------------- | --------------------------------------------------------------- |
| `models/chat-config.ts`                   | defaults, campo a campo, valor inválido, chave desconhecida     |
| `models/suggestion.ts`                    | `readSuggestions` (tolerante) e `validateSuggestions` (estrita) |
| `models/conversation.ts`                  | máquina de estados e normalização de valores antigos            |
| `models/host-integration.ts`              | contrato do Host e adaptador em memória (sem rede)              |
| `middleware/identity.ts`                  | UUID individual e assinatura da sessão                          |
| `services/ai/context.ts`                  | janela de contexto, cópia das listas                            |
| `services/ai/prompt.ts`                   | config → system prompt, montagem das mensagens, JSON            |
| `services/ai/providers/echo.ts`           | provider sem chave, `AI_NO_SUGGESTIONS`                         |
| `services/tools/tool-arguments-validator` | validação dos argumentos contra o JSON Schema                   |
| `services/tools/tool-authorization`       | grants e recusa de ferramenta não autorizada                    |
| `services/tools/tool-executor`            | execução autorizada e propagação de falha do Host               |
| `routes/messages.ts`                      | 401 e 400, **sem tocar o banco**                                |
| `routes/suggestions.ts`                   | 401 em 6 rotas, 400 no corpo                                    |

### `readSuggestions` tolera, `validateSuggestions` recusa

É a distinção que os testes fixam, e ela é intencional no desenho:

|                       | Entrada malformada   | Quem chama                 |
| --------------------- | -------------------- | -------------------------- |
| `readSuggestions`     | descarta em silêncio | a **AI**, na resposta      |
| `validateSuggestions` | `400` com o índice   | a **interface**, no `POST` |

Uma sugestão ruim da AI não pode derrubar a resposta que veio junto. Uma
sugestão ruim da interface precisa de erro, porque quem chamou está esperando uma
gravação.

## Cobertura com dependências reais

O teste Nest E2E cobre liveness. Os cenários de concorrência e fluxo Knowledge usam opt-in com PostgreSQL isolado e ficam ignorados na execução comum. Veja os [comandos, resultados e limites](../validacao-host.md) para distingui-los da validação do provider real.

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

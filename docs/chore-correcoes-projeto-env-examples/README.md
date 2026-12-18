# Correções do projeto e remoção de arquivos de exemplo

> Histórico. Para decisões operacionais use a [referência atual](../Documentacao-Tecnica-Chat-Omnia.md). Portas, versões e resultados deste registro pertencem à época da mudança.

Registro das correções preparadas na branch
`chore/correcoes-projeto-env-examples`, criada a partir de
`itia/develop` (`7c7e187a2bac6e510606839904e27925287f14a5`).

## Alterações incluídas

- Os scripts `npm test` e `npm run test:e2e` na raiz encaminham agora para os
  testes do backend.
- Os testes e a documentação do backend refletem a suíte atual de 279 testes,
  descrevem o único teste e2e e deixam claro que não existe um smoke test com
  PostgreSQL no `package.json`.
- Os READMEs do backend e da interface foram atualizados e formatados para
  corresponder aos scripts e à documentação existentes.
- Foi removido um import e uma constante sem uso. A regra de lint para a regex
  que remove caracteres de controle de `request_id` foi suprimida localmente,
  com justificativa no próprio código.
- Foram adicionados lockfiles a `apps/packages/sdk` e
  `apps/packages/omnia-ai` para permitir instalação reproduzível dessas
  dependências.
- Foi removido `apps/chat-back/.env.example`, que continha um template de
  configuração divergente; a configuração do `DATABASE_URL` agora é descrita em
  [ambientes](../estrutura/ambientes.md).
- Foi removido `apps/docker/.gitkeep`, marcador redundante em uma pasta que já
  contém arquivos versionados.
- Foi removido o arquivo raiz `tatsu`, que era uma listagem obsoleta de nomes
  de branches e não era usado por código ou scripts.
- Os comentários dos testes de rota não mencionam mais um comando de smoke
  test inexistente.

## Arquivos de ambiente

`apps/packages/knowledge/.env.example` já está ausente no `itia/develop` usado
como base. Por isso, essa remoção é herdada pela branch, mas não aparece como
uma exclusão nova no diff desta tarefa. Nenhum arquivo `.env` real nem valores
de credenciais foram incluídos nesta documentação.

## Validação registrada

As alterações foram validadas com:

- Backend: 279 testes unitários/de integração e 1 teste e2e, typecheck, lint e
  build.
- Frontend: typecheck, lint, build, build do Storybook e verificação de
  formatação.
- Pacotes `sdk` e `omnia-ai`: typecheck após a criação dos lockfiles.
- Pacote `knowledge`: typecheck.
- Formatação Prettier na raiz e no frontend.

O build do Storybook ainda pode emitir o aviso não bloqueante de chunks acima
de 500 kB. Os comandos não demonstram cobertura de integração com PostgreSQL:
essa limitação está detalhada em [testes](../estrutura/testes.md).

## Estado da branch

As mudanças estão pendentes no worktree: não foi criado commit nem realizado
push. A auditoria anterior dos lockfiles não encontrou vulnerabilidades
conhecidas; atualizações de dependências fora do escopo não foram aplicadas.

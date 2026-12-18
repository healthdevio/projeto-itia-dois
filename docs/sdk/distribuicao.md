# Distribuição do widget e piloto futuro

**Proposta para avaliação.** O artefato testado foi o SDK 0.0.1. O [ensaio do AgendaLec](../validacao-host.md) usa a tag existente. O pacote visual e a publicação em registry permanecem futuros.

O tipo `HostPrincipal` do SDK e do Core admite `host_id` e `session_id` opcionais para a conta autenticada. Mantenha o contrato de servidor fora das props do React. O componente precisa apenas da URL do proxy e de um transporte com cookies, cancelamento e correlação SSE. Nunca distribua as chaves do gateway ou do adaptador no bundle.

```mermaid
flowchart LR
    A[AgendaLec ou outro consumidor] --> W[Pacote React proposto]
    W --> S[SDK Client]
    S --> C[Core independente]
    C --> H[Adaptador HTTP do hospedeiro]
    H --> B[Dados e autorização do hospedeiro]
    T[Contratos SDK Host] -.-> H
```

## Limites atuais

| Elemento | Reutilizar                                                                                                                            | Trabalho antes do piloto                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| SDK ESM  | `@projeto-chat-omnia/sdk` raiz, /client, /host e declarações .d.ts. Node >=18 declarado, exercício em 26                              | Testar matriz de runtimes, cookies por usuário em SSR e tamanho após tree shaking                          |
| Client   | getCurrentConversation, getActiveConversation, startNewConversation, sendMessage, streamMessage com AbortSignal e tentativa de DELETE | Comparar tratamento de falhas e sugestões do datasource Web antes de substituir transporte                 |
| Host     | Tipos, HostIntegrationError, defineHostAdapter                                                                                        | Implementar no servidor consumidor, autenticar o serviço, resolver conta e revalidar grants por recurso    |
| Web      | App, MiniChat, ExpandedChat, histórico, streaming, feedback local e renderização Markdown                                             | Separar estado e componentes do bootstrap Vite, caminhos de assets, import.meta.env, aliases e CSS global  |
| Core     | NestJS, persistência, Knowledge, decisão e execução mediada                                                                           | Contrato confiável para conta, tenant e expiração de sessão. Regras de negócio ficam no sistema hospedeiro |

## Etapas e aceite proposto

1. Definir pacote visual separado e API pública pequena. Componente React recebe URL do Core ou cliente injetado, idioma e tema. O aplicativo continua como consumidor de referência. Manter a camada de transporte intercambiável até obter paridade das operações. Alternativa para hosts sem React é o [embed existente](../interface/embed.md), com custos de foco, isolamento de origem e restrições de cookies.
2. Emitir ESM, types e exports explícitos para componente e CSS. Declarar react e react-dom em peerDependencies com intervalo testado, SDK em dependencies com faixa compatível. Evitar efeitos de montagem ao importar. Preservar CSS em sideEffects, escopar seletores, variáveis de tema e resets. Medir bundle mínimo, ícones e fontes em aplicação sem Tailwind.
3. Montar e desmontar em StrictMode, com duas instâncias e navegação entre telas. Cancelar controllers, encerrar SSE e liberar timers e listeners. Validar foco, teclado, zoom, mobile e isolamento de estilos. Impedir que eventos tardios atualizem outra instância.
4. Usar SemVer por pacote e matriz Core × SDK × contrato Host. Documentar alterações incompatíveis mesmo em 0.x. Gerar tarball com npm pack e instalar por caminho em consumidor limpo, sem aliases nem node_modules do monorepo. Exigir compilação TypeScript, build de produção, import seletivo, CSS e conversa REST/SSE funcional com cancelamento e reconexão.
5. Somente após inventariar o ambiente do AgendaLec, acordar identidade autenticada servidor a servidor, mapeamento de tenant, expiração, revogação, origens e minimização de dados. Ensaiar com operação de leitura aprovada, perfis de menor privilégio, negação entre tenants, auditoria e falha controlada. Nenhuma rota ou permissão do piloto foi assumida.
6. Antes de escrita, exigir deduplicação persistente, confirmação da intenção, resultado consultável e reconciliação após timeout. Antes da produção, definir responsáveis, métricas de erro e latência, versão anterior testada e desligamento por configuração.

## Verificação do SDK atual

Da raiz, após instalação, execute `npm --prefix apps/packages/sdk run typecheck` e `npm --prefix apps/packages/sdk test`. Este último faz build, testes e conformidade. Para empacotar, entre em `apps/packages/sdk` e execute `npm pack`. Em projeto externo use `npm install --offline --ignore-scripts /caminho/projeto-chat-omnia-sdk-0.0.1.tgz`. No PowerShell informe o caminho absoluto local entre aspas. Valide os três imports em módulo .mts. Nenhum passo exige publicar o pacote.

```ts
import { ChatOmniaClient } from '@projeto-chat-omnia/sdk/client';
import * as host from '@projeto-chat-omnia/sdk/host';
import * as sdk from '@projeto-chat-omnia/sdk';
console.log(typeof ChatOmniaClient, Object.keys(host), Object.keys(sdk).length);
```

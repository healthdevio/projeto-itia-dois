# Integrar um produto como Host

Este guia descreve a fronteira reutilizável entre qualquer aplicação hospedeira,
o SDK e o Core. O Host mantém autenticação, dados e regras de negócio próprios;
o Omnia recebe apenas a identidade verificada, o contexto mínimo e as
ferramentas autorizadas para a sessão atual.

## Responsabilidades por camada

| Camada                   | Responsabilidade                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| UI hospedeira            | Carregar o asset do widget, inicializar a instância, atualizar contexto ao navegar e destruir no logout                                         |
| Backend hospedeiro       | Validar a sessão do produto, limitar páginas/escopo, emitir credencial de curta duração, expor callbacks autenticados e revalidar cada operação |
| Core Omnia               | Validar credencial/identidade, obter contexto e catálogo, filtrar grants, validar argumentos e correlacionar execução/resultados                |
| Banco e serviços do Host | Aplicar isolamento por proprietário/tenant, integridade, transação, concorrência e idempotência                                                 |

O navegador não constrói `HostPrincipal`, não escolhe grants e não recebe
segredos de assinatura ou chaves de serviço. Identificadores de tela são apenas
contexto auxiliar; o backend do Host decide quais telas e ações a sessão pode
usar.

## Escolher o modo do Core

Use `HOST_ADAPTER=http` quando uma instância privada do Core se conecta a um
Host por endpoints fixos e chave de serviço. Use `HOST_ADAPTER=registry` para
credenciais v2 e múltiplas integrações/tenants registradas. `none` mantém o
chat standalone sem contexto privado de Host. O modo é configuração do
servidor, não uma opção enviada pelo widget. Consulte os requisitos completos
em [HostIntegration](../backend/HostIntegration.md) e
[registro de hospedeiros](../registro-hospedeiros.md).

## Inicializar o widget

Inclua o asset do widget publicado pelo ambiente Omnia. O nome do elemento e
as opções de layout podem variar entre distribuições; a API tipada do SDK é
`@projeto-chat-omnia/sdk/embed`.

```ts
import type { OmniaEmbed } from '@projeto-chat-omnia/sdk/embed';

const embed: OmniaEmbed = window.Omnia;
if (!embed) throw new Error('Widget Omnia indisponível');

embed.init({
  systemId: 'my_product',
  tokenProvider: async (context) => {
    const response = await fetch('/api/omnia/embed-token', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: context.page }),
    });
    if (!response.ok) throw new Error('Não foi possível iniciar o chat');
    return (await response.json()).token as string;
  },
});
embed.setContext({ page: 'dashboard' });
```

O exemplo pressupõe uma rota no backend hospedeiro que autentica a sessão e
emite uma credencial v2. `issueEmbedToken` de `@projeto-chat-omnia/sdk/server`
ajuda a montar o token depois dessa autenticação; não valida a sessão do
produto por conta própria. Restrinja origem e página no servidor. Para React,
instancie e destrua o widget em um efeito cuja dependência inclua a sessão
autenticada. Em navegação client-side, atualize o contexto explicitamente.

## Token e identidade

O token v2 contém sistema, tenant, subject opaco, session, origem, `kid`,
`aud=omnia`, emissão, expiração curta e nonce. O middleware Registry verifica a
assinatura e uso único e deriva o principal confiável. `subject` identifica a
conta dentro do Host/tenant; `session` vincula a credencial e os canais ao
login atual. Não use email, cookie ou token real como subject. Mantenha chaves
separadas por integração, rotação por `kid`, sincronização de relógio e
revogação de sessões.

## Contexto e ferramentas

Implemente `loadConversationContext` para devolver somente dados úteis e
permitidos, além do catálogo disponível ao principal. Cada ferramenta declara
schema de entrada e grants. No Host, verifique novamente sessão, grants,
tenant e propriedade do recurso dentro da operação. O Core também valida
catálogo e argumentos, mas essa validação não substitui a do sistema dono dos
dados.

Para integração HTTP, o Core chama `POST /api/omnia/context` e
`POST /api/omnia/tools/execute`, usando `Authorization: Bearer` de serviço e
`X-Omnia-Contract-Version: 1.0.0`. Os corpos e respostas estão em
[`host-http.schema.json`](../host-http.schema.json). A API do Host obtém o
principal do pedido autenticado pelo Core; nunca aceite identidade ou grants
fornecidos pelo navegador ou pela IA.

## Escritas e confirmação humana

Registre consultas como `read`. Para mudanças de dados, use `write`: valide os
argumentos, calcule uma prévia segura, armazene uma proposta vinculada a
usuário/sessão/conversa/chamada e solicite confirmação em UI do Host. A rota de
decisão deve usar a sessão normal do produto, proteção CSRF e autorização
própria. Na confirmação, confira expiração, permissões, propriedade e versão do
registro e aplique a mutação atomicamente. Nunca exponha a rota de decisão como
ferramenta da IA. A documentação do pacote mostra `createOmniaHost` e o
`ActionStore` opcional.

## Encerramento, erros e observabilidade

No logout, invalide a sessão no Host, revogue credenciais aplicáveis, interrompa
operações e chame `destroy`. Propague `AbortSignal` para leituras e chamadas
canceláveis; cancelamento não prova rollback de uma mutação já aceita. Retorne
códigos genéricos sem stack, token ou conteúdo de terceiros. Registre request
ID, integração, ferramenta, resultado, duração e identidade pseudonimizada,
com retenção limitada.

## Critérios para um adaptador reutilizável

- Configuração separada de domínio, tenant, origem, chaves e catálogo.
- Zero dependência do SDK em módulos da UI ou ORM do produto.
- Validadores de entrada e saída explícitos por ferramenta.
- Testes de acesso cruzado, grants revogados, replay, expiração, origem,
  cancelamento, concorrência e confirmação duplicada.
- Dados sintéticos no Host de referência e segredos fora do repositório.
- Um exemplo de instalação limpa que usa só os entry points públicos do SDK.

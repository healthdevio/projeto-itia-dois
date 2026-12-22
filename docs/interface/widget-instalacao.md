# Instalar um agente do Chat Omnia por HTTPS

## Para quem instala

1. Entre no site que usará o chat. Escolha o sistema e o agente autorizados ali. Abra **Instalação do widget** pelo link fornecido pelo sistema. O gerador é independente e recebe apenas o agente e a origem aprovados pelo servidor.
2. Confira nome, domínio e disponibilidade. Se o agente estiver inativo ou faltar uma publicação obrigatória, solicite a ativação ao responsável pelo sistema.
3. Escolha posição, tema, título do iframe e nome acessível do botão. Confira a prévia. **Testar arquivos** verifica o script e o CSS no Omnia.
4. Confirme com a equipe técnica que o emissor de credenciais do site está pronto. Use **Copiar código** e cole uma vez antes de fechar o body. Se a cópia for bloqueada, selecione o código e use Ctrl+C ou ⌘C.
5. Abra o balão e pergunte algo exclusivo da publicação do sistema. Verifique também o logout e a visualização em celular.

Exemplo para HTML comum com dados públicos fictícios

```html
<script
  src="https://chat.exemplo.com/embed.js"
  data-auth="host"
  data-system-id="portal"
  data-agent-id="ea4cfcf3-1242-4517-9167-638965cbd521"
  data-host-origin="https://loja.exemplo.com"
  data-position="bottom-right"
  data-theme="light"
  data-title="Ajuda"
  data-label="Abrir chat Omnia"
  defer
></script>
```

Para atualizar, substitua o trecho e recarregue. Para remover, invoque `window.Omnia?.destroy()` e remova o script. Faça o mesmo no logout ou troca de conta, encerrando a sessão no servidor. Use um widget por página. Reabrir cria outro iframe, preservando a conversa para o mesmo sistema, tenant, usuário, agente e sessão.

## Preparar o Host

A instalação usa embed.js, embed-widget.css e o iframe do chat. Dispensa pacote npm, SDK e compilação no site. É necessário um backend autenticado. O [modo somente visual](embed.md) não seleciona agente privado.

Na entrada existente do [Registry](../registro-hospedeiros.md), acrescente widgetAgents. Cada UUID é estável e único no arquivo. As origens opcionais do agente devem pertencer à lista do sistema. Use HTTPS e a porta exata, sem caminho ou barra final. O responsável pelo Registry deve aprovar novos domínios antes da emissão.

```json
{
  "origins": ["https://loja.exemplo.com"],
  "widgetAgents": [
    {
      "id": "ea4cfcf3-1242-4517-9167-638965cbd521",
      "name": "Ajuda",
      "active": true,
      "origins": ["https://loja.exemplo.com"]
    }
  ]
}
```

Mantenha HOST_ADAPTER=registry, HOST_CONTEXT_ENABLED=1, KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared, OMNIA_REGISTRY_FILE, SESSION_SECRET e DATABASE_URL. A chave pertence aos servidores e deve corresponder ao kid. Os agentes da mesma entrada compartilham a política e a publicação ativa do Host, com conversas separadas. Não há configuração de personalidade neste fluxo.

### Emissor independente em Node.js

O loader chama POST /api/omnia/widget-token/<uuid> com JSON e cookies próprios do site. Responda com um objeto JSON contendo token. A rota separada /instalacao/token requer permissão de instalação. O exemplo usa o módulo nativo crypto. Conecte resolveSession à autenticação do site. A seleção do agente, a finalidade e o domínio vêm da configuração autorizada no servidor. Não copie claims do corpo ou da query. Não registre tokens.

```js
import { createHmac, randomUUID } from 'node:crypto';

const agentId = 'ea4cfcf3-1242-4517-9167-638965cbd521';
const origin = 'https://loja.exemplo.com';

export async function issue(req, res, resolveSession) {
  const install = req.url === '/instalacao/token';
  const session = await resolveSession(req);
  const key = process.env.OMNIA_SIGNING_KEY;
  res.setHeader('Cache-Control', 'no-store');
  if (!key || key.length < 32 || req.method !== 'POST' ||
      (!install && req.url !== '/api/omnia/widget-token/' + agentId) ||
      req.headers.origin !== origin || req.headers['content-type'] !== 'application/json' ||
      !session?.active || !session.canUse(agentId) || (install && !session.canInstall(agentId))) {
    res.writeHead(403);
    return res.end();
  }
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    system: 'portal', tenant: 'loja', subject: session.subject, session: session.id,
    origin, agentId, kid: 'current', aud: 'omnia', nonce: randomUUID(), iat, exp: iat + 60,
    ...(install ? { purpose: 'widget-installation' } : {})
  };
  const body = 'v2.' + Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', key).update(body).digest('base64url');
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ token: body + '.' + signature }));
}
```

Use identificadores de sistema, tenant, subject, sessão e kid com 1 a 64 letras ASCII, números, hífen ou sublinhado. Sincronize os relógios. Cada credencial dura no máximo 60 segundos e é consumida uma vez no PostgreSQL. Para revogar, pare a emissão e inclua a sessão em revokedSessions. Desativar o agente bloqueia novas chamadas de conversa. Encerre também os streams já abertos.

### Abrir o gerador

Após validar a permissão de instalar, o Host inclui um iframe filho direto com id gerador, título acessível e allow="clipboard-write". Registre este listener no próprio site antes de atribuir o src. Use uma origem exclusiva e confiável para o Omnia.

```js
const frame = document.querySelector('#gerador');
const target = 'https://chat.exemplo.com';
window.addEventListener('message', async (event) => {
  if (event.origin !== target || event.source !== frame.contentWindow ||
      event.data?.type !== 'omnia:request' || !/^[a-f0-9-]{36}$/.test(event.data.id)) return;
  const response = await fetch('/instalacao/token', {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}',
    credentials:'same-origin', redirect:'error', cache:'no-store'
  });
  if (!response.ok || frame.contentWindow !== event.source) return;
  const {token} = await response.json();
  event.source.postMessage({type:'omnia:credential',id:event.data.id,token},target);
});
const params = new URLSearchParams({
  embed:'1', system:'portal', parentOrigin: location.origin,
  agentId:'ea4cfcf3-1242-4517-9167-638965cbd521'
});
frame.src = target + '/instalar?' + params;
```

GET /api/widget/installation aceita somente a finalidade widget-installation. GET /api/widget/session confirma a identidade de conversa. O iframe confere janela, origem, tipo e ID de cada solicitação, com espera máxima de cinco segundos. Cada GET, POST e DELETE usa uma credencial nova em X-Omnia-Tenant-Token. O servidor compara X-Omnia-Agent-Id, X-Omnia-Parent-Origin e X-Omnia-System com a identidade assinada. Nenhum token é enviado pela URL.

O modo data-auth="host" chama Omnia.init internamente. Para usar um emissor personalizado, omita data-auth e chame `Omnia.init({ systemId, agentId, tokenProvider })` após o script carregar. O provider devolve a string v2. Para navegação, use `Omnia.setContext({page:'pedidos'})` e autorize a página no servidor. Não combine o agente com data-src ou data-tenant-token. O fragmento legado atende apenas aos modos anteriores.

### HTTPS, CSP e proxy

- No site permita a origem do chat em script-src, style-src e frame-src. Permita 'self' em connect-src para o emissor. Proteja a página do gerador com frame-ancestors 'none'.
- No Omnia, [configure a lista de origens por agente](../widget-seguranca.md). Sem configuração, o Nginx bloqueia a incorporação.
- Confira a montagem do mapa apps/docker/pw2c/omnia-registry.map em /etc/nginx/omnia-*.map. O prefixo v2 seleciona o serviço Registry. Preserve cabeçalhos e desative buffering do SSE. A API integrada usa credentials omit e dispensa cookies de terceiros. O modo visual pode depender deles.

### React e Next.js

Em React monte uma única vez na raiz. Em Next.js use o componente cliente abaixo.

```jsx
'use client';
import {useEffect} from 'react';
export default function Ajuda() {
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://chat.exemplo.com/embed.js';
    Object.assign(script.dataset, {
      auth:'host', systemId:'portal', agentId:'ea4cfcf3-1242-4517-9167-638965cbd521',
      hostOrigin:'https://loja.exemplo.com', position:'bottom-right', theme:'light'
    });
    document.body.append(script);
    return () => { window.Omnia?.destroy(); script.remove(); };
  }, []);
  return null;
}
```

## Diagnóstico no site

Consulte `Omnia.diagnostics()` ou assine `Omnia.on('diagnostic', callback)`. Os estados ok, error, warning e unchecked indicam sucesso, falha, aviso e etapa ainda não verificada.

| Sinal                                 | Ação                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| Omnia indefinido ou CSS em erro       | Confira /embed.js, /embed-widget.css, HTTPS e CSP.                           |
| Iframe em aviso                       | Não respondeu a tempo. Confira frame-src, frame-ancestors e disponibilidade. |
| Origem em erro                        | Confira o domínio exato e o trecho copiado.                                  |
| Token recusado ou agente indisponível | Entre novamente. Confira permissão, relógio, sessão, emissor e ativação.     |
| API ou REST em erro                   | Confira o proxy, os cabeçalhos e o Core.                                     |
| SSE em erro                           | Confira abertura, envio e fechamento do canal, cada um com nova credencial.  |

## Demonstração local

Instale as dependências dos lockfiles em chat-back, chat-omnia, packages/knowledge, packages/omnia-ai e packages/sdk. Com Docker, Node e OpenSSL disponíveis execute `./demo/run.ps1 -Widget` em apps/chat-back. Abra https://127.0.0.1:43102/instalar e https://127.0.0.1:43102/ para CRM ou use 43101 para Agenda. A demonstração concede sessão sintética automaticamente e usa certificado temporário local. Não publique a demonstração.

Para executar com Chromium configure OMNIA_TEST_PLAYWRIGHT com a URL file:/// absoluta do módulo Playwright ou playwright-core e OMNIA_CHROMIUM se necessário. Execute `./demo/run.ps1 -Widget -Check`. Sem o módulo roda apenas o teste de servidor. O navegador aceita o certificado temporário nesse contexto. A demonstração usa PostgreSQL/pgvector descartável e ferramentas, vetores e respostas sintéticos. A homologação externa exige repetir com o emissor, proxy e domínios reais.

Para repetir o fluxo com bloqueio de cookies de terceiros, use Playwright com Chromium e execute o comando de verificação acima. Depois instale o Firefox do Playwright, defina `OMNIA_TEST_BROWSER=firefox` e repita em um novo banco descartável. O teste de clipboard e a verificação de bloqueio pelo console CSP usam Chromium. Consulte [resultados e limites](../validacao-host.md).

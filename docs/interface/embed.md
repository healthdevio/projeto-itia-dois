# Embed do Chat Omnia em outros sites

A interface pode ser incorporada em outras páginas via iframe. O loader
`public/embed.js`, servido pela imagem web em `/embed.js`, injeta um botão
flutuante e cria o iframe sob demanda na primeira abertura.

Para instalar um agente autenticado, siga o [guia de instalação HTTPS](widget-instalacao.md). É necessário um emissor no servidor do Host.

A imagem web bloqueia iframes por padrão. Configure a [lista de origens](../widget-seguranca.md) antes de instalar. Os exemplos visuais sem sistema e agente requerem uma autorização separada para a chave `:` e não dão acesso a dados privados.

## Script de incorporação visual

```html
<script
  src="https://chat.suaempresa.com/embed.js"
  data-position="bottom-right"
  data-theme="light"
  defer
></script>
```

| Atributo        | Padrão              | Descrição                                                                                  |
| --------------- | ------------------- | ------------------------------------------------------------------------------------------ |
| `data-src`      | diretório do script | URL da interface; o loader adiciona `embed=1` e, se informado, `theme`.                    |
| `data-position` | `bottom-right`      | `bottom-right` ou `bottom-left`.                                                           |
| `data-theme`    | —                   | `light` ou `dark`; define o tema inicial sem gravar no `localStorage`.                     |
| `data-label`    | `Abrir chat Omnia`  | `aria-label` do botão flutuante.                                                           |
| `data-title`    | `Chat Omnia`        | `title` do iframe; título explícito válido prevalece sobre o título configurado do agente. |

## Iframe direto

```html
<iframe
  src="https://chat.suaempresa.com/?embed=1"
  title="Chat Omnia"
  allow="clipboard-write"
  style="position:fixed;right:16px;bottom:80px;width:min(380px,calc(100vw - 2rem));height:min(500px,calc(100dvh - 6rem));border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 10px 15px -3px rgba(0,0,0,.1),0 4px 6px -4px rgba(0,0,0,.1);background:#f8faff"
></iframe>
```

## Comportamento

- O embed é só outra implantação do mesmo app: dentro do iframe rodam os
  componentes e estilos originais do widget, sem alterações visuais. A casca
  externa (botão flutuante e moldura do iframe) usa `public/embed-widget.css`,
  cujos valores espelham as classes originais do botão e dos painéis.
- `?embed=1` abre o chat automaticamente e esconde o botão flutuante interno; o
  loader desenha o botão externo.
- No desktop, o botão externo vira `X` enquanto o chat está aberto, como no app;
  no mobile ele fica oculto e o painel ocupa a tela inteira.
- Ao fechar, o app envia `{ type: 'omnia:close' }` para `window.parent`. O loader
  remove o iframe, restaura o botão e devolve o foco para ele. Reabrir cria um
  iframe novo.
- No desktop o loader abre o iframe com `layout=desktop`; como a viewport
  interna tem 380px, um pequeno bloco CSS ativo só nesse modo (`index.css`)
  reproduz os tamanhos desktop do cabeçalho, do campo de entrada, do histórico
  e das sugestões. Ao expandir, o app avisa o loader e o iframe passa para até
  600x600px, como no widget expandido original.
- Em viewports de até 767px o iframe ocupa a tela inteira.
- `?theme=light` ou `?theme=dark` define o tema inicial do app e a paleta do
  botão/painel do loader.

## Identidade e aparência configuradas pelo agente

O agente pode ter uma configuração persistida no painel administrativo com nome,
descrição, mensagem de boas-vindas, título do widget e tema (`auto`, `light` ou
`dark`). O endpoint de sessão/instalação do widget retorna somente esses campos
públicos; instruções, escopo, limites e mensagem de fallback são privados e nunca
chegam ao navegador.

Precedência visual: padrões do widget → configuração persistida do agente →
opção explícita do embed (`?theme=` ou `data-theme`). O tema explícito do embed
vence a configuração; `auto` mantém a preferência local/navegador. Quando embed
ou configuração controlam o tema, a escolha não é gravada no `localStorage`. O
título do cabeçalho e do iframe usa `data-title` explícito quando presente, mas
não é aceito vazio, inválido ou com caracteres de controle; nesse caso vale o
título público configurado.

A mensagem de boas-vindas configurada aparece uma única vez no início de cada
nova conversa, quando ainda não há mensagens; não é repetida a cada mensagem nem
no meio do streaming. Sem configuração persistida, o widget mantém os padrões
atuais. Em falha de leitura ou payload inválido, aplica os padrões públicos de
forma segura, sem bloquear a abertura do chat.

## Segurança e proxy no modo visual

- A interface e o Core são servidos na mesma origem; o Nginx de
  `apps/docker/nginx.conf` encaminha `/api` para o Core e o app usa
  `VITE_API_BASE_URL=.`, então não é necessário configurar CORS para o embed.
- O Nginx usa `frame-ancestors 'none'` por padrão. Monte as origens HTTPS exatas por sistema e agente em `/etc/nginx/frames-*.map`. Mantenha o Registry e o emissor do Host alinhados.
- Em iframes de outro domínio o cookie de sessão `omnia_sid` é de terceiros. O
  proxy `/api` do Nginx reescreve o cookie para `SameSite=None; Secure`
  (`proxy_cookie_flags`), para que a abertura do SSE, o envio da mensagem e as
  demais chamadas compartilhem a mesma sessão. O chat precisa ser servido por
  HTTPS; navegadores com bloqueio total de cookies de terceiros ainda impedem
  esse fluxo.
- O site hospedeiro também precisa permitir o script, o CSS do widget e o iframe
  na própria CSP (`script-src`, `style-src` e `frame-src` para a origem do chat).
- O modo integrado solicita uma credencial v2 por chamada e dispensa cookies de terceiros. O identificador público não autoriza acesso.

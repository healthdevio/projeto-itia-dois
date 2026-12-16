# Embed do Chat Omnia em outros sites

A interface pode ser incorporada em outras páginas via iframe. O loader
`public/embed.js`, servido pela imagem web em `/embed.js`, injeta um botão
flutuante e cria o iframe sob demanda na primeira abertura.

## Script de incorporação

```html
<script
  src="https://chat.suaempresa.com/embed.js"
  data-position="bottom-right"
  data-theme="light"
  defer
></script>
```

| Atributo        | Padrão              | Descrição                                                               |
| --------------- | ------------------- | ----------------------------------------------------------------------- |
| `data-src`      | diretório do script | URL da interface; o loader adiciona `embed=1` e, se informado, `theme`. |
| `data-position` | `bottom-right`      | `bottom-right` ou `bottom-left`.                                        |
| `data-theme`    | —                   | `light` ou `dark`; define o tema inicial sem gravar no `localStorage`.  |
| `data-label`    | `Abrir chat Omnia`  | `aria-label` do botão flutuante.                                        |
| `data-title`    | `Chat Omnia`        | `title` do iframe.                                                      |

## Iframe direto

```html
<iframe
  src="https://chat.suaempresa.com/?embed=1"
  title="Chat Omnia"
  allow="clipboard-write"
  style="position:fixed;right:20px;bottom:20px;width:400px;height:620px;border:0;border-radius:12px"
></iframe>
```

## Comportamento

- `?embed=1` abre o chat automaticamente e esconde o botão flutuante interno; o
  loader desenha o botão externo.
- Ao fechar, o app envia `{ type: 'omnia:close' }` para `window.parent`. O loader
  remove o iframe, exibe o botão e devolve o foco para ele. Reabrir cria um
  iframe novo.
- Em viewports de até 640px o iframe ocupa a tela inteira.
- `?theme=light` ou `?theme=dark` define o tema inicial do app.

## Segurança e proxy

- A interface e o Core são servidos na mesma origem; o Nginx de
  `apps/docker/nginx.conf` encaminha `/api` para o Core e o app usa
  `VITE_API_BASE_URL=.`, então não é necessário configurar CORS para o embed.
- O Nginx envia `Content-Security-Policy: frame-ancestors *`, permitindo qualquer
  domínio. Troque `*` pela lista de domínios autorizados antes de expor o
  widget.
- O site hospedeiro também precisa permitir o script e o iframe na própria CSP
  (`script-src` e `frame-src`).
- As rotas `/api/*` continuam usando a identidade anônima compartilhada. Para uso
  público multi-tenant, ainda é necessário implementar identidade/tenant e rate
  limiting.

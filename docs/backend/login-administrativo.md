# Login individual do Omnia

O acesso direto a `/admin` usa contas locais do Core. O painel em iframe continua usando a identidade assinada pelo Host. A sessão do chat é independente.

## Ativação

1. Confirme o banco do ambiente e a aplicação da migration `0007_admin_accounts`.
2. Configure `ADMIN_PANEL_ORIGIN` no serviço Core com a origem HTTPS exata do painel, sem caminho nem barra final. Exemplo `https://painel.example.org`. Sirva a interface e a API na mesma origem. Sem essa variável, a API de login direto responde com 503.
3. Abra o console interativo do Core em `/app/apps/chat-back`. Substitua o login e o tenant dos exemplos. Para acessar sistemas existentes, confira o identificador do tenant no Registry. Um tenant novo começa vazio.
4. Crie uma conta por pessoa. Informe a senha de 15 a 256 caracteres duas vezes no terminal. A digitação fica oculta. Nunca inclua a senha nos argumentos do comando, nos logs ou no chat.

```sh
node dist/apps/chat-back/src/db/admin-user.js create ana.exemplo empresa_a admin
```

Acesse `/admin`, entre, confira os sistemas da empresa e saia. Após recarregar, o painel deve solicitar login.

## Manutenção

O login é único em todo o banco. Os perfis são `viewer` para leitura, `editor` para edição e `admin` para administração do tenant, inclusive cadastro de sistemas e publicação. A administração de contas exige acesso operacional ao console do Core. Não há cadastro público ou conta padrão.

Para redefinir a senha e o perfil, use o mesmo tenant. A redefinição também reativa uma conta desabilitada.

```sh
node dist/apps/chat-back/src/db/admin-user.js reset ana.exemplo empresa_a editor
```

Para desabilitar uma conta, execute o comando abaixo.

```sh
node dist/apps/chat-back/src/db/admin-user.js disable ana.exemplo
```

Ambas as operações revogam todas as sessões da conta. Sair do painel encerra a sessão atual. Cada sessão expira em oito horas. O Core limita tentativas por login a oito em 15 minutos e aplica um limite global de 60 por minuto. Um login bem-sucedido limpa o contador individual.

# Host de referência do Chat Omnia

Aplicação Node independente, sem dependências de runtime, que implementa o
protocolo HTTP de referência esperado pelo adaptador do Core. Usa somente dados
sintéticos e não deve ser publicada nem habilitada em produção.

## Executar localmente

Parta da raiz do repositório. Use a mesma chave aleatória no Host e no adaptador local. Os valores abaixo são demonstrativos.

```powershell
$env:HOST_REFERENCE_API_KEY = 'local-reference-secret-change-me'
$env:HOST_REFERENCE_ADMIN_USER_ID = '00000000-0000-4000-8000-000000000002'
npm --prefix apps/examples/host-reference start
```

O serviço escuta em `127.0.0.1:4319`. Para conectar um Chat Back executado na
mesma máquina, configure o `.env` local do Core:

```dotenv
HOST_CONTEXT_ENABLED=1
HOST_ADAPTER=http
HOST_HTTP_BASE_URL=http://127.0.0.1:4319
HOST_HTTP_API_KEY=local-reference-secret-change-me
NVIDIA_TOOL_CALLING_ENABLED=1
```

Por padrão, HTTP sem TLS só é aceito em loopback fora da produção. A exceção HOST_HTTP_ALLOW_INSECURE deve permanecer desligada. Produção exige HTTPS. As chamadas não seguem redirects e a chave só é enviada aos dois
caminhos fixos documentados no protocolo.

O Host atribui o perfil administrador somente ao UUID configurado em
`HOST_REFERENCE_ADMIN_USER_ID`; qualquer outra identidade verificada pelo Core
recebe o perfil comum. O navegador não pode enviar ou elevar permissões. Para
testes, o usuário comum recebe `system.help` e `reports.read`; o administrador
recebe também `reports.admin_read`.

No Bash use `export HOST_REFERENCE_API_KEY=...` e `export HOST_REFERENCE_ADMIN_USER_ID=...` antes do mesmo comando npm. Para experimentar o perfil admin, associe ao Host o UUID de uma sessão emitida pelo Core que você controla e reinicie o Host. O UUID de exemplo não cria uma sessão. Veja o [ensaio local](../../../docs/validacao-host.md).

## Ferramentas sintéticas

- `explain_module`: explica os módulos de relatórios e usuários.
- `get_report`: consulta relatórios de demonstração `R-42` e `R-77`.
- `list_admin_reports`: lista relatórios restritos, apenas para administradores.

O Host valida de novo a identidade, o grant e os argumentos a cada execução.
Não há ferramentas de escrita, SQL, shell ou acesso a dados reais. Os endpoints
são `POST /api/omnia/context` e `POST /api/omnia/tools/execute`; ambos exigem
`Authorization: Bearer ...` e recebem os contratos existentes de Host.

O endpoint `/healthz` não contém dados do usuário nem exige autenticação.

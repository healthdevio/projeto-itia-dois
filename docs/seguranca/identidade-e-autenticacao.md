# Identidade e Autenticação — Padrões do Chat Omnia

Este documento estabelece as regras oficiais de identidade, autenticação, autorização, sessões e nomenclatura do código próprio do Chat Omnia. Todos os desenvolvedores e agentes de IA devem seguir estas regras ao criar ou modificar código no repositório.

---

## 1. Nomenclatura do código próprio

O idioma padrão do código próprio do Chat Omnia é **português brasileiro**.

### Regras obrigatórias

| Item | Regra |
|------|-------|
| Funções e métodos próprios | Nomes em português brasileiro |
| Variáveis e parâmetros próprios | Nomes em português brasileiro |
| Classes e interfaces próprias | Nomes em português brasileiro |
| Arquivos novos próprios | Nomes em português brasileiro |
| Comentários | Escritos em português brasileiro |
| Documentação | Escrita em português brasileiro |

### Exemplos corretos (português)

```typescript
// Funções e métodos
validarSessao(identificadorSessao: string): boolean
obterIdentidade(requisicao: Requisicao): IdentidadeUsuario
criarSessao(usuarioId: string): Sessao
revogarSessao(identificadorSessao: string): void
buscarConversa(conversaId: string, usuarioId: string): Conversa | null
recuperarMemoria(usuarioId: string, mensagem: string): Memoria[]
verificarPermissao(usuarioId: string, permissaoNecessaria: string): boolean
processarMensagem(mensagem: Mensagem, identidade: IdentidadeUsuario): ResultadoProcessamento
executarFerramenta(chamadaFerramenta: ChamadaFerramenta, identidade: IdentidadeUsuario): SaidaFerramenta
recuperarContexto(conversaId: string, usuarioId: string): ContextoConversa

// Variáveis e parâmetros
const identidadeUsuario = obterIdentidade(requisicao);
const identificadorSessao = extrairIdentificadorSessao(cookie);
const dataExpiracao = calcularDataExpiragem();
const conversaId = requisicao.params.conversaId;
const mensagem = requisicao.corpo.mensagem;
const contextoRecuperado = await recuperarContexto(conversaId, usuarioId);
const permissaoNecessaria = 'conversa.ler';

// Classes e interfaces
class ServicoAutenticacao { ... }
class GerenciadorSessoes { ... }
class ValidadorIdentidade { ... }
class RepositorioConversas { ... }
interface IdentidadeUsuario { userId: string; tenantId?: string; }
interface ContextoUsuario { usuarioId: string; permissoes: string[]; }
```

### Exemplos incorretos (inglês — não use)

```typescript
// NÃO faça isso:
validateSession()
getIdentity()
createSession()
revokeSession()
findConversation()
retrieveMemory()
checkPermission()
processMessage()
executeTool()

const userId = ...;
const sessionId = ...;
const expirationDate = ...;
const conversationId = ...;
const message = ...;
const permissionRequired = ...;

class AuthService { ... }
class SessionManager { ... }
class IdentityValidator { ... }
class ConversationRepository { ... }
```

### Exceções técnicas (permanecem em inglês)

Não traduzir nomes que precisam permanecer em inglês por exigência técnica, compatibilidade ou convenção externa. Preservar:

- APIs públicas de bibliotecas e frameworks.
- Métodos obrigatórios de interfaces de frameworks (ex.: `canActivate()` do NestJS).
- Decorators e identificadores exigidos pelo NestJS, React, TypeScript e demais tecnologias.
- Nomes de propriedades de protocolos externos.
- Campos de contratos externos.
- Nomes de pacotes e dependências.
- Comandos e identificadores exigidos pelo Git ou ferramentas.

Exemplo: se uma interface do framework exigir `canActivate()`, esse nome permanece exatamente como definido pelo framework. Toda a lógica própria criada dentro desse método deve utilizar nomenclatura em português.

**Não é permitido criar novas funções próprias em inglês apenas por preferência pessoal do desenvolvedor ou da IA.**

---

## 2. Identidade e autenticação internas

O Chat Omnia **não utiliza OIDC nem JWT** como mecanismo de identidade e autenticação.

### Princípios

- A identificação dos usuários é feita por uma solução interna, desenvolvida pelo backend.
- A identidade é obtida a partir de uma sessão autenticada e validada pelo backend.
- Não existe identidade fixa ou compartilhada (ex.: `userId: 'anonymous'`).
- O frontend não pode determinar livremente o `userId` utilizado para acessar dados protegidos.
- A identidade é construída e validada no backend, utilizando informações confiáveis da sessão.
- A autenticação e a autorização são responsabilidades separadas.

### Autenticação

- Fluxo próprio de autenticação (credenciais + emissão de identificador de sessão).
- Validação de credenciais no backend.
- Armazenamento seguro de credenciais (hash de senha, quando aplicável).
- Resposta `401` para requisições não autenticadas.
- Tratamento adequado de falhas durante a autenticação.

### Gerenciamento de sessões

- Identificadores de sessão opacos e aleatórios (não JWT).
- Criação de sessão associada a um usuário.
- Armazenamento seguro do identificador da sessão (cookie com `HttpOnly`, `Secure` e `SameSite`).
- Validação da sessão em cada requisição protegida.
- Expiração por tempo.
- Renovação controlada.
- Revogação individual de sessão.
- Encerramento de todas as sessões de um usuário, quando necessário.
- Proteção contra reutilização indevida de sessões.
- Comportamento definido diante de sessões inválidas ou expiradas.

### Autorização

- Verifica não apenas quem é o usuário, mas também se ele possui permissão para executar determinada operação.
- Considera propriedade dos recursos, permissões necessárias, acesso a conversas, mensagens, memória, documentos, bases de conhecimento, execução de ferramentas e conexões SSE.
- Não confia exclusivamente em identificadores enviados pelo frontend.

### Propagação da identidade

Fluxo esperado:

```
Frontend Chat Omnia
→ Chat Back
→ Omnia IA
→ Knowledge
→ Provider de IA
```

O Chat Back valida a sessão e estabelece a identidade confiável da requisição. Os componentes internos recebem somente o contexto necessário para executar suas responsabilidades. A identidade não pode ser substituída por valores fixos, perdida durante a orquestração ou reconstruída a partir de informações não confiáveis.

Contratos claros para a propagação do contexto de usuário e, quando aplicável, de tenant.

### Isolamento

- Conversas, mensagens, memórias, conexões SSE e dados do Knowledge respeitam a identidade e as permissões do usuário.
- Cada usuário acessa somente seus próprios recursos.
- Não é permitido acesso cruzado por manipulação de IDs.

---

## 3. Responsabilidades de cada pacote

| Pacote | Responsabilidade em identidade e autenticação |
|--------|-----------------------------------------------|
| `apps/chat-back/src/middleware/` | Validação de sessão e estabelecimento da identidade da requisição |
| `apps/chat-back/src/services/autenticacao/` | Fluxo de autenticação, validação de credenciais, emissão de sessão |
| `apps/chat-back/src/services/sessoes/` | Criação, validação, expiração, renovação e revogação de sessões |
| `apps/chat-back/src/repositories/` | Filtro de recursos por `userId` (isolamento) |
| `apps/chat-back/src/controllers/` | Uso da identidade estabelecida; sem determinar identidade do cliente |
| `apps/packages/knowledge/` | Isolamento de documentos, embeddings e consultas por usuário/tenant |
| `apps/chat-back/src/services/sse/` | Associação de conexões SSE ao usuário autenticado |

---

## 4. Testes de segurança obrigatórios

Cobrir pelo menos os seguintes cenários:

- Autenticação válida.
- Credenciais inválidas.
- Requisição sem sessão.
- Sessão inexistente.
- Sessão expirada.
- Sessão revogada.
- Renovação de sessão.
- Tentativa de reutilização indevida de sessão.
- Acesso não autorizado a recurso protegido.
- Acesso cruzado entre usuários (conversas, mensagens, memória, SSE).
- Isolamento de Knowledge/RAG por usuário.
- Autorização de execução de ferramentas.
- Rotas públicas e protegidas.

Os testes devem verificar resultados reais, e não apenas a existência de classes ou métodos.

---

## 5. O que não fazer

- Não utilizar OIDC.
- Não utilizar JWT.
- Não utilizar `jose` para autenticação baseada em JWT.
- Não reintroduzir autenticação externa baseada em OIDC.
- Não utilizar soluções de terceiros como substituição automática da arquitetura própria.
- Não remover proteções de segurança existentes sem justificativa técnica.
- Não criar funções próprias em inglês quando houver equivalente natural em português.
- Não considerar que a remoção de uma dependência resolve por si só a responsabilidade de segurança.

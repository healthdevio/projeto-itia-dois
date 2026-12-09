# Estrutura

Documentação do repositório.

## CI/CD

| Pasta                               | Conteúdo                                               |
| ----------------------------------- | ------------------------------------------------------ |
| [`docs/ci_cd/`](../ci_cd/README.md) | **Comece aqui.** Pipeline completa, do push ao cluster |

O `docs/ci_cd/` reúne o processo de entrega em um lugar só: o que precisa existir
antes, como a imagem é publicada, o que acontece no cluster, e como verificar ou
reverter.

## Conteúdo desta pasta

| Documento                                              | Assunto                                         |
| ------------------------------------------------------ | ----------------------------------------------- |
| [ci.md](ci.md)                                         | Os 4 jobs da CI e o que cada um valida          |
| [docker.md](docker.md)                                 | Docker local, imagens, Swarm, Portainer e Nginx |
| [ambientes.md](ambientes.md)                           | Dev local, stack e senhas                       |
| [config_github.md](config_github.md)                   | Secrets do registry e do Portainer no GitHub    |
| [testes.md](testes.md)                                 | A suíte do Backend: o que cobre e o que não     |
| [fluxo_de_versionamento.md](fluxo_de_versionamento.md) | Branch, PR, revisão, promoção                   |

## Modelo do Backend

| Documento                                                | Assunto                            |
| -------------------------------------------------------- | ---------------------------------- |
| [../backend/Conversation.md](../backend/Conversation.md) | Conversa, estados e contexto       |
| [../backend/Message.md](../backend/Message.md)           | Modelo e endpoint de envio         |
| [../backend/Suggestion.md](../backend/Suggestion.md)     | Sugestões, endpoints e limites     |
| [../backend/ChatConfig.md](../backend/ChatConfig.md)     | Configuração e o repasse para a AI |

## Divisão

```
docs/
├── ci_cd/                       CI/CD, deploy, operação e diagnóstico
├── changelog/                   registros históricos de alterações
├── contexto/                    arquitetura e contexto de manutenção
├── backend/                     contratos da API
├── dependabot/                  configuração e atualizações de dependências
├── estrutura/                   Docker, ambientes, testes e versionamento
├── implementacao-nova-seguranca/ registro histórico de implementação
├── interface/                   componentes e configuração da interface
└── seguranca-workflows/         estado atual dos controles e workflows
```

A regra: **o que alguém precisa saber para fazer algo pertence ao processo de
entrega** (`ci_cd/`); **o que descreve uma peça isolada fica em `estrutura/`**.

O guia de estrutura descreve como as imagens e serviços são montados; o guia de
CI/CD descreve a entrega, as ações no Portainer e a operação do cluster.

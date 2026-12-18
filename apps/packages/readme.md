# Pacotes do Chat Omnia

| Diretório | Responsabilidade                                  | Guia                                                    |
| --------- | ------------------------------------------------- | ------------------------------------------------------- |
| knowledge | Persistência vetorial, publicação da Global e RAG | [Knowledge](../../docs/backend/knowledge-rag-flow.md)   |
| omnia-ai  | Orquestração, intenção e interpretação            | [Fluxos](../../docs/Documentacao-Tecnica-Chat-Omnia.md) |
| sdk       | Comunicação HTTP e contratos de integração        | [SDK](sdk/README.md)                                    |

Cada diretório tem package.json e lockfile próprios. O Core importa fontes dos pacotes por caminhos relativos. A distribuição do [widget](../../docs/sdk/distribuicao.md) está em planejamento.

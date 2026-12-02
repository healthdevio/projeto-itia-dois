# Busca por similaridade — camada Knowledge

Implementação da task **Banco de Dados [11] — Implementar busca por similaridade**.
A busca recebe uma solicitação (texto ou vetor), compara com os embeddings
armazenados em `knowledge_chunks` e devolve os trechos semanticamente mais
próximos, com o documento e a base de conhecimento de origem.

## Arquivos envolvidos

| Arquivo                                                  | Responsabilidade                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| `src/db/schema.ts`                                       | Define o índice HNSW de similaridade na tabela `knowledge_chunks`.  |
| `drizzle/0008_add_halfvec_hnsw_index.sql`                | Migration que cria a extensão (se necessário) e o índice HNSW.      |
| `vector-store/similarity-search.ts`                      | Consulta de similaridade e funções públicas de busca.               |
| `vector-store/test-similarity-search.ts`                 | Teste de integração determinístico + teste opcional com texto real. |
| `drizzle/meta/0008_snapshot.json` e `meta/_journal.json` | Metadados do Drizzle para a nova migration.                         |

## Fluxo da busca

```text
texto da solicitação
        |
        v
generateEmbedding(texto, 'query')   (API da NVIDIA)
        |
        v
vetor de 2048 dimensões
        |
        v
knowledge_chunks.embedding::halfvec(2048) <=> vetor::halfvec(2048)
        |
        v
índice HNSW (halfvec_cosine_ops)
        |
        v
JOIN com knowledge_documents e knowledge_bases
        |
        v
chunks ordenados por distância de cosseno (mais próximo primeiro)
```

A distância de cosseno do pgvector (`<=>`) varia de `0` (vetores idênticos) a
`2` (vetores opostos). O resultado expõe os dois formatos:

- `distance`: valor retornado pelo pgvector, menor é melhor.
- `similarity`: `1 - distance`, maior é melhor (intervalo de -1 a 1).

## Uso

### Busca por texto (recomendada para a IA)

Gera o embedding da consulta com `input_type: 'query'` e busca os chunks:

```ts
import { searchSimilarChunksByText } from './vector-store/similarity-search.js';

const resultados = await searchSimilarChunksByText(
  'Como faço o cadastro de um cliente?',
  {
    limit: 5,
    minSimilarity: 0.3,
    // Opcionais:
    // knowledgeBaseId: '...',
    // documentId: '...',
  },
);

for (const resultado of resultados) {
  console.log(resultado.similarity, resultado.documentTitle, resultado.content);
}
```

### Busca por embedding já calculado

Útil para reaproveitar um vetor em cache ou quando o chamador já tem o
embedding da consulta:

```ts
import { searchSimilarChunksByEmbedding } from './vector-store/similarity-search.js';

const resultados = await searchSimilarChunksByEmbedding({
  embedding, // number[] com exatamente 2048 posições
  limit: 10,
  knowledgeBaseId: baseId,
});
```

### Formato do resultado

Cada item retornado contém:

| Campo               | Descrição                                             |
| ------------------- | ----------------------------------------------------- |
| `chunkId`           | ID do chunk em `knowledge_chunks`.                    |
| `documentId`        | ID do documento em `knowledge_documents`.             |
| `knowledgeBaseId`   | ID da base de conhecimento.                           |
| `chunkIndex`        | Posição do chunk dentro do documento.                 |
| `content`           | Texto do chunk, pronto para entrar no contexto da IA. |
| `metadata`          | Metadados JSONB do chunk.                             |
| `documentTitle`     | Título do documento.                                  |
| `documentSource`    | Origem do documento (pode ser nula).                  |
| `knowledgeBaseName` | Nome da base de conhecimento.                         |
| `distance`          | Distância de cosseno (0 = idêntico).                  |
| `similarity`        | Similaridade de cosseno (`1 - distance`).             |

### Opções

| Opção             | Padrão | Descrição                                                     |
| ----------------- | ------ | ------------------------------------------------------------- |
| `limit`           | `5`    | Quantidade máxima de chunks. Inteiro entre 1 e 100.           |
| `minSimilarity`   | —      | Similaridade mínima (entre -1 e 1). Filtra resultados fracos. |
| `knowledgeBaseId` | —      | Restringe a busca a uma base de conhecimento.                 |
| `documentId`      | —      | Restringe a busca a um documento.                             |
| `embedding`       | —      | Obrigatório na busca por vetor; deve ter 2048 dimensões.      |

Os filtros de base e documento são opcionais e podem ser combinados. A busca
sempre ignora chunks com `embedding` nulo.

## Índice HNSW e o limite de dimensões

O pgvector só permite índices HNSW/IVFFlat em colunas `vector` com até **2.000
dimensões**. Os embeddings do modelo atual têm **2.048**, então o índice não
pode ser criado diretamente na coluna.

A solução adotada foi indexar a conversão para `halfvec` (meia precisão), que
suporta até **4.000 dimensões**:

```sql
CREATE INDEX "knowledge_chunks_embedding_halfvec_hnsw_idx"
ON "knowledge_chunks"
USING hnsw (("embedding"::halfvec(2048)) halfvec_cosine_ops)
WITH (m=16, ef_construction=64);
```

A consulta precisa repetir a mesma expressão `embedding::halfvec(2048)` para
que o planejador use o índice. É por isso que `cosineDistance` é montada com
`sql` em `vector-store/similarity-search.ts`, e não com o operador direto na
coluna `vector`.

### Requisito de versão

`halfvec` foi introduzido no **pgvector 0.7.0**. A migration verifica a versão
instalada e falha com uma mensagem explícita se ela for anterior a 0.7.0. A
imagem usada no deploy (`pgvector/pgvector:pg16`) atende ao requisito.

### Ajuste de recall

HNSW é uma busca aproximada. O parâmetro `hnsw.ef_search` controla o equilíbrio
entre velocidade e recall (padrão do pgvector: 40). Para consultas que precisam
de mais recall, pode ser ajustado por sessão:

```sql
SET hnsw.ef_search = 100;
```

Em bases pequenas o PostgreSQL pode preferir uma varredura sequencial mesmo com
o índice — o resultado continua correto, apenas sem o ganho de performance.

## Migration

A migration `0008` também garante que a extensão exista:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Para aplicar:

```bash
cd apps/packages/knowledge
npm run db:migrate
```

Para gerar novas migrations após alterações no schema:

```bash
npm run db:generate
```

## Teste

O teste principal é determinístico e **não chama a NVIDIA**. Ele:

1. Verifica a versão do pgvector e a presença do índice HNSW.
2. Cria duas bases, dois documentos e três chunks com vetores sintéticos.
3. Confere a ordem dos resultados e as similaridades esperadas.
4. Testa os filtros por base, por documento e por similaridade mínima.
5. Remove os dados criados ao final (o `ON DELETE CASCADE` apaga documentos e
   chunks).

```bash
cd apps/packages/knowledge
npm run test:similarity
```

Para testar também uma busca real por texto contra os dados já cadastrados
(essa etapa usa a API da NVIDIA):

```bash
TEST_QUERY="Como cadastrar um cliente?" npm run test:similarity
```

Variáveis usadas pelo teste:

| Variável         | Obrigatória         | Descrição                              |
| ---------------- | ------------------- | -------------------------------------- |
| `DATABASE_URL`   | Sim                 | Conexão com o PostgreSQL.              |
| `TEST_QUERY`     | Não                 | Texto para a busca real via NVIDIA.    |
| `TEST_LIMIT`     | Não                 | Limite da busca por texto (padrão: 5). |
| `NVIDIA_API_KEY` | Só com `TEST_QUERY` | Chave da API da NVIDIA.                |

## Teste com arquivos de exemplo

O pacote inclui quatro arquivos de texto em `samples/` e dois scripts para um
teste rápido:

| Comando                     | O que faz                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run samples:seed`      | Lê os arquivos, divide em chunks, gera embeddings (`passage`) e grava na base `Amostras Omnia`.         |
| `npm run search -- "texto"` | Gera o embedding da consulta (`query`) e imprime os chunks mais próximos, com similaridade e documento. |

Configure o `.env` (copie de `.env.example`):

```dotenv
DATABASE_URL=postgresql://usuario:senha@localhost:5433/omnia
NVIDIA_API_KEY=sua-chave
```

Depois:

```bash
cd apps/packages/knowledge
npm run samples:seed
npm run search -- "Como cadastro um novo cliente?"
```

O seed é idempotente: apaga a base `Amostras Omnia` antes de recriar. O CLI
aceita `SEARCH_LIMIT` e `SEARCH_MIN_SIMILARITY` como variáveis de ambiente.

Para remover os dados de exemplo depois do teste (o `ON DELETE CASCADE` apaga
documentos e chunks):

```bash
psql "$DATABASE_URL" -c "DELETE FROM knowledge_bases WHERE name = 'Amostras Omnia';"
```

> O `DATABASE_URL` do exemplo aponta para o PostgreSQL do Docker Compose (porta
> 5433). Se estiver usando outra instância, ajuste a URL.

## Exemplo de SQL gerado

Simplificando o `JOIN` e os filtros, a consulta gerada é equivalente a:

```sql
SELECT
  c.id,
  c.document_id,
  d.knowledge_base_id,
  c.chunk_index,
  c.content,
  c.metadata,
  d.title,
  d.source,
  b.name,
  c.embedding::halfvec(2048) <=> $1::halfvec(2048) AS distance
FROM knowledge_chunks c
INNER JOIN knowledge_documents d ON c.document_id = d.id
INNER JOIN knowledge_bases b ON d.knowledge_base_id = b.id
WHERE c.embedding IS NOT NULL
ORDER BY c.embedding::halfvec(2048) <=> $1::halfvec(2048)
LIMIT $2;
```

## Validação realizada

- A cadeia completa de migrations (`0000` a `0008`) foi aplicada com
  `drizzle-kit migrate` contra PostgreSQL 18.6 + pgvector 0.8.7, tanto em PGlite
  quanto em uma instância PostgreSQL real.
- `npm run test:similarity` passou de ponta a ponta: ordem dos resultados,
  similaridades, filtros por base/documento, similaridade mínima e limpeza.
- O `EXPLAIN` confirmou o uso de
  `knowledge_chunks_embedding_halfvec_hnsw_idx` (Index Scan) na ordenação.
- A compilação TypeScript do pacote (`tsc --noEmit`) passa sem erros.

### Busca real com os arquivos de exemplo

Os quatro arquivos de `samples/` foram indexados com embeddings reais da NVIDIA
(4 documentos, 8 chunks) e consultados pelo CLI. Em todas as consultas o
documento correto ficou em primeiro lugar:

| Consulta                                                | 1º resultado             | Similaridade |
| ------------------------------------------------------- | ------------------------ | ------------ |
| Como cadastro um novo cliente?                          | Cadastro de clientes     | 0,7070       |
| Como funciona o faturamento e o vencimento das faturas? | Faturamento e pagamentos | 0,5232       |
| Quais relatórios comerciais existem?                    | Relatórios comerciais    | 0,5118       |
| Qual o horário do suporte e como abrir um chamado?      | Suporte e atendimento    | 0,5893       |

## Limitações e próximos passos

- A busca depende de chunks com `embedding` preenchido. Documentos sem chunks
  ou com embedding nulo não aparecem no resultado.
- HNSW é aproximado; para bases muito grandes, avalie `ef_search`, `m` e
  `ef_construction`.
- Não há reranking nem busca híbrida (texto + vetor) nesta etapa.
- A montagem do contexto para a IA está no
  [fluxo RAG](knowledge-rag-flow.md); a integração com o chat-back ainda é um
  passo separado.
- O filtro por base/documento é aplicado na mesma consulta; em bases grandes,
  vale medir o plano com `EXPLAIN ANALYZE`.

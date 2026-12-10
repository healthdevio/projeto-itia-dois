# Task 23 — Gerenciamento da resposta progressiva

## Diagnóstico e implementação

O backend já possuía um fluxo progressivo pelo provider NVIDIA: `MessageProcessingService` passa um callback para `sendToAI`, e `SseService` transforma cada delta em evento SSE. A resposta é consumida sequencialmente e os eventos usam a correlação da operação.

O fluxo foi reforçado para que o callback aceite retorno assíncrono. O provider aguarda cada delta ser aceito pelo emissor antes de ler e encaminhar o próximo. `SseResponseChannel` observa o retorno de `response.write()` e aguarda o evento `drain`, propagando cancelamento ou fechamento do canal. Isso aplica contrapressão sem criar fila intermediária.

O provider propaga falhas assíncronas do callback, cancela a leitura quando uma falha interrompe o consumidor e mantém exatamente o texto entregue nos deltas, inclusive espaços. A conclusão continua sob responsabilidade do fluxo SSE existente e só ocorre depois que o processamento retorna com sucesso. Falha ou cancelamento não produz conclusão.

## Contrato e dependências

Esta implementação utiliza o contrato do Chat Back (`AIProviderRequest.onDelta` e `signal`) e os providers NVIDIA e Echo. O Echo emite deltas quando o callback está presente, dividindo o texto por pontos de código Unicode. A interface pública da Omnia IA (`streamAI`) adapta esse mesmo caminho; não cria outra engine de provider nem outro emissor SSE. `MessageProcessingService` consome o iterador quando há callback e repassa os fragmentos ao fluxo SSE existente.

## Verificações automatizadas

Foram adicionados testes para a ordem e preservação exata dos deltas, espera por callbacks assíncronos, propagação de falhas do consumidor e espera por `drain` no canal SSE. Os testes existentes do serviço SSE cobrem também sequência, correlação, FIFO por conexão, erro seguro e fechamento durante o processamento.

## Limitações

- Echo e NVIDIA oferecem deltas pelo contrato de processamento; `streamAI` normaliza o consumo em um iterador público.
- Sugestões são obtidas após a resposta principal e não fazem parte dos deltas.

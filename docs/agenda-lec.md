# Referência de integração externa

Este arquivo antes continha um runbook operacional ligado a um único produto.
As instruções de publicação, configuração de serviços e acesso externo foram
removidas daqui porque pertencem aos repositórios e ambientes que controlam
esses sistemas, e envelhecem fora deste monorepo.

O padrão reutilizável de integração está documentado em
[Integrar um produto como Host](sdk/integracao-modular.md). Ele descreve a
responsabilidade da UI, backend hospedeiro, Core, contrato de ferramentas,
credenciais v2 e confirmação de escrita sem depender de um produto específico.

Para conhecer a implementação do Core, consulte
[Contrato de integração Host](backend/HostIntegration.md),
[Registro de hospedeiros](registro-hospedeiros.md) e
[SDK](sdk/README.md). Para evidências de ensaios locais já executados, veja
[Relatório de validação](validacao-host.md); os resultados desse relatório são
históricos e não afirmam o estado atual de serviços externos.

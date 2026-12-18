# Gera YAML para revisão no Portainer, sem expandir credenciais ou publicar.
$ErrorActionPreference = 'Stop'
$base = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'docker-stack.yml')).Replace("`r", '')
if (!$base.Contains("  core: &core`n") -or !$base.Contains("    environment: &core_environment`n") -or
    !$base.Contains("  web:`n") -or !$base.Contains("`nvolumes:`n")) {
    throw 'Revise os pontos de extensão da stack.'
}
$services = @'
  registry:
    <<: *core
    environment:
      <<: *core_environment
      HOST_CONTEXT_ENABLED: '1'
      HOST_ADAPTER: registry
      KNOWLEDGE_HOST_DEPLOYMENT_MODE: shared
      NVIDIA_TOOL_CALLING_ENABLED: '1'
      OMNIA_REGISTRY_FILE: /run/omnia/registry.json
      OMNIA_SECRET_AGENDA_SIGN: '${REGISTRY_AGENDA_SIGN:?defina REGISTRY_AGENDA_SIGN}'
      OMNIA_SECRET_AGENDA_API: '${REGISTRY_AGENDA_API:?defina REGISTRY_AGENDA_API}'
    configs:
      - source: omnia_hosts_v1
        target: /run/omnia/registry.json

  web:
    configs:
      - source: omnia_route_v1
        target: /etc/nginx/omnia-registry.map
'@
$configs = @'
configs:
  omnia_hosts_v1:
    external: true
  omnia_route_v1:
    external: true

volumes:
'@
$base.Replace("  web:`n", $services + "`n").Replace("`nvolumes:`n", "`n" + $configs + "`n")

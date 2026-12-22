param([switch]$Check, [switch]$AgendaLec, [switch]$Widget)
$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot/.."
try {
  $env:DOTENV_CONFIG_PATH='NUL'
  $env:MIGRATIONS_FOLDER='./drizzle'
  $env:VITE_API_BASE_URL='/'
  $env:VITE_CHAT_DATA_SOURCE='rest'
  npm --prefix ../chat-omnia run build -- --outDir node_modules/.cache/omnia-demo
  if ($LASTEXITCODE) { throw 'Frontend build failed' }
  $env:NODE_ENV='test'
  $env:POSTGRES_PASSWORD=[guid]::NewGuid().ToString('N')
  $container=docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_PASSWORD -e POSTGRES_DB=omnia_demo pgvector/pgvector:pg16
  if($LASTEXITCODE){throw 'Docker failed'}
  try{
    $port=(docker port $container 5432).Split(':')[-1]
    $env:DATABASE_URL="postgresql://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:$port/omnia_demo"
    for($i=0;$i -lt 30;$i++){
      docker exec $container pg_isready -h 127.0.0.1 -U postgres
      if(!$LASTEXITCODE){break}
      Start-Sleep 1
    }
    npm run db:migrate
    if($LASTEXITCODE){throw 'Migration failed'}
    $env:KNOWLEDGE_MIGRATIONS_FOLDER='../packages/knowledge/drizzle'
    node --import tsx src/db/migrate-knowledge.ts
    if($LASTEXITCODE){throw 'Knowledge migration failed'}
    if($Widget){
      $openssl=(Get-Command openssl -ErrorAction SilentlyContinue).Source
      if(!$openssl){$openssl='C:\Program Files\Git\usr\bin\openssl.exe'}
      $key=New-TemporaryFile
      $cert=New-TemporaryFile
      $prior=$env:NODE_EXTRA_CA_CERTS
      try{
        & $openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext "subjectAltName=IP:127.0.0.1,DNS:localhost" -keyout $key.FullName -out $cert.FullName
        if($LASTEXITCODE){throw 'Local TLS certificate failed'}
        $env:NODE_EXTRA_CA_CERTS=$cert.FullName
        $env:OMNIA_DEMO_KEY=$key.FullName
        if($Check){node --import tsx demo/registry.mts --widget --check}
        else{node --import tsx demo/registry.mts --widget}
      }finally{
        $env:NODE_EXTRA_CA_CERTS=$prior
        $env:OMNIA_DEMO_KEY=$null
        Remove-Item -LiteralPath $key.FullName,$cert.FullName
      }
    }
    elseif($AgendaLec){node --import tsx demo/registry.mts --check --agendalec}
    elseif($Check){node --import tsx demo/registry.mts --check}
    else{node --import tsx demo/registry.mts}
    if($LASTEXITCODE){throw 'Demo failed'}
  }finally{docker stop $container}
}finally{Pop-Location}

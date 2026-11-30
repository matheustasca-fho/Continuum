# Gera backend/src/database/schema.sql a partir do banco Oracle do docker-compose.
# Uso (na raiz do projeto ou de qualquer lugar):
#   powershell -ExecutionPolicy Bypass -File backend\scripts\gerar-schema.ps1
# Requisitos: stack em execução (docker compose up -d). Credenciais vêm do docker-compose.yml.

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

docker compose --project-directory "$root" exec -T api php scripts/gerar_schema.php

exit $LASTEXITCODE

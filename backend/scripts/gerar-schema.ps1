
$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

docker compose --project-directory "$root" exec -T api php scripts/gerar_schema.php

exit $LASTEXITCODE

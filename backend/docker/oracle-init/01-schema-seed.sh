#!/bin/bash
# Roda uma única vez, na primeira subida do container (volume vazio):
# cria as tabelas e os dados iniciais no schema do APP_USER dentro do FREEPDB1.
set -e
for f in schema.sql seed.sql; do
  echo "Continuum: aplicando $f"
  sqlplus -s "${APP_USER}/${APP_USER_PASSWORD}@//localhost/FREEPDB1" <<SQL
WHENEVER SQLERROR EXIT FAILURE
@/opt/continuum/database/$f
COMMIT;
EXIT
SQL
done

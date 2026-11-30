#!/bin/bash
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

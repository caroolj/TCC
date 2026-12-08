#!/bin/bash
# Testes da camada de serviços e das regras das telas (sem renderizar telas).
# Uso, a partir da pasta testes/:  TESTDB=<banco com as migrações 01 a 11> ./rodar_testes_app.sh
# Requer: Node.js, TypeScript (tsc) e um PostgreSQL local com o banco de teste (ver Apêndice C).
set -e
cd "$(dirname "$0")"
rm -rf src out
cp -r ../src ./src
# compila com os tipos simplificados de stubs.d.ts (os avisos de tipo dos stubs são esperados; a verificação de tipos
# do aplicativo é feita à parte, na raiz do repositório, com: npx tsc --noEmit)
tsc -p tsconfig.json > /dev/null || true
# o cliente Supabase do aplicativo é trocado, só nesta cópia, pelo simulador shim.js (SQL no PostgreSQL local, com RLS)
cat > out/src/lib/supabase.js <<JS
"use strict"; Object.defineProperty(exports, "__esModule", { value: true });
exports.supabase = require('$(pwd)/shim').supabase;
JS
for t in test_services test_fluxo test_interface test_estoque; do
  echo "== $t"; node $t.js | tail -2
done
rm -rf src out

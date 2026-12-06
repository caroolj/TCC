#!/usr/bin/env bash
# Mesma busca do .ps1 (Linux/macOS/Git Bash). SOMENTE LEITURA.  Uso: ./buscar_lucro_liquido_real.sh [raiz]
RAIZ="${1:-.}"
EXC=(--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.expo --exclude-dir=dist --exclude-dir=build)
INC=(--include=*.ts --include=*.tsx --include=*.js --include=*.jsx --include=*.json --include=*.sql --include=*.md --include=*.txt --include=*.csv --include=*.html)
echo "== A: deve ser zero nas partes ativas =="
grep -rniE "${EXC[@]}" "${INC[@]}" 'lucro[[:space:]]+l(i|í|Í)quido[[:space:]]+real|lucro_?liquido_?real|lucroLiquidoReal|lucro[[:space:]]+real\b' "$RAIZ"
echo "== B: revisar (identificadores do banco não devem ser renomeados sem analisar consumidores) =="
grep -rniE "${EXC[@]}" "${INC[@]}" 'lucro[[:space:]]+l(i|í|Í)quido|lucro_liquido|lucroLiquido|margem_liquida|margemLiquida' "$RAIZ"
echo "(arquivos em migrations/ são históricos: não editar)"

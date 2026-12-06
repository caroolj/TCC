#!/bin/bash
# uso: mutate4.sh NOME arquivo.sql 'trecho_original' 'trecho_novo'   (ou SQL extra: arquivo "-" e trecho_novo = SQL)
# aplica 01-09 (com a sabotagem no arquivo indicado) e roda t_f; compara com o esperado (ignora 29/29b: dependem dos docs)
N=$1; FILE=$2; OLD=$3; NEW=$4; DB=mut_${N,,}
cd /home/claude/test
P="psql -h /tmp/pgtest -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
rm -rf /tmp/mig_$N; mkdir /tmp/mig_$N; cp /mnt/user-data/outputs/supabase/migrations/*.sql /tmp/mig_$N/
if [ "$FILE" != "-" ]; then
python3 - "$N" "$FILE" "$OLD" "$NEW" <<'PY'
import sys
n,f,old,new=sys.argv[1:5]
p=f"/tmp/mig_{n}/{f}"
s=open(p,encoding='utf-8').read()
if old not in s: print("TRECHO NAO ENCONTRADO"); sys.exit(3)
open(p,'w',encoding='utf-8').write(s.replace(old,new,1))
PY
[ $? -eq 3 ] && { echo "MUTACAO $N: TRECHO NAO ENCONTRADO (mutação inválida)"; exit 0; }
fi
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
$P -d $DB -f 00_harness.sql; $P -d $DB -f seed.sql
for f in /tmp/mig_$N/0[1-9]*.sql; do $P -d $DB -f $f >/dev/null 2>&1; done
[ "$FILE" == "-" ] && $P -d $DB -c "$NEW"
TESTDB=$DB python3 run_all.py t_f > mut_$N.log 2>&1
grep -q "^TOTAL" mut_$N.log || { echo "MUTACAO $N: CRASH/INTERRUPCAO -> detectada ($(grep -m1 -i 'error' mut_$N.log | cut -c1-100))"; exit 0; }
F=$(grep '^FAIL' mut_$N.log | grep -v ' 29 \| 29b ' | awk '{print $2}' | tr '\n' ' ')
[ -n "$F" ] && echo "MUTACAO $N: DETECTADA -> falharam: $(echo $F | cut -c1-120)" || echo "MUTACAO $N: *** NAO DETECTADA ***"

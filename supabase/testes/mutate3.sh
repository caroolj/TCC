#!/bin/bash
# uso: mutate2.sh nome "SQL de sabotagem"  (roda só t_e, após migrations 01-06)
N=$1; SQL=$2; DB=mut_${N,,}
cd /home/claude/test
P="psql -h /tmp/pgtest -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
$P -d $DB -f 00_harness.sql; $P -d $DB -f seed.sql
for f in /mnt/user-data/outputs/supabase/migrations/0[1-7]*.sql; do $P -d $DB -f $f >/dev/null 2>&1; done
$P -d $DB -c "$SQL"
TESTDB=$DB python3 run_all.py t_e > mut_$N.log 2>&1
grep -q "^TOTAL" mut_$N.log || { echo "MUTACAO $N: CRASH ($(grep -m1 -i 'error' mut_$N.log | cut -c1-120)) -> detectada por interrupção"; exit 0; }
echo "MUTACAO $N: $(grep -c '^FAIL' mut_$N.log) testes falharam -> $(grep '^FAIL' mut_$N.log | awk '{print $2}' | tr '\n' ' ' | cut -c1-160)"

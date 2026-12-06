#!/bin/bash
set -e
cd /home/claude/test
P="psql -h /tmp/pgtest -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists t0" -c "create database t0" 2>/dev/null
$P -d t0 -f 00_harness.sql
$P -d t0 -f seed.sql
./snap.sh snap_antes.txt
for f in /mnt/user-data/outputs/supabase/migrations/0[1-9]*.sql; do $P -d t0 -f $f 2>&1 | grep -v NOTIFY || true; done
python3 run_all.py t_a t_b t_c t_d t_e t_f > log_testes.txt 2>&1 || true
./snap.sh snap_depois.txt
tail -3 log_testes.txt
echo "--- ETAPA B: migrations 01-11 (DRE com Encomendas + compra de insumo novo) ---"
$P -d postgres -c "drop database if exists t1" -c "create database t1" 2>/dev/null
$P -d t1 -f 00_harness.sql
$P -d t1 -f seed.sql
for f in /mnt/user-data/outputs/supabase/migrations/[01][0-9]*.sql; do $P -d t1 -f $f 2>&1 | grep -v NOTIFY || true; done
TESTDB=t1 python3 run_all.py t_a t_b t_c t_d t_e t_f t_g t_h > log_testes_B.txt 2>&1 || true
tail -3 log_testes_B.txt
grep "^FAIL" log_testes_B.txt | head -20
if diff snap_antes.txt snap_depois.txt >/dev/null; then echo "IMPRESSAO DIGITAL: IDENTICA"; else echo "IMPRESSAO DIGITAL: DIFERENTE"; diff snap_antes.txt snap_depois.txt; fi

#!/bin/bash
# Mutacoes da migration 11 (compra de insumo novo). Cada mutante deve ser detectado por t_h.py.
cd /home/claude/test
P="psql -h /tmp/pgtest -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
M=/mnt/user-data/outputs/supabase/migrations/11_compra_insumo_novo.sql
muta() {
  python3 - "$M" "$3" "$4" > /tmp/m11_$1.sql <<'PY' || { echo "M$1 ($2): PADRAO NAO ENCONTRADO"; return; }
import sys
s=open(sys.argv[1],encoding='utf-8').read(); old=sys.argv[2]; new=sys.argv[3]
assert old in s
print(s.replace(old,new,1))
PY
  $P -d t1 -f /tmp/m11_$1.sql >/dev/null 2>&1 || { echo "M$1 ($2): MUTANTE INVALIDO"; $P -d t1 -f $M >/dev/null 2>&1; return; }
  TESTDB=t1 python3 run_all.py t_h > mut11_M$1.log 2>&1
  f=$(grep -c "^FAIL" mut11_M$1.log); e=$(grep -c "Traceback" mut11_M$1.log)
  if [ "$f" -gt 0 ] || [ "$e" -gt 0 ]; then echo "M$1 ($2): DETECTADO (falhas=$f)"; else echo "M$1 ($2): NAO DETECTADO"; fi
}
muta 60 "atualiza estoque de novo na compra (dobra a quantidade)" "    false, p_observacoes, p_chave_idempotencia);" "    true, p_observacoes, p_chave_idempotencia);"
# M61: sem historico de estoque (envolve o INSERT em "if false") - gerado por python por causa do texto multilinha
python3 - <<'PY'
s=open('/mnt/user-data/outputs/supabase/migrations/11_compra_insumo_novo.sql',encoding='utf-8').read()
i=s.index('  insert into public.estoque_movimentacoes'); j=s.index("true));",i)+len("true));")
open('/tmp/m11_61.sql','w',encoding='utf-8').write(s[:i]+'  if false then\n'+s[i:j]+'\n  end if;'+s[j:])
PY
$P -d t1 -f /tmp/m11_61.sql >/dev/null 2>&1 || echo "M61: MUTANTE INVALIDO"
TESTDB=t1 python3 run_all.py t_h > mut11_M61.log 2>&1
[ "$(grep -c '^FAIL' mut11_M61.log)" -gt 0 ] && echo "M61 (sem historico de estoque): DETECTADO" || echo "M61 (sem historico de estoque): NAO DETECTADO"
muta 62 "sem checagem de idempotencia" "    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then" "    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia and false;
    if found then"
muta 63 "sem validar quantidade" "if p_quantidade is null or p_quantidade <= 0 then raise exception 'Informe a quantidade comprada (maior que zero).'; end if;" ""
muta 64 "sem validar unidade" "if p_unidade is null or p_unidade not in ('g', 'kg', 'ml', 'L', 'un') then" "if false then"
muta 65 "execução liberada para anon" "from public, anon;" "from public;"
muta 66 "minimo ignorado" "coalesce(p_estoque_minimo, 0))" "0)"
muta 67 "valor da saida dobrado" "    p_valor, v_est, p_quantidade, p_unidade, 'Compra de ' || v_nome" "    p_valor * 2, v_est, p_quantidade, p_unidade, 'Compra de ' || v_nome"
muta 68 "insumo criado para outro usuario (sem user_id correto)" "values (v_uid, v_nome, p_quantidade, p_unidade, p_valor, coalesce(p_estoque_minimo, 0))" "values (gen_random_uuid(), v_nome, p_quantidade, p_unidade, p_valor, coalesce(p_estoque_minimo, 0))"
muta 69 "sem trava de concorrencia" "    perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':compra_nova:' || p_chave_idempotencia, 0));" ""
$P -d t1 -f $M >/dev/null 2>&1; TESTDB=t1 python3 run_all.py t_h 2>&1 | tail -1

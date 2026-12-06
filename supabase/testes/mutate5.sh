#!/bin/bash
# Mutacoes da migration 10 (DRE com Encomendas). Cada mutante deve ser detectado por t_g.py.
cd /home/claude/test
P="psql -h /tmp/pgtest -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
M10=/mnt/user-data/outputs/supabase/migrations/10_dre_inclui_encomendas.sql
muta() { # id descricao python_replace_old python_replace_new
  python3 - "$M10" "$3" "$4" > /tmp/m10_$1.sql <<'PY'
import sys
s=open(sys.argv[1],encoding='utf-8').read(); old=sys.argv[2].encode().decode('unicode_escape') if False else sys.argv[2]; new=sys.argv[3]
assert old in s, "padrao nao encontrado: "+old[:60]
print(s.replace(old,new,1))
PY
  [ $? -ne 0 ] && { echo "M$1 ($2): PADRAO NAO ENCONTRADO"; return; }
  $P -d t1 -f /tmp/m10_$1.sql >/dev/null 2>&1 || { echo "M$1 ($2): MUTANTE INVALIDO (SQL nao aplicou)"; $P -d t1 -f $M10 >/dev/null 2>&1; return; }
  TESTDB=t1 python3 run_all.py t_g > mut10_M$1.log 2>&1
  f=$(grep -c "^FAIL" mut10_M$1.log); e=$(grep -c "Traceback" mut10_M$1.log)
  if [ "$f" -gt 0 ] || [ "$e" -gt 0 ]; then echo "M$1 ($2): DETECTADO (falhas=$f, erro=$e)"; else echo "M$1 ($2): NAO DETECTADO"; fi
}
muta 40 "status 'entregue' removido do faturamento de encomendas" "  where e.user_id = auth.uid()
    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)" "  where e.user_id = auth.uid()
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)"
muta 43 "dre_periodo não soma custo das encomendas" "v_var := coalesce(v_var, 0) + coalesce(v_var_e, 0);" "v_var := coalesce(v_var, 0);"
muta 44 "dre_periodo não soma faturamento das encomendas" "v_fat := coalesce(v_fat, 0) + coalesce(v_fat_e, 0);" "v_fat := coalesce(v_fat, 0);"
muta 45 "dre_periodo não soma quantidade" "v_qtd := coalesce(v_qtd, 0) + coalesce(v_qtd_e, 0);" "v_qtd := coalesce(v_qtd, 0);"
muta 46 "faturamento de encomendas sem filtro de usuario" "  from encomendas e
  join encomenda_itens ei on ei.encomenda_id = e.id and ei.user_id = e.user_id
  where e.user_id = auth.uid()
    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)" "  from encomendas e
  join encomenda_itens ei on ei.encomenda_id = e.id and ei.user_id = e.user_id
  where e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)"
muta 48 "contagem inflada por join com itens" "  select count(*)
    into v_qtd
  from encomendas e
  where e.user_id" "  select count(*)
    into v_qtd
  from encomendas e join encomenda_itens ei2 on ei2.encomenda_id = e.id
  where e.user_id"
muta 50 "custo de encomendas usa preco_unitario no lugar de custo da ficha" "select coalesce(sum(ei.quantidade * vc.custo_total), 0)
    into v_var
  from encomendas e" "select coalesce(sum(ei.quantidade * ei.preco_unitario), 0)
    into v_var
  from encomendas e"
muta 51 "faturamento de encomendas usa só 1o item (sem soma)" "select coalesce(sum(ei.subtotal), 0)
    into v_fat" "select coalesce(max(ei.subtotal), 0)
    into v_fat"
muta 41 "faturamento_periodo ignora encomendas" "      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim
  ), vendas as (" "      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim and false
  ), vendas as ("
muta 47 "data em UTC (sem fuso de São Paulo) no faturamento de encomendas" "    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)" "    and (e.entregue_em at time zone 'UTC')::date between p_inicio and p_fim;

  select count(*)"
muta 49 "insumos_giro ignora encomendas" "      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim
  )
  select e.id" "      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim and false
  )
  select e.id"
muta 52 "status entregue exigido apenas via entregue_em (mutante equivalente esperado)" "    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)" "    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)"
# restaura a migration correta
$P -d t1 -f $M10 >/dev/null 2>&1
TESTDB=t1 python3 run_all.py t_g 2>&1 | tail -1

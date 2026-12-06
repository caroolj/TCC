#!/bin/bash
# uso: snap.sh arquivo_saida
P="psql -h /tmp/pgtest -p 54329 -U postgres -d t0 -At -F| -q"
{
 echo "## fingerprint"; $P -f fingerprint.sql
 echo "## DRE"
 for u in 11111111-1111-1111-1111-111111111111 22222222-2222-2222-2222-222222222222; do
  $P <<SQL
begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"$u"}',true) \g /dev/null
select '$u', faturamento, custos_variaveis, custos_fixos from dre_periodo('2027-01-01','2027-01-31');
commit;
SQL
 done
 echo "## conteudo das tabelas legadas (usuarios semeados)"
 for t in receitas estoque receita_ingredientes pedidos pedido_itens custos_fixos; do
  $P -c "select '$t', count(*), md5(coalesce(string_agg(x::text,'|' order by x::text),'')) from $t x where x.user_id in ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')"
 done
} > "$1"

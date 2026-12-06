CREATE OR REPLACE FUNCTION public.dre_periodo(p_inicio date, p_fim date)
 RETURNS TABLE(faturamento numeric, custos_variaveis numeric, custos_fixos numeric, lucro_liquido numeric, margem_liquida numeric, pedidos_pagos bigint, meses_equivalentes numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_fat numeric; v_var numeric; v_qtd bigint;
  v_mensal numeric; v_meses numeric; v_fixo numeric;
begin
  if p_fim < p_inicio then raise exception 'Período inválido'; end if;

  select coalesce(sum(coalesce(p.total_venda, p.valor_total, 0)), 0), count(*)
    into v_fat, v_qtd
  from pedidos p
  where p.user_id = auth.uid()
    and lower(p.status) = 'entregue'
    and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim;

  select coalesce(sum(pi.quantidade * vc.custo_total), 0)
    into v_var
  from pedidos p
  join pedido_itens pi on pi.pedido_id = p.id
  join vw_custo_receita vc on vc.receita_id = pi.receita_id and vc.user_id = auth.uid()
  where p.user_id = auth.uid()
    and lower(p.status) = 'entregue'
    and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim;

  select coalesce(sum(valor), 0) into v_mensal
  from custos_fixos where user_id = auth.uid();

  select coalesce(sum(
    (least(p_fim, (g.m + interval '1 month' - interval '1 day')::date)
       - greatest(p_inicio, g.m::date) + 1)::numeric
    / extract(day from (g.m + interval '1 month' - interval '1 day'))::numeric
  ), 0) into v_meses
  from generate_series(
    date_trunc('month', p_inicio::timestamp),
    date_trunc('month', p_fim::timestamp),
    interval '1 month') as g(m);

  v_fixo := round(v_mensal * v_meses, 2);
  v_fat := round(v_fat, 2);
  v_var := round(v_var, 2);

  return query select
    v_fat, v_var, v_fixo,
    v_fat - v_var - v_fixo,
    case when v_fat > 0 then round((v_fat - v_var - v_fixo) / v_fat * 100, 2) end,
    v_qtd, round(v_meses, 2);
end $function$;

CREATE OR REPLACE FUNCTION public.faturamento_periodo(p_inicio date, p_fim date, p_agrupamento text DEFAULT 'day'::text)
 RETURNS TABLE(periodo date, faturamento numeric, pedidos bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if p_agrupamento not in ('day','week','month') then
    raise exception 'Agrupamento inválido: use day, week ou month';
  end if;
  return query
  with serie as (
    select generate_series(
      date_trunc(p_agrupamento, p_inicio::timestamp),
      p_fim::timestamp,
      ('1 ' || p_agrupamento)::interval)::date as periodo
  ), vendas as (
    select date_trunc(p_agrupamento, timezone('America/Sao_Paulo', p.entregue_em))::date as periodo,
           sum(coalesce(p.total_venda, p.valor_total, 0)) as fat,
           count(*) as qtd
    from pedidos p
    where p.user_id = auth.uid()
      and lower(p.status) = 'entregue'
      and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim
    group by 1
  )
  select s.periodo, coalesce(v.fat, 0)::numeric, coalesce(v.qtd, 0)::bigint
  from serie s left join vendas v on v.periodo = s.periodo
  order by s.periodo;
end $function$;

CREATE OR REPLACE FUNCTION public.insumos_giro(p_inicio date, p_fim date, p_limite integer DEFAULT 10)
 RETURNS TABLE(estoque_id uuid, nome text, unidade text, quantidade_consumida numeric, custo_consumido numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  return query
  select e.id, e.nome, e.unidade_medida,
    round(sum(pi.quantidade * ri.quantidade * public.fator_unidade(ri.unidade)
              / public.fator_unidade(e.unidade_medida)), 3),
    round(sum(pi.quantidade * ri.quantidade * public.fator_unidade(ri.unidade)
              * (e.preco_total / (e.quantidade * public.fator_unidade(e.unidade_medida)))), 2)
  from pedidos p
  join pedido_itens pi on pi.pedido_id = p.id
  join receita_ingredientes ri on ri.receita_id = pi.receita_id
  join estoque e on e.id = ri.estoque_id and e.user_id = auth.uid()
  where p.user_id = auth.uid()
    and lower(p.status) = 'entregue'
    and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim
    and e.quantidade > 0
    and public.familia_unidade(ri.unidade) is not null
    and public.familia_unidade(ri.unidade) = public.familia_unidade(e.unidade_medida)
  group by e.id, e.nome, e.unidade_medida
  order by 5 desc
  limit p_limite;
end $function$;

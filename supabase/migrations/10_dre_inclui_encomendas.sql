-- =====================================================================
-- DoceGestão · Migration 10 · ENCOMENDAS ENTREGUES PASSAM A ENTRAR NO DRE (Lucro Estimado)
--
-- Decisão do usuário: incluir as Encomendas no DRE. Antes, só Pedidos entravam.
-- Pré-requisito: migrations 01 a 09 aplicadas (a 08/09 não são exigidas pelo cálculo, mas são a
-- base do restante do Financeiro).
--
-- O QUE MUDA (somente funções; nenhuma tabela, linha, trigger ou migration antiga é alterada):
--  * dre_periodo        -> faturamento, custos variáveis e quantidade passam a somar Pedidos + Encomendas
--  * faturamento_periodo-> a série por dia/semana/mês passa a somar Pedidos + Encomendas
--  * insumos_giro       -> o consumo estimado de insumos passa a considerar também Encomendas
--  * NOVA dre_encomendas_periodo -> mostra só a parte das Encomendas (transparência/conferência)
-- Assinaturas e colunas de retorno são IDÊNTICAS às atuais (por isso CREATE OR REPLACE, sem DROP):
-- o app continua funcionando sem alteração. A coluna "pedidos_pagos" de dre_periodo e a coluna
-- "pedidos" de faturamento_periodo passam a contar Pedidos + Encomendas entregues.
--
-- CRITÉRIO DAS ENCOMENDAS (espelha o dos Pedidos):
--  * Entram: status = 'entregue', na data entregue_em (fuso America/Sao_Paulo) dentro do período.
--  * Faturamento: soma de encomenda_itens.subtotal (= fn_total_encomenda). Não é o valor recebido,
--    é o valor vendido, como no DRE de Pedidos. Devolução só existe em Encomenda cancelada, que não
--    entra; portanto não há desconto de devolução aqui.
--  * Custos variáveis: quantidade do item × custo_total de vw_custo_receita (ficha técnica), igual
--    aos Pedidos. Itens sem receita_id (descrição livre) contam no faturamento, mas não no custo.
--  * Encomenda cancelada, em andamento ou com entrega desfeita NÃO entra. Valor retido de sinal
--    em cancelamento NÃO entra (é decisão de negócio em aberto; ver docs).
--  * Custos fixos: inalterados (mesmo rateio proporcional por dias).
-- Pedido e Encomenda são tabelas distintas; um registro nunca é contado duas vezes.
-- Resultado continua sendo ESTIMATIVA ("Lucro Estimado"); não é saldo de caixa.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Parte das Encomendas isolada (leitura; respeita RLS e auth.uid())
-- ---------------------------------------------------------------------
create or replace function public.dre_encomendas_periodo(p_inicio date, p_fim date)
returns table(faturamento numeric, custos_variaveis numeric, encomendas_entregues bigint)
language plpgsql stable
set search_path to 'public'
as $function$
#variable_conflict use_column
declare v_fat numeric; v_var numeric; v_qtd bigint;
begin
  if p_fim < p_inicio then raise exception 'Período inválido'; end if;

  select coalesce(sum(ei.subtotal), 0)
    into v_fat
  from encomendas e
  join encomenda_itens ei on ei.encomenda_id = e.id and ei.user_id = e.user_id
  where e.user_id = auth.uid()
    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select count(*)
    into v_qtd
  from encomendas e
  where e.user_id = auth.uid()
    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  select coalesce(sum(ei.quantidade * vc.custo_total), 0)
    into v_var
  from encomendas e
  join encomenda_itens ei on ei.encomenda_id = e.id and ei.user_id = e.user_id
  join vw_custo_receita vc on vc.receita_id = ei.receita_id and vc.user_id = auth.uid()
  where e.user_id = auth.uid()
    and e.status = 'entregue'
    and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim;

  return query select round(v_fat, 2), round(v_var, 2), v_qtd;
end $function$;

-- ---------------------------------------------------------------------
-- 2. dre_periodo: mesma assinatura, mesmas colunas, mesma fórmula; faturamento/custo/quantidade
--    agora somam Pedidos + Encomendas. Custos fixos e meses_equivalentes: cópia fiel do original.
-- ---------------------------------------------------------------------
create or replace function public.dre_periodo(p_inicio date, p_fim date)
 returns table(faturamento numeric, custos_variaveis numeric, custos_fixos numeric, lucro_liquido numeric, margem_liquida numeric, pedidos_pagos bigint, meses_equivalentes numeric)
 language plpgsql
 stable
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_fat numeric; v_var numeric; v_qtd bigint;
  v_fat_e numeric; v_var_e numeric; v_qtd_e bigint;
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

  -- Encomendas entregues (migration 10)
  select e.faturamento, e.custos_variaveis, e.encomendas_entregues
    into v_fat_e, v_var_e, v_qtd_e
  from public.dre_encomendas_periodo(p_inicio, p_fim) e;

  v_fat := coalesce(v_fat, 0) + coalesce(v_fat_e, 0);
  v_var := coalesce(v_var, 0) + coalesce(v_var_e, 0);
  v_qtd := coalesce(v_qtd, 0) + coalesce(v_qtd_e, 0);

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

-- ---------------------------------------------------------------------
-- 3. faturamento_periodo: série agrupada; "pedidos" passa a contar Pedidos + Encomendas entregues
-- ---------------------------------------------------------------------
create or replace function public.faturamento_periodo(p_inicio date, p_fim date, p_agrupamento text default 'day'::text)
 returns table(periodo date, faturamento numeric, pedidos bigint)
 language plpgsql
 stable
 set search_path to 'public'
as $function$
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
  ), eventos as (
    select timezone('America/Sao_Paulo', p.entregue_em)::date as dia,
           coalesce(p.total_venda, p.valor_total, 0) as valor
    from pedidos p
    where p.user_id = auth.uid()
      and lower(p.status) = 'entregue'
      and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim
    union all
    select timezone('America/Sao_Paulo', e.entregue_em)::date as dia,
           (select coalesce(sum(ei.subtotal), 0) from encomenda_itens ei
             where ei.encomenda_id = e.id and ei.user_id = e.user_id) as valor
    from encomendas e
    where e.user_id = auth.uid()
      and e.status = 'entregue'
      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim
  ), vendas as (
    select date_trunc(p_agrupamento, ev.dia::timestamp)::date as periodo,
           sum(ev.valor) as fat,
           count(*) as qtd
    from eventos ev
    group by 1
  )
  select s.periodo, coalesce(v.fat, 0)::numeric, coalesce(v.qtd, 0)::bigint
  from serie s left join vendas v on v.periodo = s.periodo
  order by s.periodo;
end $function$;

-- ---------------------------------------------------------------------
-- 4. insumos_giro: consumo estimado considera itens de Pedidos e de Encomendas entregues
--    (mesma conta do original: quantidade do item × quantidade da ficha técnica, convertida)
-- ---------------------------------------------------------------------
create or replace function public.insumos_giro(p_inicio date, p_fim date, p_limite integer default 10)
 returns table(estoque_id uuid, nome text, unidade text, quantidade_consumida numeric, custo_consumido numeric)
 language plpgsql
 stable
 set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  return query
  with itens as (
    select pi.receita_id as receita_id, pi.quantidade::numeric as quantidade
    from pedidos p
    join pedido_itens pi on pi.pedido_id = p.id
    where p.user_id = auth.uid()
      and lower(p.status) = 'entregue'
      and timezone('America/Sao_Paulo', p.entregue_em)::date between p_inicio and p_fim
    union all
    select ei.receita_id as receita_id, ei.quantidade::numeric as quantidade
    from encomendas e
    join encomenda_itens ei on ei.encomenda_id = e.id and ei.user_id = e.user_id
    where e.user_id = auth.uid()
      and e.status = 'entregue'
      and timezone('America/Sao_Paulo', e.entregue_em)::date between p_inicio and p_fim
  )
  select e.id, e.nome, e.unidade_medida,
    round(sum(it.quantidade * ri.quantidade * public.fator_unidade(ri.unidade)
              / public.fator_unidade(e.unidade_medida)), 3),
    round(sum(it.quantidade * ri.quantidade * public.fator_unidade(ri.unidade)
              * (e.preco_total / (e.quantidade * public.fator_unidade(e.unidade_medida)))), 2)
  from itens it
  join receita_ingredientes ri on ri.receita_id = it.receita_id
  join estoque e on e.id = ri.estoque_id and e.user_id = auth.uid()
  where e.quantidade > 0
    and public.familia_unidade(ri.unidade) is not null
    and public.familia_unidade(ri.unidade) = public.familia_unidade(e.unidade_medida)
  group by e.id, e.nome, e.unidade_medida
  order by 5 desc
  limit p_limite;
end $function$;

-- ---------------------------------------------------------------------
-- 5. Permissões (funções já existentes mantêm as que têm; só a nova é restringida)
-- ---------------------------------------------------------------------
revoke all on function public.dre_encomendas_periodo(date, date) from public, anon;
grant execute on function public.dre_encomendas_periodo(date, date) to authenticated;

commit;
notify pgrst, 'reload schema';

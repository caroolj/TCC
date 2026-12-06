-- Simula o essencial do Supabase + schema pré-existente do app (para testes locais)
create schema if not exists auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claim.sub', true),
         (nullif(current_setting('request.jwt.claims', true),'')::jsonb ->> 'sub')),'')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- ===== objetos preexistentes (reconstruídos do CSV de schema; DRE/custo = equivalentes de teste) =====
create table public.receitas (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid(),
  nome text, rendimento numeric, custo_operacional numeric, margem_lucro numeric, preco_sugerido numeric,
  created_at timestamptz default now(), preco_venda numeric);
create table public.estoque (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid(),
  nome text, quantidade numeric, unidade_medida text, preco_total numeric, estoque_minimo numeric, created_at timestamptz default now());
create table public.receita_ingredientes (id uuid primary key default gen_random_uuid(), receita_id uuid references receitas(id),
  estoque_id uuid references estoque(id), created_at timestamptz default now(), quantidade numeric, unidade text, user_id uuid);
create table public.pedidos (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid(),
  cliente_nome text, cliente_telefone text, endereco_entrega text, tipo_entrega text, status_pagamento text, status_pedido text,
  valor_total numeric, observacoes text, created_at timestamptz default now(), total_venda numeric, data_entrega text,
  contato text, forma_entrega text, status text, entregue_em timestamptz, entrega_em timestamptz);
create table public.pedido_itens (id uuid primary key default gen_random_uuid(), pedido_id uuid references pedidos(id) on delete cascade,
  receita_id uuid, quantidade numeric, preco_unitario numeric, user_id uuid);

-- triggers REAIS de pedidos (texto idêntico ao V2.csv do banco do usuário)
CREATE OR REPLACE FUNCTION public.pedidos_set_entregue_em()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if lower(new.status) = 'entregue' then
    if tg_op = 'INSERT' then
      new.entregue_em := coalesce(new.entregue_em, now());
    elsif lower(coalesce(old.status, '')) <> 'entregue' then
      new.entregue_em := now();
    elsif new.entregue_em is null then
      new.entregue_em := coalesce(old.entregue_em, now());
    end if;
  else
    new.entregue_em := null;
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.pedidos_validar_transicao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  fluxo text[] := array['recebido','confirmado','em_producao','pronto_entrega','entregue'];
  i_old int := array_position(fluxo, old.status);
  i_new int := array_position(fluxo, new.status);
begin
  if old.status = 'entregue' then
    if new.status = 'pronto_entrega' then return new; end if;  -- desfazer entrega
    raise exception 'Pedido já entregue. Para corrigir, use "Desfazer entrega".';
  end if;
  if old.status = 'cancelado' then
    if new.status = 'recebido' then return new; end if;        -- reativar pedido
    raise exception 'Pedido cancelado. Para retomá-lo, use "Reativar pedido".';
  end if;
  if new.status = 'cancelado' then return new; end if;
  if i_old is not null and i_new is not null and abs(i_new - i_old) = 1 then
    return new;
  end if;
  raise exception 'Transição não permitida: de "%" para "%". Avance uma etapa por vez.', old.status, new.status;
end $function$;
create trigger pedidos_set_entregue_em_trg before insert or update on public.pedidos for each row execute function public.pedidos_set_entregue_em();
create trigger pedidos_validar_transicao_trg before update of status on public.pedidos for each row when (old.status is distinct from new.status) execute function public.pedidos_validar_transicao();

create table public.custos_fixos (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid(),
  nome text, categoria text, valor numeric, frequencia text default 'mensal', created_at timestamptz default now(),
  constraint custos_fixos_categoria_check check (categoria in ('agua','luz','gas','aluguel','pro_labore','outros')),
  constraint custos_fixos_frequencia_check check (frequencia = 'mensal'),
  constraint custos_fixos_valor_check check (valor >= 0));
-- funcoes de unidade que JA existem no banco real (assinatura u text); aqui, equivalentes de teste
create function public.familia_unidade(u text) returns text language sql immutable as $$
  select case lower(btrim(u)) when 'g' then 'massa' when 'kg' then 'massa' when 'mg' then 'massa'
    when 'ml' then 'volume' when 'l' then 'volume' when 'un' then 'unidade' when 'unidade' then 'unidade' else null end $$;
create function public.fator_unidade(u text) returns numeric language sql immutable as $$
  select case lower(btrim(u)) when 'g' then 1 when 'kg' then 1000 when 'mg' then 0.001
    when 'ml' then 1 when 'l' then 1000 when 'un' then 1 when 'unidade' then 1 else null end $$;
create view public.vw_custo_receita with (security_invoker=on) as
  select r.id as receita_id, r.user_id, coalesce(r.custo_operacional,0) as custo_total from public.receitas r;
-- DRE REAL (copiado literalmente da consulta executada no Supabase do usuario: dre_periodo, faturamento_periodo, insumos_giro)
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

do $$ declare t text; begin
 foreach t in array array['receitas','estoque','receita_ingredientes','pedidos','pedido_itens','custos_fixos'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy own_all on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',t);
 end loop; end $$;
-- receita_ingredientes.user_id é nullable no real; política simples aqui

-- =====================================================================
-- DoceGestão · Migration 04 · PAGAMENTOS, DEVOLUÇÕES E VIEWS
-- Livro de lançamentos: nada é apagado; correção = anulação com motivo.
-- Recebido, devolvido, retido e saldo são SEMPRE calculados (nunca armazenados).
-- Não toca no Financeiro/DRE atual (que seguem lendo "pedidos").
-- =====================================================================
begin;

create table public.pagamentos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  encomenda_id  uuid not null,
  tipo          text not null,
  forma         text not null,
  valor         numeric(14,2) not null,
  data_pagamento timestamptz not null default now(),
  observacoes   text,
  chave_idempotencia text,
  created_at    timestamptz not null default now(),
  anulado_em    timestamptz,
  anulado_por   uuid,
  anulado_motivo text,
  constraint pagamentos_fk foreign key (encomenda_id, user_id)
    references public.encomendas (id, user_id) on delete cascade,
  constraint pagamentos_tipo_ck  check (tipo in ('sinal','antecipado','complementar','final')),
  constraint pagamentos_forma_ck check (forma in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro')),
  constraint pagamentos_valor_ck check (valor > 0),
  constraint pagamentos_anulacao_ck check (
    (anulado_em is null and anulado_por is null and anulado_motivo is null)
 or (anulado_em is not null and anulado_por is not null and btrim(coalesce(anulado_motivo,'')) <> ''))
);
create unique index pagamentos_chave_uk on public.pagamentos (user_id, chave_idempotencia)
  where chave_idempotencia is not null;
create index pagamentos_enc_idx on public.pagamentos (encomenda_id);

create table public.devolucoes (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  encomenda_id  uuid not null,
  forma         text not null,
  valor         numeric(14,2) not null,
  data_devolucao timestamptz not null default now(),
  observacoes   text,
  chave_idempotencia text,
  created_at    timestamptz not null default now(),
  anulado_em    timestamptz,
  anulado_por   uuid,
  anulado_motivo text,
  constraint devolucoes_fk foreign key (encomenda_id, user_id)
    references public.encomendas (id, user_id) on delete cascade,
  constraint devolucoes_forma_ck check (forma in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro')),
  constraint devolucoes_valor_ck check (valor > 0),
  constraint devolucoes_anulacao_ck check (
    (anulado_em is null and anulado_por is null and anulado_motivo is null)
 or (anulado_em is not null and anulado_por is not null and btrim(coalesce(anulado_motivo,'')) <> ''))
);
create unique index devolucoes_chave_uk on public.devolucoes (user_id, chave_idempotencia)
  where chave_idempotencia is not null;
create index devolucoes_enc_idx on public.devolucoes (encomenda_id);

-- ---------------------------------------------------------------------
-- Funções de cálculo (fonte única da verdade)
-- ---------------------------------------------------------------------
create or replace function public.fn_total_encomenda(p_enc uuid)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(subtotal), 0) from public.encomenda_itens where encomenda_id = p_enc $$;

create or replace function public.fn_recebido(p_enc uuid)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(valor), 0) from public.pagamentos where encomenda_id = p_enc and anulado_em is null $$;

create or replace function public.fn_devolvido(p_enc uuid)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(valor), 0) from public.devolucoes where encomenda_id = p_enc and anulado_em is null $$;

-- previsão vigente = último evento de previsão; NULL se encerrada ou nunca definida
create or replace function public.fn_previsao_atual(p_enc uuid)
returns numeric language sql stable set search_path = public as $$
  select case when h.evento = 'devolucao_prevista_encerrada' then null else h.valor end
    from public.encomenda_historico h
   where h.encomenda_id = p_enc
     and h.evento in ('devolucao_prevista_definida','devolucao_prevista_alterada',
                      'devolucao_prevista_encerrada','devolucao_prevista_ajustada')
   order by h.seq desc limit 1 $$;

-- ---------------------------------------------------------------------
-- Triggers de defesa (valem mesmo se alguém chamar o banco sem passar pela RPC)
-- ---------------------------------------------------------------------
create or replace function public.pagamentos_antes_insert()
returns trigger language plpgsql set search_path = public as $$
declare v_status text; v_total numeric;
begin
  select status into v_status from public.encomendas
   where id = new.encomenda_id and user_id = new.user_id for update;
  if v_status = 'cancelada' then
    raise exception 'Não é possível registrar recebimento em encomenda cancelada.';
  end if;
  v_total := public.fn_total_encomenda(new.encomenda_id);
  if v_total <= 0 then
    raise exception 'A encomenda não possui valor para receber.';
  end if;
  if public.fn_recebido(new.encomenda_id) + new.valor > v_total then
    raise exception 'O valor excede o saldo da encomenda.';
  end if;
  if new.anulado_em is not null then
    raise exception 'Um pagamento não pode nascer anulado.';
  end if;
  return new;
end $$;

create or replace function public.lancamento_antes_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if to_jsonb(new) - 'anulado_em' - 'anulado_por' - 'anulado_motivo'
     is distinct from to_jsonb(old) - 'anulado_em' - 'anulado_por' - 'anulado_motivo' then
    raise exception 'Lançamentos financeiros não podem ser editados; apenas anulados.';
  end if;
  if old.anulado_em is not null then
    raise exception 'Lançamento já anulado.';
  end if;
  return new;
end $$;

create or replace function public.pagamentos_depois_anulacao()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.anulado_em is not null and old.anulado_em is null then
    perform 1 from public.encomendas where id = new.encomenda_id and user_id = new.user_id for update;
    if public.fn_recebido(new.encomenda_id) < public.fn_devolvido(new.encomenda_id) then
      raise exception 'Não é possível anular: o valor devolvido ficaria maior que o recebido.';
    end if;
  end if;
  return null;
end $$;

create or replace function public.devolucoes_antes_insert()
returns trigger language plpgsql set search_path = public as $$
declare v_status text;
begin
  select status into v_status from public.encomendas
   where id = new.encomenda_id and user_id = new.user_id for update;
  if v_status is distinct from 'cancelada' then
    raise exception 'Devolução só pode ser registrada em encomenda cancelada.';
  end if;
  if new.anulado_em is not null then
    raise exception 'Uma devolução não pode nascer anulada.';
  end if;
  if public.fn_devolvido(new.encomenda_id) + new.valor > public.fn_recebido(new.encomenda_id) then
    raise exception 'O total devolvido não pode ultrapassar o total recebido.';
  end if;
  return new;
end $$;

create trigger trg_pagamentos_ins before insert on public.pagamentos
  for each row execute function public.pagamentos_antes_insert();
create trigger trg_pagamentos_upd before update on public.pagamentos
  for each row execute function public.lancamento_antes_update();
create trigger trg_pagamentos_anul after update on public.pagamentos
  for each row execute function public.pagamentos_depois_anulacao();
create trigger trg_devolucoes_ins before insert on public.devolucoes
  for each row execute function public.devolucoes_antes_insert();
create trigger trg_devolucoes_upd before update on public.devolucoes
  for each row execute function public.lancamento_antes_update();

-- trigger dos itens (função criada na migration 03)
create trigger trg_encomenda_itens_valida before insert or update or delete on public.encomenda_itens
  for each row execute function public.itens_valida();

-- ---------------------------------------------------------------------
-- Segurança
-- ---------------------------------------------------------------------
alter table public.pagamentos enable row level security;
alter table public.devolucoes enable row level security;
create policy pagamentos_select_own on public.pagamentos
  for select to authenticated using ((select auth.uid()) = user_id);
create policy devolucoes_select_own on public.devolucoes
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.pagamentos, public.devolucoes from anon;
revoke insert, update, delete, truncate on table public.pagamentos, public.devolucoes from authenticated;

-- ---------------------------------------------------------------------
-- VIEWS (security_invoker: respeitam a RLS de quem consulta)
-- ---------------------------------------------------------------------
create or replace view public.vw_encomendas_resumo with (security_invoker = on) as
select
  e.id, e.user_id, e.numero, e.numero_visual,
  e.cliente_id, e.cliente_nome_snapshot, e.cliente_telefone_snapshot,
  e.data_entrega, e.tipo_entrega, e.endereco_entrega, e.status, e.observacoes,
  e.entregue_em, e.cancelada_em, e.cancelamento_motivo, e.created_at,
  x.qtd_itens, x.total, x.recebido, x.devolvido,
  case when e.status = 'cancelada' then 0 else greatest(x.total - x.recebido, 0) end as saldo,
  case
    when e.status = 'cancelada' then
      case when x.recebido = 0 then 'sem_recebimento'
           when x.devolvido = 0 then 'valor_retido'
           when x.devolvido >= x.recebido then 'devolvido_integral'
           else 'devolvido_parcial' end
    when x.recebido = 0 then 'sem_pagamento'
    when x.recebido < x.total then 'parcial'
    else 'quitada' end as situacao_financeira,
  case when e.status = 'cancelada' then x.recebido - x.devolvido end as retido,
  case when e.status = 'cancelada' then x.prevista end as devolucao_prevista,
  case when e.status = 'cancelada' and x.prevista is not null
       then greatest(least(x.prevista, x.recebido) - x.devolvido, 0) end as devolucao_pendente,
  case when e.status = 'cancelada'
       then x.recebido - least(greatest(coalesce(x.prevista, x.devolvido), x.devolvido), x.recebido) end as retido_previsto
from public.encomendas e
cross join lateral (
  select
    (select count(*) from public.encomenda_itens i where i.encomenda_id = e.id) as qtd_itens,
    (select coalesce(sum(i.subtotal), 0) from public.encomenda_itens i where i.encomenda_id = e.id) as total,
    (select coalesce(sum(p.valor), 0) from public.pagamentos p where p.encomenda_id = e.id and p.anulado_em is null) as recebido,
    (select coalesce(sum(d.valor), 0) from public.devolucoes d where d.encomenda_id = e.id and d.anulado_em is null) as devolvido,
    public.fn_previsao_atual(e.id) as prevista
) x;

create or replace view public.vw_movimentacoes_caixa with (security_invoker = on) as
select p.user_id, p.encomenda_id, e.numero_visual, 'recebimento'::text as movimento,
       p.id as lancamento_id, p.data_pagamento as data_movimento, p.valor as valor_assinado,
       p.forma, p.tipo as detalhe, p.observacoes as observacao
  from public.pagamentos p join public.encomendas e on e.id = p.encomenda_id
union all
select p.user_id, p.encomenda_id, e.numero_visual, 'estorno_recebimento',
       p.id, p.anulado_em, -p.valor, p.forma, p.tipo, p.anulado_motivo
  from public.pagamentos p join public.encomendas e on e.id = p.encomenda_id
 where p.anulado_em is not null
union all
select d.user_id, d.encomenda_id, e.numero_visual, 'devolucao',
       d.id, d.data_devolucao, -d.valor, d.forma, null, d.observacoes
  from public.devolucoes d join public.encomendas e on e.id = d.encomenda_id
union all
select d.user_id, d.encomenda_id, e.numero_visual, 'estorno_devolucao',
       d.id, d.anulado_em, d.valor, d.forma, null, d.anulado_motivo
  from public.devolucoes d join public.encomendas e on e.id = d.encomenda_id
 where d.anulado_em is not null;

create or replace view public.vw_clientes_resumo with (security_invoker = on) as
select
  c.id, c.user_id, c.nome, c.telefone, c.observacoes, c.ativo, c.arquivado_em, c.created_at,
  coalesce(a.qtd_encomendas, 0)  as qtd_encomendas,
  coalesce(a.qtd_abertas, 0)     as qtd_abertas,
  coalesce(a.total_encomendado, 0) as total_encomendado,
  coalesce(a.total_recebido_liquido, 0) as total_recebido_liquido,
  a.ultima_encomenda_em, a.proxima_entrega
from public.clientes c
left join lateral (
  select count(*) as qtd_encomendas,
         count(*) filter (where r.status not in ('entregue','cancelada')) as qtd_abertas,
         sum(r.total) filter (where r.status <> 'cancelada') as total_encomendado,
         sum(r.recebido - r.devolvido) as total_recebido_liquido,
         max(r.created_at) as ultima_encomenda_em,
         min(r.data_entrega) filter (where r.status not in ('entregue','cancelada')) as proxima_entrega
    from public.vw_encomendas_resumo r
   where r.cliente_id = c.id and r.user_id = c.user_id
) a on true;

revoke all on public.vw_encomendas_resumo, public.vw_movimentacoes_caixa, public.vw_clientes_resumo from anon;

commit;
notify pgrst, 'reload schema';

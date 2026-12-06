-- =====================================================================
-- DoceGestão · Migration 03 · ENCOMENDAS, ITENS E HISTÓRICO
-- Cria apenas objetos novos. Gravações em encomendas/itens/histórico só por RPC.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- ENCOMENDAS
-- ---------------------------------------------------------------------
create table public.encomendas (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  numero          integer not null,
  numero_visual   text generated always as ('#' || lpad(numero::text, 6, '0')) stored,
  cliente_id      uuid not null,
  cliente_nome_snapshot     text not null,
  cliente_telefone_snapshot text,
  data_entrega    timestamptz not null,
  tipo_entrega    text not null,
  endereco_entrega text,
  status          text not null default 'aguardando_confirmacao',
  observacoes     text,
  entregue_em     timestamptz,
  cancelada_em    timestamptz,
  cancelamento_motivo text,
  chave_idempotencia text,
  created_at      timestamptz not null default now(),

  constraint encomendas_id_user_uk unique (id, user_id),
  constraint encomendas_numero_uk  unique (user_id, numero),
  constraint encomendas_cliente_fk foreign key (cliente_id, user_id)
    references public.clientes (id, user_id) on delete restrict,
  constraint encomendas_tipo_ck   check (tipo_entrega in ('entrega','retirada')),
  constraint encomendas_status_ck check (status in
    ('aguardando_confirmacao','confirmada','em_producao','pronta','entregue','cancelada')),
  constraint encomendas_endereco_ck check (
    (tipo_entrega = 'entrega'  and endereco_entrega is not null and btrim(endereco_entrega) <> '')
 or (tipo_entrega = 'retirada' and endereco_entrega is null)),
  constraint encomendas_entregue_ck  check ((status = 'entregue') = (entregue_em is not null)),
  constraint encomendas_cancelada_ck check ((status = 'cancelada') = (cancelada_em is not null))
);
create unique index encomendas_chave_uk on public.encomendas (user_id, chave_idempotencia)
  where chave_idempotencia is not null;
create index encomendas_user_status_idx  on public.encomendas (user_id, status);
create index encomendas_user_entrega_idx on public.encomendas (user_id, data_entrega);
create index encomendas_cliente_idx      on public.encomendas (cliente_id);

-- ---------------------------------------------------------------------
-- ITENS
-- ---------------------------------------------------------------------
create table public.encomenda_itens (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  encomenda_id    uuid not null,
  receita_id      uuid references public.receitas (id) on delete set null,
  descricao       text not null,
  quantidade      numeric(12,3) not null,
  preco_unitario  numeric(12,2) not null,
  subtotal        numeric(14,2) generated always as (round(quantidade * preco_unitario, 2)) stored,
  custo_snapshot  numeric(14,4),
  custo_snapshot_em timestamptz,
  created_at      timestamptz not null default now(),
  constraint encomenda_itens_fk foreign key (encomenda_id, user_id)
    references public.encomendas (id, user_id) on delete cascade,
  constraint encomenda_itens_ck check (btrim(descricao) <> '' and quantidade > 0 and preco_unitario >= 0),
  constraint encomenda_itens_custo_ck check ((custo_snapshot is null) = (custo_snapshot_em is null))
);
create index encomenda_itens_enc_idx on public.encomenda_itens (encomenda_id);

-- ---------------------------------------------------------------------
-- HISTÓRICO (append-only)
-- ---------------------------------------------------------------------
create table public.encomenda_historico (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity,
  user_id        uuid not null references auth.users (id) on delete cascade,
  encomenda_id   uuid not null,
  evento         text not null,
  status_anterior text,
  status_novo    text,
  valor          numeric(14,2),
  motivo         text,
  dados          jsonb not null default '{}'::jsonb,
  ator           uuid default auth.uid(),
  created_at     timestamptz not null default clock_timestamp(),
  constraint encomenda_historico_fk foreign key (encomenda_id, user_id)
    references public.encomendas (id, user_id) on delete cascade,
  constraint encomenda_historico_evento_ck check (evento in (
    'criada','dados_alterados','itens_alterados','status_alterado','status_revertido',
    'entrega_desfeita','cancelada',
    'pagamento_registrado','pagamento_anulado',
    'devolucao_registrada','devolucao_anulada',
    'devolucao_prevista_definida','devolucao_prevista_alterada',
    'devolucao_prevista_encerrada','devolucao_prevista_ajustada'))
);
create index encomenda_historico_enc_idx on public.encomenda_historico (encomenda_id, seq);

-- ---------------------------------------------------------------------
-- TRIGGERS
-- ---------------------------------------------------------------------
create or replace function public.historico_somente_insercao()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'O histórico da encomenda não pode ser alterado ou apagado.';
end $$;
create trigger trg_historico_imutavel before update on public.encomenda_historico
  for each row execute function public.historico_somente_insercao();

-- campos imutáveis + status só via RPC + cancelada terminal
create or replace function public.encomendas_protege()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.user_id is distinct from old.user_id
     or new.numero is distinct from old.numero
     or new.cliente_id is distinct from old.cliente_id
     or new.cliente_nome_snapshot is distinct from old.cliente_nome_snapshot
     or new.cliente_telefone_snapshot is distinct from old.cliente_telefone_snapshot
     or new.created_at is distinct from old.created_at
     or new.chave_idempotencia is distinct from old.chave_idempotencia then
    raise exception 'Número, cliente, snapshots e proprietário da encomenda não podem ser alterados.';
  end if;
  if old.status = 'cancelada' then
    raise exception 'Encomenda cancelada é um estado final e não pode ser alterada.';
  end if;
  if new.status is distinct from old.status
     and coalesce(current_setting('app.rpc_status', true), '') <> '1' then
    raise exception 'O status da encomenda só pode ser alterado pelas funções do sistema.';
  end if;
  return new;
end $$;
create trigger trg_encomendas_protege before update on public.encomendas
  for each row execute function public.encomendas_protege();

-- itens: valida receita (mesmo dono) e bloqueia edição quando há pagamento ativo / entregue / cancelada
create or replace function public.itens_valida()
returns trigger language plpgsql set search_path = public as $$
declare v_enc uuid; v_user uuid; v_status text;
begin
  if tg_op = 'DELETE' then v_enc := old.encomenda_id; v_user := old.user_id;
  else v_enc := new.encomenda_id; v_user := new.user_id; end if;

  select status into v_status from public.encomendas where id = v_enc and user_id = v_user;
  if v_status is null then
    -- encomenda sendo removida em cascata (exclusão de conta): nada a validar
    return coalesce(new, old);
  end if;
  if v_status in ('entregue','cancelada') then
    raise exception 'Itens não podem ser alterados em encomenda %.', v_status;
  end if;
  if exists (select 1 from public.pagamentos p
              where p.encomenda_id = v_enc and p.user_id = v_user and p.anulado_em is null) then
    raise exception 'Os itens não podem ser alterados porque já existe pagamento ativo. Anule os pagamentos para liberar a edição.';
  end if;
  if tg_op <> 'DELETE' and new.receita_id is not null
     and not exists (select 1 from public.receitas r where r.id = new.receita_id and r.user_id = new.user_id) then
    raise exception 'Receita não encontrada para este usuário.';
  end if;
  return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------------
-- SEGURANÇA: RLS (somente leitura própria) + gravação exclusiva via RPC
-- ---------------------------------------------------------------------
alter table public.encomendas          enable row level security;
alter table public.encomenda_itens     enable row level security;
alter table public.encomenda_historico enable row level security;

create policy encomendas_select_own on public.encomendas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy encomenda_itens_select_own on public.encomenda_itens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy encomenda_historico_select_own on public.encomenda_historico
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.encomendas, public.encomenda_itens, public.encomenda_historico from anon;
revoke insert, update, delete, truncate on table
  public.encomendas, public.encomenda_itens, public.encomenda_historico from authenticated;

commit;
notify pgrst, 'reload schema';

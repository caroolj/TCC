-- =====================================================================
-- DoceGestão · Migration 01 · CLIENTES
-- Cadastro interno de cada confeiteiro. Clientes NÃO são usuários do app.
-- Cria apenas objetos novos. Não altera nenhuma tabela existente.
-- Executar em uma única execução no SQL Editor (tudo roda em transação:
-- se algo falhar, nada é aplicado).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Tabela
-- ---------------------------------------------------------------------
create table public.clientes (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid()
                references auth.users (id) on delete cascade,
  nome          text not null,
  telefone      text,
  -- dígitos do telefone: apoio para detectar possíveis duplicidades (sem bloquear cadastro)
  telefone_digitos text generated always as (regexp_replace(coalesce(telefone, ''), '\D', '', 'g')) stored,
  observacoes   text,
  ativo         boolean not null default true,
  arquivado_em  timestamptz,
  created_at    timestamptz not null default now(),

  constraint clientes_nome_preenchido_ck check (btrim(nome) <> ''),
  constraint clientes_arquivamento_ck
    check ((ativo and arquivado_em is null) or (not ativo and arquivado_em is not null)),
  -- base para chaves estrangeiras compostas (garantem que o cliente pertence ao mesmo usuário)
  constraint clientes_id_user_uk unique (id, user_id)
);

create index clientes_user_nome_idx     on public.clientes (user_id, lower(nome));
create index clientes_user_telefone_idx on public.clientes (user_id, telefone_digitos)
  where telefone_digitos <> '';

-- ---------------------------------------------------------------------
-- Funções de apoio (genéricas)
-- ---------------------------------------------------------------------
create or replace function public.impedir_troca_user_id()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'O proprietário (user_id) do registro não pode ser alterado.';
  end if;
  return new;
end $$;

create or replace function public.clientes_sync_arquivamento()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.ativo then
    new.arquivado_em := null;
  else
    new.arquivado_em := coalesce(new.arquivado_em, now());
  end if;
  return new;
end $$;

create trigger trg_clientes_a_user_id
  before update on public.clientes
  for each row execute function public.impedir_troca_user_id();

create trigger trg_clientes_b_arquivamento
  before insert or update on public.clientes
  for each row execute function public.clientes_sync_arquivamento();

-- ---------------------------------------------------------------------
-- Segurança (RLS): cada confeiteiro acessa somente os próprios clientes
-- ---------------------------------------------------------------------
alter table public.clientes enable row level security;

create policy clientes_select_own on public.clientes
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy clientes_insert_own on public.clientes
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy clientes_update_own on public.clientes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy clientes_delete_own on public.clientes
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.clientes from anon;
revoke truncate on table public.clientes from authenticated;

commit;

notify pgrst, 'reload schema';

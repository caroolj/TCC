-- =====================================================================
-- DoceGestão · Migration 02 · SEQUÊNCIAS POR USUÁRIO/MÓDULO
-- Numeração visual independente por confeiteiro e por módulo.
-- Contador transacional (não reaproveita números, mesmo se a encomenda for cancelada).
-- =====================================================================
begin;

create table public.sequencias_modulo (
  user_id       uuid not null references auth.users (id) on delete cascade,
  modulo        text not null,
  ultimo_numero integer not null default 0,
  primary key (user_id, modulo),
  constraint sequencias_modulo_ck check (btrim(modulo) <> '' and ultimo_numero >= 0)
);

alter table public.sequencias_modulo enable row level security;
-- Sem policies para authenticated: ninguém mexe no contador diretamente.
revoke all on table public.sequencias_modulo from anon, authenticated;

-- Só é chamada por outras funções SECURITY DEFINER. O UPDATE serializa chamadas concorrentes.
create or replace function public.proximo_numero_modulo(p_user_id uuid, p_modulo text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v integer;
begin
  insert into public.sequencias_modulo as s (user_id, modulo, ultimo_numero)
  values (p_user_id, p_modulo, 1)
  on conflict (user_id, modulo) do update set ultimo_numero = s.ultimo_numero + 1
  returning s.ultimo_numero into v;
  return v;
end $$;

revoke all on function public.proximo_numero_modulo(uuid, text) from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';

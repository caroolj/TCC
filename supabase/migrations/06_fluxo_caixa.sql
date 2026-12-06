-- =====================================================================
-- DoceGestão · Migration 06 · FLUXO DE CAIXA
-- Caixa = dinheiro EFETIVAMENTE recebido ou pago. Nada previsto entra aqui.
--
-- Arquitetura (decisão para não duplicar a fonte da verdade):
--   * Encomendas: o livro de lançamentos já existe (pagamentos/devolucoes).
--     NADA é copiado para o caixa. A visão vw_fluxo_caixa lê esse livro
--     (via vw_movimentacoes_caixa, da migration 04) -> cada recebimento ou
--     devolução aparece uma única vez, por construção.
--   * Pedidos e movimentos manuais: tabela própria `movimentacoes_caixa`
--     (livro somente-inserção; correção = anulação com motivo).
--   * Este arquivo NÃO altera pedidos, estoque, custos_fixos, DRE, encomendas,
--     pagamentos nem devolucoes. Só cria objetos novos.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Regras de domínio compartilhadas (tabela e RPCs usam a mesma fonte)
-- ---------------------------------------------------------------------
create or replace function public.fn_categoria_caixa_valida(p_natureza text, p_categoria text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select case p_natureza
    when 'entrada' then p_categoria in ('venda', 'outras_entradas')
    when 'saida'   then p_categoria in ('insumos', 'embalagens', 'agua', 'luz', 'gas', 'aluguel',
                                         'pro_labore', 'transporte', 'equipamentos', 'outras_saidas')
    else false end $$;

-- ---------------------------------------------------------------------
-- Tabela
-- ---------------------------------------------------------------------
create table public.movimentacoes_caixa (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  natureza           text not null,
  valor              numeric(14,2) not null,
  data_movimento     timestamptz not null default now(),
  descricao          text not null,
  categoria          text not null,
  forma              text,
  origem             text not null,
  -- vínculo com Pedido: FK simples (a tabela pedidos não tem chave composta e não será alterada).
  -- ON DELETE SET NULL: excluir um Pedido NÃO é bloqueado e NÃO apaga a movimentação; o nome do
  -- cliente fica gravado em pedido_cliente_snapshot para a história continuar legível.
  pedido_id          uuid references public.pedidos (id) on delete set null,
  pedido_cliente_snapshot text,
  observacoes        text,
  chave_idempotencia text,
  created_at         timestamptz not null default now(),
  anulado_em         timestamptz,
  anulado_por        uuid,
  anulado_motivo     text,
  constraint mov_caixa_natureza_ck  check (natureza in ('entrada', 'saida')),
  constraint mov_caixa_valor_ck     check (valor > 0 and valor = round(valor, 2)),
  constraint mov_caixa_descricao_ck check (btrim(descricao) <> '' and char_length(descricao) <= 200),
  constraint mov_caixa_categoria_ck check (public.fn_categoria_caixa_valida(natureza, categoria)),
  constraint mov_caixa_forma_ck     check (forma is null or forma in
    ('dinheiro', 'pix', 'cartao_debito', 'cartao_credito', 'transferencia', 'outro')),
  constraint mov_caixa_origem_ck    check (origem in ('manual', 'pedido')),
  constraint mov_caixa_origem_pedido_ck check (
       (origem = 'manual' and pedido_id is null and pedido_cliente_snapshot is null)
    or (origem = 'pedido' and natureza = 'entrada' and categoria = 'venda')),
  constraint mov_caixa_anulacao_ck check (
       (anulado_em is null and anulado_por is null and anulado_motivo is null)
    or (anulado_em is not null and anulado_por is not null and btrim(coalesce(anulado_motivo, '')) <> ''))
);
create unique index mov_caixa_chave_uk on public.movimentacoes_caixa (user_id, chave_idempotencia)
  where chave_idempotencia is not null;
create index mov_caixa_user_data_idx on public.movimentacoes_caixa (user_id, data_movimento desc);
create index mov_caixa_pedido_idx on public.movimentacoes_caixa (pedido_id) where pedido_id is not null;

-- ---------------------------------------------------------------------
-- Triggers de defesa (valem mesmo para quem tentar fugir das funções)
-- ---------------------------------------------------------------------
create or replace function public.mov_caixa_antes_insert()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare p record; v_total numeric; v_ja numeric;
begin
  if new.anulado_em is not null then
    raise exception 'Uma movimentação não pode nascer anulada.';
  end if;
  if new.data_movimento > now() + interval '5 minutes' then
    raise exception 'A data da movimentação não pode estar no futuro: o caixa só registra dinheiro que já foi recebido ou pago.';
  end if;
  if new.origem = 'pedido' then
    if new.pedido_id is null then
      raise exception 'Informe o Pedido de origem da entrada.';
    end if;
    -- serializa entradas do mesmo pedido sem travar nem alterar a linha do pedido
    perform pg_advisory_xact_lock(hashtextextended('mov_caixa_pedido:' || new.pedido_id::text, 0));
    select id, status, cliente_nome, coalesce(total_venda, valor_total) as total
      into p from public.pedidos where id = new.pedido_id and user_id = new.user_id;
    if not found then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
    if p.status = 'cancelado' then
      raise exception 'Não é possível registrar entrada em pedido cancelado.';
    end if;
    v_total := coalesce(p.total, 0);
    if v_total > 0 then
      select coalesce(sum(valor), 0) into v_ja from public.movimentacoes_caixa
       where pedido_id = new.pedido_id and natureza = 'entrada' and anulado_em is null;
      if v_ja + new.valor > v_total then
        raise exception 'O valor (R$ %) excede o saldo do pedido (R$ %).',
          to_char(new.valor, 'FM999999990.00'), to_char(v_total - v_ja, 'FM999999990.00');
      end if;
    end if;
    new.pedido_cliente_snapshot := coalesce(nullif(btrim(p.cliente_nome), ''), 'cliente');
  end if;
  return new;
end $$;

-- Único UPDATE permitido: (a) anular, uma vez, com motivo; (b) o ON DELETE SET NULL do pedido
-- (pedido_id passando de preenchido para NULL). Qualquer outra edição é recusada.
create or replace function public.mov_caixa_antes_update()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if to_jsonb(new) - 'anulado_em' - 'anulado_por' - 'anulado_motivo' - 'pedido_id'
     is distinct from to_jsonb(old) - 'anulado_em' - 'anulado_por' - 'anulado_motivo' - 'pedido_id' then
    raise exception 'Movimentações de caixa não podem ser editadas; apenas anuladas.';
  end if;
  if new.pedido_id is distinct from old.pedido_id and not (old.pedido_id is not null and new.pedido_id is null) then
    raise exception 'O vínculo com o pedido não pode ser alterado.';
  end if;
  if old.anulado_em is not null and
     (new.anulado_em is distinct from old.anulado_em or new.anulado_por is distinct from old.anulado_por
      or new.anulado_motivo is distinct from old.anulado_motivo) then
    raise exception 'Movimentação já anulada.';
  end if;
  return new;
end $$;

create trigger trg_mov_caixa_ins before insert on public.movimentacoes_caixa
  for each row execute function public.mov_caixa_antes_insert();
create trigger trg_mov_caixa_upd before update on public.movimentacoes_caixa
  for each row execute function public.mov_caixa_antes_update();

-- ---------------------------------------------------------------------
-- Segurança: o app só LÊ a tabela; toda escrita passa pelas funções abaixo.
-- Não há política de INSERT/UPDATE/DELETE: essas operações não são permitidas diretamente.
-- ---------------------------------------------------------------------
alter table public.movimentacoes_caixa enable row level security;
create policy mov_caixa_select_own on public.movimentacoes_caixa
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.movimentacoes_caixa from anon;
revoke insert, update, delete, truncate on table public.movimentacoes_caixa from authenticated;

-- ---------------------------------------------------------------------
-- Funções de operação (SECURITY DEFINER, dono validado por auth.uid())
-- ---------------------------------------------------------------------
create or replace function public.registrar_movimentacao_caixa(
  p_natureza text, p_valor numeric, p_descricao text, p_categoria text,
  p_forma text default null, p_data timestamptz default null,
  p_observacoes text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); v_id uuid; x public.movimentacoes_caixa;
begin
  if p_natureza is null or p_natureza not in ('entrada', 'saida') then
    raise exception 'Natureza inválida: use entrada ou saida.';
  end if;
  perform public.h_valor_valido(p_valor);
  p_descricao := public.h_exige_texto(p_descricao, 'A descrição');
  if char_length(p_descricao) > 200 then raise exception 'A descrição deve ter no máximo 200 caracteres.'; end if;
  if not public.fn_categoria_caixa_valida(p_natureza, p_categoria) then
    raise exception 'Categoria inválida para %.', case p_natureza when 'entrada' then 'uma entrada' else 'uma saída' end;
  end if;
  if p_forma is not null and p_forma not in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if p_chave_idempotencia is not null then
    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then
      if x.natureza <> p_natureza or x.valor <> p_valor or x.origem <> 'manual' then
        raise exception 'Esta chave de idempotência já foi usada em outra movimentação.';
      end if;
      return x.id;
    end if;
  end if;
  insert into public.movimentacoes_caixa
    (user_id, natureza, valor, data_movimento, descricao, categoria, forma, origem, observacoes, chave_idempotencia)
  values (v_uid, p_natureza, p_valor, coalesce(p_data, now()), p_descricao, p_categoria, p_forma, 'manual',
          nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
  returning id into v_id;
  return v_id;
end $$;

-- Pedidos NÃO têm controle de pagamentos (pedidos.status_pagamento não é atualizado pelo app e
-- NUNCA é lido aqui). A entrada só existe se o confeiteiro a registrar, de forma explícita.
create or replace function public.registrar_entrada_pedido(
  p_pedido_id uuid, p_valor numeric, p_forma text default null,
  p_data timestamptz default null, p_observacoes text default null,
  p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); v_id uuid; x public.movimentacoes_caixa; v_nome text;
begin
  perform public.h_valor_valido(p_valor);
  if p_forma is not null and p_forma not in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  select coalesce(nullif(btrim(cliente_nome), ''), 'cliente') into v_nome
    from public.pedidos where id = p_pedido_id and user_id = v_uid;
  if not found then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
  if p_chave_idempotencia is not null then
    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then
      if x.natureza <> 'entrada' or x.valor <> p_valor or x.pedido_id is distinct from p_pedido_id then
        raise exception 'Esta chave de idempotência já foi usada em outra movimentação.';
      end if;
      return x.id;
    end if;
  end if;
  insert into public.movimentacoes_caixa
    (user_id, natureza, valor, data_movimento, descricao, categoria, forma, origem, pedido_id,
     observacoes, chave_idempotencia)
  values (v_uid, 'entrada', p_valor, coalesce(p_data, now()), 'Recebimento do pedido de ' || v_nome, 'venda',
          p_forma, 'pedido', p_pedido_id, nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
  returning id into v_id;
  return v_id;
end $$;

-- Correção = anulação com motivo (o registro original permanece). Recebimentos/devoluções de
-- Encomendas continuam sendo anulados por anular_pagamento / anular_devolucao.
create or replace function public.anular_movimentacao_caixa(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); v_m text; x public.movimentacoes_caixa;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo da anulação');
  select * into x from public.movimentacoes_caixa where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'Movimentação não encontrada.' using errcode = 'P0002'; end if;
  if x.anulado_em is not null then raise exception 'Movimentação já anulada.'; end if;
  update public.movimentacoes_caixa
     set anulado_em = now(), anulado_por = v_uid, anulado_motivo = v_m
   where id = x.id;
end $$;

-- ---------------------------------------------------------------------
-- VISÃO UNIFICADA DO CAIXA (security_invoker: respeita a RLS de quem consulta)
--   valor_assinado = efeito no caixa: entrada (+), saída (−); estornos invertem o sinal
--   e são datados no momento da anulação.
-- ---------------------------------------------------------------------
create or replace view public.vw_fluxo_caixa with (security_invoker = on) as
select m.user_id, m.origem::text as origem, m.natureza::text as natureza, m.natureza::text as movimento,
       m.data_movimento, case m.natureza when 'entrada' then m.valor else -m.valor end as valor_assinado,
       m.valor, m.categoria::text as categoria, m.descricao, m.forma, m.observacoes as observacao,
       m.id as registro_id, m.pedido_id, null::uuid as encomenda_id,
       m.pedido_cliente_snapshot as referencia
  from public.movimentacoes_caixa m
union all
select m.user_id, m.origem, m.natureza, 'estorno_' || m.natureza,
       m.anulado_em, case m.natureza when 'entrada' then -m.valor else m.valor end,
       m.valor, m.categoria, 'Estorno: ' || m.descricao, m.forma, m.anulado_motivo,
       m.id, m.pedido_id, null::uuid, m.pedido_cliente_snapshot
  from public.movimentacoes_caixa m where m.anulado_em is not null
union all
select v.user_id, 'encomenda'::text,
       case when v.movimento in ('recebimento', 'estorno_recebimento') then 'entrada' else 'saida' end,
       case v.movimento when 'recebimento' then 'entrada' when 'estorno_recebimento' then 'estorno_entrada'
                        when 'devolucao' then 'saida' else 'estorno_saida' end,
       v.data_movimento, v.valor_assinado, abs(v.valor_assinado),
       case when v.movimento in ('recebimento', 'estorno_recebimento') then 'venda' else 'devolucao_cliente' end,
       case v.movimento
         when 'recebimento' then 'Recebimento da encomenda ' || v.numero_visual
         when 'estorno_recebimento' then 'Estorno de recebimento da encomenda ' || v.numero_visual
         when 'devolucao' then 'Devolução da encomenda ' || v.numero_visual
         else 'Estorno de devolução da encomenda ' || v.numero_visual end,
       v.forma, v.observacao, v.lancamento_id, null::uuid, v.encomenda_id, v.numero_visual
  from public.vw_movimentacoes_caixa v;

-- Resumo do período (datas no fuso America/Sao_Paulo, como o DRE). Lê a visão, logo respeita a RLS.
create or replace function public.fluxo_caixa_resumo(p_inicio date, p_fim date)
returns table (entradas numeric, saidas numeric, saldo numeric,
               entradas_manuais numeric, entradas_pedidos numeric, entradas_encomendas numeric,
               saidas_manuais numeric, saidas_encomendas numeric, qtd_movimentos bigint)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'Período inválido.';
  end if;
  return query
  select coalesce(sum(f.valor_assinado) filter (where f.natureza = 'entrada'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida'), 0),
         coalesce(sum(f.valor_assinado), 0),
         coalesce(sum(f.valor_assinado) filter (where f.natureza = 'entrada' and f.origem = 'manual'), 0),
         coalesce(sum(f.valor_assinado) filter (where f.natureza = 'entrada' and f.origem = 'pedido'), 0),
         coalesce(sum(f.valor_assinado) filter (where f.natureza = 'entrada' and f.origem = 'encomenda'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida' and f.origem = 'manual'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida' and f.origem = 'encomenda'), 0),
         count(*)
    from public.vw_fluxo_caixa f
   where f.user_id = auth.uid()
     and (f.data_movimento at time zone 'America/Sao_Paulo')::date between p_inicio and p_fim;
end $$;

-- ---------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------
revoke all on public.vw_fluxo_caixa from anon;
grant select on public.vw_fluxo_caixa to authenticated;

revoke all on function
  public.registrar_movimentacao_caixa(text, numeric, text, text, text, timestamptz, text, text),
  public.registrar_entrada_pedido(uuid, numeric, text, timestamptz, text, text),
  public.anular_movimentacao_caixa(uuid, text),
  public.fluxo_caixa_resumo(date, date),
  public.fn_categoria_caixa_valida(text, text)
  from public, anon;
-- funções de gatilho: ninguém precisa executá-las diretamente
revoke all on function public.mov_caixa_antes_insert(), public.mov_caixa_antes_update()
  from public, anon, authenticated;
grant execute on function
  public.registrar_movimentacao_caixa(text, numeric, text, text, text, timestamptz, text, text),
  public.registrar_entrada_pedido(uuid, numeric, text, timestamptz, text, text),
  public.anular_movimentacao_caixa(uuid, text),
  public.fluxo_caixa_resumo(date, date),
  public.fn_categoria_caixa_valida(text, text)
  to authenticated;

commit;
notify pgrst, 'reload schema';

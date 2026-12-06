-- =====================================================================
-- DoceGestão · Migration 08 · SAÍDAS EFETIVAS (compras de insumos e custos fixos pagos)
--                            + ESTRUTURA DE EVENTOS DE ENTREGA E MOVIMENTO DE ESTOQUE
--
-- Pré-requisito: migrations 01–07 aplicadas (06 e 07 já foram executadas pelo usuário).
-- NÃO edita nenhuma migration anterior: só ALTER/CREATE OR REPLACE em objetos
-- que a própria série criou (movimentacoes_caixa, vw_fluxo_caixa, fluxo_caixa_resumo,
-- anular_movimentacao_caixa, gatilhos mov_caixa_*), mais objetos novos.
-- NÃO altera: pedidos, pedido_itens, estoque, receitas, receita_ingredientes, custos_fixos,
-- DRE (dre_periodo, faturamento_periodo, insumos_giro), encomendas, pagamentos, devolucoes.
--
-- O que entra no caixa (saídas): compra de insumo PAGA, custo fixo PAGO, devolução efetiva
-- (já existe), outras despesas manuais. Consumo de estoque / custo de produção NUNCA é saída.
-- =====================================================================
begin;

-- Funções de unidade que já existem no banco do app (usadas pelo DRE/insumos_giro).
-- Se não existirem, a migration para aqui, sem alterar nada.
do $$ begin
  if to_regprocedure('public.fator_unidade(text)') is null
     or to_regprocedure('public.familia_unidade(text)') is null then
    raise exception 'Funções public.fator_unidade(text) e public.familia_unidade(text) não encontradas. Elas já existem no banco do app (usadas por insumos_giro); não crie versões novas sem conferir.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. EVENTOS DE ENTREGA (um id por evento de entrega; controla caixa e baixa)
--    Uma entrega desfeita e refeita gera um NOVO evento; o antigo permanece como 'revertido'.
-- ---------------------------------------------------------------------
create table public.eventos_entrega (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  tipo               text not null,
  pedido_id          uuid references public.pedidos (id) on delete set null,
  encomenda_id       uuid references public.encomendas (id) on delete set null,
  referencia_snapshot text not null,
  entregue_em        timestamptz not null,
  status             text not null default 'ativo',
  retroativo         boolean not null default false,
  valor_caixa        numeric(14,2),
  avisos             jsonb not null default '[]'::jsonb,
  created_at         timestamptz not null default clock_timestamp(),
  revertido_em       timestamptz,
  revertido_por      uuid,
  constraint eventos_entrega_tipo_ck   check (tipo in ('pedido', 'encomenda')),
  constraint eventos_entrega_status_ck check (status in ('ativo', 'revertido')),
  constraint eventos_entrega_origem_ck check (
        (tipo = 'pedido' and encomenda_id is null)
     or (tipo = 'encomenda' and pedido_id is null)),
  constraint eventos_entrega_revert_ck check (
        (status = 'ativo' and revertido_em is null and revertido_por is null)
     or (status = 'revertido' and revertido_em is not null and revertido_por is not null))
);
-- no máximo UM evento ativo por Pedido / Encomenda (barreira final contra duplicidade)
create unique index eventos_entrega_pedido_ativo_uk on public.eventos_entrega (pedido_id)
  where status = 'ativo' and pedido_id is not null;
create unique index eventos_entrega_encomenda_ativo_uk on public.eventos_entrega (encomenda_id)
  where status = 'ativo' and encomenda_id is not null;
create index eventos_entrega_user_idx on public.eventos_entrega (user_id, entregue_em desc);

-- UPDATEs permitidos: ativo -> revertido (uma vez), acréscimo de avisos e o ON DELETE SET NULL de pedido/encomenda.
create or replace function public.eventos_entrega_protege()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if to_jsonb(new) - 'status' - 'revertido_em' - 'revertido_por' - 'pedido_id' - 'encomenda_id' - 'avisos'
     is distinct from
     to_jsonb(old) - 'status' - 'revertido_em' - 'revertido_por' - 'pedido_id' - 'encomenda_id' - 'avisos' then
    raise exception 'Eventos de entrega não podem ser editados.';
  end if;
  if (new.pedido_id is distinct from old.pedido_id and new.pedido_id is not null)
     or (new.encomenda_id is distinct from old.encomenda_id and new.encomenda_id is not null) then
    raise exception 'O vínculo do evento de entrega não pode ser alterado.';
  end if;
  if old.status = 'revertido' and (new.status is distinct from old.status
       or new.revertido_em is distinct from old.revertido_em
       or new.revertido_por is distinct from old.revertido_por) then
    raise exception 'Evento de entrega já revertido.';
  end if;
  return new;
end $$;
create trigger trg_eventos_entrega_protege before update on public.eventos_entrega
  for each row execute function public.eventos_entrega_protege();

alter table public.eventos_entrega enable row level security;
create policy eventos_entrega_select_own on public.eventos_entrega
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.eventos_entrega from anon;
revoke insert, update, delete, truncate on table public.eventos_entrega from authenticated;

-- ---------------------------------------------------------------------
-- 2. MOVIMENTAÇÕES DE ESTOQUE (livro somente-inserção)
--    quantidade_delta e preco_total_delta são na unidade/valor do próprio cadastro do estoque,
--    com o sinal do efeito (baixa < 0). Estornos são novas linhas que apontam (estorna_id) para a
--    original — a original nunca é apagada nem editada, e só pode ser estornada uma vez.
-- ---------------------------------------------------------------------
create table public.estoque_movimentacoes (
  id                 uuid primary key default gen_random_uuid(),
  seq                bigint generated always as identity,
  user_id            uuid not null references auth.users (id) on delete cascade,
  estoque_id         uuid references public.estoque (id) on delete set null,
  insumo_snapshot    text not null,
  unidade            text,
  tipo               text not null,
  quantidade_delta   numeric not null,
  preco_total_delta  numeric not null default 0,
  evento_entrega_id  uuid references public.eventos_entrega (id),
  origem_tipo        text not null,
  pedido_id          uuid references public.pedidos (id) on delete set null,
  encomenda_id       uuid references public.encomendas (id) on delete set null,
  item_id            uuid,
  item_descricao     text,
  receita_id         uuid,
  movimento_caixa_id uuid references public.movimentacoes_caixa (id),
  estorna_id         uuid references public.estoque_movimentacoes (id),
  dados              jsonb not null default '{}'::jsonb,
  ator               uuid,
  created_at         timestamptz not null default clock_timestamp(),
  constraint estoque_mov_tipo_ck check (tipo in ('compra', 'baixa_entrega', 'estorno_baixa', 'estorno_compra')),
  constraint estoque_mov_origem_ck check (origem_tipo in ('pedido', 'encomenda', 'compra')),
  constraint estoque_mov_delta_ck check (quantidade_delta <> 0),
  constraint estoque_mov_forma_ck check (
       (tipo = 'compra'         and quantidade_delta > 0 and origem_tipo = 'compra' and movimento_caixa_id is not null and estorna_id is null)
    or (tipo = 'baixa_entrega'  and quantidade_delta < 0 and origem_tipo in ('pedido', 'encomenda') and evento_entrega_id is not null and estorna_id is null)
    or (tipo = 'estorno_baixa'  and quantidade_delta > 0 and origem_tipo in ('pedido', 'encomenda') and evento_entrega_id is not null and estorna_id is not null)
    or (tipo = 'estorno_compra' and quantidade_delta < 0 and origem_tipo = 'compra' and movimento_caixa_id is not null and estorna_id is not null))
);
create unique index estoque_mov_estorno_uk on public.estoque_movimentacoes (estorna_id) where estorna_id is not null;
create index estoque_mov_user_idx   on public.estoque_movimentacoes (user_id, created_at desc);
create index estoque_mov_estoque_idx on public.estoque_movimentacoes (estoque_id) where estoque_id is not null;
create index estoque_mov_evento_idx  on public.estoque_movimentacoes (evento_entrega_id) where evento_entrega_id is not null;
create index estoque_mov_caixa_idx   on public.estoque_movimentacoes (movimento_caixa_id) where movimento_caixa_id is not null;

create or replace function public.estoque_mov_protege()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if to_jsonb(new) - 'estoque_id' - 'pedido_id' - 'encomenda_id'
     is distinct from to_jsonb(old) - 'estoque_id' - 'pedido_id' - 'encomenda_id'
     or (new.estoque_id is distinct from old.estoque_id and new.estoque_id is not null)
     or (new.pedido_id is distinct from old.pedido_id and new.pedido_id is not null)
     or (new.encomenda_id is distinct from old.encomenda_id and new.encomenda_id is not null) then
    raise exception 'Movimentações de estoque não podem ser editadas; correção = estorno.';
  end if;
  return new;
end $$;
create trigger trg_estoque_mov_protege before update on public.estoque_movimentacoes
  for each row execute function public.estoque_mov_protege();

alter table public.estoque_movimentacoes enable row level security;
create policy estoque_mov_select_own on public.estoque_movimentacoes
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.estoque_movimentacoes from anon;
revoke insert, update, delete, truncate on table public.estoque_movimentacoes from authenticated;

-- ---------------------------------------------------------------------
-- 3. movimentacoes_caixa: novas origens e vínculos (ALTER em objeto da própria série)
-- ---------------------------------------------------------------------
alter table public.movimentacoes_caixa
  add column evento_entrega_id  uuid references public.eventos_entrega (id),
  add column estoque_id         uuid references public.estoque (id) on delete set null,
  add column custo_fixo_id      uuid references public.custos_fixos (id) on delete set null,
  add column competencia        date,
  add column item_nome_snapshot text,
  add column quantidade         numeric(14,3),
  add column unidade            text;

alter table public.movimentacoes_caixa
  drop constraint mov_caixa_origem_ck,
  drop constraint mov_caixa_origem_pedido_ck;

alter table public.movimentacoes_caixa
  add constraint mov_caixa_origem_ck check (origem in ('manual', 'pedido', 'compra', 'custo_fixo')),
  add constraint mov_caixa_competencia_ck check (competencia is null or competencia = date_trunc('month', competencia)::date),
  add constraint mov_caixa_vinculos_ck check (
       (origem = 'manual' and pedido_id is null and pedido_cliente_snapshot is null and evento_entrega_id is null
          and estoque_id is null and custo_fixo_id is null and competencia is null and item_nome_snapshot is null)
    or (origem = 'pedido' and natureza = 'entrada' and categoria = 'venda'
          and estoque_id is null and custo_fixo_id is null and competencia is null)
    or (origem = 'compra' and natureza = 'saida' and categoria in ('insumos', 'embalagens')
          and pedido_id is null and evento_entrega_id is null and custo_fixo_id is null and competencia is null
          and item_nome_snapshot is not null)
    or (origem = 'custo_fixo' and natureza = 'saida'
          and categoria in ('agua', 'luz', 'gas', 'aluguel', 'pro_labore', 'outras_saidas')
          and competencia is not null and item_nome_snapshot is not null
          and pedido_id is null and evento_entrega_id is null and estoque_id is null));

-- Um custo fixo só pode ter UM pagamento ativo por competência (mês). Anulado libera o mês de novo.
create unique index mov_caixa_custo_fixo_uk on public.movimentacoes_caixa (user_id, custo_fixo_id, competencia)
  where origem = 'custo_fixo' and custo_fixo_id is not null and anulado_em is null;
-- Um evento de entrega gera no máximo UMA entrada (anulada ou não).
create unique index mov_caixa_entrega_uk on public.movimentacoes_caixa (evento_entrega_id)
  where evento_entrega_id is not null;
create index mov_caixa_estoque_idx on public.movimentacoes_caixa (estoque_id) where estoque_id is not null;
create index mov_caixa_custo_idx   on public.movimentacoes_caixa (custo_fixo_id) where custo_fixo_id is not null;

-- Gatilho de INSERT: igual ao da 06, mais o tratamento da entrada automática de entrega.
create or replace function public.mov_caixa_antes_insert()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare p record; v_total numeric; v_ja numeric; ev record;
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
    perform pg_advisory_xact_lock(hashtextextended('mov_caixa_pedido:' || new.pedido_id::text, 0));
    select id, status, cliente_nome, coalesce(total_venda, valor_total) as total
      into p from public.pedidos where id = new.pedido_id and user_id = new.user_id;
    if not found then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
    new.pedido_cliente_snapshot := coalesce(nullif(btrim(p.cliente_nome), ''), 'cliente');
    if new.evento_entrega_id is not null then
      -- entrada automática: pertence a um evento de entrega ATIVO do mesmo pedido e usuário
      select * into ev from public.eventos_entrega
       where id = new.evento_entrega_id and user_id = new.user_id and pedido_id = new.pedido_id
         and tipo = 'pedido' and status = 'ativo';
      if not found then raise exception 'Evento de entrega inválido para esta entrada.'; end if;
    else
      -- caminho legado (recebimento manual da migration 06): mantém as defesas originais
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
    end if;
  elsif new.evento_entrega_id is not null then
    raise exception 'Somente entradas de Pedido podem ter evento de entrega.';
  end if;
  return new;
end $$;

-- Gatilho de UPDATE: só anulação (uma vez) e os ON DELETE SET NULL dos vínculos externos.
create or replace function public.mov_caixa_antes_update()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if to_jsonb(new) - 'anulado_em' - 'anulado_por' - 'anulado_motivo' - 'pedido_id' - 'estoque_id' - 'custo_fixo_id'
     is distinct from
     to_jsonb(old) - 'anulado_em' - 'anulado_por' - 'anulado_motivo' - 'pedido_id' - 'estoque_id' - 'custo_fixo_id' then
    raise exception 'Movimentações de caixa não podem ser editadas; apenas anuladas.';
  end if;
  if (new.pedido_id is distinct from old.pedido_id and new.pedido_id is not null)
     or (new.estoque_id is distinct from old.estoque_id and new.estoque_id is not null)
     or (new.custo_fixo_id is distinct from old.custo_fixo_id and new.custo_fixo_id is not null) then
    raise exception 'Os vínculos da movimentação não podem ser alterados.';
  end if;
  if old.anulado_em is not null and
     (new.anulado_em is distinct from old.anulado_em or new.anulado_por is distinct from old.anulado_por
      or new.anulado_motivo is distinct from old.anulado_motivo) then
    raise exception 'Movimentação já anulada.';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. Auxiliar de unidades (usa as funções JÁ EXISTENTES do app; devolve NULL se incompatível)
-- ---------------------------------------------------------------------
create or replace function public.h_converter_unidade(p_qtd numeric, p_de text, p_para text)
returns numeric language plpgsql stable set search_path = public, pg_temp as $$
declare v_f numeric;
begin
  if p_qtd is null or p_de is null or p_para is null then return null; end if;
  if lower(btrim(p_de)) = lower(btrim(p_para)) then return p_qtd; end if;
  if public.familia_unidade(p_de) is null
     or public.familia_unidade(p_de) is distinct from public.familia_unidade(p_para) then
    return null;
  end if;
  v_f := public.fator_unidade(p_de) / nullif(public.fator_unidade(p_para), 0);
  if v_f is null then return null; end if;
  return p_qtd * v_f;
end $$;

-- ---------------------------------------------------------------------
-- 5. COMPRA DE INSUMO (saída efetiva; atualiza o estoque quando aplicável)
--    Estoque (cadastro atual): quantidade + preco_total => custo unitário = preco_total/quantidade.
--    A compra soma a quantidade e soma o valor pago (custo médio). Compra ≠ consumo: o consumo
--    (baixa na entrega) NUNCA gera outra saída no caixa.
-- ---------------------------------------------------------------------
create or replace function public.registrar_compra_insumo(
  p_valor numeric, p_estoque_id uuid default null, p_quantidade numeric default null,
  p_unidade text default null, p_descricao text default null, p_categoria text default 'insumos',
  p_forma text default null, p_data timestamptz default null, p_atualizar_estoque boolean default true,
  p_observacoes text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); v_id uuid := gen_random_uuid(); x public.movimentacoes_caixa;
  e record; v_desc text; v_qest numeric; v_un text; v_nome text; v_atual boolean := false;
  v_q0 numeric; v_p0 numeric; v_q1 numeric; v_p1 numeric;
begin
  perform public.h_valor_valido(p_valor);
  if p_categoria is null or p_categoria not in ('insumos', 'embalagens') then
    raise exception 'Categoria inválida para compra: use insumos ou embalagens.';
  end if;
  if p_forma is not null and p_forma not in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if p_chave_idempotencia is not null then
    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then
      if x.origem <> 'compra' or x.valor <> p_valor then
        raise exception 'Esta chave de idempotência já foi usada em outra movimentação.';
      end if;
      return x.id;
    end if;
  end if;

  if p_estoque_id is not null then
    if p_quantidade is null or p_quantidade <= 0 then
      raise exception 'Informe a quantidade comprada (maior que zero).';
    end if;
    select id, nome, quantidade, unidade_medida, preco_total into e
      from public.estoque where id = p_estoque_id and user_id = v_uid for update;
    if not found then raise exception 'Insumo não encontrado.' using errcode = 'P0002'; end if;
    v_un := coalesce(nullif(btrim(p_unidade), ''), e.unidade_medida);
    v_qest := public.h_converter_unidade(p_quantidade, v_un, e.unidade_medida);
    if v_qest is null then
      raise exception 'Unidade "%" incompatível com a unidade do estoque de % ("%").', v_un, e.nome, e.unidade_medida;
    end if;
    v_nome := e.nome;
    v_atual := coalesce(p_atualizar_estoque, true);
  else
    if p_quantidade is not null and p_quantidade <= 0 then
      raise exception 'A quantidade deve ser maior que zero.';
    end if;
    v_un := nullif(btrim(p_unidade), '');
  end if;

  v_desc := coalesce(nullif(btrim(p_descricao), ''), case when v_nome is not null then 'Compra de ' || v_nome end);
  if v_desc is null then raise exception 'Informe a descrição da compra.'; end if;
  if char_length(v_desc) > 200 then raise exception 'A descrição deve ter no máximo 200 caracteres.'; end if;

  insert into public.movimentacoes_caixa
    (id, user_id, natureza, valor, data_movimento, descricao, categoria, forma, origem,
     estoque_id, item_nome_snapshot, quantidade, unidade, observacoes, chave_idempotencia)
  values (v_id, v_uid, 'saida', p_valor, coalesce(p_data, now()), v_desc, p_categoria, p_forma, 'compra',
          p_estoque_id, coalesce(v_nome, left(v_desc, 120)), p_quantidade, v_un,
          nullif(btrim(p_observacoes), ''), p_chave_idempotencia);

  if v_atual then
    v_q0 := coalesce(e.quantidade, 0); v_p0 := coalesce(e.preco_total, 0);
    update public.estoque set quantidade = v_q0 + v_qest, preco_total = v_p0 + p_valor
     where id = e.id returning quantidade, preco_total into v_q1, v_p1;
    insert into public.estoque_movimentacoes
      (user_id, estoque_id, insumo_snapshot, unidade, tipo, quantidade_delta, preco_total_delta,
       origem_tipo, movimento_caixa_id, ator, dados)
    values (v_uid, e.id, e.nome, e.unidade_medida, 'compra', v_q1 - v_q0, v_p1 - v_p0,
            'compra', v_id, v_uid,
            jsonb_build_object('quantidade_comprada', p_quantidade, 'unidade_compra', v_un, 'valor_pago', p_valor));
  end if;
  return v_id;
end $$;

-- Anular uma compra: estorno no caixa + (opcionalmente) reversão exata do estoque.
-- Se o estoque já foi consumido a ponto de não permitir a reversão exata, NÃO deixa o estoque
-- negativo: avisa, e o usuário pode anular só o caixa (p_reverter_estoque = false) e ajustar o estoque.
create or replace function public.anular_compra_insumo(
  p_id uuid, p_motivo text, p_reverter_estoque boolean default true)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); v_m text; x public.movimentacoes_caixa; l public.estoque_movimentacoes;
  e record; v_q1 numeric; v_p1 numeric; v_qa numeric; v_pa numeric;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo da anulação');
  select * into x from public.movimentacoes_caixa where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'Movimentação não encontrada.' using errcode = 'P0002'; end if;
  if x.origem <> 'compra' then raise exception 'Esta movimentação não é uma compra de insumo.'; end if;
  if x.anulado_em is not null then raise exception 'Movimentação já anulada.'; end if;

  select * into l from public.estoque_movimentacoes
   where movimento_caixa_id = x.id and tipo = 'compra' and user_id = v_uid;
  if found and coalesce(p_reverter_estoque, true) and l.estoque_id is not null then
    select id, nome, quantidade, preco_total, unidade_medida into e
      from public.estoque where id = l.estoque_id and user_id = v_uid for update;
    if found then
      v_q1 := coalesce(e.quantidade, 0) - l.quantidade_delta;
      v_p1 := coalesce(e.preco_total, 0) - l.preco_total_delta;
      if v_q1 < 0 or v_p1 < 0 then
        raise exception 'ESTOQUE_JA_CONSUMIDO: o estoque de % já foi usado e não permite desfazer esta compra sem ficar negativo. Anule apenas o caixa (sem reverter o estoque) e ajuste o estoque manualmente.', e.nome;
      end if;
      v_qa := coalesce(e.quantidade, 0); v_pa := coalesce(e.preco_total, 0);
      update public.estoque set quantidade = v_q1, preco_total = v_p1
       where id = e.id returning quantidade, preco_total into v_q1, v_p1;
      insert into public.estoque_movimentacoes
        (user_id, estoque_id, insumo_snapshot, unidade, tipo, quantidade_delta, preco_total_delta,
         origem_tipo, movimento_caixa_id, estorna_id, ator, dados)
      values (v_uid, e.id, e.nome, e.unidade_medida, 'estorno_compra', v_q1 - v_qa, v_p1 - v_pa,
              'compra', x.id, l.id, v_uid, jsonb_build_object('motivo', v_m));
    end if;
  end if;
  update public.movimentacoes_caixa
     set anulado_em = now(), anulado_por = v_uid, anulado_motivo = v_m
   where id = x.id;
end $$;

-- ---------------------------------------------------------------------
-- 6. CUSTO FIXO PAGO (o cadastro continua em custos_fixos; pagar é um ato explícito)
--    Competência = mês a que o pagamento se refere. Cadastrar NÃO gera saída.
-- ---------------------------------------------------------------------
create or replace function public.registrar_pagamento_custo_fixo(
  p_custo_fixo_id uuid, p_competencia date default null, p_valor numeric default null,
  p_data timestamptz default null, p_forma text default null,
  p_observacoes text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); v_id uuid; x public.movimentacoes_caixa; c record;
  v_comp date; v_valor numeric; v_cat text; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select id, nome, categoria, valor into c from public.custos_fixos where id = p_custo_fixo_id and user_id = v_uid;
  if not found then raise exception 'Custo fixo não encontrado.' using errcode = 'P0002'; end if;
  v_comp := date_trunc('month', coalesce(p_competencia, v_hoje))::date;
  if v_comp < date '2000-01-01' or v_comp > (date_trunc('month', v_hoje) + interval '12 months')::date then
    raise exception 'Competência fora do intervalo permitido.';
  end if;
  v_valor := coalesce(p_valor, c.valor);
  if v_valor is null or v_valor <= 0 then
    raise exception 'Informe o valor pago (o custo cadastrado não tem valor maior que zero).';
  end if;
  perform public.h_valor_valido(v_valor);
  if p_forma is not null and p_forma not in ('dinheiro','pix','cartao_debito','cartao_credito','transferencia','outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  v_cat := case c.categoria when 'outros' then 'outras_saidas' else c.categoria end;

  if p_chave_idempotencia is not null then
    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then
      if x.origem <> 'custo_fixo' or x.custo_fixo_id is distinct from p_custo_fixo_id or x.valor <> v_valor then
        raise exception 'Esta chave de idempotência já foi usada em outra movimentação.';
      end if;
      return x.id;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('custo_fixo:' || c.id::text || ':' || v_comp::text, 0));
  if exists (select 1 from public.movimentacoes_caixa
              where user_id = v_uid and origem = 'custo_fixo' and custo_fixo_id = c.id
                and competencia = v_comp and anulado_em is null) then
    raise exception 'O custo "%" já está pago em %. Para corrigir, anule o pagamento anterior.',
      c.nome, to_char(v_comp, 'MM/YYYY');
  end if;

  insert into public.movimentacoes_caixa
    (user_id, natureza, valor, data_movimento, descricao, categoria, forma, origem,
     custo_fixo_id, competencia, item_nome_snapshot, observacoes, chave_idempotencia)
  values (v_uid, 'saida', v_valor, coalesce(p_data, now()),
          left('Custo fixo: ' || c.nome || ' (' || to_char(v_comp, 'MM/YYYY') || ')', 200),
          v_cat, p_forma, 'custo_fixo', c.id, v_comp, c.nome, nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
  returning id into v_id;
  return v_id;
end $$;

-- Pago x pendente do mês (somente leitura; respeita a RLS de quem consulta)
create or replace function public.despesas_fixas_mes(p_competencia date default null)
returns table (custo_fixo_id uuid, nome text, categoria text, valor_previsto numeric,
               situacao text, valor_pago numeric, data_pagamento timestamptz, movimentacao_id uuid)
language sql stable security invoker set search_path = public, pg_temp as $$
  select c.id, c.nome, c.categoria, c.valor,
         case when m.id is null then 'pendente' else 'pago' end,
         m.valor, m.data_movimento, m.id
    from public.custos_fixos c
    left join public.movimentacoes_caixa m
      on m.custo_fixo_id = c.id and m.origem = 'custo_fixo' and m.anulado_em is null
     and m.competencia = date_trunc('month', coalesce(p_competencia, (now() at time zone 'America/Sao_Paulo')::date))::date
     and m.user_id = auth.uid()
   where c.user_id = auth.uid()
   order by (m.id is null) desc, c.nome $$;

-- ---------------------------------------------------------------------
-- 7. Anulação genérica (substitui a da 06): entradas automáticas de entrega só se desfazem
--    desfazendo a entrega; compras passam pela anulação própria (reverte o estoque).
-- ---------------------------------------------------------------------
create or replace function public.anular_movimentacao_caixa(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); v_m text; x public.movimentacoes_caixa;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo da anulação');
  select * into x from public.movimentacoes_caixa where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'Movimentação não encontrada.' using errcode = 'P0002'; end if;
  if x.anulado_em is not null then raise exception 'Movimentação já anulada.'; end if;
  if x.origem = 'pedido' and x.evento_entrega_id is not null then
    raise exception 'Esta entrada foi gerada pela entrega do pedido. Para estorná-la, desfaça a entrega do pedido.';
  end if;
  if x.origem = 'compra' then
    perform public.anular_compra_insumo(x.id, v_m, true);
    return;
  end if;
  update public.movimentacoes_caixa
     set anulado_em = now(), anulado_por = v_uid, anulado_motivo = v_m
   where id = x.id;
end $$;

-- ---------------------------------------------------------------------
-- 8. VISÃO UNIFICADA (mesmas colunas da 06; a referência agora também mostra insumo/custo fixo)
-- ---------------------------------------------------------------------
create or replace view public.vw_fluxo_caixa with (security_invoker = on) as
select m.user_id, m.origem::text as origem, m.natureza::text as natureza, m.natureza::text as movimento,
       m.data_movimento, case m.natureza when 'entrada' then m.valor else -m.valor end as valor_assinado,
       m.valor, m.categoria::text as categoria, m.descricao, m.forma, m.observacoes as observacao,
       m.id as registro_id, m.pedido_id, null::uuid as encomenda_id,
       coalesce(m.pedido_cliente_snapshot, m.item_nome_snapshot) as referencia
  from public.movimentacoes_caixa m
union all
select m.user_id, m.origem, m.natureza, 'estorno_' || m.natureza,
       m.anulado_em, case m.natureza when 'entrada' then -m.valor else m.valor end,
       m.valor, m.categoria, 'Estorno: ' || m.descricao, m.forma, m.anulado_motivo,
       m.id, m.pedido_id, null::uuid, coalesce(m.pedido_cliente_snapshot, m.item_nome_snapshot)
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

-- Resumo por origem (assinatura muda: novas colunas para compras e custos fixos).
drop function public.fluxo_caixa_resumo(date, date);
create or replace function public.fluxo_caixa_resumo(p_inicio date, p_fim date)
returns table (entradas numeric, saidas numeric, saldo numeric,
               entradas_manuais numeric, entradas_pedidos numeric, entradas_encomendas numeric,
               saidas_manuais numeric, saidas_compras numeric, saidas_custos_fixos numeric,
               saidas_encomendas numeric, qtd_movimentos bigint)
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
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida' and f.origem = 'compra'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida' and f.origem = 'custo_fixo'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida' and f.origem = 'encomenda'), 0),
         count(*)
    from public.vw_fluxo_caixa f
   where f.user_id = auth.uid()
     and (f.data_movimento at time zone 'America/Sao_Paulo')::date between p_inicio and p_fim;
end $$;

-- ---------------------------------------------------------------------
-- 9. Permissões (padrão do Supabase concede EXECUTE a anon/authenticated: revogar explicitamente)
-- ---------------------------------------------------------------------
revoke all on function
  public.registrar_compra_insumo(numeric, uuid, numeric, text, text, text, text, timestamptz, boolean, text, text),
  public.anular_compra_insumo(uuid, text, boolean),
  public.registrar_pagamento_custo_fixo(uuid, date, numeric, timestamptz, text, text, text),
  public.despesas_fixas_mes(date),
  public.anular_movimentacao_caixa(uuid, text),
  public.fluxo_caixa_resumo(date, date),
  public.h_converter_unidade(numeric, text, text)
  from public, anon;
revoke all on function public.h_converter_unidade(numeric, text, text) from authenticated;
revoke all on function public.mov_caixa_antes_insert(), public.mov_caixa_antes_update(),
  public.eventos_entrega_protege(), public.estoque_mov_protege()
  from public, anon, authenticated;
grant execute on function
  public.registrar_compra_insumo(numeric, uuid, numeric, text, text, text, text, timestamptz, boolean, text, text),
  public.anular_compra_insumo(uuid, text, boolean),
  public.registrar_pagamento_custo_fixo(uuid, date, numeric, timestamptz, text, text, text),
  public.despesas_fixas_mes(date),
  public.anular_movimentacao_caixa(uuid, text),
  public.fluxo_caixa_resumo(date, date)
  to authenticated;

commit;
notify pgrst, 'reload schema';

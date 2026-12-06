-- =====================================================================
-- DoceGestão · Migration 05 · FUNÇÕES (RPCs) DE REGRAS DE NEGÓCIO
-- Todas SECURITY DEFINER com search_path fixo e dono validado por auth.uid().
-- Toda gravação de encomendas/itens/pagamentos/devoluções/histórico passa por aqui.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Auxiliares internos (não expostos ao app)
-- ---------------------------------------------------------------------
create or replace function public.h_uid() returns uuid
language plpgsql stable set search_path = public, pg_temp as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'Usuário não autenticado.' using errcode = '28000'; end if;
  return v;
end $$;

create or replace function public.h_trava_encomenda(p_id uuid, p_uid uuid)
returns public.encomendas language plpgsql set search_path = public, pg_temp as $$
declare r public.encomendas;
begin
  select * into r from public.encomendas where id = p_id and user_id = p_uid for update;
  if not found then raise exception 'Encomenda não encontrada.' using errcode = 'P0002'; end if;
  return r;
end $$;

create or replace function public.h_hist(p_enc uuid, p_uid uuid, p_evento text,
  p_ant text default null, p_novo text default null, p_valor numeric default null,
  p_motivo text default null, p_dados jsonb default '{}'::jsonb)
returns void language sql set search_path = public, pg_temp as $$
  insert into public.encomenda_historico
    (user_id, encomenda_id, evento, status_anterior, status_novo, valor, motivo, dados)
  values (p_uid, p_enc, p_evento, p_ant, p_novo, p_valor, nullif(btrim(p_motivo), ''), coalesce(p_dados, '{}'::jsonb)) $$;

create or replace function public.h_exige_texto(p_txt text, p_campo text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p_txt is null or btrim(p_txt) = '' then
    raise exception '% é obrigatório.', p_campo;
  end if;
  return btrim(p_txt);
end $$;

create or replace function public.h_valor_valido(p_valor numeric)
returns numeric language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p_valor is null or p_valor <= 0 then raise exception 'O valor deve ser maior que zero.'; end if;
  if p_valor <> round(p_valor, 2) then raise exception 'O valor deve ter no máximo 2 casas decimais.'; end if;
  return p_valor;
end $$;

-- Ponto único para ligar o snapshot de custo ao cálculo oficial (vw_custo_receita).
-- Retorna NULL enquanto não estiver ligado/ quando o custo da receita é incompleto.
create or replace function public.h_custo_unitario_receita(p_receita uuid)
returns numeric language sql stable set search_path = public, pg_temp as $$
  select null::numeric $$;

create or replace function public.h_inserir_itens(p_enc uuid, p_uid uuid, p_itens jsonb)
returns numeric language plpgsql set search_path = public, pg_temp as $$
declare
  it jsonb; v_rec uuid; v_desc text; v_qtd numeric; v_preco numeric;
  r record; v_custo numeric; v_n int := 0;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A encomenda precisa ter ao menos um item.';
  end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    v_rec   := nullif(it ->> 'receita_id', '')::uuid;
    v_qtd   := (it ->> 'quantidade')::numeric;
    v_preco := (it ->> 'preco_unitario')::numeric;
    v_desc  := nullif(btrim(it ->> 'descricao'), '');
    v_custo := null;
    if v_qtd is null or v_qtd <= 0 then raise exception 'Quantidade do item deve ser maior que zero.'; end if;
    if v_rec is not null then
      select nome, coalesce(preco_venda, preco_sugerido) as preco into r
        from public.receitas where id = v_rec and user_id = p_uid;
      if not found then raise exception 'Receita não encontrada.'; end if;
      v_desc  := coalesce(v_desc, r.nome);
      v_preco := coalesce(v_preco, r.preco);
      v_custo := public.h_custo_unitario_receita(v_rec);
    end if;
    if v_desc is null then raise exception 'Descrição do item é obrigatória.'; end if;
    if v_preco is null or v_preco < 0 then raise exception 'Preço do item inválido.'; end if;
    insert into public.encomenda_itens
      (user_id, encomenda_id, receita_id, descricao, quantidade, preco_unitario, custo_snapshot, custo_snapshot_em)
    values (p_uid, p_enc, v_rec, v_desc, v_qtd, v_preco, v_custo,
            case when v_custo is null then null else now() end);
    v_n := v_n + 1;
  end loop;
  if public.fn_total_encomenda(p_enc) <= 0 then
    raise exception 'O total da encomenda deve ser maior que zero.';
  end if;
  return public.fn_total_encomenda(p_enc);
end $$;

-- ---------------------------------------------------------------------
-- CADASTRO
-- ---------------------------------------------------------------------
create or replace function public.criar_encomenda(
  p_cliente_id uuid, p_data_entrega timestamptz, p_tipo_entrega text,
  p_endereco text, p_observacoes text, p_itens jsonb, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid();
  v_cli public.clientes; v_id uuid; v_num int; v_total numeric; v_end text;
begin
  if p_chave_idempotencia is not null then
    select id into v_id from public.encomendas where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then return v_id; end if;
  end if;
  if p_data_entrega is null then raise exception 'Informe a data e hora da encomenda.'; end if;
  if p_tipo_entrega not in ('entrega','retirada') then raise exception 'Tipo inválido: use entrega ou retirada.'; end if;
  if p_tipo_entrega = 'entrega' then
    v_end := public.h_exige_texto(p_endereco, 'O endereço de entrega');
  else
    v_end := null;
  end if;
  select * into v_cli from public.clientes where id = p_cliente_id and user_id = v_uid;
  if not found then raise exception 'Cliente não encontrado.'; end if;
  if not v_cli.ativo then raise exception 'Cliente arquivado: reative-o para criar encomendas.'; end if;

  begin
    v_num := public.proximo_numero_modulo(v_uid, 'encomendas');
    insert into public.encomendas
      (user_id, numero, cliente_id, cliente_nome_snapshot, cliente_telefone_snapshot,
       data_entrega, tipo_entrega, endereco_entrega, observacoes, chave_idempotencia)
    values (v_uid, v_num, v_cli.id, v_cli.nome, v_cli.telefone,
            p_data_entrega, p_tipo_entrega, v_end, nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
    returning id into v_id;
  exception when unique_violation then
    -- corrida na mesma chave de idempotência: devolve a já criada
    select id into v_id from public.encomendas where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if v_id is null then raise; end if;
    return v_id;
  end;

  v_total := public.h_inserir_itens(v_id, v_uid, p_itens);
  perform public.h_hist(v_id, v_uid, 'criada', null, 'aguardando_confirmacao', v_total, null,
    jsonb_build_object('numero', v_num, 'tipo_entrega', p_tipo_entrega));
  return v_id;
end $$;

create or replace function public.atualizar_dados_encomenda(
  p_id uuid, p_data_entrega timestamptz, p_tipo_entrega text, p_endereco text, p_observacoes text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_end text;
begin
  e := public.h_trava_encomenda(p_id, v_uid);
  if e.status in ('entregue','cancelada') then
    raise exception 'Não é possível alterar os dados de encomenda %.', e.status;
  end if;
  if p_data_entrega is null then raise exception 'Informe a data e hora da encomenda.'; end if;
  if p_tipo_entrega not in ('entrega','retirada') then raise exception 'Tipo inválido: use entrega ou retirada.'; end if;
  v_end := case when p_tipo_entrega = 'entrega' then public.h_exige_texto(p_endereco, 'O endereço de entrega') else null end;
  update public.encomendas
     set data_entrega = p_data_entrega, tipo_entrega = p_tipo_entrega,
         endereco_entrega = v_end, observacoes = nullif(btrim(p_observacoes), '')
   where id = e.id;
  perform public.h_hist(e.id, v_uid, 'dados_alterados', null, null, null, null,
    jsonb_build_object('antes', jsonb_build_object('data_entrega', e.data_entrega, 'tipo_entrega', e.tipo_entrega,
                                                   'endereco_entrega', e.endereco_entrega, 'observacoes', e.observacoes),
                       'depois', jsonb_build_object('data_entrega', p_data_entrega, 'tipo_entrega', p_tipo_entrega,
                                                    'endereco_entrega', v_end, 'observacoes', nullif(btrim(p_observacoes), ''))));
end $$;

create or replace function public.substituir_itens_encomenda(p_id uuid, p_itens jsonb)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_antes numeric; v_depois numeric;
begin
  e := public.h_trava_encomenda(p_id, v_uid);
  v_antes := public.fn_total_encomenda(e.id);
  delete from public.encomenda_itens where encomenda_id = e.id and user_id = v_uid;  -- trigger valida bloqueios
  v_depois := public.h_inserir_itens(e.id, v_uid, p_itens);
  perform public.h_hist(e.id, v_uid, 'itens_alterados', null, null, v_depois, null,
    jsonb_build_object('total_anterior', v_antes, 'total_novo', v_depois));
  return v_depois;
end $$;

-- ---------------------------------------------------------------------
-- STATUS
-- ---------------------------------------------------------------------
create or replace function public.alterar_status_encomenda(
  p_id uuid, p_novo_status text, p_confirmar_saldo_pendente boolean default false, p_motivo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); e public.encomendas;
  v_ordem text[] := array['aguardando_confirmacao','confirmada','em_producao','pronta','entregue'];
  v_i int; v_j int; v_saldo numeric;
begin
  e := public.h_trava_encomenda(p_id, v_uid);
  if e.status = 'cancelada' then raise exception 'Encomenda cancelada é um estado final.'; end if;
  if p_novo_status = 'cancelada' then raise exception 'Use a função de cancelamento.'; end if;
  v_i := array_position(v_ordem, e.status);
  v_j := array_position(v_ordem, p_novo_status);
  if v_j is null then raise exception 'Status inválido.'; end if;
  if v_j = v_i then raise exception 'A encomenda já está neste status.'; end if;
  if abs(v_j - v_i) <> 1 then raise exception 'Só é possível avançar ou voltar uma etapa por vez.'; end if;
  if e.status = 'entregue' then raise exception 'Para voltar uma encomenda entregue use "desfazer entrega" (exige motivo).'; end if;

  perform set_config('app.rpc_status', '1', true);
  if p_novo_status = 'entregue' then
    v_saldo := greatest(public.fn_total_encomenda(e.id) - public.fn_recebido(e.id), 0);
    if v_saldo > 0 and not coalesce(p_confirmar_saldo_pendente, false) then
      raise exception 'SALDO_PENDENTE: a encomenda tem saldo de R$ % a receber. Confirme para entregar mesmo assim.', to_char(v_saldo, 'FM999999990.00');
    end if;
    update public.encomendas set status = 'entregue', entregue_em = now() where id = e.id;
    perform public.h_hist(e.id, v_uid, 'status_alterado', e.status, 'entregue', v_saldo, p_motivo,
      jsonb_build_object('saldo_pendente', v_saldo, 'confirmado_com_saldo', v_saldo > 0));
  else
    update public.encomendas set status = p_novo_status where id = e.id;
    perform public.h_hist(e.id, v_uid,
      case when v_j > v_i then 'status_alterado' else 'status_revertido' end,
      e.status, p_novo_status, null, p_motivo);
  end if;
  perform set_config('app.rpc_status', '', true);
end $$;

create or replace function public.desfazer_entrega(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_m text;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo');
  e := public.h_trava_encomenda(p_id, v_uid);
  if e.status <> 'entregue' then raise exception 'A encomenda não está entregue.'; end if;
  perform set_config('app.rpc_status', '1', true);
  update public.encomendas set status = 'pronta', entregue_em = null where id = e.id;
  perform set_config('app.rpc_status', '', true);
  perform public.h_hist(e.id, v_uid, 'entrega_desfeita', 'entregue', 'pronta', null, v_m,
    jsonb_build_object('entregue_em_anterior', e.entregue_em));
end $$;

create or replace function public.cancelar_encomenda(
  p_id uuid, p_motivo text, p_recebido_esperado numeric default null, p_devolucao_prevista numeric default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_m text; v_rec numeric;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo do cancelamento');
  e := public.h_trava_encomenda(p_id, v_uid);
  if e.status = 'cancelada' then raise exception 'A encomenda já está cancelada.'; end if;
  if e.status = 'entregue' then raise exception 'Encomenda entregue: desfaça a entrega (com motivo) antes de cancelar.'; end if;
  v_rec := public.fn_recebido(e.id);
  if p_recebido_esperado is not null and p_recebido_esperado <> v_rec then
    raise exception 'RECEBIDO_DIVERGENTE: o valor recebido mudou (agora R$ %). Reavalie a devolução.', to_char(v_rec, 'FM999999990.00');
  end if;
  if p_devolucao_prevista is not null then
    if p_devolucao_prevista <= 0 or p_devolucao_prevista <> round(p_devolucao_prevista, 2) then
      raise exception 'Previsão de devolução inválida.';
    end if;
    if p_devolucao_prevista > v_rec then
      raise exception 'A previsão de devolução não pode ser maior que o valor recebido (R$ %).', to_char(v_rec, 'FM999999990.00');
    end if;
  end if;
  perform set_config('app.rpc_status', '1', true);
  update public.encomendas
     set status = 'cancelada', cancelada_em = now(), cancelamento_motivo = v_m where id = e.id;
  perform set_config('app.rpc_status', '', true);
  perform public.h_hist(e.id, v_uid, 'cancelada', e.status, 'cancelada', v_rec, v_m,
    jsonb_build_object('recebido', v_rec));
  if p_devolucao_prevista is not null then
    perform public.h_hist(e.id, v_uid, 'devolucao_prevista_definida', null, null, p_devolucao_prevista, null,
      jsonb_build_object('recebido', v_rec));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- PAGAMENTOS
-- ---------------------------------------------------------------------
create or replace function public.registrar_pagamento(
  p_encomenda_id uuid, p_forma text, p_valor numeric,
  p_data timestamptz default null, p_observacoes text default null,
  p_tipo text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); e public.encomendas; v_id uuid;
  v_total numeric; v_rec numeric; v_saldo numeric; v_sinal numeric; v_tipo text;
begin
  e := public.h_trava_encomenda(p_encomenda_id, v_uid);
  if p_chave_idempotencia is not null then
    select id into v_id from public.pagamentos where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then return v_id; end if;
  end if;
  if e.status = 'cancelada' then raise exception 'Não é possível registrar recebimento em encomenda cancelada.'; end if;
  perform public.h_valor_valido(p_valor);
  v_total := public.fn_total_encomenda(e.id);
  v_rec   := public.fn_recebido(e.id);
  v_saldo := v_total - v_rec;
  v_sinal := round(v_total * 0.5, 2);
  if p_valor > v_saldo then
    raise exception 'O valor (R$ %) excede o saldo da encomenda (R$ %).',
      to_char(p_valor, 'FM999999990.00'), to_char(v_saldo, 'FM999999990.00');
  end if;

  if p_tipo is null then
    v_tipo := case when v_rec = 0 and p_valor = v_total then 'antecipado'
                   when v_rec = 0 and p_valor = v_sinal  then 'sinal'
                   when p_valor = v_saldo                then 'final'
                   else 'complementar' end;
  else
    v_tipo := p_tipo;
    if v_tipo = 'sinal' then
      if p_valor <> v_sinal then raise exception 'O sinal é fixo em 50%% do total (R$ %).', to_char(v_sinal, 'FM999999990.00'); end if;
      if exists (select 1 from public.pagamentos where encomenda_id = e.id and tipo = 'sinal' and anulado_em is null) then
        raise exception 'Já existe um sinal ativo nesta encomenda.';
      end if;
    elsif v_tipo = 'antecipado' then
      if v_rec <> 0 or p_valor <> v_total then raise exception 'Pagamento antecipado deve quitar 100%% do total, sem recebimentos anteriores.'; end if;
    elsif v_tipo = 'final' then
      if p_valor <> v_saldo then raise exception 'O pagamento final deve quitar o saldo restante (R$ %).', to_char(v_saldo, 'FM999999990.00'); end if;
    elsif v_tipo <> 'complementar' then
      raise exception 'Tipo de pagamento inválido.';
    end if;
  end if;

  insert into public.pagamentos (user_id, encomenda_id, tipo, forma, valor, data_pagamento, observacoes, chave_idempotencia)
  values (v_uid, e.id, v_tipo, p_forma, p_valor, coalesce(p_data, now()), nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
  returning id into v_id;
  perform public.h_hist(e.id, v_uid, 'pagamento_registrado', null, null, p_valor, p_observacoes,
    jsonb_build_object('pagamento_id', v_id, 'tipo', v_tipo, 'forma', p_forma, 'recebido_apos', v_rec + p_valor));
  return v_id;
end $$;

create or replace function public.anular_pagamento(p_pagamento_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); p public.pagamentos; e public.encomendas;
  v_m text; v_rec numeric; v_prev numeric;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo da anulação');
  select * into p from public.pagamentos where id = p_pagamento_id and user_id = v_uid;
  if not found then raise exception 'Pagamento não encontrado.' using errcode = 'P0002'; end if;
  e := public.h_trava_encomenda(p.encomenda_id, v_uid);
  select * into p from public.pagamentos where id = p_pagamento_id;  -- relê sob trava
  if p.anulado_em is not null then raise exception 'Pagamento já anulado.'; end if;

  update public.pagamentos set anulado_em = now(), anulado_por = v_uid, anulado_motivo = v_m where id = p.id;
  v_rec := public.fn_recebido(e.id);
  perform public.h_hist(e.id, v_uid, 'pagamento_anulado', null, null, p.valor, v_m,
    jsonb_build_object('pagamento_id', p.id, 'tipo', p.tipo, 'recebido_apos', v_rec, 'encomenda_cancelada', e.status = 'cancelada'));
  if e.status = 'cancelada' then
    v_prev := public.fn_previsao_atual(e.id);
    if v_prev is not null and v_prev > v_rec then
      perform public.h_hist(e.id, v_uid, 'devolucao_prevista_ajustada', null, null, v_rec, null,
        jsonb_build_object('previsao_anterior', v_prev, 'motivo', 'anulação de pagamento reduziu o valor recebido'));
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- DEVOLUÇÕES
-- ---------------------------------------------------------------------
create or replace function public.registrar_devolucao(
  p_encomenda_id uuid, p_forma text, p_valor numeric,
  p_data timestamptz default null, p_observacoes text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_id uuid; v_rec numeric; v_dev numeric;
begin
  e := public.h_trava_encomenda(p_encomenda_id, v_uid);
  if p_chave_idempotencia is not null then
    select id into v_id from public.devolucoes where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then return v_id; end if;
  end if;
  if e.status <> 'cancelada' then raise exception 'Devolução só pode ser registrada em encomenda cancelada.'; end if;
  perform public.h_valor_valido(p_valor);
  v_rec := public.fn_recebido(e.id); v_dev := public.fn_devolvido(e.id);
  if v_dev + p_valor > v_rec then
    raise exception 'O total devolvido (R$ %) não pode ultrapassar o total recebido (R$ %).',
      to_char(v_dev + p_valor, 'FM999999990.00'), to_char(v_rec, 'FM999999990.00');
  end if;
  insert into public.devolucoes (user_id, encomenda_id, forma, valor, data_devolucao, observacoes, chave_idempotencia)
  values (v_uid, e.id, p_forma, p_valor, coalesce(p_data, now()), nullif(btrim(p_observacoes), ''), p_chave_idempotencia)
  returning id into v_id;
  perform public.h_hist(e.id, v_uid, 'devolucao_registrada', null, null, p_valor, p_observacoes,
    jsonb_build_object('devolucao_id', v_id, 'forma', p_forma, 'devolvido_apos', v_dev + p_valor, 'recebido', v_rec));
  return v_id;
end $$;

create or replace function public.anular_devolucao(p_devolucao_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); d public.devolucoes; e public.encomendas; v_m text;
begin
  v_m := public.h_exige_texto(p_motivo, 'O motivo da anulação');
  select * into d from public.devolucoes where id = p_devolucao_id and user_id = v_uid;
  if not found then raise exception 'Devolução não encontrada.' using errcode = 'P0002'; end if;
  e := public.h_trava_encomenda(d.encomenda_id, v_uid);
  select * into d from public.devolucoes where id = p_devolucao_id;
  if d.anulado_em is not null then raise exception 'Devolução já anulada.'; end if;
  update public.devolucoes set anulado_em = now(), anulado_por = v_uid, anulado_motivo = v_m where id = d.id;
  perform public.h_hist(e.id, v_uid, 'devolucao_anulada', null, null, d.valor, v_m,
    jsonb_build_object('devolucao_id', d.id, 'devolvido_apos', public.fn_devolvido(e.id)));
end $$;

create or replace function public.definir_devolucao_prevista(p_encomenda_id uuid, p_valor_total numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_rec numeric; v_dev numeric; v_prev numeric;
begin
  e := public.h_trava_encomenda(p_encomenda_id, v_uid);
  if e.status <> 'cancelada' then raise exception 'A previsão de devolução só existe em encomenda cancelada.'; end if;
  perform public.h_valor_valido(p_valor_total);
  v_rec := public.fn_recebido(e.id); v_dev := public.fn_devolvido(e.id); v_prev := public.fn_previsao_atual(e.id);
  if p_valor_total > v_rec then
    raise exception 'A previsão (R$ %) não pode ser maior que o valor recebido (R$ %).',
      to_char(p_valor_total, 'FM999999990.00'), to_char(v_rec, 'FM999999990.00');
  end if;
  if p_valor_total < v_dev then
    raise exception 'A previsão (R$ %) não pode ser menor que o já devolvido (R$ %).',
      to_char(p_valor_total, 'FM999999990.00'), to_char(v_dev, 'FM999999990.00');
  end if;
  if v_prev is not distinct from p_valor_total then return; end if;
  perform public.h_hist(e.id, v_uid,
    case when v_prev is null then 'devolucao_prevista_definida' else 'devolucao_prevista_alterada' end,
    null, null, p_valor_total, null,
    jsonb_build_object('previsao_anterior', v_prev, 'recebido', v_rec, 'devolvido', v_dev));
end $$;

create or replace function public.encerrar_devolucao_prevista(p_encomenda_id uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); e public.encomendas; v_prev numeric;
begin
  e := public.h_trava_encomenda(p_encomenda_id, v_uid);
  v_prev := public.fn_previsao_atual(e.id);
  if v_prev is null then raise exception 'Não há previsão de devolução vigente.'; end if;
  perform public.h_hist(e.id, v_uid, 'devolucao_prevista_encerrada', null, null, null, p_motivo,
    jsonb_build_object('previsao_encerrada', v_prev, 'devolvido', public.fn_devolvido(e.id)));
end $$;

-- ---------------------------------------------------------------------
-- PERMISSÕES: auxiliares e cálculo internos; RPCs só para usuários autenticados
-- ---------------------------------------------------------------------
revoke all on function
  public.h_uid(), public.h_trava_encomenda(uuid, uuid),
  public.h_hist(uuid, uuid, text, text, text, numeric, text, jsonb),
  public.h_exige_texto(text, text), public.h_valor_valido(numeric),
  public.h_custo_unitario_receita(uuid), public.h_inserir_itens(uuid, uuid, jsonb)
  from public, anon, authenticated;

revoke all on function
  public.criar_encomenda(uuid, timestamptz, text, text, text, jsonb, text),
  public.atualizar_dados_encomenda(uuid, timestamptz, text, text, text),
  public.substituir_itens_encomenda(uuid, jsonb),
  public.alterar_status_encomenda(uuid, text, boolean, text),
  public.desfazer_entrega(uuid, text),
  public.cancelar_encomenda(uuid, text, numeric, numeric),
  public.registrar_pagamento(uuid, text, numeric, timestamptz, text, text, text),
  public.anular_pagamento(uuid, text),
  public.registrar_devolucao(uuid, text, numeric, timestamptz, text, text),
  public.anular_devolucao(uuid, text),
  public.definir_devolucao_prevista(uuid, numeric),
  public.encerrar_devolucao_prevista(uuid, text)
  from public, anon;

grant execute on function
  public.criar_encomenda(uuid, timestamptz, text, text, text, jsonb, text),
  public.atualizar_dados_encomenda(uuid, timestamptz, text, text, text),
  public.substituir_itens_encomenda(uuid, jsonb),
  public.alterar_status_encomenda(uuid, text, boolean, text),
  public.desfazer_entrega(uuid, text),
  public.cancelar_encomenda(uuid, text, numeric, numeric),
  public.registrar_pagamento(uuid, text, numeric, timestamptz, text, text, text),
  public.anular_pagamento(uuid, text),
  public.registrar_devolucao(uuid, text, numeric, timestamptz, text, text),
  public.anular_devolucao(uuid, text),
  public.definir_devolucao_prevista(uuid, numeric),
  public.encerrar_devolucao_prevista(uuid, text)
  to authenticated;

-- fn_* de cálculo: apenas leitura, usadas pelas views (security invoker) e RPCs
revoke all on function public.fn_total_encomenda(uuid), public.fn_recebido(uuid),
  public.fn_devolvido(uuid), public.fn_previsao_atual(uuid) from public, anon;
grant execute on function public.fn_total_encomenda(uuid), public.fn_recebido(uuid),
  public.fn_devolvido(uuid), public.fn_previsao_atual(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';

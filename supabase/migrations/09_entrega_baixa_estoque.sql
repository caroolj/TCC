-- =====================================================================
-- DoceGestão · Migration 09 · ENTREGA: ENTRADA AUTOMÁTICA DE PEDIDO + BAIXA AUTOMÁTICA DE ESTOQUE
--
-- Pré-requisito: migration 08 aplicada.
-- NÃO altera: status/fluxo de Pedidos (triggers pedidos_validar_transicao e pedidos_set_entregue_em
-- continuam como estão), o modelo financeiro de Encomendas (RPCs de pagamento/devolução/status
-- ficam intactos), DRE, receitas, fichas técnicas. Só ACRESCENTA gatilhos AFTER.
--
-- Regras:
--  * PEDIDO entregue = 100% pago. Gera UMA entrada no caixa com total_venda (nunca valor_total),
--    datada em entregue_em. Sem registro de pagamento separado.
--  * ENCOMENDA entregue NÃO gera entrada (continua valendo o modelo aprovado: só recebimentos efetivos).
--  * Pedido E Encomenda entregues dão baixa no estoque pelas fichas técnicas (receita_ingredientes),
--    na MESMA transação da mudança de status. Estoque insuficiente => a entrega não conclui.
--  * Desfazer entrega: estorna a entrada (Pedido) e devolve o estoque, sem apagar nada.
--  * Cada entrega tem um evento (eventos_entrega.id) que controla caixa e baixa; entregar de novo
--    cria um evento novo.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Linhas de consumo de um evento (somente leitura; usado por validação e aplicação)
--    consumo = quantidade do item × quantidade da ficha técnica (por unidade vendida, mesma
--    convenção do DRE/insumos_giro), convertida para a unidade do estoque.
--    consumo IS NULL => unidades incompatíveis (não se inventa consumo).
--    Itens sem receita (personalizados) não entram.
-- ---------------------------------------------------------------------
create or replace function public.h_linhas_baixa(p_evento uuid)
returns table (estoque_id uuid, insumo text, unidade_estoque text, item_id uuid, item_descricao text,
               receita_id uuid, item_qtd numeric, qtd_receita numeric, un_receita text, consumo numeric)
language plpgsql stable set search_path = public, pg_temp as $$
declare ev public.eventos_entrega;
begin
  select * into ev from public.eventos_entrega where id = p_evento;
  if not found then return; end if;
  if ev.tipo = 'pedido' then
    return query
    select e.id, e.nome::text, e.unidade_medida::text, pi.id, r.nome::text, pi.receita_id,
           pi.quantidade::numeric, ri.quantidade::numeric, ri.unidade::text,
           public.h_converter_unidade(ri.quantidade, ri.unidade, e.unidade_medida) * pi.quantidade
      from public.pedido_itens pi
      join public.receitas r on r.id = pi.receita_id and r.user_id = ev.user_id
      join public.receita_ingredientes ri on ri.receita_id = r.id
      join public.estoque e on e.id = ri.estoque_id and e.user_id = ev.user_id
     where pi.pedido_id = ev.pedido_id and pi.receita_id is not null
       and coalesce(pi.quantidade, 0) > 0 and coalesce(ri.quantidade, 0) > 0
     order by e.id, pi.id, ri.id;
  else
    return query
    select e.id, e.nome::text, e.unidade_medida::text, ei.id, ei.descricao::text, ei.receita_id,
           ei.quantidade::numeric, ri.quantidade::numeric, ri.unidade::text,
           public.h_converter_unidade(ri.quantidade, ri.unidade, e.unidade_medida) * ei.quantidade
      from public.encomenda_itens ei
      join public.receitas r on r.id = ei.receita_id and r.user_id = ev.user_id
      join public.receita_ingredientes ri on ri.receita_id = r.id
      join public.estoque e on e.id = ri.estoque_id and e.user_id = ev.user_id
     where ei.encomenda_id = ev.encomenda_id and ei.user_id = ev.user_id and ei.receita_id is not null
       and coalesce(ri.quantidade, 0) > 0
     order by e.id, ei.id, ri.id;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. BAIXA: valida TUDO antes de mexer em qualquer estoque (sem baixa parcial, sem negativo)
-- ---------------------------------------------------------------------
create or replace function public.h_baixar_estoque(p_evento uuid)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  ev public.eventos_entrega; l record; est record;
  v_ids uuid[]; v_falta text; v_avisos jsonb := '[]'::jsonb;
  q0 numeric; p0 numeric; q1 numeric; p1 numeric; v_novo numeric;
begin
  select * into ev from public.eventos_entrega where id = p_evento and status = 'ativo' for update;
  if not found then raise exception 'Evento de entrega não encontrado ou já revertido.'; end if;
  -- idempotência: este evento já foi baixado?
  if exists (select 1 from public.estoque_movimentacoes where evento_entrega_id = ev.id and tipo = 'baixa_entrega') then
    return v_avisos;
  end if;

  -- unidades incompatíveis: não se baixa (nunca inventar consumo); fica registrado no evento
  select coalesce(jsonb_agg(distinct jsonb_build_object(
           'insumo', x.insumo, 'item', x.item_descricao,
           'motivo', 'Unidade da ficha técnica ("' || coalesce(x.un_receita, '?') || '") incompatível com a do estoque ("'
                     || coalesce(x.unidade_estoque, '?') || '"): sem baixa deste insumo.')), '[]'::jsonb)
    into v_avisos
    from public.h_linhas_baixa(ev.id) x where x.consumo is null;

  select array_agg(distinct x.estoque_id) into v_ids from public.h_linhas_baixa(ev.id) x where x.consumo is not null;
  if v_ids is not null then
    -- trava os insumos em ordem fixa (evita impasse entre duas entregas simultâneas)
    perform 1 from public.estoque where id = any(v_ids) and user_id = ev.user_id order by id for update;

    select string_agg(
             t.insumo || ' (necessário ' || trim_scale(round(t.necessario, 3))::text || ' ' || t.unidade
             || ', disponível ' || trim_scale(round(coalesce(e.quantidade, 0), 3))::text || ' ' || t.unidade
             || '; faltam ' || trim_scale(round(t.necessario - coalesce(e.quantidade, 0), 3))::text || ' ' || t.unidade || ')',
             '; ' order by t.insumo)
      into v_falta
      from (select x.estoque_id, max(x.insumo) as insumo, max(x.unidade_estoque) as unidade, sum(x.consumo) as necessario
              from public.h_linhas_baixa(ev.id) x where x.consumo is not null group by x.estoque_id) t
      join public.estoque e on e.id = t.estoque_id
     where t.necessario > coalesce(e.quantidade, 0);
    if v_falta is not null then
      raise exception 'ESTOQUE_INSUFICIENTE: não há estoque suficiente para concluir a entrega. Insumos: %. Nenhuma baixa foi feita.', v_falta;
    end if;

    for l in select * from public.h_linhas_baixa(ev.id) x where x.consumo is not null loop
      select quantidade, preco_total into q0, p0 from public.estoque where id = l.estoque_id;
      q0 := coalesce(q0, 0);
      v_novo := q0 - l.consumo;
      -- o custo unitário (preco_total/quantidade) é preservado: preco_total cai na mesma proporção
      update public.estoque
         set quantidade = v_novo,
             preco_total = case when q0 > 0 and p0 is not null then p0 * v_novo / q0 else p0 end
       where id = l.estoque_id and user_id = ev.user_id
       returning quantidade, preco_total into q1, p1;
      if q1 = q0 then
        v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('insumo', l.insumo, 'item', l.item_descricao,
          'motivo', 'Consumo menor que a precisão da quantidade do estoque: sem baixa.'));
        continue;
      end if;
      insert into public.estoque_movimentacoes
        (user_id, estoque_id, insumo_snapshot, unidade, tipo, quantidade_delta, preco_total_delta,
         evento_entrega_id, origem_tipo, pedido_id, encomenda_id, item_id, item_descricao, receita_id, ator, dados)
      values (ev.user_id, l.estoque_id, l.insumo, l.unidade_estoque, 'baixa_entrega',
              q1 - q0, coalesce(p1, 0) - coalesce(p0, 0),
              ev.id, ev.tipo, ev.pedido_id, ev.encomenda_id, l.item_id, l.item_descricao, l.receita_id,
              coalesce(auth.uid(), ev.user_id),
              jsonb_build_object('quantidade_item', l.item_qtd, 'quantidade_ficha', l.qtd_receita,
                                 'unidade_ficha', l.un_receita, 'consumo', l.consumo));
    end loop;
  end if;
  return v_avisos;
end $$;

-- Reverte a baixa de um evento: linhas de estorno que apontam para as originais (nunca apaga).
create or replace function public.h_reverter_baixa(p_evento uuid)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  ev public.eventos_entrega; o record; v_ids uuid[]; v_avisos jsonb := '[]'::jsonb;
  q0 numeric; p0 numeric; q1 numeric; p1 numeric; v_qd numeric; v_pd numeric;
begin
  select * into ev from public.eventos_entrega where id = p_evento;
  if not found then raise exception 'Evento de entrega não encontrado.'; end if;
  select array_agg(distinct m.estoque_id) into v_ids from public.estoque_movimentacoes m
   where m.evento_entrega_id = ev.id and m.tipo = 'baixa_entrega' and m.estoque_id is not null
     and not exists (select 1 from public.estoque_movimentacoes z where z.estorna_id = m.id);
  if v_ids is not null then
    perform 1 from public.estoque where id = any(v_ids) and user_id = ev.user_id order by id for update;
  end if;
  for o in select m.* from public.estoque_movimentacoes m
            where m.evento_entrega_id = ev.id and m.tipo = 'baixa_entrega'
              and not exists (select 1 from public.estoque_movimentacoes z where z.estorna_id = m.id)
            order by m.seq loop
    v_qd := -o.quantidade_delta; v_pd := -o.preco_total_delta;
    if o.estoque_id is null then
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('insumo', o.insumo_snapshot,
        'motivo', 'Insumo removido do estoque: a devolução não pôde ser aplicada.'));
      q0 := 0; q1 := 0; p0 := 0; p1 := 0;
    else
      select quantidade, preco_total into q0, p0 from public.estoque where id = o.estoque_id and user_id = ev.user_id;
      if not found then
        v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('insumo', o.insumo_snapshot,
          'motivo', 'Insumo não encontrado: a devolução não pôde ser aplicada.'));
        q0 := 0; q1 := 0; p0 := 0; p1 := 0;
      else
        update public.estoque set quantidade = coalesce(q0, 0) + v_qd, preco_total = coalesce(p0, 0) + v_pd
         where id = o.estoque_id and user_id = ev.user_id
         returning quantidade, preco_total into q1, p1;
        q0 := coalesce(q0, 0); p0 := coalesce(p0, 0);
      end if;
    end if;
    insert into public.estoque_movimentacoes
      (user_id, estoque_id, insumo_snapshot, unidade, tipo, quantidade_delta, preco_total_delta,
       evento_entrega_id, origem_tipo, pedido_id, encomenda_id, item_id, item_descricao, receita_id,
       estorna_id, ator, dados)
    values (ev.user_id, o.estoque_id, o.insumo_snapshot, o.unidade, 'estorno_baixa',
            case when q1 - q0 > 0 then q1 - q0 else v_qd end, case when q1 - q0 > 0 then p1 - p0 else v_pd end,
            ev.id, o.origem_tipo, o.pedido_id, o.encomenda_id, o.item_id, o.item_descricao, o.receita_id,
            o.id, coalesce(auth.uid(), ev.user_id), jsonb_build_object('entrega_desfeita', true));
  end loop;
  return v_avisos;
end $$;

-- ---------------------------------------------------------------------
-- 3. EVENTO DE ENTREGA DO PEDIDO: entrada no caixa (total_venda) + baixa
-- ---------------------------------------------------------------------
create or replace function public.h_registrar_entrega_pedido(p_ped public.pedidos, p_retroativo boolean default false)
returns uuid language plpgsql set search_path = public, pg_temp as $$
declare
  v_ev uuid := gen_random_uuid(); v_id uuid; v_valor numeric; v_avisos jsonb := '[]'::jsonb;
  v_ref text; v_data timestamptz; m record; v_subst int := 0; v_baixa jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('entrega:pedido:' || p_ped.id::text, 0));
  select id into v_id from public.eventos_entrega where pedido_id = p_ped.id and status = 'ativo';
  if found then return v_id; end if;            -- sem duplicidade: já existe evento ativo

  v_ref := coalesce(nullif(btrim(p_ped.cliente_nome), ''), 'cliente');
  v_data := coalesce(p_ped.entregue_em, now());
  -- EXCLUSIVAMENTE total_venda (valor_total é legado e nunca é usado aqui)
  v_valor := round(p_ped.total_venda, 2);
  if v_valor is null or v_valor <= 0 then
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
      'motivo', 'Pedido sem total_venda (maior que zero): nenhuma entrada foi gerada no caixa.'));
    v_valor := null;
  end if;
  if p_retroativo then
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
      'motivo', 'Registro retroativo de pedido entregue antes da migration 09: entrada gerada, sem baixa de estoque.'));
  end if;

  insert into public.eventos_entrega (id, user_id, tipo, pedido_id, referencia_snapshot, entregue_em,
                                      retroativo, valor_caixa, avisos)
  values (v_ev, p_ped.user_id, 'pedido', p_ped.id, v_ref, v_data, p_retroativo, v_valor, v_avisos);

  if v_valor is not null then
    -- recebimentos manuais antigos (migration 06) deste pedido são substituídos pela entrada
    -- automática (estorno datado e com motivo; nada é apagado) para o pedido não contar duas vezes.
    for m in select id from public.movimentacoes_caixa
              where pedido_id = p_ped.id and user_id = p_ped.user_id and origem = 'pedido'
                and evento_entrega_id is null and natureza = 'entrada' and anulado_em is null
              order by created_at loop
      update public.movimentacoes_caixa
         set anulado_em = now(), anulado_por = coalesce(auth.uid(), p_ped.user_id),
             anulado_motivo = 'Substituída pela entrada automática da entrega do pedido (pedido entregue = 100% pago).'
       where id = m.id;
      v_subst := v_subst + 1;
    end loop;
    insert into public.movimentacoes_caixa
      (user_id, natureza, valor, data_movimento, descricao, categoria, forma, origem, pedido_id,
       evento_entrega_id, chave_idempotencia)
    values (p_ped.user_id, 'entrada', v_valor, v_data, left('Pedido entregue: ' || v_ref, 200), 'venda', null,
            'pedido', p_ped.id, v_ev, 'entrega:' || v_ev::text);
  end if;

  if not p_retroativo then
    v_baixa := public.h_baixar_estoque(v_ev);
    if jsonb_array_length(v_baixa) > 0 or v_subst > 0 then
      update public.eventos_entrega
         set avisos = avisos || v_baixa
                       || case when v_subst > 0 then jsonb_build_array(jsonb_build_object(
                            'motivo', v_subst || ' recebimento(s) manual(is) antigo(s) substituído(s) pela entrada automática.'))
                          else '[]'::jsonb end
       where id = v_ev;
    end if;
  end if;
  return v_ev;
end $$;

-- ---------------------------------------------------------------------
-- 4. EVENTO DE ENTREGA DA ENCOMENDA: só baixa (nenhuma entrada: vale o modelo aprovado)
-- ---------------------------------------------------------------------
create or replace function public.h_registrar_entrega_encomenda(p_enc public.encomendas)
returns uuid language plpgsql set search_path = public, pg_temp as $$
declare v_ev uuid := gen_random_uuid(); v_id uuid; v_baixa jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('entrega:encomenda:' || p_enc.id::text, 0));
  select id into v_id from public.eventos_entrega where encomenda_id = p_enc.id and status = 'ativo';
  if found then return v_id; end if;
  insert into public.eventos_entrega (id, user_id, tipo, encomenda_id, referencia_snapshot, entregue_em)
  values (v_ev, p_enc.user_id, 'encomenda', p_enc.id,
          p_enc.numero_visual || ' - ' || p_enc.cliente_nome_snapshot, coalesce(p_enc.entregue_em, now()));
  v_baixa := public.h_baixar_estoque(v_ev);
  if jsonb_array_length(v_baixa) > 0 then
    update public.eventos_entrega set avisos = avisos || v_baixa where id = v_ev;
  end if;
  return v_ev;
end $$;

-- ---------------------------------------------------------------------
-- 5. DESFAZER ENTREGA (idempotente: um evento só é revertido uma vez)
-- ---------------------------------------------------------------------
create or replace function public.h_reverter_entrega(p_evento uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare ev public.eventos_entrega; v_baixa jsonb; v_uid uuid;
begin
  select * into ev from public.eventos_entrega where id = p_evento for update;
  if not found or ev.status <> 'ativo' then return; end if;
  v_uid := coalesce(auth.uid(), ev.user_id);
  update public.movimentacoes_caixa
     set anulado_em = now(), anulado_por = v_uid,
         anulado_motivo = 'Entrega desfeita: entrada estornada.'
   where evento_entrega_id = ev.id and anulado_em is null;
  v_baixa := public.h_reverter_baixa(ev.id);
  update public.eventos_entrega
     set status = 'revertido', revertido_em = now(), revertido_por = v_uid,
         avisos = avisos || v_baixa
   where id = ev.id;
end $$;

-- ---------------------------------------------------------------------
-- 6. GATILHOS (AFTER: rodam na mesma transação; qualquer erro desfaz a mudança de status)
-- ---------------------------------------------------------------------
create or replace function public.pedidos_apos_status()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_novo boolean := lower(coalesce(new.status, '')) = 'entregue'; v_ev uuid;
begin
  if tg_op = 'INSERT' then
    if v_novo then perform public.h_registrar_entrega_pedido(new, false); end if;
    return null;
  end if;
  if v_novo and lower(coalesce(old.status, '')) <> 'entregue' then
    perform public.h_registrar_entrega_pedido(new, false);
  elsif not v_novo and lower(coalesce(old.status, '')) = 'entregue' then
    select id into v_ev from public.eventos_entrega
     where pedido_id = new.id and user_id = new.user_id and status = 'ativo';
    if found then perform public.h_reverter_entrega(v_ev); end if;
  end if;
  return null;
end $$;
create trigger trg_pedidos_apos_status after insert or update of status on public.pedidos
  for each row execute function public.pedidos_apos_status();

create or replace function public.encomendas_apos_status()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ev uuid;
begin
  if new.status = 'entregue' and old.status is distinct from 'entregue' then
    perform public.h_registrar_entrega_encomenda(new);
  elsif old.status = 'entregue' and new.status is distinct from 'entregue' then
    select id into v_ev from public.eventos_entrega
     where encomenda_id = new.id and user_id = new.user_id and status = 'ativo';
    if found then perform public.h_reverter_entrega(v_ev); end if;
  end if;
  return null;
end $$;
create trigger trg_encomendas_apos_status after update of status on public.encomendas
  for each row execute function public.encomendas_apos_status();

-- ---------------------------------------------------------------------
-- 7. Recebimento MANUAL de pedido (migration 06) deixa de existir: pedido entregue já é 100% pago.
--    A função é mantida só para dar uma mensagem clara a versões antigas do app.
--    Registros antigos continuam no histórico (e são substituídos na primeira entrega/ preenchimento).
-- ---------------------------------------------------------------------
create or replace function public.registrar_entrada_pedido(
  p_pedido_id uuid, p_valor numeric, p_forma text default null,
  p_data timestamptz default null, p_observacoes text default null,
  p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
begin
  raise exception 'O recebimento manual de pedido foi desativado: um pedido entregue já é considerado 100%% pago e gera a entrada no caixa automaticamente.';
end $$;

-- ---------------------------------------------------------------------
-- 8. PEDIDOS JÁ ENTREGUES ANTES DESTA MIGRATION (preenchimento explícito, em duas etapas)
--    Sem isto o Fluxo de Caixa não teria a entrada deles (causa real da divergência com o DRE).
--    Gera SOMENTE a entrada (data = entregue_em original). NÃO baixa estoque retroativamente.
-- ---------------------------------------------------------------------
create or replace function public.pedidos_entregues_sem_entrada()
returns table (pedido_id uuid, cliente text, total_venda numeric, entregue_em timestamptz,
               entradas_manuais_ativas numeric, situacao text)
language sql stable security invoker set search_path = public, pg_temp as $$
  select p.id, coalesce(nullif(btrim(p.cliente_nome), ''), 'cliente'), p.total_venda, p.entregue_em,
         coalesce((select sum(m.valor) from public.movimentacoes_caixa m
                    where m.pedido_id = p.id and m.origem = 'pedido' and m.evento_entrega_id is null
                      and m.natureza = 'entrada' and m.anulado_em is null), 0),
         case when p.entregue_em is null then 'sem_data_entrega'
              when coalesce(round(p.total_venda, 2), 0) <= 0 then 'sem_total_venda'
              else 'pronto' end
    from public.pedidos p
   where p.user_id = auth.uid() and lower(coalesce(p.status, '')) = 'entregue'
     and not exists (select 1 from public.eventos_entrega ev where ev.pedido_id = p.id and ev.status = 'ativo')
   order by p.entregue_em nulls last $$;

create or replace function public.gerar_entradas_pedidos_entregues(p_confirmar boolean default false)
returns table (gerados integer, ignorados integer, valor_total numeric)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.h_uid(); p public.pedidos; v_g int := 0; v_i int := 0; v_v numeric := 0;
begin
  if not coalesce(p_confirmar, false) then
    raise exception 'Confirmação obrigatória. Consulte primeiro pedidos_entregues_sem_entrada() e confirme com p_confirmar = true.';
  end if;
  for p in select * from public.pedidos
            where user_id = v_uid and lower(coalesce(status, '')) = 'entregue'
              and not exists (select 1 from public.eventos_entrega ev where ev.pedido_id = pedidos.id and ev.status = 'ativo')
            order by entregue_em nulls last loop
    if p.entregue_em is null or coalesce(round(p.total_venda, 2), 0) <= 0 then
      v_i := v_i + 1;
    else
      perform public.h_registrar_entrega_pedido(p, true);
      v_g := v_g + 1; v_v := v_v + round(p.total_venda, 2);
    end if;
  end loop;
  return query select v_g, v_i, v_v;
end $$;

-- ---------------------------------------------------------------------
-- 9. Permissões
-- ---------------------------------------------------------------------
revoke all on function
  public.h_linhas_baixa(uuid), public.h_baixar_estoque(uuid), public.h_reverter_baixa(uuid),
  public.h_registrar_entrega_pedido(public.pedidos, boolean), public.h_registrar_entrega_encomenda(public.encomendas),
  public.h_reverter_entrega(uuid), public.pedidos_apos_status(), public.encomendas_apos_status()
  from public, anon, authenticated;
revoke all on function public.registrar_entrada_pedido(uuid, numeric, text, timestamptz, text, text),
  public.pedidos_entregues_sem_entrada(), public.gerar_entradas_pedidos_entregues(boolean) from public, anon;
grant execute on function public.registrar_entrada_pedido(uuid, numeric, text, timestamptz, text, text),
  public.pedidos_entregues_sem_entrada(), public.gerar_entradas_pedidos_entregues(boolean) to authenticated;

commit;
notify pgrst, 'reload schema';

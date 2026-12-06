-- =====================================================================
-- DoceGestão · Migration 11 · COMPRA DE INSUMO NOVO (cadastro no Estoque + saída no caixa, atomicamente)
--
-- Usada pela tela de Estoque: ao cadastrar um insumo NOVO e responder "Sim, foi compra" à pergunta
-- "Isso foi uma compra?", o insumo é criado no Estoque e a saída (compra paga) é lançada no Fluxo de
-- Caixa na MESMA transação: ou grava os dois, ou não grava nada (sem item sem compra, sem compra sem item).
--
-- Pré-requisito: migration 08 aplicada (usa registrar_compra_insumo e estoque_movimentacoes).
-- Só CRIA uma função nova. Não altera tabelas, dados, triggers, nem migrations anteriores.
--
-- Regras:
--  * O Estoque nasce com a quantidade e o valor pagos (custo unitário = valor / quantidade),
--    exatamente como o cadastro manual de hoje; não existe estado intermediário com quantidade zero.
--  * A saída no caixa tem origem 'compra' e categoria insumos/embalagens, como qualquer outra compra,
--    e fica ligada ao insumo. O histórico do estoque recebe o movimento 'compra'.
--  * Anular depois: anular_compra_insumo(id, motivo, true) estorna o caixa e devolve o estoque
--    (se ainda não foi consumido), como em toda compra.
--  * Idempotência: a mesma chave não cria dois insumos nem duas saídas (toque duplo / reenvio).
--  * Compra ≠ consumo: a baixa na entrega continua sem gerar saída de caixa.
-- =====================================================================
begin;

create or replace function public.registrar_compra_insumo_novo(
  p_nome text, p_unidade text, p_quantidade numeric, p_valor numeric,
  p_estoque_minimo numeric default null, p_categoria text default 'insumos', p_forma text default null,
  p_data timestamptz default null, p_observacoes text default null, p_chave_idempotencia text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.h_uid(); v_nome text := btrim(coalesce(p_nome, ''));
  x public.movimentacoes_caixa; v_est uuid; v_mov uuid;
begin
  if p_chave_idempotencia is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':compra_nova:' || p_chave_idempotencia, 0));
    select * into x from public.movimentacoes_caixa where user_id = v_uid and chave_idempotencia = p_chave_idempotencia;
    if found then
      if x.origem <> 'compra' or x.valor <> p_valor then
        raise exception 'Esta chave de idempotência já foi usada em outra movimentação.';
      end if;
      return x.id;
    end if;
  end if;

  perform public.h_valor_valido(p_valor);
  if v_nome = '' then raise exception 'Informe o nome do insumo.'; end if;
  if char_length(v_nome) > 120 then raise exception 'O nome do insumo deve ter no máximo 120 caracteres.'; end if;
  if p_unidade is null or p_unidade not in ('g', 'kg', 'ml', 'L', 'un') then
    raise exception 'Unidade inválida: use g, kg, ml, L ou un.';
  end if;
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Informe a quantidade comprada (maior que zero).'; end if;
  if p_estoque_minimo is not null and p_estoque_minimo < 0 then raise exception 'O estoque mínimo não pode ser negativo.'; end if;

  insert into public.estoque (user_id, nome, quantidade, unidade_medida, preco_total, estoque_minimo)
  values (v_uid, v_nome, p_quantidade, p_unidade, p_valor, coalesce(p_estoque_minimo, 0))
  returning id into v_est;

  -- a saída de caixa (valida categoria e forma; se falhar, o insumo acima também é desfeito)
  v_mov := public.registrar_compra_insumo(
    p_valor, v_est, p_quantidade, p_unidade, 'Compra de ' || v_nome, p_categoria, p_forma, p_data,
    false, p_observacoes, p_chave_idempotencia);

  -- histórico do estoque: a quantidade e o valor que nasceram com este insumo vieram desta compra
  insert into public.estoque_movimentacoes
    (user_id, estoque_id, insumo_snapshot, unidade, tipo, quantidade_delta, preco_total_delta,
     origem_tipo, movimento_caixa_id, ator, dados)
  values (v_uid, v_est, v_nome, p_unidade, 'compra', p_quantidade, p_valor,
          'compra', v_mov, v_uid,
          jsonb_build_object('quantidade_comprada', p_quantidade, 'unidade_compra', p_unidade,
                             'valor_pago', p_valor, 'insumo_novo', true));
  return v_mov;
end $$;

revoke all on function public.registrar_compra_insumo_novo(text, text, numeric, numeric, numeric, text, text, timestamptz, text, text) from public, anon;
grant execute on function public.registrar_compra_insumo_novo(text, text, numeric, numeric, numeric, text, text, timestamptz, text, text) to authenticated;

commit;
notify pgrst, 'reload schema';

-- =====================================================================
-- 07 — Fluxo de Caixa: totais com filtros (tipo e categoria)
-- Depende de: 06_fluxo_caixa.sql
-- Só CRIA uma função nova. Não altera 06, Pedidos, Estoque, Encomendas, DRE
-- nem nenhuma tabela/view existente. Segura para rodar mais de uma vez.
-- =====================================================================
begin;

-- Mesmos critérios de fluxo_caixa_resumo (data efetiva em America/Sao_Paulo,
-- estornos invertendo o sinal), com filtros opcionais. Sem filtros, o resultado
-- é idêntico ao de fluxo_caixa_resumo.
create or replace function public.fluxo_caixa_totais(
  p_inicio date, p_fim date, p_natureza text default null, p_categoria text default null)
returns table (entradas numeric, saidas numeric, saldo numeric, qtd_movimentos bigint)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if p_inicio is null or p_fim is null or p_inicio > p_fim then
    raise exception 'Período inválido.';
  end if;
  if p_natureza is not null and p_natureza not in ('entrada', 'saida') then
    raise exception 'Tipo de movimentação inválido.';
  end if;
  return query
  select coalesce(sum(f.valor_assinado) filter (where f.natureza = 'entrada'), 0),
         coalesce(-sum(f.valor_assinado) filter (where f.natureza = 'saida'), 0),
         coalesce(sum(f.valor_assinado), 0),
         count(*)
    from public.vw_fluxo_caixa f
   where f.user_id = auth.uid()
     and (f.data_movimento at time zone 'America/Sao_Paulo')::date between p_inicio and p_fim
     and (p_natureza is null or f.natureza = p_natureza)
     and (p_categoria is null or f.categoria = p_categoria);
end $$;

revoke all on function public.fluxo_caixa_totais(date, date, text, text) from public, anon;
grant execute on function public.fluxo_caixa_totais(date, date, text, text) to authenticated;

commit;
notify pgrst, 'reload schema';

-- =====================================================================
-- VERIFICAÇÃO DAS MIGRAÇÕES 06 A 11 NO SUPABASE REAL — NÃO DEIXA NENHUM DADO
-- Como usar: cole tudo no SQL Editor do Supabase e clique em Run.
-- O script cria dados de teste, exercita os fluxos críticos (compra de insumo, estorno da compra,
-- baixa e reversão de estoque, entrada de caixa do pedido, encomenda no DRE, resumo do caixa,
-- isolamento entre contas e privilégios) e TERMINA COM UM "ERRO" PROPOSITAL que desfaz tudo (rollback).
-- Leia a mensagem final:
--   * "OK: N verificações aprovadas (tudo desfeito)"  => passou
--   * "FALHOU: <descrição>"                           => algo difere do esperado; guarde a mensagem
-- Usa duas contas já existentes em auth.users (a de menor e a de maior id) como "conta A" e "conta B".
-- Nada é gravado de forma permanente. Não usa chaves nem senhas.
-- =====================================================================
do $teste$
declare
  ua uuid; ub uuid; n int := 0;
  r record; v text; q numeric; f numeric; m uuid; ped uuid; enc uuid; cli uuid; rec_ uuid; ins uuid; ins2 uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  s text;
  itens jsonb;
  faltando text := '';
begin
  select id into ua from auth.users order by id limit 1;
  select id into ub from auth.users order by id desc limit 1;
  if ua is null or ub is null or ua = ub then
    raise exception 'FALHOU: são necessárias duas contas distintas em auth.users.';
  end if;

  -- ===== 0. objetos das migrações 06 a 11, RLS e privilégios =====
  foreach s in array array['movimentacoes_caixa','eventos_entrega','estoque_movimentacoes','vw_fluxo_caixa'] loop
    if to_regclass('public.' || s) is null then faltando := faltando || ' ' || s; end if;
  end loop;
  foreach s in array array[
    'public.fluxo_caixa_resumo(date,date)', 'public.fluxo_caixa_totais(date,date,text,text)',
    'public.registrar_movimentacao_caixa(text,numeric,text,text,text,timestamptz,text,text)',
    'public.anular_movimentacao_caixa(uuid,text)', 'public.anular_compra_insumo(uuid,text,boolean)',
    'public.registrar_compra_insumo_novo(text,text,numeric,numeric,numeric,text,text,timestamptz,text,text)',
    'public.dre_encomendas_periodo(date,date)', 'public.dre_periodo(date,date)',
    'public.faturamento_periodo(date,date,text)', 'public.insumos_giro(date,date,integer)',
    'public.pedidos_entregues_sem_entrada()', 'public.gerar_entradas_pedidos_entregues(boolean)'] loop
    if to_regprocedure(s) is null then faltando := faltando || ' ' || s; end if;
  end loop;
  if faltando <> '' then raise exception 'FALHOU: objetos ausentes:%', faltando; end if; n := n + 1;

  for r in select c.relname, c.relrowsecurity from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public' and c.relname in ('movimentacoes_caixa','eventos_entrega','estoque_movimentacoes') loop
    if not r.relrowsecurity then raise exception 'FALHOU: RLS desligado em %', r.relname; end if; n := n + 1;
  end loop;

  -- privilégio de execução para anon (mutante M65): nenhuma função do app pode ser executável por anon
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'public' and p.proname in ('fluxo_caixa_resumo','fluxo_caixa_totais','registrar_movimentacao_caixa',
             'anular_movimentacao_caixa','anular_compra_insumo','registrar_compra_insumo','registrar_compra_insumo_novo',
             'registrar_pagamento_custo_fixo','despesas_fixas_mes','dre_encomendas_periodo','pedidos_entregues_sem_entrada',
             'gerar_entradas_pedidos_entregues') loop
    if has_function_privilege('anon', r.sig, 'execute') then raise exception 'FALHOU: anon pode executar %', r.sig; end if;
  end loop; n := n + 1;

  -- ===== conta A =====
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);

  -- 1. compra de insumo novo: estoque + saída de caixa na mesma transação
  m := public.registrar_compra_insumo_novo('Insumo Teste RT', 'g', 1000, 12.5, 200, 'insumos', 'pix', null, 'rt', 'rt-compra-1');
  select quantidade, preco_total into q, f from public.estoque where user_id = ua and nome = 'Insumo Teste RT';
  if q is distinct from 1000 or f is distinct from 12.5 then raise exception 'FALHOU: estoque da compra nova (qtd %, valor %)', q, f; end if; n := n + 1;
  select valor::text || '|' || origem::text || '|' || natureza::text into v from public.movimentacoes_caixa where id = m;
  if v is distinct from '12.50|compra|saida' then raise exception 'FALHOU: saída de caixa da compra: %', v; end if; n := n + 1;
  if public.registrar_compra_insumo_novo('Insumo Teste RT', 'g', 1000, 12.5, 200, 'insumos', 'pix', null, 'rt', 'rt-compra-1') <> m then
    raise exception 'FALHOU: idempotência da compra nova'; end if;
  if (select count(*) from public.estoque where user_id = ua and nome = 'Insumo Teste RT') <> 1 then
    raise exception 'FALHOU: a repetição da chave criou outro insumo'; end if; n := n + 1;

  -- 2. estorno da compra: estoque volta e o caixa ganha um estorno (o original não é apagado)
  perform public.anular_compra_insumo(m, 'teste de integração', true);
  select quantidade into q from public.estoque where user_id = ua and nome = 'Insumo Teste RT';
  if q is distinct from 0 then raise exception 'FALHOU: estoque após estornar a compra: %', q; end if; n := n + 1;
  if (select count(*) from public.vw_fluxo_caixa where registro_id = m) <> 2 then
    raise exception 'FALHOU: a visão do caixa deve ter o lançamento e o estorno'; end if; n := n + 1;
  if (select coalesce(sum(valor_assinado), 0) from public.vw_fluxo_caixa where registro_id = m) <> 0 then
    raise exception 'FALHOU: lançamento + estorno devem somar zero'; end if; n := n + 1;

  -- 3. pedido entregue com ficha técnica: baixa de estoque + entrada de caixa; desfazer reverte
  insert into public.estoque(user_id, nome, quantidade, unidade_medida, preco_total) values (ua, 'Farinha RT', 2000, 'g', 20) returning id into ins;
  insert into public.receitas(user_id, nome, preco_venda, custo_operacional) values (ua, 'Bolo RT', 100, 0) returning id into rec_;
  insert into public.receita_ingredientes(user_id, receita_id, estoque_id, quantidade, unidade) values (ua, rec_, ins, 500, 'g');
  insert into public.pedidos(user_id, cliente_nome, total_venda, valor_total, status) values (ua, 'Cliente RT', 200, 200, 'recebido') returning id into ped;
  insert into public.pedido_itens(pedido_id, receita_id, quantidade, preco_unitario, user_id) values (ped, rec_, 2, 100, ua);
  foreach s in array array['confirmado','em_producao','pronto_entrega','entregue'] loop
    update public.pedidos set status = s where id = ped;
  end loop;
  select quantidade into q from public.estoque where id = ins;
  if q is distinct from 1000 then raise exception 'FALHOU: baixa de estoque na entrega (esperado 1000 g, veio %)', q; end if; n := n + 1;
  select valor::text || '|' || origem::text into v from public.movimentacoes_caixa where pedido_id = ped and anulado_em is null;
  if v is distinct from '200.00|pedido' then raise exception 'FALHOU: entrada de caixa do pedido: %', v; end if; n := n + 1;
  update public.pedidos set status = 'pronto_entrega' where id = ped;
  select quantidade into q from public.estoque where id = ins;
  if q is distinct from 2000 then raise exception 'FALHOU: reversão da baixa (esperado 2000 g, veio %)', q; end if; n := n + 1;
  if (select count(*) from public.movimentacoes_caixa where pedido_id = ped and anulado_em is null) <> 0 then
    raise exception 'FALHOU: a entrada do pedido deveria estar estornada após desfazer a entrega'; end if; n := n + 1;
  foreach s in array array['entregue'] loop update public.pedidos set status = s where id = ped; end loop;

  -- 4. encomenda entregue: entra no DRE (competência) e baixa o estoque; o caixa só recebe o que foi pago
  insert into public.clientes(nome, telefone) values ('Cliente Enc RT', '(11) 90000-0002') returning id into cli;
  itens := jsonb_build_array(jsonb_build_object('descricao', 'Bolo RT', 'quantidade', 1, 'preco_unitario', 150, 'receita_id', rec_));
  enc := public.criar_encomenda(cli, now() + interval '1 day', 'retirada', null, 'rt', itens, 'rt-enc-1');
  foreach s in array array['confirmada','em_producao','pronta'] loop perform public.alterar_status_encomenda(enc, s); end loop;
  perform public.alterar_status_encomenda(enc, 'entregue', true);
  select faturamento into f from public.dre_encomendas_periodo(hoje - 1, hoje + 1);
  if f is distinct from 150 then raise exception 'FALHOU: faturamento das encomendas no DRE (esperado 150, veio %)', f; end if; n := n + 1;
  select faturamento into f from public.dre_periodo(hoje - 1, hoje + 1);
  if f < 350 then raise exception 'FALHOU: dre_periodo deveria somar pedido (200) + encomenda (150), veio %', f; end if; n := n + 1;
  select quantidade into q from public.estoque where id = ins;
  if q is distinct from 500 then raise exception 'FALHOU: baixa do estoque pela encomenda (pedido 1000 g + encomenda 500 g; esperado 500 g restantes, veio %)', q; end if; n := n + 1;
  if (select coalesce(sum(valor_assinado), 0) from public.vw_fluxo_caixa where encomenda_id = enc) <> 0 then
    raise exception 'FALHOU: encomenda entregue sem recebimento não deveria gerar entrada no caixa'; end if; n := n + 1;

  -- 5. resumo do caixa coerente com os lançamentos
  select entradas_pedidos into f from public.fluxo_caixa_resumo(hoje - 1, hoje + 1);
  if f < 200 then raise exception 'FALHOU: entradas de pedidos no resumo do caixa (%)', f; end if; n := n + 1;
  select (entradas - saidas) - saldo into f from public.fluxo_caixa_resumo(hoje - 1, hoje + 1);
  if f is distinct from 0 then raise exception 'FALHOU: saldo do resumo diferente de entradas - saídas'; end if; n := n + 1;

  -- ===== conta B: não enxerga nada da conta A =====
  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  if (select count(*) from public.movimentacoes_caixa where pedido_id = ped or id = m) <> 0
     or (select count(*) from public.estoque_movimentacoes where estoque_id = ins) <> 0
     or (select count(*) from public.eventos_entrega where pedido_id = ped or encomenda_id = enc) <> 0
     or (select count(*) from public.estoque where id = ins) <> 0 then
    raise exception 'FALHOU: a conta B enxerga dados da conta A'; end if; n := n + 1;
  begin
    perform public.anular_compra_insumo(m, 'tentativa cruzada', true);
    raise exception 'FALHOU: a conta B conseguiu anular a compra da conta A';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  n := n + 1;

  execute 'reset role';
  raise exception 'OK: % verificações aprovadas (tudo desfeito)', n;
end
$teste$;

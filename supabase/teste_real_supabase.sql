-- =====================================================================
-- TESTE DE INTEGRAÇÃO NO SUPABASE REAL — NÃO DEIXA NENHUM DADO
-- Como usar: cole tudo no SQL Editor e clique em Run.
-- O script cria dados de teste, exercita as regras e TERMINA COM UM "ERRO" PROPOSITAL
-- que desfaz tudo (rollback). Leia a mensagem:
--   * "OK ... verificações aprovadas ... (tudo desfeito)"  => passou
--   * "FALHOU: <descrição>"                                  => algo está errado; me envie a mensagem
-- Usa os dois usuários reais abaixo apenas para simular "conta A" e "conta B".
-- Nada é gravado de forma permanente (o rollback inclui clientes, encomendas, pagamentos, histórico e contadores).
-- =====================================================================
do $teste$
declare
  ua uuid := '98fb3c3b-a227-458e-916b-62fec0737cfd';   -- conta A
  ub uuid := 'ca158838-c593-46a3-90ac-79c7528d6f33';   -- conta B
  n int := 0;
  cli uuid; enc uuid; enc2 uuid; p1 uuid; p2 uuid; dv uuid;
  itens jsonb := '[{"descricao":"Bolo de cenoura","quantidade":2,"preco_unitario":100},{"descricao":"Topo personalizado","quantidade":1,"preco_unitario":50}]';
  v numeric; t text; ok boolean; msg text; qtd int; pedidos_antes int; pedidos_depois int;
begin
  if not exists (select 1 from auth.users where id = ua) or not exists (select 1 from auth.users where id = ub) then
    raise exception 'FALHOU: os dois user_id de teste não existem em auth.users (edite as duas primeiras linhas do script).';
  end if;
  select count(*) into pedidos_antes from public.pedidos;

  -- ===== conta A =====
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);

  insert into public.clientes(nome, telefone) values ('Cliente Teste A', '(11) 90000-0001') returning id into cli;
  n := n + 1;

  enc := public.criar_encomenda(cli, now() + interval '2 days', 'entrega', 'Rua Teste, 1', 'obs', itens, 'teste-real-1');
  select numero_visual, total into t, v from public.vw_encomendas_resumo where id = enc;
  if v <> 250 then raise exception 'FALHOU: total esperado 250, veio %', v; end if; n := n + 1;
  if t !~ '^#[0-9]{6}$' then raise exception 'FALHOU: formato do número visual: %', t; end if; n := n + 1;
  if public.criar_encomenda(cli, now(), 'entrega', 'x', null, itens, 'teste-real-1') <> enc then raise exception 'FALHOU: idempotência da criação'; end if; n := n + 1;

  begin perform public.criar_encomenda(cli, now(), 'entrega', null, null, itens); ok := false;
  exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: entrega sem endereço deveria ser recusada'; end if; n := n + 1;

  p1 := public.registrar_pagamento(enc, 'pix', 125, null, null, 'sinal', 'teste-real-p1');
  select tipo into t from public.pagamentos where id = p1;
  if t <> 'sinal' then raise exception 'FALHOU: tipo do sinal: %', t; end if; n := n + 1;

  begin perform public.substituir_itens_encomenda(enc, itens); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: itens deveriam estar bloqueados após pagamento ativo'; end if; n := n + 1;

  begin perform public.registrar_pagamento(enc, 'pix', 200); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: pagamento acima do saldo deveria ser recusado'; end if; n := n + 1;

  p2 := public.registrar_pagamento(enc, 'dinheiro', 50);   -- complementar
  select saldo into v from public.vw_encomendas_resumo where id = enc;
  if v <> 75 then raise exception 'FALHOU: saldo esperado 75, veio %', v; end if; n := n + 1;

  perform public.alterar_status_encomenda(enc, 'confirmada');
  perform public.alterar_status_encomenda(enc, 'em_producao');
  perform public.alterar_status_encomenda(enc, 'pronta');
  begin perform public.alterar_status_encomenda(enc, 'entregue'); ok := false; msg := '';
  exception when others then ok := true; msg := sqlerrm; end;
  if not ok or msg not like 'SALDO_PENDENTE%' then raise exception 'FALHOU: entrega com saldo deveria exigir confirmação (%)', msg; end if; n := n + 1;
  perform public.alterar_status_encomenda(enc, 'entregue', true);
  select status into t from public.vw_encomendas_resumo where id = enc;
  if t <> 'entregue' then raise exception 'FALHOU: status deveria ser entregue'; end if; n := n + 1;
  select saldo into v from public.vw_encomendas_resumo where id = enc;
  if v <> 75 then raise exception 'FALHOU: saldo deve seguir pendente após a entrega'; end if; n := n + 1;

  begin perform public.cancelar_encomenda(enc, 'x'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: entregue não pode cancelar direto'; end if; n := n + 1;
  perform public.desfazer_entrega(enc, 'teste');
  perform public.anular_pagamento(p2, 'teste de anulação');
  select recebido into v from public.vw_encomendas_resumo where id = enc;
  if v <> 125 then raise exception 'FALHOU: recebido após anular deveria ser 125, veio %', v; end if; n := n + 1;
  select count(*) into qtd from public.pagamentos where encomenda_id = enc;
  if qtd <> 2 then raise exception 'FALHOU: pagamento anulado deve continuar registrado'; end if; n := n + 1;

  perform public.cancelar_encomenda(enc, 'cliente desistiu', 125, 100);
  select retido, devolucao_pendente into v, msg from public.vw_encomendas_resumo where id = enc;
  if v <> 125 then raise exception 'FALHOU: retido após cancelar deveria ser 125, veio %', v; end if; n := n + 1;
  begin perform public.registrar_pagamento(enc, 'pix', 1); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: recebimento após cancelamento deveria ser recusado'; end if; n := n + 1;
  begin perform public.alterar_status_encomenda(enc, 'confirmada'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: cancelada deveria ser final'; end if; n := n + 1;

  dv := public.registrar_devolucao(enc, 'pix', 60);
  begin perform public.registrar_devolucao(enc, 'pix', 100); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: devolvido acima do recebido deveria ser recusado'; end if; n := n + 1;
  begin perform public.anular_pagamento(p1, 'não deveria passar'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: anular recebimento deixaria devolvido maior que recebido e deveria ser recusado'; end if; n := n + 1;
  perform public.definir_devolucao_prevista(enc, 120);
  perform public.encerrar_devolucao_prevista(enc, 'teste');
  perform public.anular_devolucao(dv, 'teste');
  select devolvido, retido into v, msg from public.vw_encomendas_resumo where id = enc;
  if v <> 0 then raise exception 'FALHOU: devolvido após anular deveria ser 0'; end if; n := n + 1;

  select count(*) into qtd from public.encomenda_historico where encomenda_id = enc;
  if qtd < 14 then raise exception 'FALHOU: histórico incompleto (% eventos)', qtd; end if; n := n + 1;

  -- escrita direta deve ser negada ao app
  begin update public.encomendas set status = 'confirmada' where id = enc; ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: UPDATE direto em encomendas deveria ser negado'; end if; n := n + 1;
  begin delete from public.pagamentos where id = p1; ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: DELETE direto em pagamentos deveria ser negado'; end if; n := n + 1;

  enc2 := public.criar_encomenda(cli, now() + interval '3 days', 'retirada', null, null, itens);
  select numero into qtd from public.encomendas where id = enc2;
  if qtd <> (select numero + 1 from public.encomendas where id = enc) then raise exception 'FALHOU: numeração sequencial'; end if; n := n + 1;

  -- ===== conta B (isolamento) =====
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  select count(*) into qtd from public.clientes where id = cli;
  if qtd <> 0 then raise exception 'FALHOU: B enxerga cliente de A'; end if; n := n + 1;
  select count(*) into qtd from public.vw_encomendas_resumo where id in (enc, enc2);
  if qtd <> 0 then raise exception 'FALHOU: B enxerga encomendas de A'; end if; n := n + 1;
  select count(*) into qtd from public.encomenda_historico where encomenda_id = enc;
  if qtd <> 0 then raise exception 'FALHOU: B enxerga histórico de A'; end if; n := n + 1;
  select count(*) into qtd from public.vw_movimentacoes_caixa where encomenda_id = enc;
  if qtd <> 0 then raise exception 'FALHOU: B enxerga caixa de A'; end if; n := n + 1;
  begin perform public.registrar_pagamento(enc2, 'pix', 10); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: B conseguiu pagar encomenda de A'; end if; n := n + 1;
  begin perform public.criar_encomenda(cli, now(), 'retirada', null, null, itens); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: B conseguiu criar encomenda com cliente de A'; end if; n := n + 1;
  begin perform public.cancelar_encomenda(enc2, 'x'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FALHOU: B conseguiu cancelar encomenda de A'; end if; n := n + 1;

  -- ===== módulos antigos intocados =====
  execute 'reset role';
  select count(*) into pedidos_depois from public.pedidos;
  if pedidos_depois <> pedidos_antes then raise exception 'FALHOU: a tabela pedidos foi alterada'; end if; n := n + 1;

  raise exception 'OK: % verificações aprovadas no banco real (tudo desfeito por rollback; nenhum dado foi gravado).', n;
end
$teste$;

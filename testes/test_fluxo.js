const shim = require('./shim');
const crypto = require('crypto');
const fs = require('./out/src/services/fluxoCaixaService');
const lib = require('./out/src/lib/fluxoCaixa');
let pass = 0, fail = 0;
const T = (id, desc, ok, det = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + desc + (ok ? '' : ' -> ' + det)); };
const rejeita = async fn => { try { await fn(); return null; } catch (e) { return e; } };
const mk = () => { const u = crypto.randomUUID(); shim.setUser(null); shim.psql(`insert into auth.users(id,email) values ('${u}','${u.slice(0,6)}@f')`); return u; };

(async () => {
  const A = mk(), B = mk();
  const hoje = new Date(); const mes = lib.periodoMes(0, hoje);
  // lib puro
  T('L1', 'periodoMes: início/fim do mês', /^\d{4}-\d{2}-01$/.test(mes.inicio) && mes.fim >= mes.inicio);
  T('L2', 'periodoMes(-1) é anterior', lib.periodoMes(-1, hoje).fim < mes.inicio);
  T('L3', 'diaSeguinte vira o mês/ano', lib.diaSeguinte('2026-12-31') === '2027-01-01' && lib.diaSeguinte('2026-02-28') === '2026-03-01');
  T('L4', 'categorias do app = categorias aceitas pelo banco', (() => {
    const ok = [...lib.CATEGORIAS_ENTRADA.map(c => ['entrada', c.valor]), ...lib.CATEGORIAS_SAIDA.map(c => ['saida', c.valor])]
      .every(([n, c]) => shim.psql(`select public.fn_categoria_caixa_valida('${n}','${c}')`).out === 't');
    return ok; })());

  shim.setUser(A);
  const ped = shim.psql(`insert into pedidos(user_id,cliente_nome,total_venda,status) values ('${A}','Ana',200,'recebido') returning id`);
  const pid = ped.out.split('\n')[0];

  // saída e entrada manuais
  const k1 = fs.novaChave();
  const id1 = await fs.registrarMovimentacao({ natureza: 'saida', valor: 35.5, descricao: 'Farinha', categoria: 'insumos', forma: 'pix', data: new Date(), chave: k1 });
  const id1b = await fs.registrarMovimentacao({ natureza: 'saida', valor: 35.5, descricao: 'Farinha', categoria: 'insumos', forma: 'pix', data: new Date(), chave: k1 });
  T('F1', 'saída manual registrada; reenvio com a mesma chave devolve o mesmo id', !!id1 && id1 === id1b);
  const e1 = await rejeita(() => fs.registrarMovimentacao({ natureza: 'saida', valor: 0, descricao: 'x', categoria: 'insumos', forma: null, data: new Date(), chave: fs.novaChave() }));
  T('F2', 'valor zero é recusado pelo banco', !!e1);
  const e2 = await rejeita(() => fs.registrarMovimentacao({ natureza: 'entrada', valor: 5, descricao: 'x', categoria: 'luz', forma: null, data: new Date(), chave: fs.novaChave() }));
  T('F3', 'categoria de saída em entrada é recusada', !!e2);

  // pedido entregue = 100% pago -> entrada automática (o app não registra mais recebimento manual de pedido)
  const stp = st => shim.psql(`update pedidos set status='${st}' where id='${pid}'`);
  const mesA = { inicio: mes.inicio, fim: mes.fim, natureza: 'todas' };
  const dePedido = async () => (await fs.listarFluxo(mesA)).itens.filter(i => i.origem === 'pedido');
  ['confirmado', 'em_producao', 'pronto_entrega'].forEach(stp);
  T('F4a', 'antes da entrega o pedido não aparece no caixa', (await dePedido()).length === 0);
  stp('entregue'); stp('entregue');
  const ep = await dePedido();
  T('F4', 'pedido entregue gera UMA entrada automática de 200 (total_venda), mesmo atualizando de novo', ep.length === 1 && ep[0].valor_assinado === 200 && ep[0].categoria === 'venda', JSON.stringify(ep));
  T('F5', 'listarPedidosEntreguesSemEntrada: pedido entregue pela regra nova não aparece', (await fs.listarPedidosEntreguesSemEntrada()).length === 0);
  const e3 = shim.psql(`select registrar_entrada_pedido('${pid}',10,'pix')`);
  T('F6', 'recebimento manual de pedido está desativado no banco (mensagem clara)', !!e3.error && /desativado/i.test(e3.error.message), JSON.stringify(e3));

  // listagem e resumo
  const l = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' });
  T('F7', 'lista traz as 2 movimentações com valor numérico', l.itens.length === 2 && typeof l.itens[0].valor_assinado === 'number', JSON.stringify(l));
  const ls = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'saida' });
  T('F8', 'filtro de natureza', ls.itens.length === 1 && ls.itens[0].natureza === 'saida');
  const r = await fs.resumoFluxo(mes.inicio, mes.fim);
  T('F9', 'resumo: entradas 200, saídas 35.5, saldo 164.5, saída manual 35.5', r.entradas === 200 && r.saidas === 35.5 && r.saldo === 164.5 && r.entradas_pedidos === 200 && r.saidas_manuais === 35.5, JSON.stringify(r));
  const lAnt = await fs.listarFluxo({ inicio: lib.periodoMes(-1, hoje).inicio, fim: lib.periodoMes(-1, hoje).fim, natureza: 'todas' });
  T('F10', 'mês anterior vazio', lAnt.itens.length === 0);

  // anulação
  await fs.anularMovimentacao(id1, 'lançado errado');
  const r2 = await fs.resumoFluxo(mes.inicio, mes.fim);
  T('F11', 'após anular a saída, saldo volta a 200 e histórico preserva original + estorno', r2.saldo === 200 && r2.saidas === 0, JSON.stringify(r2));
  const l2 = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' });
  T('F12', 'lista mostra original e estorno (3 linhas)', l2.itens.length === 3 && l2.itens.some(i => i.movimento === 'estorno_saida'));
  T('F13', 'podeAnularAqui: só manual/compra/custo fixo originais; estorno, encomenda e entrada de pedido não', l2.itens.filter(i => lib.podeAnularAqui(i)).length === 1 && lib.podeAnularAqui({ origem: 'encomenda', movimento: 'entrada' }) === false && lib.podeAnularAqui({ origem: 'pedido', movimento: 'entrada' }) === false && lib.podeAnularAqui({ origem: 'compra', movimento: 'saida' }) === true && lib.podeAnularAqui({ origem: 'custo_fixo', movimento: 'saida' }) === true);
  const e4 = await rejeita(() => fs.anularMovimentacao(id1, 'de novo'));
  T('F14', 'anular duas vezes é recusado', !!e4);

  // isolamento
  shim.setUser(B);
  const rb = await fs.resumoFluxo(mes.inicio, mes.fim);
  const lb = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' });
  T('F15', 'outro usuário não vê nada', lb.itens.length === 0 && rb.qtd_movimentos === 0 && (await fs.listarPedidosEntreguesSemEntrada()).length === 0);
  const e5 = shim.psql(`with u as (update pedidos set status='cancelado' where id='${pid}' returning 1) select count(*) from u`);
  T('F16', 'outro usuário não consegue mudar o status (entregar/cancelar) de pedido alheio: 0 linhas', e5.out === '0', JSON.stringify(e5));
  const dir = shim.psql(`insert into movimentacoes_caixa(natureza,valor,descricao,categoria,origem) values ('entrada',1,'x','venda','manual')`);
  T('F17', 'INSERT direto na tabela é bloqueado (só via função)', !!dir.error, JSON.stringify(dir));

  // ---- filtros e integração com Encomendas (via serviço) ----
  shim.setUser(A);
  const first = q => shim.psql(q).out.split('\n')[0];
  const cli = first(`insert into clientes(nome,telefone) values ('Cli','(11) 99999-0000') returning id`);
  const enc = first(`select criar_encomenda('${cli}','2027-01-10 10:00-03','retirada',null,'o','[{"descricao":"Bolo","quantidade":1,"preco_unitario":100}]'::jsonb,null)`);
  shim.psql(`select registrar_pagamento('${enc}','pix',100)`);
  shim.psql(`select cancelar_encomenda('${enc}','x',100,40)`);
  const t0 = await fs.totaisFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' });
  shim.psql(`select registrar_devolucao('${enc}','pix',40)`);
  const l3 = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas', categoria: 'devolucao_cliente' });
  T('F18', 'filtro por categoria devolucao_cliente traz só a saída da encomenda', l3.itens.length === 1 && l3.itens[0].origem === 'encomenda' && l3.itens[0].valor_assinado === -40, JSON.stringify(l3));
  const l4 = await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'entrada', categoria: 'venda' });
  T('F19', 'categoria venda + entrada: recebimentos de pedido e de encomenda, sem duplicar', l4.itens.length === 2 && l4.itens.some(i => i.origem === 'encomenda') && l4.itens.some(i => i.origem === 'pedido'), JSON.stringify(l4.itens.map(i => i.origem)));
  const tt = await fs.totaisFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' });
  const tc = await fs.totaisFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'saida', categoria: 'devolucao_cliente' });
  T('F20', 'totais filtrados: devolução 40; devolução prevista não somava antes', tc.saidas === 40 && tc.entradas === 0 && tc.saldo === -40 && t0.saidas === 0, JSON.stringify({ t0, tc }));
  T('F21', 'totais sem filtro batem com o resumo', (await fs.resumoFluxo(mes.inicio, mes.fim)).saldo === tt.saldo && tt.saldo === 200 + 100 - 40, JSON.stringify(tt));
  const ec = (await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' })).itens.filter(i => i.origem === 'encomenda');
  T('F22', 'encomenda aparece na lista uma vez por recebimento/devolução (2 linhas), sem anular aqui', ec.length === 2 && ec.every(i => !lib.podeAnularAqui(i)), JSON.stringify(ec.length));
  T('F23', 'CATEGORIAS_FILTRO cobre as categorias que o banco usa', lib.CATEGORIAS_FILTRO('saida').some(c => c.valor === 'devolucao_cliente') && lib.CATEGORIAS_FILTRO('entrada').length === 2);
  shim.setUser(B);
  T('F24', 'outro usuário: totais e lista vazios, mesmo com filtros', (await fs.totaisFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas' })).qtd_movimentos === 0
    && (await fs.listarFluxo({ inicio: mes.inicio, fim: mes.fim, natureza: 'todas', categoria: 'venda' })).itens.length === 0);


  // ---- compras de insumos, custos fixos e preenchimento (migrations 08/09) ----
  shim.setUser(A);
  const est = first(`insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total) values ('${A}','Farinha',5,'kg',40) returning id`);
  const ins = await fs.listarInsumos();
  T('F25', 'listarInsumos traz o estoque do usuário (nome, unidade, quantidade numérica)', ins.length === 1 && ins[0].nome === 'Farinha' && ins[0].quantidade === 5 && ins[0].unidade_medida === 'kg', JSON.stringify(ins));
  const kc = fs.novaChave();
  const c1 = await fs.registrarCompraInsumo({ valor: 60, descricao: '', categoria: 'insumos', forma: 'pix', data: new Date(), estoqueId: est, quantidade: 2000, unidade: 'g', atualizarEstoque: true, chave: kc });
  const c1b = await fs.registrarCompraInsumo({ valor: 60, descricao: '', categoria: 'insumos', forma: 'pix', data: new Date(), estoqueId: est, quantidade: 2000, unidade: 'g', atualizarEstoque: true, chave: kc });
  T('F26', 'compra de insumo: idempotente e converte g→kg (estoque 7 kg / R$ 100)', c1 === c1b && first(`select trim_scale(round(quantidade,4))||'|'||trim_scale(round(preco_total,4)) from estoque where id='${est}'`) === '7|100', first(`select trim_scale(round(quantidade,4))||'|'||trim_scale(round(preco_total,4)) from estoque where id='${est}'`));
  const rc = await fs.resumoFluxo(mes.inicio, mes.fim);
  T('F27', 'resumo separa saídas por origem: compras 60', rc.saidas_compras === 60 && rc.saidas_custos_fixos === 0, JSON.stringify(rc));
  const e6 = await rejeita(() => fs.registrarCompraInsumo({ valor: 10, descricao: 'x', categoria: 'insumos', forma: null, data: new Date(), estoqueId: est, quantidade: 1, unidade: 'l', atualizarEstoque: true, chave: fs.novaChave() }));
  T('F28', 'compra com unidade incompatível é recusada com mensagem clara', !!e6 && /incompat/i.test(e6.message), e6 && e6.message);
  const cfx = first(`insert into custos_fixos(user_id,nome,categoria,valor) values ('${A}','Aluguel','aluguel',800) returning id`);
  const comp = lib.competenciaDe(new Date());
  const f0 = await fs.listarDespesasFixas(comp);
  T('F29', 'custo fixo cadastrado e não pago aparece como pendente (nenhuma saída)', f0.length === 1 && f0[0].situacao === 'pendente' && f0[0].valor_previsto === 800 && f0[0].valor_pago === null, JSON.stringify(f0));
  const kf = fs.novaChave();
  const pf = await fs.registrarPagamentoCustoFixo({ custoFixoId: cfx, competencia: comp, valor: 800, forma: 'pix', data: new Date(), chave: kf });
  const pfb = await fs.registrarPagamentoCustoFixo({ custoFixoId: cfx, competencia: comp, valor: 800, forma: 'pix', data: new Date(), chave: kf });
  const f1 = await fs.listarDespesasFixas(comp);
  T('F30', 'pagamento de custo fixo: idempotente, vira "pago" e a saída entra no caixa', pf === pfb && f1[0].situacao === 'pago' && f1[0].valor_pago === 800 && (await fs.resumoFluxo(mes.inicio, mes.fim)).saidas_custos_fixos === 800);
  const e7 = await rejeita(() => fs.registrarPagamentoCustoFixo({ custoFixoId: cfx, competencia: comp, valor: 800, forma: null, data: new Date(), chave: fs.novaChave() }));
  T('F31', 'segundo pagamento do mesmo custo no mesmo mês é recusado', !!e7 && /já está pago/i.test(e7.message), e7 && e7.message);
  await fs.anularMovimentacao(pf, 'mês errado');
  T('F32', 'anular pagamento de custo fixo libera o mês (volta a pendente) e preserva o histórico', (await fs.listarDespesasFixas(comp))[0].situacao === 'pendente'
    && (await fs.listarFluxo(mesA)).itens.filter(i => i.origem === 'custo_fixo').length === 2);
  const g = await fs.gerarEntradasPedidosEntregues();
  T('F33', 'preenchimento sem pedidos antigos: nada a gerar e nada quebra', g.gerados === 0 && g.ignorados === 0 && g.valorTotal === 0, JSON.stringify(g));
  shim.setUser(B);
  const eB2 = await rejeita(() => fs.registrarPagamentoCustoFixo({ custoFixoId: cfx, competencia: comp, valor: 5, forma: null, data: new Date(), chave: fs.novaChave() }));
  T('F34', 'outro usuário não paga custo fixo alheio nem vê as despesas fixas de A', !!eB2 && /não encontrado/i.test(eB2.message) && (await fs.listarDespesasFixas(comp)).length === 0, eB2 && eB2.message);
  const eB3 = await rejeita(() => fs.registrarCompraInsumo({ valor: 5, descricao: 'x', categoria: 'insumos', forma: null, data: new Date(), estoqueId: est, quantidade: 1, unidade: 'kg', atualizarEstoque: true, chave: fs.novaChave() }));
  T('F35', 'outro usuário não compra no estoque de A', !!eB3 && /não encontrado/i.test(eB3.message) && (await fs.listarInsumos()).length === 0, eB3 && eB3.message);

  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();

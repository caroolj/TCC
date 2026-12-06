const shim = require('./shim');
const crypto = require('crypto');
const cs = require('./out/src/services/clientesService');
const es = require('./out/src/services/encomendasService');
const lib = require('./out/src/lib/encomendas');
let pass = 0, fail = 0;
const T = (id, desc, ok, det = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + desc + (ok ? '' : ' -> ' + det)); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rejeita = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const mkuser = () => { const u = crypto.randomUUID(); shim.setUser(null); shim.psql(`insert into auth.users(id,email) values ('${u}','${u.slice(0,6)}@s')`); return u; };

(async () => {
  const A = mkuser(), B = mkuser();
  shim.setUser(A);
  shim.psql(`set local role authenticated; select 1`); // sanity
  // receita de A (via SQL direto, como o app já faz na tela de Receitas)
  shim.setUser(A);
  const recR = await shim.supabase.from('receitas').insert({ nome: 'Torta de limão', preco_venda: 150, custo_operacional: 40 }).select().single();
  const receita = recR.data;
  T('S0', 'receita criada via camada de dados', !!receita && receita.nome === 'Torta de limão', JSON.stringify(recR));
  T('S1', 'listarReceitas devolve só as do usuário', eq((await es.listarReceitas(A)).map(r => r.nome), ['Torta de limão']));

  // ---- Clientes ----
  const c1 = await cs.criarCliente({ nome: '  Ana Souza ', telefone: '(21) 97777-1111', observacoes: '' });
  T('C1', 'criarCliente aplica trim e telefone', c1.nome === 'Ana Souza' && c1.telefone === '(21) 97777-1111' && c1.observacoes === null);
  T('C2', 'nome vazio é recusado antes do banco', (await rejeita(() => cs.criarCliente({ nome: ' ', telefone: '', observacoes: '' })))?.message.includes('nome'));
  const dup = await cs.buscarPossiveisDuplicados({ nome: 'ana souza', telefone: '' });
  T('C3', 'duplicidade por nome (sem acento/caixa) detectada', dup.length === 1);
  const dup2 = await cs.buscarPossiveisDuplicados({ nome: 'Outra', telefone: '21 97777 1111' });
  T('C4', 'duplicidade por telefone detectada', dup2.length === 1);
  const dup3 = await cs.buscarPossiveisDuplicados({ nome: 'Ana Souza', telefone: '' }, c1.id);
  T('C5', 'ignora o próprio cliente na edição', dup3.length === 0);
  const c2 = await cs.criarCliente({ nome: 'Ana Souza', telefone: '', observacoes: 'homônima' });
  T('C6', 'duplicidade NÃO impede o cadastro (só alerta)', !!c2.id);
  T('C7', 'busca por nome sem acento', (await cs.listarClientes({ busca: 'ana' })).length === 2);
  T('C8', 'busca por telefone (dígitos)', (await cs.listarClientes({ busca: '97777' })).length === 1);
  await cs.atualizarCliente(c2.id, { nome: 'Beatriz', telefone: '', observacoes: '' });
  await cs.arquivarCliente(c2.id);
  T('C9', 'arquivado some da lista padrão', (await cs.listarClientes()).every(c => c.id !== c2.id));
  T('C10', 'arquivado aparece com incluirArquivados', (await cs.listarClientes({ incluirArquivados: true })).some(c => c.id === c2.id && !c.ativo));
  await cs.reativarCliente(c2.id);
  T('C11', 'reativar volta à lista', (await cs.listarClientes()).some(c => c.id === c2.id));

  // ---- Encomenda ----
  const itensForm = [
    lib.novoItemForm({ receita_id: receita.id, descricao: 'Torta de limão', quantidade: '2', preco: '150' }),
    lib.novoItemForm({ descricao: 'Topo personalizado', quantidade: '1', preco: '35,50' }),
  ];
  const mont = lib.montarItensPayload(itensForm);
  T('E0', 'payload de itens montado (BR decimal)', mont.ok && mont.payload[1].preco_unitario === 35.5);
  const chave = lib.gerarChave();
  const dados = { clienteId: c1.id, dataEntrega: new Date('2027-03-01T18:30:00Z'), tipoEntrega: 'entrega', endereco: 'Rua das Flores, 10', observacoes: '', itens: mont.payload, chave };
  const id = await es.criarEncomenda(dados);
  const id2 = await es.criarEncomenda(dados);
  T('E1', 'criarEncomenda + idempotência (mesma chave = mesma encomenda)', id === id2 && typeof id === 'string');
  let d = await es.obterEncomenda(id);
  T('E2', 'detalhe: número visual, total e itens', d.resumo.numero_visual === '#000001' && d.resumo.total === 335.5 && d.itens.length === 2, JSON.stringify(d.resumo));
  T('E3', 'entrega: endereço gravado', d.resumo.endereco_entrega === 'Rua das Flores, 10');
  T('E4', 'snapshot do cliente', d.resumo.cliente_nome_snapshot === 'Ana Souza');
  const e = await rejeita(() => es.criarEncomenda({ ...dados, chave: lib.gerarChave(), endereco: '   ' }));
  T('E5', 'entrega sem endereço recusada pelo banco', e && /endere/i.test(e.message), e && e.message);
  const ret = await es.criarEncomenda({ ...dados, chave: lib.gerarChave(), tipoEntrega: 'retirada', endereco: 'ignorado' });
  T('E6', 'retirada ignora endereço', (await es.obterEncomenda(ret)).resumo.endereco_entrega === null);
  const lista = await es.listarEncomendas({ status: 'abertas' });
  T('E7', 'lista em aberto traz as 2 encomendas', lista.itens.length === 2 && !lista.truncado);
  T('E8', 'busca por número visual "#2"', eq((await es.listarEncomendas({ status: 'todas', busca: '#2' })).itens.map(x => x.numero_visual), ['#000002']));
  T('E9', 'busca por nome do cliente', (await es.listarEncomendas({ status: 'todas', busca: 'ana' })).itens.length === 2);
  T('E10', 'busca com caracteres especiais não quebra a consulta', Array.isArray((await es.listarEncomendas({ status: 'todas', busca: 'a,b(c)%*' })).itens));

  // ---- Financeiro ----
  const sinal = lib.valorEntrada(335.5, 'sinal');
  T('F0', 'valor do sinal = 50% arredondado (167,75)', sinal === 167.75, sinal);
  const k = lib.gerarChave();
  const p1 = await es.registrarPagamento({ encomendaId: id, forma: 'pix', valor: sinal, tipo: 'sinal', chave: k });
  const p1b = await es.registrarPagamento({ encomendaId: id, forma: 'pix', valor: sinal, tipo: 'sinal', chave: k });
  T('F1', 'sinal registrado e idempotente', p1 === p1b);
  d = await es.obterEncomenda(id);
  T('F2', 'recebido 167,75 / saldo 167,75 / parcial', d.resumo.recebido === 167.75 && d.resumo.saldo === 167.75 && d.resumo.situacao_financeira === 'parcial');
  const blq = await rejeita(() => es.substituirItens(id, mont.payload));
  T('F3', 'itens bloqueados após pagamento (mensagem do banco)', blq && /pagamento ativo/.test(blq.message), blq && blq.message);
  const p2 = await es.registrarPagamento({ encomendaId: id, forma: 'dinheiro', valor: 167.75, chave: lib.gerarChave() });
  d = await es.obterEncomenda(id);
  T('F4', 'pagamento complementar quita (tipo final)', d.resumo.situacao_financeira === 'quitada' && d.pagamentos.find(p => p.id === p2).tipo === 'final');
  const exc = await rejeita(() => es.registrarPagamento({ encomendaId: id, forma: 'pix', valor: 1, chave: lib.gerarChave() }));
  T('F5', 'acima do saldo recusado', exc && /excede/.test(exc.message));
  await es.anularPagamento(p2, 'lançado por engano');
  d = await es.obterEncomenda(id);
  T('F6', 'anulação mantém o registro e reabre o saldo', d.pagamentos.length === 2 && d.pagamentos.find(p => p.id === p2).anulado_motivo === 'lançado por engano' && d.resumo.saldo === 167.75);

  // ---- Status ----
  await es.alterarStatus(id, 'confirmada'); await es.alterarStatus(id, 'em_producao'); await es.alterarStatus(id, 'pronta');
  const sp = await rejeita(() => es.alterarStatus(id, 'entregue'));
  T('G1', 'entregar com saldo: erro SALDO_PENDENTE com código', sp && sp.codigo === 'SALDO_PENDENTE' && /167\.75/.test(sp.message), JSON.stringify(sp));
  await es.alterarStatus(id, 'entregue', true);
  d = await es.obterEncomenda(id);
  T('G2', 'entregue com saldo confirmado; saldo segue pendente', d.resumo.status === 'entregue' && d.resumo.saldo === 167.75);
  await es.desfazerEntrega(id, 'cliente ausente');
  T('G3', 'desfazer entrega volta para pronta', (await es.obterEncomenda(id)).resumo.status === 'pronta');

  // ---- Cancelamento / devolução ----
  const rd = await rejeita(() => es.cancelarEncomenda(id, 'desistiu', 100, null));
  T('H1', 'cancelar com recebido divergente: erro RECEBIDO_DIVERGENTE', rd && rd.codigo === 'RECEBIDO_DIVERGENTE', JSON.stringify(rd));
  await es.cancelarEncomenda(id, 'cliente desistiu', 167.75, 100);
  d = await es.obterEncomenda(id);
  T('H2', 'cancelada: retido 167,75, previsão 100, pendente 100', d.resumo.status === 'cancelada' && d.resumo.retido === 167.75 && d.resumo.devolucao_prevista === 100 && d.resumo.devolucao_pendente === 100, JSON.stringify(d.resumo));
  const dv = await es.registrarDevolucao({ encomendaId: id, forma: 'pix', valor: 60, chave: lib.gerarChave() });
  d = await es.obterEncomenda(id);
  T('H3', 'devolução 60: devolvido 60, retido 107,75, pendente 40', d.resumo.devolvido === 60 && d.resumo.retido === 107.75 && d.resumo.devolucao_pendente === 40);
  await es.definirDevolucaoPrevista(id, 120);
  T('H4', 'alterar previsão para 120', (await es.obterEncomenda(id)).resumo.devolucao_prevista === 120);
  await es.encerrarDevolucaoPrevista(id, 'combinado reter');
  T('H5', 'encerrar previsão', (await es.obterEncomenda(id)).resumo.devolucao_prevista === null);
  await es.anularDevolucao(dv, 'valor errado');
  d = await es.obterEncomenda(id);
  T('H6', 'anular devolução devolve o valor ao retido', d.resumo.devolvido === 0 && d.resumo.retido === 167.75);
  const pc = await rejeita(() => es.registrarPagamento({ encomendaId: id, forma: 'pix', valor: 1, chave: lib.gerarChave() }));
  T('H7', 'sem recebimento após cancelamento', pc && /cancelada/.test(pc.message));
  const st = await rejeita(() => es.alterarStatus(id, 'confirmada'));
  T('H8', 'cancelada é final', st && /final/.test(st.message));
  T('H9', 'histórico completo e em ordem', d.historico.map(h => h.evento).join(',').startsWith('criada,pagamento_registrado,pagamento_registrado,pagamento_anulado,status_alterado'), d.historico.map(h => h.evento).join(','));

  T('H10', 'todos os eventos reais do histórico têm texto amigável', d.historico.every(h => lib.descreverEvento(h).titulo !== h.evento), JSON.stringify(d.historico.map(h => lib.descreverEvento(h).titulo)));
  console.log('   linha do tempo:', d.historico.map(h => lib.descreverEvento(h).titulo).join(' | '));
  // ---- Cliente com histórico ----
  const hist = await cs.listarEncomendasDoCliente(c1.id);
  T('K1', 'encomendas do cliente listadas', hist.length === 2);
  const cr = await cs.obterCliente(c1.id);
  T('K2', 'resumo do cliente', cr.qtd_encomendas === 2 && cr.qtd_abertas === 1, JSON.stringify(cr));
  const del = shim.supabase.from('clientes').update({ ativo: false }).eq('id', c1.id);
  T('K3', 'cliente com encomendas continua arquivável (não excluído)', !(await del).error);

  // ---- Isolamento ----
  shim.setUser(B);
  T('I1', 'B não vê clientes de A', (await cs.listarClientes({ incluirArquivados: true })).length === 0);
  T('I2', 'B não vê encomendas de A', (await es.listarEncomendas({ status: 'todas' })).itens.length === 0);
  const eB = await rejeita(() => es.obterEncomenda(id));
  T('I3', 'B não abre encomenda de A', eB && /não encontrada/.test(eB.message), eB && eB.message);
  const eB2 = await rejeita(() => es.registrarPagamento({ encomendaId: ret, forma: 'pix', valor: 10, chave: lib.gerarChave() }));
  T('I4', 'B não registra pagamento em encomenda de A', eB2 && /não encontrad/.test(eB2.message));
  T('I5', 'B não vê receitas de A', (await es.listarReceitas(B)).length === 0);
  const eB3 = await rejeita(() => cs.obterCliente(c1.id));
  T('I6', 'B não abre cliente de A', eB3 && /não encontrado/.test(eB3.message));

  // ---- Utilitários ----
  T('U1', 'parseNumero: formatos BR/US', eq(['1.234,50', '12,5', '12.5', 'R$ 10', '', 'abc', '1,2,3'].map(lib.parseNumero).map(x => isNaN(x) ? null : x), [1234.5, 12.5, 12.5, 10, null, null, null]));
  T('U2', 'montarItensPayload valida', lib.montarItensPayload([]).ok === false && lib.montarItensPayload([lib.novoItemForm({ descricao: 'x', quantidade: '0', preco: '1' })]).ok === false && lib.montarItensPayload([lib.novoItemForm({ descricao: 'x', quantidade: '1', preco: '1,234' })]).ok === false);
  T('U3', 'status: próximo/anterior', lib.proximoStatus('pronta') === 'entregue' && lib.statusAnterior('entregue') === null && lib.statusAnterior('pronta') === 'em_producao' && lib.proximoStatus('entregue') === null);
  T('U4', 'formatarDataHora', lib.formatarDataHora(new Date(2027, 0, 5, 9, 7)) === '05/01/2027 09:07');
  T('U5', 'uuidCurto', lib.uuidCurto('12345678-aaaa-bbbb-cccc-ddddeeeeffff') === '12345678');
  console.log(`\nTOTAL ${pass + fail} PASS ${pass} FAIL ${fail}`);
})();

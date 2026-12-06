// Pergunta "Isso foi uma compra?" na tela de Estoque: regras (puras) + caminho app -> banco (migration 11).
// Rodar com TESTDB=t1 (banco com as migrations 01–11). A TELA em si (Alert/Modal) não é renderizada aqui.
const shim = require('./shim');
const crypto = require('crypto');
const fs = require('./out/src/services/fluxoCaixaService');
const ec = require('./out/src/lib/estoqueCompra');
const enc = require('./out/src/lib/encomendas');
const nodefs = require('fs');
let pass = 0, fail = 0;
const T = (id, desc, ok, det = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + desc + (ok ? '' : ' -> ' + det)); };
const mk = () => { const u = crypto.randomUUID(); shim.setUser(null); shim.psql(`insert into auth.users(id,email) values ('${u}','${u.slice(0,6)}@e')`); return u; };
const rejeita = async f => { try { await f(); return null; } catch (e) { return e; } };
const q = sql => { const r = shim.psql(sql); if (r.error) throw new Error(r.error.message); return r.out; };
const J = o => JSON.stringify(o);

(async () => {
  // ---------- quando perguntar ----------
  const orig = { id: 'i1', nome: 'Farinha', quantidade: 500, unidade_medida: 'g', preco_total: 10, estoque_minimo: 0 };
  const p = (editando, original, qtd, un) => ec.perguntaDeCompra({ editando, original, quantidadeNova: qtd, unidadeNova: un });
  T('E1', 'insumo novo: sempre pergunta', p(false, null, 1000, 'g').tipo === 'novo');
  T('E2', 'edição com quantidade MAIOR: pergunta e informa a diferença (1000 g)', J(p(true, orig, 1500, 'g')) === J({ tipo: 'aumento', delta: 1000 }));
  T('E3', 'edição com quantidade MENOR: não pergunta (é correção)', p(true, orig, 300, 'g').tipo === 'nenhuma');
  T('E4', 'edição com a MESMA quantidade (só preço/nome): não pergunta', p(true, orig, 500, 'g').tipo === 'nenhuma');
  T('E5', 'edição que troca a unidade, mesmo com número maior: não pergunta', p(true, orig, 1500, 'kg').tipo === 'nenhuma');
  T('E6', 'ruído de ponto flutuante (0.1+0.2 vs 0.3) não dispara pergunta', p(true, { ...orig, quantidade: 0.3 }, 0.1 + 0.2, 'g').tipo === 'nenhuma');
  T('E7', 'edição sem o item original carregado: não pergunta (não arrisca lançar no caixa)', p(true, null, 1500, 'g').tipo === 'nenhuma');
  T('E8', 'aumento fracionado: 0,5 kg → 1,25 kg = +0,75', J(p(true, { ...orig, quantidade: 0.5, unidade_medida: 'kg' }, 1.25, 'kg')) === J({ tipo: 'aumento', delta: 0.75 }));

  // ---------- o que vai preenchido na compra ----------
  const sN = ec.sugestaoNovo({ nome: '  Farinha Nova ', unidade: 'g', quantidade: 1000, precoTotal: 12.5, estoqueMinimo: 200 });
  T('E9', 'novo: nome sem espaços, quantidade "1000", valor "12,5", mínimo 200', sN.novo.nome === 'Farinha Nova' && sN.quantidade === '1000' && sN.valor === '12,5' && sN.novo.estoqueMinimo === 200, J(sN));
  T('E10', 'novo sem mínimo (0): vai nulo', ec.sugestaoNovo({ nome: 'x', unidade: 'un', quantidade: 1, precoTotal: 1, estoqueMinimo: 0 }).novo.estoqueMinimo === null);
  T('E11', 'texto da sugestão volta ao mesmo número no campo da compra (vírgula ↔ ponto)', enc.parseNumero(sN.valor) === 12.5 && enc.parseNumero(sN.quantidade) === 1000);
  const sA = ec.sugestaoAumento(orig, 1500, 30);
  T('E12', 'aumento 500→1500 g e R$ 10→30: compra de 1000 g por R$ 20 (só a diferença)', sA.quantidade === '1000' && sA.valor === '20' && sA.existente.id === 'i1', J(sA));
  T('E13', 'aumento sem subir o preço: valor em branco (usuário informa o que pagou)', ec.sugestaoAumento(orig, 1500, 10).valor === '' && ec.sugestaoAumento(orig, 1500, 5).valor === '');
  T('E14', 'depois da compra só nome/mínimo pendentes: igual = não grava; nome novo ou mínimo novo = grava',
    !ec.precisaAtualizarNomeMinimo(orig, ' Farinha ', 0) && ec.precisaAtualizarNomeMinimo(orig, 'Farinha Rosa', 0) && ec.precisaAtualizarNomeMinimo(orig, 'Farinha', 100));

  // ---------- app -> banco (migration 11) ----------
  const A = mk(); shim.setUser(A);
  const ch = fs.novaChave();
  const compraNovo = () => fs.registrarCompraInsumoNovo({ nome: sN.novo.nome, unidade: sN.novo.unidade, quantidade: enc.parseNumero(sN.quantidade),
    valor: enc.parseNumero(sN.valor), estoqueMinimo: sN.novo.estoqueMinimo, categoria: 'insumos', forma: 'pix', data: new Date(), chave: ch });
  const m1 = await compraNovo();
  const e1 = q(`select quantidade||'|'||preco_total||'|'||unidade_medida||'|'||estoque_minimo from estoque where nome='Farinha Nova'`);
  T('E15', 'Sim (insumo novo): insumo criado com 1000 g | R$ 12,5 | mínimo 200', /^1000\|12\.5(0)?\|g\|200/.test(e1), e1);
  const lista = await fs.listarFluxo({ inicio: '2000-01-01', fim: '2099-12-31', natureza: 'saida' });
  T('E16', 'a saída aparece no Fluxo de Caixa (origem compra, categoria insumos, 12,5) e entra no filtro Insumos',
    lista.itens.length === 1 && lista.itens[0].origem === 'compra' && lista.itens[0].categoria === 'insumos' && lista.itens[0].valor_assinado === -12.5, J(lista.itens));
  const filtrado = await fs.listarFluxo({ inicio: '2000-01-01', fim: '2099-12-31', natureza: 'saida', categoria: 'insumos' });
  T('E17', 'o filtro "Insumos" do caixa passa a mostrar a compra (antes ficava vazio)', filtrado.itens.length === 1, J(filtrado.itens));
  const m1b = await compraNovo();
  T('E18', 'toque duplo / reenvio com a mesma chave: mesma compra, 1 insumo só', m1b === m1 && q(`select count(*) from estoque where nome='Farinha Nova'`) === '1');
  const eBad = await rejeita(() => fs.registrarCompraInsumoNovo({ nome: 'Cacau', unidade: 'g', quantidade: 100, valor: 0, estoqueMinimo: null, categoria: 'insumos', forma: null, data: new Date(), chave: fs.novaChave() }));
  T('E19', 'valor zero é recusado e NÃO deixa insumo criado pela metade', !!eBad && q(`select count(*) from estoque where nome='Cacau'`) === '0', eBad && eBad.message);

  // aumento de quantidade de insumo existente (edição 500 g/R$ 10 → 1500 g/R$ 30)
  q(`insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total,estoque_minimo) values ('${A}','Açúcar',500,'g',10,0)`);
  const idAc = q(`select id from estoque where nome='Açúcar' and user_id='${A}'`);
  const s2 = ec.sugestaoAumento({ id: idAc, nome: 'Açúcar', quantidade: 500, unidade_medida: 'g', preco_total: 10 }, 1500, 30);
  await fs.registrarCompraInsumo({ valor: enc.parseNumero(s2.valor), descricao: '', categoria: 'insumos', forma: 'dinheiro', data: new Date(),
    estoqueId: s2.existente.id, quantidade: enc.parseNumero(s2.quantidade), unidade: s2.existente.unidade_medida, atualizarEstoque: true, observacoes: '', chave: fs.novaChave() });
  const e2 = q(`select trim_scale(quantidade)||'|'||trim_scale(preco_total) from estoque where id='${idAc}'`);
  T('E20', 'Sim (aumento): o estoque termina exatamente como o usuário digitou (1500 g | R$ 30) e o caixa sai só R$ 20', e2 === '1500|30'
    && (await fs.listarFluxo({ inicio: '2000-01-01', fim: '2099-12-31', natureza: 'saida' })).itens.filter(i => i.valor_assinado === -20).length === 1, e2);

  // "Não": a tela só grava em `estoque` e não chama nenhum serviço de caixa
  const tela = nodefs.readFileSync('src/screens/EstoqueScreen.tsx', 'utf8');
  const corpoNao = tela.slice(tela.indexOf('const salvarSomenteEstoque'), tela.indexOf('/** "Sim" para insumo novo'));
  T('E21', '"Não": salvarSomenteEstoque só grava em estoque (sem RPC nem serviço de caixa)', /from\('estoque'\)/.test(corpoNao) && !/rpc|registrarCompra|fluxoCaixaService/.test(corpoNao));
  T('E22', 'a tela de Estoque não grava nada ao responder Sim: só abre o modal (o banco é chamado pelo modal, ao confirmar)',
    !/fluxoCaixaService/.test(tela) && /<CompraInsumoModal/.test(tela));
  T('E23', 'a pergunta tem as 3 saídas: Voltar / Não / Sim (insumo novo e aumento)',
    (tela.match(/text: 'Voltar'/g) || []).length === 2 && /Não, já tinha/.test(tela) && /Não, só corrigir/.test(tela) && (tela.match(/text: 'Sim, foi compra'/g) || []).length === 2);
  T('E24', 'cancelar a compra volta ao formulário sem gravar (aoFecharCompra reabre o formulário)', /aoFecharCompra[\s\S]{0,120}setModalVisible\(true\)/.test(tela));

  // isolamento
  const B = mk(); shim.setUser(B);
  T('E25', 'outro usuário não vê o insumo novo nem a compra', q(`select count(*) from estoque`) === '0' && (await fs.listarFluxo({ inicio: '2000-01-01', fim: '2099-12-31', natureza: 'todas' })).itens.length === 0);

  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();

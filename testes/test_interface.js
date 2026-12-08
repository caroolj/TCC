const shim = require('./shim');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const fs = require('./out/src/services/fluxoCaixaService');
const lib = require('./out/src/lib/fluxoCaixa');
const tx = require('./out/src/lib/textosFinanceiros');
let pass = 0, fail = 0;
const T = (id, desc, ok, det = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + desc + (ok ? '' : ' -> ' + det)); };
const mk = () => { const u = crypto.randomUUID(); shim.setUser(null); shim.psql(`insert into auth.users(id,email) values ('${u}','${u.slice(0,6)}@i')`); return u; };
const J = o => JSON.stringify(o);

// "hoje" no fuso de Brasília, independente do fuso da máquina de teste
const spHoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const [Y, M, D] = spHoje.split('-').map(Number);
const hoje = new Date(Y, M - 1, D);
const diasAtras = n => lib.dataISO(new Date(Y, M - 1, D - n));
const meioDia = iso => `${iso}T12:00:00-03:00`;

(async () => {
  // ---------- filtros de período (lógica pura) ----------
  const ref = new Date(2026, 11, 4);
  T('P1', 'Hoje = 04/12/2026', J(lib.periodoPreset('hoje', ref)) === J({ rotulo: 'Hoje', inicio: '2026-12-04', fim: '2026-12-04' }));
  T('P2', 'Últimos 7 dias inclui hoje e 6 anteriores', lib.periodoPreset('7dias', ref).inicio === '2026-11-28' && lib.periodoPreset('7dias', ref).fim === '2026-12-04');
  T('P3', 'Últimos 7 dias cruza virada de ano', (p => p.inicio === '2026-12-28' && p.fim === '2027-01-03')(lib.periodoPreset('7dias', new Date(2027, 0, 3))));
  T('P4', 'Este mês = 01 a 31/12', (p => p.inicio === '2026-12-01' && p.fim === '2026-12-31')(lib.periodoPreset('mes', ref)));
  T('P5', 'Mês anterior = novembro', (p => p.inicio === '2026-11-01' && p.fim === '2026-11-30')(lib.periodoPreset('mesAnterior', ref)));
  T('P6', 'Mês anterior em janeiro = dezembro do ano anterior', (p => p.inicio === '2026-12-01' && p.fim === '2026-12-31')(lib.periodoPreset('mesAnterior', new Date(2027, 0, 15))));
  T('P7', 'Fevereiro de ano bissexto termina em 29', lib.periodoPreset('mes', new Date(2028, 1, 10)).fim === '2028-02-29');
  T('P8', 'Personalizado usa as datas informadas', (p => p.inicio === '2026-10-05' && p.fim === '2026-10-20')(lib.periodoPreset('personalizado', ref, { inicio: new Date(2026, 9, 5), fim: new Date(2026, 9, 20) })));
  T('P9', 'validação: ordem invertida recusada', /depois/.test(lib.validarPeriodoPersonalizado(new Date(2026, 9, 20), new Date(2026, 9, 5)) || ''));
  T('P10', 'validação: período acima de 366 dias recusado', /máximo/.test(lib.validarPeriodoPersonalizado(new Date(2025, 0, 1), new Date(2026, 11, 31)) || ''));
  T('P11', 'validação: data inválida recusada; válido devolve null', /válidas/.test(lib.validarPeriodoPersonalizado(new Date('x'), ref) || '') && lib.validarPeriodoPersonalizado(new Date(2026, 9, 5), new Date(2026, 9, 5)) === null);
  T('P12', 'formatarPeriodo', lib.formatarPeriodo({ rotulo: 'x', inicio: '2026-12-04', fim: '2026-12-04' }) === '04/12/2026' && lib.formatarPeriodo({ rotulo: 'x', inicio: '2026-11-28', fim: '2026-12-04' }) === '28/11/2026 a 04/12/2026');

  // ---------- registros e indicadores no banco ----------
  const U = mk(), V = mk();
  shim.setUser(U);
  const prevMes = lib.periodoMes(-1, hoje); const dia15Ant = prevMes.inicio.slice(0, 8) + '15';
  const movs = [
    { nat: 'entrada', v: 100, desc: 'Entrada de hoje', cat: 'venda', quando: new Date(Date.now() - 60000), iso: spHoje },
    { nat: 'saida', v: 30, desc: 'Compra ontem', cat: 'insumos', quando: new Date(meioDia(diasAtras(1))), iso: diasAtras(1) },
    { nat: 'entrada', v: 50, desc: 'Entrada há 6 dias', cat: 'outras_entradas', quando: new Date(meioDia(diasAtras(6))), iso: diasAtras(6) },
    { nat: 'saida', v: 10, desc: 'Saída há 8 dias', cat: 'luz', quando: new Date(meioDia(diasAtras(8))), iso: diasAtras(8) },
    { nat: 'entrada', v: 200, desc: 'Entrada mês anterior', cat: 'venda', quando: new Date(meioDia(dia15Ant)), iso: dia15Ant },
  ];
  for (const m of movs) await fs.registrarMovimentacao({ natureza: m.nat, valor: m.v, descricao: m.desc, categoria: m.cat, forma: 'pix', data: m.quando, chave: fs.novaChave() });
  T('R1', 'entradas e saídas manuais registradas (5 lançamentos)', movs.length === 5);

  const esperado = (p) => { const dentro = movs.filter(m => m.iso >= p.inicio && m.iso <= p.fim);
    const e = dentro.filter(m => m.nat === 'entrada').reduce((s, m) => s + m.v, 0), s = dentro.filter(m => m.nat === 'saida').reduce((a, m) => a + m.v, 0);
    return { entradas: e, saidas: s, saldo: e - s, qtd: dentro.length }; };
  for (const [id, preset] of [['I1', 'hoje'], ['I2', '7dias'], ['I3', 'mes'], ['I4', 'mesAnterior']]) {
    const p = lib.periodoPreset(preset, hoje); const r = await fs.resumoFluxo(p.inicio, p.fim); const x = esperado(p);
    T(id, `indicadores (${preset}): entradas ${x.entradas}, saídas ${x.saidas}, saldo ${x.saldo}`, r.entradas === x.entradas && r.saidas === x.saidas && r.saldo === x.saldo && r.qtd_movimentos === x.qtd, J({ r, x }));
  }
  const pers = lib.periodoPreset('personalizado', hoje, { inicio: new Date(Y, M - 1, D - 6), fim: new Date(Y, M - 1, D - 1) });
  const rp = await fs.resumoFluxo(pers.inicio, pers.fim), xp = esperado(pers);
  T('I5', 'período personalizado (há 6 dias até ontem) exclui hoje', rp.entradas === xp.entradas && rp.saidas === xp.saidas && rp.qtd_movimentos === xp.qtd, J({ rp, xp }));
  T('I6', 'saldo = entradas − saídas em todos os períodos', (await Promise.all(['hoje', '7dias', 'mes', 'mesAnterior'].map(async k => { const p = lib.periodoPreset(k, hoje); const r = await fs.resumoFluxo(p.inicio, p.fim); return r.saldo === r.entradas - r.saidas; }))).every(Boolean));

  // atualização após novo registro
  const p7 = lib.periodoPreset('7dias', hoje); const antes = await fs.resumoFluxo(p7.inicio, p7.fim);
  await fs.registrarMovimentacao({ natureza: 'entrada', valor: 25, descricao: 'Novo', categoria: 'outras_entradas', forma: null, data: new Date(Date.now() - 30000), chave: fs.novaChave() });
  const depois = await fs.resumoFluxo(p7.inicio, p7.fim);
  T('I7', 'indicadores atualizam após registrar (+25 entradas, saldo +25)', depois.entradas === antes.entradas + 25 && depois.saldo === antes.saldo + 25, J({ antes, depois }));

  // histórico
  const ph = lib.periodoPreset('mes', hoje); const h = await fs.listarFluxo({ inicio: lib.periodoMes(-1, hoje).inicio, fim: ph.fim, natureza: 'todas' });
  const datas = h.itens.map(i => new Date(i.data_movimento).getTime());
  T('H1', 'histórico ordenado do mais recente para o mais antigo', datas.every((d, k) => k === 0 || datas[k - 1] >= d), J(datas));
  T('H2', 'cada linha traz descrição, categoria, data, valor, tipo e origem', h.itens.length >= 6 && h.itens.every(i => i.descricao && i.categoria && i.data_movimento && typeof i.valor === 'number' && ['entrada', 'saida'].includes(i.natureza) && ['manual', 'pedido', 'encomenda', 'compra', 'custo_fixo'].includes(i.origem)));
  const hh = await fs.listarFluxo({ inicio: spHoje, fim: spHoje, natureza: 'todas' });
  T('H3', 'filtro Hoje lista só as de hoje', hh.itens.length === 2 && hh.itens.every(i => /hoje|Novo/i.test(i.descricao)), hh.itens.map(i => i.descricao).join('|'));
  T('H4', 'detalhe: rótulos de tipo e categoria legíveis', lib.rotuloMovimento(h.itens[0]).length > 0 && lib.ROTULO_CATEGORIA('devolucao_cliente') === 'Devolução a cliente' && lib.ROTULO_ORIGEM.pedido === 'Pedido entregue' && ['manual', 'pedido', 'encomenda', 'compra', 'custo_fixo'].every(o => lib.ROTULO_ORIGEM[o] && lib.COR_ORIGEM[o]));

  // isolamento
  shim.setUser(V);
  const rv = await fs.resumoFluxo(ph.inicio, ph.fim);
  T('S1', 'outro usuário vê indicadores e histórico zerados', rv.qtd_movimentos === 0 && (await fs.listarFluxo({ inicio: lib.periodoMes(-1, hoje).inicio, fim: ph.fim, natureza: 'todas' })).itens.length === 0);

  // ---------- textos: Lucro Estimado ----------
  const todos = JSON.stringify(tx);
  T('X1', 'rótulo oficial é "Lucro Estimado"', tx.ROTULO_LUCRO_ESTIMADO === 'Lucro Estimado');
  T('X2', 'textos oficiais não contêm "Lucro Líquido Real" nem "lucro real"', !/l(i|í)quido real|lucro real/i.test(todos));
  T('X3', 'deixam claro: estimativa, fichas técnicas/estoque, custos fixos, não é caixa', /estimativa/i.test(todos) && /fichas técnicas/.test(todos) && /custos fixos/i.test(todos) && /saldo disponível em caixa/.test(todos) && /Fluxo de Caixa/.test(todos));
  T('X4', 'Fluxo de Caixa usa "Entradas", "Saídas" e "Saldo do período" e avisa que a entrada de pedido entregue é presumida', tx.TEXTO_FLUXO.entradas === 'Entradas' && tx.TEXTO_FLUXO.saidas === 'Saídas' && tx.TEXTO_FLUXO.saldo === 'Saldo do período' && /entradas − saídas/.test(tx.TEXTO_FLUXO.formulaSaldo) && /presumida/.test(tx.TEXTO_FLUXO.avisoPresumida) && /presumidas/.test(tx.TEXTO_FLUXO.rotuloPedidosPresumidos));
  T('X5', 'aviso do Fluxo diz que o saldo não é o Lucro Estimado', /não é o Lucro Estimado/.test(tx.TEXTO_FLUXO.naoELucro));

  // ---------- varredura: nenhuma referência ativa nos arquivos entregues ----------
  const alvos = ['/mnt/user-data/outputs/app/src', '/mnt/user-data/outputs/supabase/migrations'];
  const g = spawnSync('grep', ['-rniE', '-I', 'l(i|í|Í)quido[[:space:]]+real|lucro_?liquido_?real|lucroLiquidoReal|lucro[[:space:]]+real\\b', ...alvos], { encoding: 'utf8' });
  T('X6', 'nenhuma referência a "Lucro Líquido Real" no app e nas migrations entregues', g.status === 1 && g.stdout === '', g.stdout);
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();

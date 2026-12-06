import { FluxoItem, NaturezaCaixa, OrigemCaixa } from '../types/fluxoCaixa';

/** Categorias aceitas pelo banco (devem coincidir com fn_categoria_caixa_valida na migration 06). */
export const CATEGORIAS_ENTRADA: { valor: string; rotulo: string }[] = [
  { valor: 'venda', rotulo: 'Venda' },
  { valor: 'outras_entradas', rotulo: 'Outras entradas' },
];
export const CATEGORIAS_SAIDA: { valor: string; rotulo: string }[] = [
  { valor: 'insumos', rotulo: 'Insumos' },
  { valor: 'embalagens', rotulo: 'Embalagens' },
  { valor: 'agua', rotulo: 'Água' },
  { valor: 'luz', rotulo: 'Luz' },
  { valor: 'gas', rotulo: 'Gás' },
  { valor: 'aluguel', rotulo: 'Aluguel' },
  { valor: 'pro_labore', rotulo: 'Pró-labore' },
  { valor: 'transporte', rotulo: 'Transporte' },
  { valor: 'equipamentos', rotulo: 'Equipamentos' },
  { valor: 'outras_saidas', rotulo: 'Outras saídas' },
];
export const ROTULO_CATEGORIA = (c: string): string =>
  [...CATEGORIAS_ENTRADA, ...CATEGORIAS_SAIDA].find(x => x.valor === c)?.rotulo
  ?? (c === 'devolucao_cliente' ? 'Devolução a cliente' : c);

export const ROTULO_ORIGEM: Record<OrigemCaixa, string> = {
  manual: 'Manual', pedido: 'Pedido entregue', encomenda: 'Encomenda', compra: 'Compra de insumo', custo_fixo: 'Custo fixo',
};
export const COR_ORIGEM: Record<OrigemCaixa, string> = {
  manual: '#7F8C8D', pedido: '#2980B9', encomenda: '#8E44AD', compra: '#D35400', custo_fixo: '#34495E',
};

/** Categorias aceitas em compras (iguais às do banco: registrar_compra_insumo). */
export const CATEGORIAS_COMPRA: { valor: 'insumos' | 'embalagens'; rotulo: string }[] = [
  { valor: 'insumos', rotulo: 'Insumos' }, { valor: 'embalagens', rotulo: 'Embalagens' },
];

/** Unidades aceitas na compra (o banco converte para a unidade do estoque; famílias diferentes são recusadas). */
export const UNIDADES_COMPRA = ['g', 'kg', 'ml', 'l', 'un'];

/** Primeiro dia do mês (YYYY-MM-01) da data informada. */
export const competenciaDe = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
export const rotuloCompetencia = (iso: string): string => { const [a, m] = iso.split('-'); return `${m}/${a}`; };

/** Categorias oferecidas no filtro do histórico (inclui 'devolucao_cliente', que só nasce das Encomendas). */
export const CATEGORIAS_FILTRO = (n: 'todas' | NaturezaCaixa): { valor: string; rotulo: string }[] =>
  n === 'entrada' ? CATEGORIAS_ENTRADA
  : n === 'saida' ? [...CATEGORIAS_SAIDA, { valor: 'devolucao_cliente', rotulo: 'Devolução a cliente' }]
  : [...CATEGORIAS_ENTRADA, ...CATEGORIAS_SAIDA, { valor: 'devolucao_cliente', rotulo: 'Devolução a cliente' }];

export const categoriasDe = (n: NaturezaCaixa) => (n === 'entrada' ? CATEGORIAS_ENTRADA : CATEGORIAS_SAIDA);

/** Anulam-se aqui os lançamentos originais manuais, de compra e de custo fixo. Os de Encomenda são anulados na própria
 *  encomenda; a entrada de Pedido nasce da entrega e só se estorna desfazendo a entrega do pedido. */
export function podeAnularAqui(i: FluxoItem): boolean {
  return (i.origem === 'manual' || i.origem === 'compra' || i.origem === 'custo_fixo')
    && (i.movimento === 'entrada' || i.movimento === 'saida');
}

const dois = (n: number) => String(n).padStart(2, '0');
export const dataISO = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
export function diaSeguinte(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return dataISO(new Date(a, m - 1, d + 1));
}

export interface Periodo { rotulo: string; inicio: string; fim: string }
/** deslocamento 0 = mês atual, -1 = mês anterior… */
export function periodoMes(deslocamento: number, hoje: Date = new Date()): Periodo {
  const ini = new Date(hoje.getFullYear(), hoje.getMonth() + deslocamento, 1);
  const fim = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
  const nome = ini.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return { rotulo: nome.charAt(0).toUpperCase() + nome.slice(1), inicio: dataISO(ini), fim: dataISO(fim) };
}

export type PresetPeriodo = 'hoje' | '7dias' | 'mes' | 'mesAnterior' | 'personalizado';
export const PRESETS: { valor: PresetPeriodo; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: '7dias', rotulo: 'Últimos 7 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mesAnterior', rotulo: 'Mês anterior' },
  { valor: 'personalizado', rotulo: 'Personalizado' },
];
export const MAX_DIAS_PERIODO = 366;

const soData = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Mensagem de erro do período personalizado, ou null se válido. */
export function validarPeriodoPersonalizado(ini: Date, fim: Date): string | null {
  if (isNaN(ini.getTime()) || isNaN(fim.getTime())) return 'Informe datas válidas.';
  const a = soData(ini), b = soData(fim);
  if (a.getTime() > b.getTime()) return 'A data inicial não pode ser depois da data final.';
  if ((b.getTime() - a.getTime()) / 86400000 + 1 > MAX_DIAS_PERIODO) return `O período máximo é de ${MAX_DIAS_PERIODO} dias.`;
  return null;
}

/** Período (datas de calendário) de cada filtro. 'Últimos 7 dias' inclui hoje. */
export function periodoPreset(p: PresetPeriodo, hoje: Date = new Date(), pers?: { inicio: Date; fim: Date }): Periodo {
  const h = soData(hoje);
  switch (p) {
    case 'hoje': return { rotulo: 'Hoje', inicio: dataISO(h), fim: dataISO(h) };
    case '7dias': return { rotulo: 'Últimos 7 dias', inicio: dataISO(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 6)), fim: dataISO(h) };
    case 'mes': return { ...periodoMes(0, hoje), rotulo: 'Este mês' };
    case 'mesAnterior': return { ...periodoMes(-1, hoje), rotulo: 'Mês anterior' };
    default: {
      const i = pers?.inicio ?? h, f = pers?.fim ?? h;
      return { rotulo: 'Período personalizado', inicio: dataISO(i), fim: dataISO(f) };
    }
  }
}

export function formatarPeriodo(p: Periodo): string {
  const f = (iso: string) => { const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}`; };
  return p.inicio === p.fim ? f(p.inicio) : `${f(p.inicio)} a ${f(p.fim)}`;
}

export function rotuloMovimento(i: FluxoItem): string {
  return i.movimento === 'estorno_entrada' ? 'Estorno de entrada'
    : i.movimento === 'estorno_saida' ? 'Estorno de saída'
    : i.natureza === 'entrada' ? 'Entrada' : 'Saída';
}

/** Estorno ainda listado? (um original que já tem estorno na lista aparece como "anulado"). */
export const ehEstorno = (i: FluxoItem) => i.movimento === 'estorno_entrada' || i.movimento === 'estorno_saida';

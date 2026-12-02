import { EventoHistorico, ItemForm, SituacaoFinanceira, StatusEncomenda, FormaPagamento } from '../types/encomendas';

// ---------- Rótulos e cores ----------
export const ORDEM_STATUS: StatusEncomenda[] = [
  'aguardando_confirmacao', 'confirmada', 'em_producao', 'pronta', 'entregue',
];

export const ROTULO_STATUS: Record<StatusEncomenda, string> = {
  aguardando_confirmacao: 'Aguardando confirmação',
  confirmada: 'Confirmada',
  em_producao: 'Em produção',
  pronta: 'Pronta',
  entregue: 'Entregue',
  cancelada: 'Cancelada',
};

export const COR_STATUS: Record<StatusEncomenda, string> = {
  aguardando_confirmacao: '#F39C12',
  confirmada: '#2980B9',
  em_producao: '#8E44AD',
  pronta: '#16A085',
  entregue: '#27AE60',
  cancelada: '#E74C3C',
};

export const ROTULO_SITUACAO: Record<SituacaoFinanceira, string> = {
  sem_pagamento: 'Sem pagamento',
  parcial: 'Pago parcialmente',
  quitada: 'Quitada',
  sem_recebimento: 'Nada recebido',
  valor_retido: 'Valor retido',
  devolvido_parcial: 'Devolvido parcialmente',
  devolvido_integral: 'Devolvido integralmente',
};

export const COR_SITUACAO: Record<SituacaoFinanceira, string> = {
  sem_pagamento: '#7F8C8D',
  parcial: '#F39C12',
  quitada: '#27AE60',
  sem_recebimento: '#7F8C8D',
  valor_retido: '#E67E22',
  devolvido_parcial: '#2980B9',
  devolvido_integral: '#16A085',
};

export const FORMAS: { valor: FormaPagamento; rotulo: string }[] = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'cartao_debito', rotulo: 'Débito' },
  { valor: 'cartao_credito', rotulo: 'Crédito' },
  { valor: 'transferencia', rotulo: 'Transferência' },
  { valor: 'outro', rotulo: 'Outro' },
];

export const rotuloForma = (f: string) => FORMAS.find(x => x.valor === f)?.rotulo ?? f;

export const FILTROS_STATUS: { valor: string; rotulo: string }[] = [
  { valor: 'abertas', rotulo: 'Em aberto' },
  { valor: 'aguardando_confirmacao', rotulo: 'Aguardando' },
  { valor: 'confirmada', rotulo: 'Confirmada' },
  { valor: 'em_producao', rotulo: 'Em produção' },
  { valor: 'pronta', rotulo: 'Pronta' },
  { valor: 'entregue', rotulo: 'Entregue' },
  { valor: 'cancelada', rotulo: 'Cancelada' },
  { valor: 'todas', rotulo: 'Todas' },
];

export function proximoStatus(s: StatusEncomenda): StatusEncomenda | null {
  const i = ORDEM_STATUS.indexOf(s);
  return i >= 0 && i < ORDEM_STATUS.length - 1 ? ORDEM_STATUS[i + 1] : null;
}
export function statusAnterior(s: StatusEncomenda): StatusEncomenda | null {
  const i = ORDEM_STATUS.indexOf(s);
  // de "entregue" não se volta por aqui: existe "desfazer entrega" (exige motivo)
  return i > 0 && s !== 'entregue' ? ORDEM_STATUS[i - 1] : null;
}

// ---------- Números e textos ----------
/** Aceita "1.234,50", "1234,5", "1234.5", "R$ 10". Retorna NaN se inválido. */
export function parseNumero(txt: string): number {
  if (txt == null) return NaN;
  let t = String(txt).replace(/R\$/gi, '').replace(/\s/g, '');
  if (t === '') return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

export const arred2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function gerarChave(): string {
  const r = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${r()}${r()}`;
}

export const digitos = (t: string | null | undefined) => (t ?? '').replace(/\D/g, '');

export function sanitizarBusca(t: string): string {
  return (t ?? '').replace(/[,()*%\\"'#]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

const dois = (n: number) => String(n).padStart(2, '0');
export function formatarDataHora(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return '—';
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}
export function formatarData(iso: string | Date | null | undefined): string {
  const s = formatarDataHora(iso);
  return s === '—' ? s : s.slice(0, 10);
}

export const uuidCurto = (id: string) => (id ?? '').replace(/-/g, '').slice(0, 8).toUpperCase();

// ---------- Itens do formulário ----------
export function novoItemForm(parcial: Partial<ItemForm> = {}): ItemForm {
  return { chave: gerarChave(), receita_id: null, descricao: '', quantidade: '1', preco: '', ...parcial };
}

export function subtotalItemForm(i: ItemForm): number {
  const q = parseNumero(i.quantidade), p = parseNumero(i.preco);
  return isNaN(q) || isNaN(p) ? 0 : arred2(q * p);
}
export const totalItensForm = (itens: ItemForm[]) =>
  arred2(itens.reduce((a, i) => a + subtotalItemForm(i), 0));

export type PayloadItem = { receita_id?: string; descricao: string; quantidade: number; preco_unitario: number };

export function montarItensPayload(itens: ItemForm[]): { ok: true; payload: PayloadItem[] } | { ok: false; erro: string } {
  if (itens.length === 0) return { ok: false, erro: 'Adicione ao menos um item.' };
  const payload: PayloadItem[] = [];
  for (let n = 0; n < itens.length; n++) {
    const it = itens[n], pos = `Item ${n + 1}`;
    if (!it.descricao.trim()) return { ok: false, erro: `${pos}: informe a descrição.` };
    const q = parseNumero(it.quantidade);
    if (isNaN(q) || q <= 0) return { ok: false, erro: `${pos}: quantidade inválida.` };
    if (Math.round(q * 1000) / 1000 !== q) return { ok: false, erro: `${pos}: use no máximo 3 casas decimais na quantidade.` };
    const p = parseNumero(it.preco);
    if (isNaN(p) || p < 0) return { ok: false, erro: `${pos}: preço inválido.` };
    if (arred2(p) !== p) return { ok: false, erro: `${pos}: o preço deve ter no máximo 2 casas decimais.` };
    const base: PayloadItem = { descricao: it.descricao.trim(), quantidade: q, preco_unitario: p };
    payload.push(it.receita_id ? { ...base, receita_id: it.receita_id } : base);
  }
  if (totalItensForm(itens) <= 0) return { ok: false, erro: 'O total da encomenda deve ser maior que zero.' };
  return { ok: true, payload };
}

// ---------- Entrada na criação ----------
export type EntradaInicial = 'nenhuma' | 'sinal' | 'antecipado';
export function valorEntrada(total: number, e: EntradaInicial): number {
  if (e === 'sinal') return arred2(total * 0.5);   // mesma regra do banco: round(total*0.5, 2)
  if (e === 'antecipado') return arred2(total);
  return 0;
}

// ---------- Linha do tempo ----------
const moeda = (v: number | null | undefined) =>
  v === null || v === undefined ? '' : 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const rotSt = (s: string | null) => (s && (ROTULO_STATUS as any)[s]) || s || '—';

export function descreverEvento(h: EventoHistorico): { titulo: string; detalhe?: string } {
  const d = h.dados || {};
  switch (h.evento) {
    case 'criada': return { titulo: 'Encomenda criada', detalhe: `Total ${moeda(h.valor)}` };
    case 'dados_alterados': return { titulo: 'Dados da encomenda alterados' };
    case 'itens_alterados': return { titulo: 'Itens alterados', detalhe: `Total ${moeda(d.total_anterior)} → ${moeda(d.total_novo)}` };
    case 'status_alterado':
      return { titulo: `Status: ${rotSt(h.status_anterior)} → ${rotSt(h.status_novo)}`,
        detalhe: d.confirmado_com_saldo ? `Entregue com saldo pendente de ${moeda(d.saldo_pendente)} (confirmado)` : (h.motivo ?? undefined) };
    case 'status_revertido': return { titulo: `Voltou para ${rotSt(h.status_novo)}`, detalhe: `Estava em ${rotSt(h.status_anterior)}` + (h.motivo ? ` · ${h.motivo}` : '') };
    case 'entrega_desfeita': return { titulo: 'Entrega desfeita', detalhe: h.motivo ?? undefined };
    case 'cancelada': return { titulo: 'Encomenda cancelada', detalhe: `${h.motivo ?? ''}${h.valor ? ` · recebido ${moeda(h.valor)} preservado` : ''}`.trim() };
    case 'pagamento_registrado': return { titulo: `Recebimento de ${moeda(h.valor)}`, detalhe: `${rotuloForma(d.forma ?? '')} · ${d.tipo ?? ''}` };
    case 'pagamento_anulado': return { titulo: `Recebimento de ${moeda(h.valor)} anulado`, detalhe: h.motivo ?? undefined };
    case 'devolucao_registrada': return { titulo: `Devolução de ${moeda(h.valor)}`, detalhe: rotuloForma(d.forma ?? '') };
    case 'devolucao_anulada': return { titulo: `Devolução de ${moeda(h.valor)} anulada`, detalhe: h.motivo ?? undefined };
    case 'devolucao_prevista_definida': return { titulo: `Previsão de devolução definida: ${moeda(h.valor)}` };
    case 'devolucao_prevista_alterada': return { titulo: `Previsão de devolução alterada: ${moeda(d.previsao_anterior)} → ${moeda(h.valor)}` };
    case 'devolucao_prevista_encerrada': return { titulo: 'Previsão de devolução encerrada', detalhe: h.motivo ?? undefined };
    case 'devolucao_prevista_ajustada': return { titulo: `Previsão ajustada automaticamente: ${moeda(d.previsao_anterior)} → ${moeda(h.valor)}`, detalhe: 'Um recebimento foi anulado' };
    default: return { titulo: h.evento };
  }
}

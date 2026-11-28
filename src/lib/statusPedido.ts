import React from 'react';
import { Ionicons } from '@expo/vector-icons';

export type StatusPedido =
  | 'recebido' | 'confirmado' | 'em_producao' | 'pronto_entrega' | 'entregue' | 'cancelado';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const FLUXO_PRINCIPAL: StatusPedido[] = [
  'recebido', 'confirmado', 'em_producao', 'pronto_entrega', 'entregue',
];

export const STATUS_EM_ANDAMENTO: StatusPedido[] = [
  'recebido', 'confirmado', 'em_producao', 'pronto_entrega',
];

export const STATUS_INFO: Record<StatusPedido, { label: string; cor: string; fundo: string; icone: IconName }> = {
  recebido:       { label: 'Recebido',           cor: '#2980B9', fundo: '#EBF5FB', icone: 'receipt-outline' },
  confirmado:     { label: 'Confirmado',         cor: '#8E44AD', fundo: '#F4ECF7', icone: 'checkmark-circle-outline' },
  em_producao:    { label: 'Em produção',        cor: '#E67E22', fundo: '#FDEBD0', icone: 'flame-outline' },
  pronto_entrega: { label: 'Pronto para entrega', cor: '#16A085', fundo: '#D1F2EB', icone: 'gift-outline' },
  entregue:       { label: 'Entregue',           cor: '#27AE60', fundo: '#D5F5E3', icone: 'checkmark-done-outline' },
  cancelado:      { label: 'Cancelado',          cor: '#E74C3C', fundo: '#FADBD8', icone: 'close-circle-outline' },
};

export type FiltroKey = 'todos' | 'pendentes' | 'producao' | 'prontos' | 'entregues' | 'cancelados';

export const FILTROS: { key: FiltroKey; label: string; statuses: StatusPedido[] | null }[] = [
  { key: 'todos',      label: 'Todos',        statuses: null },
  { key: 'pendentes',  label: 'Pendentes',    statuses: ['recebido', 'confirmado'] },
  { key: 'producao',   label: 'Em produção',  statuses: ['em_producao'] },
  { key: 'prontos',    label: 'Prontos',      statuses: ['pronto_entrega'] },
  { key: 'entregues',  label: 'Entregues',    statuses: ['entregue'] },
  { key: 'cancelados', label: 'Cancelados',   statuses: ['cancelado'] },
];

export const ACAO_AVANCAR: Partial<Record<StatusPedido, string>> = {
  recebido: 'Confirmar pedido',
  confirmado: 'Iniciar produção',
  em_producao: 'Marcar como pronto',
  pronto_entrega: 'Marcar como entregue',
};

export const contagemVazia = (): Record<StatusPedido, number> => ({
  recebido: 0, confirmado: 0, em_producao: 0, pronto_entrega: 0, entregue: 0, cancelado: 0,
});

// Valores desconhecidos (ex.: "pendente" antes da migração) são exibidos como "recebido"
export function normalizarStatus(raw: string | null | undefined): StatusPedido {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s in STATUS_INFO) return s as StatusPedido;
  return 'recebido';
}

export function proximoStatus(s: StatusPedido): StatusPedido | null {
  const i = FLUXO_PRINCIPAL.indexOf(s);
  return i >= 0 && i < FLUXO_PRINCIPAL.length - 1 ? FLUXO_PRINCIPAL[i + 1] : null;
}

export function statusAnterior(s: StatusPedido): StatusPedido | null {
  if (s === 'entregue' || s === 'cancelado') return null;
  const i = FLUXO_PRINCIPAL.indexOf(s);
  return i > 0 ? FLUXO_PRINCIPAL[i - 1] : null;
}

export const podeCancelar = (s: StatusPedido) => s !== 'entregue' && s !== 'cancelado';

// Mesmas regras do trigger do banco. Retorna a mensagem de erro ou null se permitido.
export function validarTransicao(de: StatusPedido, para: StatusPedido): string | null {
  if (de === para) return 'O pedido já está neste status.';
  if (de === 'entregue') {
    return para === 'pronto_entrega' ? null : 'Pedido já entregue. Para corrigir, use "Desfazer entrega".';
  }
  if (de === 'cancelado') {
    return para === 'recebido' ? null : 'Pedido cancelado. Para retomá-lo, use "Reativar pedido".';
  }
  if (para === 'cancelado') return null;
  const i = FLUXO_PRINCIPAL.indexOf(de);
  const j = FLUXO_PRINCIPAL.indexOf(para);
  if (i >= 0 && j >= 0 && Math.abs(i - j) === 1) return null;
  return `Transição não permitida: de "${STATUS_INFO[de].label}" para "${STATUS_INFO[para].label}". Avance uma etapa por vez.`;
}
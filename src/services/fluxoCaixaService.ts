import { supabase } from '../lib/supabase';
import { chamarRpc, checar } from './rpc';
import { gerarChave } from '../lib/encomendas';
import { diaSeguinte } from '../lib/fluxoCaixa';
import { FiltroNatureza, FluxoItem, PedidoParaCaixa, ResumoCaixa, TotaisCaixa } from '../types/fluxoCaixa';
import { FormaPagamento } from '../types/encomendas';

export const LIMITE_FLUXO = 300;
const n = (v: any) => (v === null || v === undefined ? 0 : Number(v));

export function normalizarItem(r: any): FluxoItem {
  return { ...r, valor_assinado: n(r.valor_assinado), valor: n(r.valor) };
}

/** Intervalo [inicio 00:00, dia seguinte ao fim 00:00) no fuso de Brasília (UTC−03:00, sem horário de verão). */
export async function listarFluxo(f: { inicio: string; fim: string; natureza: FiltroNatureza; categoria?: string | null }):
  Promise<{ itens: FluxoItem[]; truncado: boolean }> {
  let q = supabase.from('vw_fluxo_caixa').select('*')
    .gte('data_movimento', `${f.inicio}T00:00:00-03:00`)
    .lt('data_movimento', `${diaSeguinte(f.fim)}T00:00:00-03:00`);
  if (f.natureza !== 'todas') q = q.eq('natureza', f.natureza);
  if (f.categoria) q = q.eq('categoria', f.categoria);
  q = q.order('data_movimento', { ascending: false }).limit(LIMITE_FLUXO + 1);
  const dados = (checar(await q) as any[]).map(normalizarItem);
  return { itens: dados.slice(0, LIMITE_FLUXO), truncado: dados.length > LIMITE_FLUXO };
}

export async function resumoFluxo(inicio: string, fim: string): Promise<ResumoCaixa> {
  const r = await chamarRpc<any[] | any>('fluxo_caixa_resumo', { p_inicio: inicio, p_fim: fim });
  const l = Array.isArray(r) ? r[0] : r;
  return {
    entradas: n(l?.entradas), saidas: n(l?.saidas), saldo: n(l?.saldo),
    entradas_manuais: n(l?.entradas_manuais), entradas_pedidos: n(l?.entradas_pedidos),
    entradas_encomendas: n(l?.entradas_encomendas), saidas_manuais: n(l?.saidas_manuais),
    saidas_encomendas: n(l?.saidas_encomendas), qtd_movimentos: n(l?.qtd_movimentos),
  };
}

/** Totais do período respeitando os filtros de tipo e categoria (mesma regra do resumo). */
export async function totaisFluxo(f: { inicio: string; fim: string; natureza: FiltroNatureza; categoria?: string | null }): Promise<TotaisCaixa> {
  const r = await chamarRpc<any[] | any>('fluxo_caixa_totais', {
    p_inicio: f.inicio, p_fim: f.fim,
    p_natureza: f.natureza === 'todas' ? null : f.natureza, p_categoria: f.categoria ?? null,
  });
  const l = Array.isArray(r) ? r[0] : r;
  return { entradas: n(l?.entradas), saidas: n(l?.saidas), saldo: n(l?.saldo), qtd_movimentos: n(l?.qtd_movimentos) };
}

/** Pedidos não cancelados mais recentes, com o que já foi lançado no caixa (nunca usa status_pagamento). */
export async function listarPedidosParaCaixa(): Promise<PedidoParaCaixa[]> {
  const ped = checar(await supabase.from('pedidos').select('id,cliente_nome,total_venda,status')
    .neq('status', 'cancelado').order('created_at', { ascending: false }).limit(50)) as any[];
  if (ped.length === 0) return [];
  const mov = checar(await supabase.from('movimentacoes_caixa').select('pedido_id,valor')
    .in('pedido_id', ped.map(p => p.id)).eq('natureza', 'entrada').is('anulado_em', null)) as any[];
  const soma = new Map<string, number>();
  mov.forEach(m => soma.set(m.pedido_id, (soma.get(m.pedido_id) ?? 0) + n(m.valor)));
  return ped.map(p => ({
    id: p.id, cliente_nome: p.cliente_nome ?? 'Cliente', status: p.status ?? null,
    total_venda: p.total_venda === null || p.total_venda === undefined ? null : n(p.total_venda),
    recebido_no_caixa: soma.get(p.id) ?? 0,
  }));
}

// ---------------- Escrita (sempre por função do banco) ----------------
export interface NovaMovimentacao {
  natureza: 'entrada' | 'saida'; valor: number; descricao: string; categoria: string;
  forma: FormaPagamento | null; data: Date; observacoes?: string; chave: string;
}
export const novaChave = gerarChave;

export function registrarMovimentacao(m: NovaMovimentacao): Promise<string> {
  return chamarRpc<string>('registrar_movimentacao_caixa', {
    p_natureza: m.natureza, p_valor: m.valor, p_descricao: m.descricao, p_categoria: m.categoria,
    p_forma: m.forma, p_data: m.data.toISOString(), p_observacoes: m.observacoes?.trim() || null,
    p_chave_idempotencia: m.chave,
  });
}

export function registrarEntradaPedido(a: { pedidoId: string; valor: number; forma: FormaPagamento | null;
  data: Date; observacoes?: string; chave: string }): Promise<string> {
  return chamarRpc<string>('registrar_entrada_pedido', {
    p_pedido_id: a.pedidoId, p_valor: a.valor, p_forma: a.forma, p_data: a.data.toISOString(),
    p_observacoes: a.observacoes?.trim() || null, p_chave_idempotencia: a.chave,
  });
}

export async function anularMovimentacao(id: string, motivo: string): Promise<void> {
  await chamarRpc('anular_movimentacao_caixa', { p_id: id, p_motivo: motivo });
}

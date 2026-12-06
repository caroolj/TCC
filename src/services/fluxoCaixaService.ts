import { supabase } from '../lib/supabase';
import { chamarRpc, checar } from './rpc';
import { gerarChave } from '../lib/encomendas';
import { diaSeguinte } from '../lib/fluxoCaixa';
import {
  DespesaFixaMes, FiltroNatureza, FluxoItem, InsumoEstoque, PedidoEntregueSemEntrada, ResumoCaixa, TotaisCaixa,
} from '../types/fluxoCaixa';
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
    saidas_compras: n(l?.saidas_compras), saidas_custos_fixos: n(l?.saidas_custos_fixos),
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

/** Insumos do Estoque (somente leitura) para escolher na compra. */
export async function listarInsumos(): Promise<InsumoEstoque[]> {
  const r = checar(await supabase.from('estoque').select('id,nome,unidade_medida,quantidade').order('nome', { ascending: true })) as any[];
  return r.map(x => ({ id: x.id, nome: x.nome ?? 'Insumo', unidade_medida: x.unidade_medida ?? '', quantidade: n(x.quantidade) }));
}

/** Custos fixos cadastrados e se cada um já foi pago na competência (YYYY-MM-01; padrão = mês atual). */
export async function listarDespesasFixas(competencia?: string): Promise<DespesaFixaMes[]> {
  const r = await chamarRpc<any[]>('despesas_fixas_mes', { p_competencia: competencia ?? null });
  return (r ?? []).map(x => ({
    custo_fixo_id: x.custo_fixo_id, nome: x.nome ?? 'Custo fixo', categoria: x.categoria, valor_previsto: n(x.valor_previsto),
    situacao: x.situacao === 'pago' ? 'pago' : 'pendente',
    valor_pago: x.valor_pago === null || x.valor_pago === undefined ? null : n(x.valor_pago),
    data_pagamento: x.data_pagamento ?? null, movimentacao_id: x.movimentacao_id ?? null,
  }));
}

/** Pedidos entregues antes da migration 09 que ainda não têm entrada no caixa (prévia, sem gravar nada). */
export async function listarPedidosEntreguesSemEntrada(): Promise<PedidoEntregueSemEntrada[]> {
  const r = await chamarRpc<any[]>('pedidos_entregues_sem_entrada', {});
  return (r ?? []).map(x => ({
    pedido_id: x.pedido_id, cliente: x.cliente ?? 'cliente',
    total_venda: x.total_venda === null || x.total_venda === undefined ? null : n(x.total_venda),
    entregue_em: x.entregue_em ?? null, entradas_manuais_ativas: n(x.entradas_manuais_ativas), situacao: x.situacao,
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

export interface NovaCompra {
  valor: number; descricao: string; categoria: 'insumos' | 'embalagens'; forma: FormaPagamento | null; data: Date;
  estoqueId: string | null; quantidade: number | null; unidade: string | null; atualizarEstoque: boolean;
  observacoes?: string; chave: string;
}
/** Compra paga = saída efetiva. Quando há insumo e "atualizar estoque", o banco soma quantidade e valor (custo médio). */
export function registrarCompraInsumo(c: NovaCompra): Promise<string> {
  return chamarRpc<string>('registrar_compra_insumo', {
    p_valor: c.valor, p_estoque_id: c.estoqueId, p_quantidade: c.quantidade, p_unidade: c.unidade,
    p_descricao: c.descricao.trim() || null, p_categoria: c.categoria, p_forma: c.forma,
    p_data: c.data.toISOString(), p_atualizar_estoque: c.atualizarEstoque,
    p_observacoes: c.observacoes?.trim() || null, p_chave_idempotencia: c.chave,
  });
}

/**
 * Insumo NOVO + compra paga, numa única operação no banco (migration 11): cria o insumo no Estoque com a quantidade
 * e o valor pagos e lança a saída no caixa. Ou grava os dois, ou nenhum.
 */
export function registrarCompraInsumoNovo(c: { nome: string; unidade: string; quantidade: number; valor: number;
  estoqueMinimo: number | null; categoria: 'insumos' | 'embalagens'; forma: FormaPagamento | null; data: Date;
  observacoes?: string; chave: string }): Promise<string> {
  return chamarRpc<string>('registrar_compra_insumo_novo', {
    p_nome: c.nome, p_unidade: c.unidade, p_quantidade: c.quantidade, p_valor: c.valor,
    p_estoque_minimo: c.estoqueMinimo, p_categoria: c.categoria, p_forma: c.forma,
    p_data: c.data.toISOString(), p_observacoes: c.observacoes?.trim() || null, p_chave_idempotencia: c.chave,
  });
}

/** Pagamento de um custo fixo cadastrado, referente a uma competência (mês). Cadastrar NÃO paga. */
export function registrarPagamentoCustoFixo(a: { custoFixoId: string; competencia: string; valor: number;
  forma: FormaPagamento | null; data: Date; observacoes?: string; chave: string }): Promise<string> {
  return chamarRpc<string>('registrar_pagamento_custo_fixo', {
    p_custo_fixo_id: a.custoFixoId, p_competencia: a.competencia, p_valor: a.valor, p_data: a.data.toISOString(),
    p_forma: a.forma, p_observacoes: a.observacoes?.trim() || null, p_chave_idempotencia: a.chave,
  });
}

/** Gera a entrada dos pedidos já entregues (só após o usuário revisar a prévia e confirmar). */
export async function gerarEntradasPedidosEntregues(): Promise<{ gerados: number; ignorados: number; valorTotal: number }> {
  const r = await chamarRpc<any[] | any>('gerar_entradas_pedidos_entregues', { p_confirmar: true });
  const l = Array.isArray(r) ? r[0] : r;
  return { gerados: n(l?.gerados), ignorados: n(l?.ignorados), valorTotal: n(l?.valor_total) };
}

export async function anularMovimentacao(id: string, motivo: string): Promise<void> {
  await chamarRpc('anular_movimentacao_caixa', { p_id: id, p_motivo: motivo });
}

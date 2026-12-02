import { supabase } from '../lib/supabase';
import {
  EncomendaDetalhe, EncomendaItem, EncomendaResumo, FiltroStatus, FormaPagamento,
  ReceitaOpcao, StatusEncomenda, TipoEntrega,
} from '../types/encomendas';
import { chamarRpc, checar, ErroNegocio } from './rpc';
import { PayloadItem, sanitizarBusca } from '../lib/encomendas';

export const LIMITE_LISTA = 300;
const n = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: any) => (v === null || v === undefined ? null : Number(v));

export function normalizarResumo(r: any): EncomendaResumo {
  return {
    ...r,
    numero: n(r.numero), qtd_itens: n(r.qtd_itens),
    total: n(r.total), recebido: n(r.recebido), devolvido: n(r.devolvido), saldo: n(r.saldo),
    retido: nn(r.retido), devolucao_prevista: nn(r.devolucao_prevista),
    devolucao_pendente: nn(r.devolucao_pendente), retido_previsto: nn(r.retido_previsto),
  };
}

// ---------------- Leitura ----------------
export async function listarEncomendas(filtro: { status: FiltroStatus; busca?: string }):
  Promise<{ itens: EncomendaResumo[]; truncado: boolean }> {
  let q = supabase.from('vw_encomendas_resumo').select('*');
  if (filtro.status === 'abertas') q = q.in('status', ['aguardando_confirmacao', 'confirmada', 'em_producao', 'pronta']);
  else if (filtro.status !== 'todas') q = q.eq('status', filtro.status);

  const termo = sanitizarBusca(filtro.busca ?? '');
  if (termo) {
    const dig = termo.replace(/\D/g, '');
    const partes = [`cliente_nome_snapshot.ilike.*${termo}*`];
    if (dig) partes.push(`numero_visual.ilike.*${dig}*`);
    q = q.or(partes.join(','));
  }
  const futuras = filtro.status === 'abertas';
  q = q.order('data_entrega', { ascending: futuras }).limit(LIMITE_LISTA + 1);
  const dados = (checar(await q) as any[]).map(normalizarResumo);
  return { itens: dados.slice(0, LIMITE_LISTA), truncado: dados.length > LIMITE_LISTA };
}

export async function obterEncomenda(id: string): Promise<EncomendaDetalhe> {
  const [r, i, p, d, h] = await Promise.all([
    supabase.from('vw_encomendas_resumo').select('*').eq('id', id).maybeSingle(),
    supabase.from('encomenda_itens').select('id,receita_id,descricao,quantidade,preco_unitario,subtotal').eq('encomenda_id', id).order('created_at').order('id'),
    supabase.from('pagamentos').select('id,tipo,forma,valor,data_pagamento,observacoes,created_at,anulado_em,anulado_motivo').eq('encomenda_id', id).order('created_at'),
    supabase.from('devolucoes').select('id,forma,valor,data_devolucao,observacoes,created_at,anulado_em,anulado_motivo').eq('encomenda_id', id).order('created_at'),
    supabase.from('encomenda_historico').select('id,seq,evento,status_anterior,status_novo,valor,motivo,dados,created_at').eq('encomenda_id', id).order('seq'),
  ]);
  const resumo = checar(r as any);
  if (!resumo) throw new ErroNegocio('Encomenda não encontrada.');
  return {
    resumo: normalizarResumo(resumo),
    itens: (checar(i as any) as any[]).map((x): EncomendaItem => ({ ...x, quantidade: n(x.quantidade), preco_unitario: n(x.preco_unitario), subtotal: n(x.subtotal) })),
    pagamentos: (checar(p as any) as any[]).map(x => ({ ...x, valor: n(x.valor) })),
    devolucoes: (checar(d as any) as any[]).map(x => ({ ...x, valor: n(x.valor) })),
    historico: (checar(h as any) as any[]).map(x => ({ ...x, valor: nn(x.valor), seq: n(x.seq), dados: x.dados ?? {} })),
  };
}

export async function listarReceitas(userId: string): Promise<ReceitaOpcao[]> {
  const r = checar(await supabase.from('receitas').select('id,nome,preco_venda,preco_sugerido')
    .eq('user_id', userId).order('nome')) as any[];
  return r.map(x => ({ ...x, preco_venda: nn(x.preco_venda), preco_sugerido: nn(x.preco_sugerido) }));
}

// ---------------- Cadastro e edição ----------------
export interface DadosEncomenda {
  clienteId: string;
  dataEntrega: Date;
  tipoEntrega: TipoEntrega;
  endereco: string;
  observacoes: string;
  itens: PayloadItem[];
  chave: string;
}

export const criarEncomenda = (d: DadosEncomenda) =>
  chamarRpc<string>('criar_encomenda', {
    p_cliente_id: d.clienteId,
    p_data_entrega: d.dataEntrega.toISOString(),
    p_tipo_entrega: d.tipoEntrega,
    p_endereco: d.tipoEntrega === 'entrega' ? d.endereco.trim() : null,
    p_observacoes: d.observacoes.trim() === '' ? null : d.observacoes.trim(),
    p_itens: d.itens,
    p_chave_idempotencia: d.chave,
  });

export const atualizarDadosEncomenda = (id: string, d: { dataEntrega: Date; tipoEntrega: TipoEntrega; endereco: string; observacoes: string }) =>
  chamarRpc<void>('atualizar_dados_encomenda', {
    p_id: id,
    p_data_entrega: d.dataEntrega.toISOString(),
    p_tipo_entrega: d.tipoEntrega,
    p_endereco: d.tipoEntrega === 'entrega' ? d.endereco.trim() : null,
    p_observacoes: d.observacoes.trim() === '' ? null : d.observacoes.trim(),
  });

export const substituirItens = (id: string, itens: PayloadItem[]) =>
  chamarRpc<number>('substituir_itens_encomenda', { p_id: id, p_itens: itens });

// ---------------- Status ----------------
export const alterarStatus = (id: string, novo: StatusEncomenda, confirmarSaldoPendente = false, motivo?: string) =>
  chamarRpc<void>('alterar_status_encomenda', {
    p_id: id, p_novo_status: novo,
    p_confirmar_saldo_pendente: confirmarSaldoPendente, p_motivo: motivo?.trim() || null,
  });

export const desfazerEntrega = (id: string, motivo: string) =>
  chamarRpc<void>('desfazer_entrega', { p_id: id, p_motivo: motivo });

export const cancelarEncomenda = (id: string, motivo: string, recebidoEsperado: number, devolucaoPrevista: number | null) =>
  chamarRpc<void>('cancelar_encomenda', {
    p_id: id, p_motivo: motivo, p_recebido_esperado: recebidoEsperado, p_devolucao_prevista: devolucaoPrevista,
  });

// ---------------- Financeiro ----------------
export interface DadosLancamento {
  encomendaId: string; forma: FormaPagamento; valor: number;
  data?: Date; observacoes?: string; chave: string;
}

export const registrarPagamento = (d: DadosLancamento & { tipo?: 'sinal' | 'antecipado' | 'complementar' | 'final' }) =>
  chamarRpc<string>('registrar_pagamento', {
    p_encomenda_id: d.encomendaId, p_forma: d.forma, p_valor: d.valor,
    p_data: (d.data ?? new Date()).toISOString(), p_observacoes: d.observacoes?.trim() || null,
    p_tipo: d.tipo ?? null, p_chave_idempotencia: d.chave,
  });

export const anularPagamento = (pagamentoId: string, motivo: string) =>
  chamarRpc<void>('anular_pagamento', { p_pagamento_id: pagamentoId, p_motivo: motivo });

export const registrarDevolucao = (d: DadosLancamento) =>
  chamarRpc<string>('registrar_devolucao', {
    p_encomenda_id: d.encomendaId, p_forma: d.forma, p_valor: d.valor,
    p_data: (d.data ?? new Date()).toISOString(), p_observacoes: d.observacoes?.trim() || null,
    p_chave_idempotencia: d.chave,
  });

export const anularDevolucao = (devolucaoId: string, motivo: string) =>
  chamarRpc<void>('anular_devolucao', { p_devolucao_id: devolucaoId, p_motivo: motivo });

export const definirDevolucaoPrevista = (encomendaId: string, valorTotal: number) =>
  chamarRpc<void>('definir_devolucao_prevista', { p_encomenda_id: encomendaId, p_valor_total: valorTotal });

export const encerrarDevolucaoPrevista = (encomendaId: string, motivo?: string) =>
  chamarRpc<void>('encerrar_devolucao_prevista', { p_encomenda_id: encomendaId, p_motivo: motivo?.trim() || null });

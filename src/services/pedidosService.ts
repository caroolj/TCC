import { supabase } from '../lib/supabase';
import {
  StatusPedido, contagemVazia, normalizarStatus, validarTransicao,
} from '../lib/statusPedido';

export interface ItemPedido {
  id: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
  receitas: { nome: string } | null;
}

export interface Pedido {
  id: string;
  user_id: string;
  cliente_nome: string;
  contato: string | null;
  data_entrega: string | null;
  entrega_em: string | null;
  forma_entrega: string | null;
  status: StatusPedido;
  total_venda: number;
  created_at: string;
  pedido_itens: ItemPedido[];
}

const SELECT = '*, pedido_itens (id, quantidade, preco_unitario, subtotal, receitas (nome))';

export function traduzirErro(error: any): string {
  const msg = String(error?.message ?? error ?? '');
  if (/network request failed|failed to fetch|network error/i.test(msg)) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
  }
  if (error?.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'Você não tem permissão para alterar este pedido.';
  }
  if (error?.code === '23514' || /pedidos_status_check|check constraint/i.test(msg)) {
    return 'Status inválido para este pedido.';
  }
  return msg || 'Erro inesperado. Tente novamente.';
}

function mapear(row: any): Pedido {
  return {
    ...row,
    status: normalizarStatus(row.status),
    total_venda: Number(row.total_venda ?? 0),
    pedido_itens: (row.pedido_itens ?? []).map((i: any) => ({
      ...i,
      quantidade: Number(i.quantidade),
      preco_unitario: Number(i.preco_unitario),
      subtotal: Number(i.subtotal),
      receitas: Array.isArray(i.receitas) ? i.receitas[0] ?? null : i.receitas ?? null,
    })),
  };
}

export async function listarPedidos(userId: string, statuses: StatusPedido[] | null): Promise<Pedido[]> {
  let q = supabase.from('pedidos').select(SELECT).eq('user_id', userId);
  if (statuses) q = q.in('status', statuses);
  const { data, error } = await q.order('created_at', { ascending: false });
  if (error) throw new Error(traduzirErro(error));
  return (data ?? []).map(mapear);
}

export async function buscarPedido(id: string, userId: string): Promise<Pedido | null> {
  const { data, error } = await supabase
    .from('pedidos').select(SELECT).eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(traduzirErro(error));
  return data ? mapear(data) : null;
}

// Busca apenas a coluna status (leve) para montar os contadores dos filtros
export async function contarPedidosPorStatus(userId: string): Promise<Record<StatusPedido, number>> {
  const { data, error } = await supabase.from('pedidos').select('status').eq('user_id', userId);
  if (error) throw new Error(traduzirErro(error));
  const c = contagemVazia();
  (data ?? []).forEach((r: any) => { c[normalizarStatus(r.status)] += 1; });
  return c;
}

// A atualização só acontece se o pedido ainda estiver no status que a tela conhece,
// o que evita atualizações duplicadas ou conflitantes.
export async function atualizarStatus(
  id: string, userId: string, de: StatusPedido, para: StatusPedido
): Promise<void> {
  const motivo = validarTransicao(de, para);
  if (motivo) throw new Error(motivo);

  const { data, error } = await supabase
    .from('pedidos')
    .update({ status: para })
    .eq('id', id)
    .eq('user_id', userId)
    .eq('status', de)
    .select('id');

  if (error) throw new Error(traduzirErro(error));
  if (!data || data.length === 0) {
    throw new Error('Não foi possível atualizar: o pedido não existe mais ou o status já foi alterado. Os dados foram recarregados.');
  }
}
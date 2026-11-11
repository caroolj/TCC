import { supabase } from '../lib/supabase';

export type Agrupamento = 'day' | 'week' | 'month';

export interface PontoFaturamento {
  periodo: string; // 'YYYY-MM-DD'
  faturamento: number;
  pedidos: number;
}

export interface InsumoGiro {
  estoque_id: string;
  nome: string;
  unidade: string;
  quantidade_consumida: number;
  custo_consumido: number;
}

export async function obterFaturamentoPeriodo(
  inicio: string,
  fim: string,
  agrupamento: Agrupamento
): Promise<PontoFaturamento[]> {
  const { data, error } = await supabase.rpc('faturamento_periodo', {
    p_inicio: inicio,
    p_fim: fim,
    p_agrupamento: agrupamento,
  });
  if (error) throw error;

  return (data ?? []).map((r: any) => ({
    periodo: String(r.periodo),
    faturamento: Number(r.faturamento ?? 0),
    pedidos: Number(r.pedidos ?? 0),
  }));
}

export async function obterInsumosGiro(
  inicio: string,
  fim: string,
  limite = 8
): Promise<InsumoGiro[]> {
  const { data, error } = await supabase.rpc('insumos_giro', {
    p_inicio: inicio,
    p_fim: fim,
    p_limite: limite,
  });
  if (error) throw error;

  return (data ?? []).map((r: any) => ({
    estoque_id: String(r.estoque_id),
    nome: String(r.nome),
    unidade: String(r.unidade ?? ''),
    quantidade_consumida: Number(r.quantidade_consumida ?? 0),
    custo_consumido: Number(r.custo_consumido ?? 0),
  }));
}
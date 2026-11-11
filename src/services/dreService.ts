import { supabase } from '../lib/supabase';
import type { DRE } from '../types/financeiro';

export async function obterDRE(inicio: string, fim: string): Promise<DRE> {
  const { data, error } = await supabase.rpc('dre_periodo', {
    p_inicio: inicio,
    p_fim: fim,
  });
  if (error) throw error;

  const r = Array.isArray(data) ? data[0] : data;
  return {
    faturamento: Number(r?.faturamento ?? 0),
    custos_variaveis: Number(r?.custos_variaveis ?? 0),
    custos_fixos: Number(r?.custos_fixos ?? 0),
    lucro_liquido: Number(r?.lucro_liquido ?? 0),
    margem_liquida: r?.margem_liquida == null ? null : Number(r.margem_liquida),
    pedidos_pagos: Number(r?.pedidos_pagos ?? 0),
    meses_equivalentes: Number(r?.meses_equivalentes ?? 0),
  };
}
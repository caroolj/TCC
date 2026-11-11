import { supabase } from '../lib/supabase';
import type { CustoFixo, NovoCustoFixo } from '../types/financeiro';

export async function listarCustosFixos(): Promise<CustoFixo[]> {
  const { data, error } = await supabase
    .from('custos_fixos')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((c) => ({ ...c, valor: Number(c.valor) })) as CustoFixo[];
}

export async function criarCustoFixo(novo: NovoCustoFixo): Promise<void> {
  const { error } = await supabase.from('custos_fixos').insert(novo);
  if (error) throw error;
}

export async function excluirCustoFixo(id: string): Promise<void> {
  const { error } = await supabase.from('custos_fixos').delete().eq('id', id);
  if (error) throw error;
}
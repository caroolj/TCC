export type CategoriaCusto =
  | 'agua' | 'luz' | 'gas' | 'aluguel' | 'pro_labore' | 'outros';

export interface CustoFixo {
  id: string;
  user_id: string;
  nome: string;
  categoria: CategoriaCusto;
  valor: number;
  frequencia: 'mensal';
  created_at: string;
}

export type NovoCustoFixo = Pick<CustoFixo, 'nome' | 'categoria' | 'valor'>;

export const CATEGORIAS: { value: CategoriaCusto; label: string }[] = [
  { value: 'agua', label: 'Água' },
  { value: 'luz', label: 'Luz' },
  { value: 'gas', label: 'Gás' },
  { value: 'aluguel', label: 'Aluguel' },
  { value: 'pro_labore', label: 'Pró-labore' },
  { value: 'outros', label: 'Outros' },
];

export interface DRE {
  faturamento: number;
  custos_variaveis: number;
  custos_fixos: number;
  lucro_liquido: number;
  margem_liquida: number | null;
  pedidos_pagos: number;
  meses_equivalentes: number;
}
// Conversão de unidades e cálculo de custo das receitas (DoceGestão)
// Salvar em: src/lib/custo.ts

export type Unidade = 'g' | 'kg' | 'ml' | 'L' | 'un';

type Familia = 'massa' | 'volume' | 'unidade';

const FAMILIA: Record<Unidade, Familia> = {
  g: 'massa',
  kg: 'massa',
  ml: 'volume',
  L: 'volume',
  un: 'unidade',
};

// Fator para a unidade base da família (g, ml, un)
const FATOR_BASE: Record<Unidade, number> = {
  g: 1,
  kg: 1000,
  ml: 1,
  L: 1000,
  un: 1,
};

export function unidadesCompativeis(unidade: string): Unidade[] {
  const familia = FAMILIA[unidade as Unidade];
  if (!familia) return [];
  return (Object.keys(FAMILIA) as Unidade[]).filter((u) => FAMILIA[u] === familia);
}

// Converte quantidade entre unidades; retorna null se forem incompatíveis (ex.: g -> ml)
export function converter(qtd: number, de: string, para: string): number | null {
  const a = de as Unidade;
  const b = para as Unidade;
  if (!FAMILIA[a] || !FAMILIA[b] || FAMILIA[a] !== FAMILIA[b]) return null;
  return (qtd * FATOR_BASE[a]) / FATOR_BASE[b];
}

export interface ItemEstoque {
  preco_total: number;
  quantidade: number;
  unidade_medida: string;
}

// Custo de usar `qtd` `unidade` de um item do estoque. Retorna null se não for possível calcular.
export function custoIngrediente(item: ItemEstoque, qtd: number, unidade: string): number | null {
  const comprada = Number(item.quantidade);
  if (!(comprada > 0)) return null;
  const emUnidadeDoEstoque = converter(qtd, unidade, item.unidade_medida);
  if (emUnidadeDoEstoque === null) return null;
  return (Number(item.preco_total) / comprada) * emUnidadeDoEstoque;
}

export function formatarReais(valor: number): string {
  return 'R$ ' + valor.toFixed(2).replace('.', ',');
}
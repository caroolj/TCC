export type UnidadeMedida = 'g' | 'kg' | 'ml' | 'L' | 'un';

// Formata valores em Reais (R$)
export const formatarMoeda = (valor: number): string => {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

// Converte a quantidade do uso para a mesma unidade cadastrada no estoque
export const converterUnidade = (
  quantidade: number,
  deUnidade: string,
  paraUnidade: string
): number | null => {
  if (deUnidade === paraUnidade) return quantidade;

  // Família de Peso
  if (deUnidade === 'g' && paraUnidade === 'kg') return quantidade / 1000;
  if (deUnidade === 'kg' && paraUnidade === 'g') return quantidade * 1000;

  // Família de Volume
  if (deUnidade === 'ml' && paraUnidade === 'L') return quantidade / 1000;
  if (deUnidade === 'L' && paraUnidade === 'ml') return quantidade * 1000;

  // Unidades incompatíveis (ex: 'g' para 'ml' ou 'un' para 'kg')
  return null;
};

// Calcula o custo proporcional de um ingrediente usado na receita
export const calcularCustoIngrediente = (
  precoEstoque: number,
  qtdEstoque: number,
  unidadeEstoque: string,
  qtdUso: number,
  unidadeUso: string
): number | null => {
  if (!qtdEstoque || qtdEstoque <= 0) return 0;

  const qtdConvertida = converterUnidade(qtdUso, unidadeUso, unidadeEstoque);
  if (qtdConvertida === null) return null; // Unidades incompatíveis

  const precoPorUnidade = precoEstoque / qtdEstoque;
  return precoPorUnidade * qtdConvertida;
};
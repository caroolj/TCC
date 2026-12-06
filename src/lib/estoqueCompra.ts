import type { SugestaoCompra } from '../components/caixa/CompraInsumoModal';

/** Regras da pergunta "Isso foi uma compra?" da tela de Estoque (puras, para serem testadas sem a tela). */

export const arred = (n: number, casas: number) => Math.round(n * 10 ** casas) / 10 ** casas;

/** Número no formato do campo de texto brasileiro (vírgula decimal). */
export const formatarParaCampo = (valor: number | string) => String(Number(valor)).replace('.', ',');

export interface ItemEstoqueLido {
  id: string; nome: string; quantidade: number | string; unidade_medida: string;
  preco_total: number | string; estoque_minimo?: number | string | null;
}

export type PerguntaCompra =
  | { tipo: 'nenhuma' }              // salva direto (correção, redução, ajuste de preço, troca de unidade)
  | { tipo: 'novo' }                 // insumo novo → pergunta
  | { tipo: 'aumento'; delta: number };  // quantidade aumentou → pergunta

/**
 * Quando perguntar:
 *  - insumo novo: sempre;
 *  - edição: só se a quantidade AUMENTOU e a unidade é a mesma (mudar de unidade com estoque é correção, não compra).
 */
export function perguntaDeCompra(p: {
  editando: boolean; original: ItemEstoqueLido | null; quantidadeNova: number; unidadeNova: string;
}): PerguntaCompra {
  if (!p.editando) return { tipo: 'novo' };
  const o = p.original;
  if (!o || o.unidade_medida !== p.unidadeNova) return { tipo: 'nenhuma' };
  const delta = arred(p.quantidadeNova - Number(o.quantidade), 3);
  return delta > 0 ? { tipo: 'aumento', delta } : { tipo: 'nenhuma' };
}

/** Compra de insumo NOVO: nada é gravado até o usuário confirmar o pagamento. */
export function sugestaoNovo(p: { nome: string; unidade: string; quantidade: number; precoTotal: number; estoqueMinimo: number }): SugestaoCompra {
  return {
    novo: { nome: p.nome.trim(), unidade: p.unidade, estoqueMinimo: p.estoqueMinimo > 0 ? p.estoqueMinimo : null },
    quantidade: formatarParaCampo(p.quantidade),
    valor: formatarParaCampo(p.precoTotal),
  };
}

/**
 * Aumento de quantidade: a compra é só a DIFERENÇA. O valor sugerido é a diferença do preço total digitado;
 * se o preço não subiu, fica em branco para o usuário informar o que pagou.
 */
export function sugestaoAumento(o: ItemEstoqueLido, quantidadeNova: number, precoTotalNovo: number): SugestaoCompra {
  const delta = arred(quantidadeNova - Number(o.quantidade), 3);
  const deltaPreco = arred(precoTotalNovo - Number(o.preco_total), 2);
  return {
    existente: { id: o.id, nome: o.nome, unidade_medida: o.unidade_medida, quantidade: Number(o.quantidade) },
    quantidade: formatarParaCampo(delta),
    valor: deltaPreco > 0 ? formatarParaCampo(deltaPreco) : '',
  };
}

/** Depois da compra confirmada, só nome e mínimo ainda precisam ser gravados (quantidade e valor já vieram da compra). */
export function precisaAtualizarNomeMinimo(o: ItemEstoqueLido, nome: string, minimo: number): boolean {
  return nome.trim() !== o.nome || minimo !== Number(o.estoque_minimo ?? 0);
}

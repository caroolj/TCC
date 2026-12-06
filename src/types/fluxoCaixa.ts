import { FormaPagamento } from './encomendas';

/** manual; pedido = entrada AUTOMÁTICA da entrega (100% do total_venda); encomenda = recebimentos/devoluções efetivos;
 *  compra = compra de insumo paga; custo_fixo = custo fixo pago. */
export type OrigemCaixa = 'manual' | 'pedido' | 'encomenda' | 'compra' | 'custo_fixo';
export type NaturezaCaixa = 'entrada' | 'saida';
/** entrada/saida = lançamento original; estorno_* = anulação (datada no momento da anulação). */
export type MovimentoCaixa = 'entrada' | 'saida' | 'estorno_entrada' | 'estorno_saida';

export interface FluxoItem {
  user_id: string;
  origem: OrigemCaixa;
  natureza: NaturezaCaixa;
  movimento: MovimentoCaixa;
  data_movimento: string;
  /** Efeito no caixa: entrada (+), saída (−); estornos invertem o sinal. */
  valor_assinado: number;
  valor: number;
  categoria: string;
  descricao: string;
  forma: FormaPagamento | null;
  observacao: string | null;
  registro_id: string;
  pedido_id: string | null;
  encomenda_id: string | null;
  referencia: string | null;
}

export interface ResumoCaixa {
  entradas: number; saidas: number; saldo: number;
  entradas_manuais: number; entradas_pedidos: number; entradas_encomendas: number;
  saidas_manuais: number; saidas_compras: number; saidas_custos_fixos: number;
  saidas_encomendas: number; qtd_movimentos: number;
}

export interface TotaisCaixa { entradas: number; saidas: number; saldo: number; qtd_movimentos: number }

/** Insumo do Estoque (só leitura) para escolher na compra. */
export interface InsumoEstoque { id: string; nome: string; unidade_medida: string; quantidade: number }

/** Linha de despesas_fixas_mes(): custo cadastrado e se já foi pago na competência. */
export interface DespesaFixaMes {
  custo_fixo_id: string; nome: string; categoria: string; valor_previsto: number;
  situacao: 'pago' | 'pendente'; valor_pago: number | null; data_pagamento: string | null; movimentacao_id: string | null;
}

/** Pedido ENTREGUE antes da migration 09 que ainda não tem entrada no caixa. */
export interface PedidoEntregueSemEntrada {
  pedido_id: string; cliente: string; total_venda: number | null; entregue_em: string | null;
  entradas_manuais_ativas: number; situacao: 'pronto' | 'sem_total_venda' | 'sem_data_entrega';
}

export type FiltroNatureza = 'todas' | NaturezaCaixa;

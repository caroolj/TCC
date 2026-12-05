import { FormaPagamento } from './encomendas';

export type OrigemCaixa = 'manual' | 'pedido' | 'encomenda';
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
  saidas_manuais: number; saidas_encomendas: number; qtd_movimentos: number;
}

export interface TotaisCaixa { entradas: number; saidas: number; saldo: number; qtd_movimentos: number }

export interface PedidoParaCaixa {
  id: string; cliente_nome: string; total_venda: number | null; status: string | null;
  /** Soma das entradas ATIVAS já registradas no caixa para este pedido. */
  recebido_no_caixa: number;
}

export type FiltroNatureza = 'todas' | NaturezaCaixa;

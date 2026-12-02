export type StatusEncomenda =
  | 'aguardando_confirmacao' | 'confirmada' | 'em_producao' | 'pronta' | 'entregue' | 'cancelada';

export type TipoEntrega = 'entrega' | 'retirada';

export type FormaPagamento =
  | 'dinheiro' | 'pix' | 'cartao_debito' | 'cartao_credito' | 'transferencia' | 'outro';

export type SituacaoFinanceira =
  | 'sem_pagamento' | 'parcial' | 'quitada'
  | 'sem_recebimento' | 'valor_retido' | 'devolvido_parcial' | 'devolvido_integral';

export interface Cliente {
  id: string;
  user_id: string;
  nome: string;
  telefone: string | null;
  observacoes: string | null;
  ativo: boolean;
  arquivado_em: string | null;
  created_at: string;
}

export interface ClienteResumo extends Cliente {
  qtd_encomendas: number;
  qtd_abertas: number;
  total_encomendado: number;
  total_recebido_liquido: number;
  ultima_encomenda_em: string | null;
  proxima_entrega: string | null;
}

export interface DadosCliente {
  nome: string;
  telefone: string;
  observacoes: string;
}

export interface EncomendaResumo {
  id: string;
  user_id: string;
  numero: number;
  numero_visual: string;
  cliente_id: string;
  cliente_nome_snapshot: string;
  cliente_telefone_snapshot: string | null;
  data_entrega: string;
  tipo_entrega: TipoEntrega;
  endereco_entrega: string | null;
  status: StatusEncomenda;
  observacoes: string | null;
  entregue_em: string | null;
  cancelada_em: string | null;
  cancelamento_motivo: string | null;
  created_at: string;
  qtd_itens: number;
  total: number;
  recebido: number;
  devolvido: number;
  saldo: number;
  situacao_financeira: SituacaoFinanceira;
  retido: number | null;
  devolucao_prevista: number | null;
  devolucao_pendente: number | null;
  retido_previsto: number | null;
}

export interface EncomendaItem {
  id: string;
  receita_id: string | null;
  descricao: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

export interface Pagamento {
  id: string;
  tipo: 'sinal' | 'antecipado' | 'complementar' | 'final';
  forma: FormaPagamento;
  valor: number;
  data_pagamento: string;
  observacoes: string | null;
  created_at: string;
  anulado_em: string | null;
  anulado_motivo: string | null;
}

export interface Devolucao {
  id: string;
  forma: FormaPagamento;
  valor: number;
  data_devolucao: string;
  observacoes: string | null;
  created_at: string;
  anulado_em: string | null;
  anulado_motivo: string | null;
}

export interface EventoHistorico {
  id: string;
  seq: number;
  evento: string;
  status_anterior: string | null;
  status_novo: string | null;
  valor: number | null;
  motivo: string | null;
  dados: Record<string, any>;
  created_at: string;
}

export interface EncomendaDetalhe {
  resumo: EncomendaResumo;
  itens: EncomendaItem[];
  pagamentos: Pagamento[];
  devolucoes: Devolucao[];
  historico: EventoHistorico[];
}

export interface ReceitaOpcao {
  id: string;
  nome: string;
  preco_venda: number | null;
  preco_sugerido: number | null;
}

/** Item como digitado no formulário (textos, para aceitar vírgula). */
export interface ItemForm {
  chave: string;
  receita_id: string | null;
  descricao: string;
  quantidade: string;
  preco: string;
}

export type FiltroStatus = 'abertas' | 'todas' | StatusEncomenda;

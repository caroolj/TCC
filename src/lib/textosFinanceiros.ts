/**
 * Textos oficiais do Financeiro do DoceGestão (fonte única para telas, relatórios e avisos).
 * Se alguma tela precisar citar o resultado do DRE, importe daqui em vez de escrever o texto à mão.
 */

/** Nome oficial do indicador. O app calcula uma estimativa, por isso o termo "real" não deve ser usado. */
export const ROTULO_LUCRO_ESTIMADO = 'Lucro Estimado';

export const LUCRO_ESTIMADO = {
  rotulo: ROTULO_LUCRO_ESTIMADO,
  resumo:
    'Estimativa do resultado do período. Não é o lucro líquido efetivo do negócio e não é o saldo disponível em caixa.',
  criterios: [
    'Faturamento: segue os critérios atuais do módulo Financeiro (pedidos e encomendas entregues, pela data de entrega).',
    'Custos de insumos: estimados conforme as fichas técnicas (receitas) e os dados de estoque.',
    'Custos fixos: soma dos custos fixos mensais cadastrados, rateada proporcionalmente aos dias do período (lógica atual de apuração).',
    'Resultado: uma estimativa, não uma comprovação do lucro líquido efetivo.',
  ],
  naoECaixa: 'Para saber quanto dinheiro realmente entrou e saiu, consulte o Fluxo de Caixa.',
} as const;

export const TEXTO_FLUXO = {
  subtitulo: 'Dinheiro recebido ou pago. A entrada de um pedido entregue é presumida: o app lança o valor total na entrega.',
  entradas: 'Entradas',
  saidas: 'Saídas',
  saldo: 'Saldo do período',
  formulaSaldo: 'Saldo do período = entradas − saídas.',
  avisoPresumida:
    'Atenção: ao marcar um pedido como entregue, o app lança a entrada de 100% do total_venda, sem confirmar o recebimento (entrada presumida). Nas encomendas, só entram os recebimentos registrados.',
  rotuloPedidosPresumidos: 'pedidos entregues (presumidas)',
  rotuloEncomendasRecebidas: 'encomendas (recebidas)',
  naoELucro:
    'O saldo do período soma as entradas lançadas (parte delas presumida) e as saídas pagas. Ele não é o Lucro Estimado, que é calculado à parte no Financeiro, com base em pedidos e encomendas entregues e custos estimados.',
} as const;

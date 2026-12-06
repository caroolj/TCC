# Fluxo de Caixa × Lucro Estimado — o que cada número representa

## 1. Resumo em uma frase
- **Fluxo de Caixa** responde: *quanto dinheiro efetivamente entrou e saiu, e em que data.*
- **Lucro Estimado** (Análises/DRE) responde: *quanto o negócio provavelmente ganhou com o que foi entregue no período, descontados os custos estimados.* É uma **estimativa**, não saldo disponível.

Os dois números **podem e vão divergir**. Isso é esperado, não é erro.

## 2. Fluxo de Caixa (tela independente)
| Item | Critério |
|---|---|
| Entradas | Somente dinheiro **efetivamente recebido**, pela data efetiva do lançamento. |
| Saídas | Somente dinheiro **efetivamente pago**, pela data efetiva. |
| Saldo | `entradas efetivas − saídas efetivas`. Nenhum valor previsto entra. |

### 2.1 Pedidos
- Pedido **entregue = 100% pago**. Ao entregar, o sistema cria **uma única** entrada automática, na data da entrega, usando **exclusivamente `total_venda`** (nunca `valor_total`).
- Não há duplicidade (índice único por evento de entrega).
- Desfazer a entrega estorna a entrada de forma auditável (o lançamento original é anulado com motivo, autor e data; nada é apagado). Entregar de novo cria uma entrada nova.
- O recebimento manual de Pedido foi desativado; o lançamento manual de entrada/saída genérica continua existindo.

### 2.2 Encomendas (modelo financeiro **não alterado**)
- Sinal (50%), pagamentos antecipados, pagamentos parciais e devoluções **efetivas** continuam como antes.
- Valores previstos não contam. Cancelar não apaga pagamentos. Entregue **não** significa totalmente pago.
- Na entrega, a Encomenda só gera **baixa de estoque**; não gera entrada de caixa (o dinheiro já entrou pelos pagamentos registrados).

### 2.3 Saídas
- **Compra de insumos** (paga): sai do caixa na data da compra; pode atualizar o estoque (custo médio ponderado) sem lançar duas vezes. Na tela de Estoque, ao cadastrar um insumo novo ou aumentar a quantidade, o app pergunta **"Isso foi uma compra?"**: *Sim* abre a compra paga (saída no caixa); *Não* salva só no estoque, sem mexer no caixa (ex.: estoque que já existia).
- **Custos fixos pagos**: o cadastro de custos fixos é mantido; cada competência fica *paga* ou *pendente*; sem conversão automática e sem duplicidade (um pagamento por custo e competência).
- **Devoluções**: mantêm a integração com Encomendas.
- **Consumo de insumo nunca é saída de caixa.** Comprar é saída; usar na produção/entrega é baixa de estoque.

## 3. Lucro Estimado (Análises / DRE)
A fórmula (faturamento − custos de insumos − custos fixos) é a mesma; desde a migration 10, Pedidos **e** Encomendas entregues compõem o faturamento e o custo (funções `dre_periodo`, `faturamento_periodo` e `insumos_giro`).
- **Faturamento**: Pedidos com status **entregue**, pela data de entrega (`entregue_em`), somando `total_venda` (ou `valor_total` quando `total_venda` não existe — esse fallback é do DRE e permanece), **mais** as Encomendas com status entregue, pelo valor vendido (soma dos itens) na data de entrega (migration 10).
- **Custos de insumos**: calculados pela **ficha técnica** (receita) e pelos preços do estoque (`vw_custo_receita`), para os Pedidos e Encomendas entregues.
- **Custos fixos**: custos fixos mensais cadastrados, rateados de forma **proporcional** aos dias do período em cada mês (`meses_equivalentes`).
- **Lucro Estimado** = faturamento − custos de insumos − custos fixos. É uma **estimativa**.
- O nome "Lucro Líquido Real" não é mais usado nas telas e no código ativos; o termo correto é **Lucro Estimado**.

## 4. Por que os números divergem
| Causa | Efeito |
|---|---|
| O Lucro Estimado usa **custo estimado** pela ficha técnica; o caixa usa o que foi **pago** (compras reais). | Compras grandes de estoque reduzem o caixa, mas só entram no lucro conforme o consumo estimado. |
| Custos fixos no DRE são **rateio** do período; no caixa são **pagamentos** em suas datas. | Mês com custo fixo pago adiantado ou atrasado diverge. |
| O DRE usa `coalesce(total_venda, valor_total)`; o caixa usa só `total_venda`. | Pedido entregue sem `total_venda` aparece no DRE e **não** no caixa. |
| Encomenda entra no DRE pelo **valor vendido na entrega**; no caixa entra pelos **pagamentos efetivamente recebidos**, nas datas deles (sinal, parciais). | Encomenda entregue com saldo a receber aparece inteira no Lucro Estimado, mas só parcialmente no caixa. Sinal retido de encomenda cancelada está no caixa e **não** está no DRE. |
| Itens sem ficha técnica contam no faturamento, mas não no custo estimado nem na baixa de estoque. | O Lucro Estimado tende a ficar otimista nesses casos. |
| Entradas e saídas manuais (ex.: aporte, retirada) só existem no caixa. | O saldo muda sem alterar o DRE. |

## 5. Baixa automática de estoque na entrega
- Vale para Pedido e Encomenda entregues, **apenas para itens com ficha técnica**, com conversão de unidades.
- É atômica: se faltar qualquer ingrediente, a entrega é **bloqueada** com mensagem informando ingrediente, quantidade necessária, disponível e faltante. Não há baixa parcial.
- Cada entrega gera um evento próprio; não há baixa repetida. Desfazer a entrega devolve o estoque com histórico; nova entrega gera nova baixa.
- Unidade incompatível entre receita e estoque: aquele ingrediente é pulado com aviso registrado (o sistema não inventa conversão).

## 6. Regras de uso
- Não mostrar Lucro Estimado como dinheiro disponível; para isso, use o saldo do Fluxo de Caixa.
- Não somar saldo de caixa com lucro, nem usar um no lugar do outro.
- Não contar custos duas vezes (compra no caixa e consumo na ficha técnica são visões diferentes do mesmo gasto, jamais somadas no mesmo indicador).

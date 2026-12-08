# Roteiro manual de nove passos: resultado (08/12/2026)

Executado pelos autores no aplicativo (Android), com uma conta de teste, em 08/12/2026, entre 02h58 e 03h16.
As capturas de tela ficam guardadas pelos autores (contêm nomes e telefones de contas de teste; não incorporadas ao repositório).
Versão do aplicativo: commit avaliado, ver `docs` e o Quadro 50 da monografia.

| Nº | Procedimento | Resultado observado | Evidência |
|---|---|---|---|
| 1 | Tentar cadastrar cliente sem nome | O cadastro não é concluído; o aplicativo exibe "Informe o nome do cliente." | Captura (02h58) |
| 2 | Criar encomenda com itens | A encomenda recebe número sequencial (#000006), entra como "aguardando confirmação", total R$ 4,00 (2 × Maria mole), saldo pendente R$ 4,00 | Captura (02h59) |
| 3 | Registrar recebimento parcial e final | Dois recebimentos de R$ 2,00 (Pix, "sinal" e "final") aparecem em Recebimentos e no Histórico com data e hora; após o segundo, "quitada" e saldo R$ 0,00 | Capturas (02h59 e 03h00) |
| 4 | Avançar o status até "entregue" | A encomenda #000006 aparece como "entregue", com "Entregue em 08/12/2026 03:02", quitada | Captura (03h16) |
| 5 | Anular um recebimento | O recebimento anulado é mantido e marcado "Anulado — veja o estorno na lista"; o Fluxo de Caixa registra "Estorno de entrada" de R$ 2,00 (encomenda #000006) | Captura (03h03) |
| 6 | Cancelar uma encomenda | Na encomenda cancelada (1 × Torta de morango, R$ 100,00), o recebimento antecipado de R$ 100,00 (06/12/2026) consta como anulado em 08/12/2026 03:15, motivo "Cancelou", e o total recebido é R$ 0,00. Observação dos autores: a encomenda cancelada não entra nos totais (sem captura dos totais) | Captura (03h16) e observação |
| 7 | Registrar e anular compra de insumo | A compra de insumo gera saída no Fluxo de Caixa (Compra de Leite, R$ 2,00, Insumos, Pix); a anulação de uma compra (Compra de Farinha) aparece como "Estorno" de saída. Observação dos autores: a compra aumenta a quantidade em estoque (sem captura do estoque) | Captura (03h07) e observação |
| 8 | Pagar custo fixo do mês | Luz, R$ 100,00, "pago" em 08/12/2026 03:07 no card de despesas fixas e como saída de custo fixo (R$ 100,00) no resumo | Captura (03h08) |
| 9 | Comparar Fluxo de Caixa, Financeiro e Análises | Observação dos autores: os valores correspondem às operações dos passos anteriores. O resumo do Fluxo de Caixa da captura das 03h08 mostra entradas de encomendas R$ 2,00, compras de insumos R$ 2,00 e custos fixos R$ 100,00 | Capturas (03h02, 03h07, 03h08) e observação |

Limite: verificação funcional manual feita pelos próprios autores; não substitui a validação por usuários externos.

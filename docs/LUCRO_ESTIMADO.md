# Lucro Estimado — nomenclatura, fórmula atual e situação da troca

## 1. Decisão de nomenclatura
O indicador do DRE passa a se chamar **Lucro Estimado**. O DoceGestão calcula uma estimativa; não comprova o lucro líquido efetivo do negócio e não informa saldo disponível em caixa.

Textos oficiais (fonte única): `src/lib/textosFinanceiros.ts`. Aviso pronto: `src/components/financeiro/AvisoLucroEstimado.tsx`.

## 2. Fórmula atual (definição real de `dre_periodo`; Encomendas incluídas pela migration 10)
Fonte: `supabase/buscar_lucro_no_banco.sql`, bloco 2, executado por você no Supabase.

`dre_periodo(p_inicio, p_fim)` calcula, apenas para o usuário autenticado:

| Item | Como é calculado hoje |
|---|---|
| **Faturamento** | Soma de `total_venda` (ou `valor_total`, se não houver) dos Pedidos com status `entregue`, **mais** a soma dos itens (`encomenda_itens.subtotal`) das Encomendas com status `entregue` (migration 10), pela data `entregue_em` no fuso de São Paulo, dentro do período. |
| **Custos variáveis (insumos)** | Para os mesmos Pedidos e Encomendas entregues: soma de `quantidade do item × custo_total` da receita, lido de `vw_custo_receita` (custo estimado pela ficha técnica e preços do estoque). Itens de Encomenda sem receita (descrição livre) não têm custo. |
| **Custos fixos** | Soma de **todos** os custos fixos mensais cadastrados × `meses_equivalentes`. |
| **meses_equivalentes** | Para cada mês do calendário que o período toca: dias do período naquele mês ÷ dias do mês; somados. (Ex.: um mês inteiro = 1; metade de um mês de 30 dias = 0,5.) |
| **Lucro** (`lucro_liquido`) | `faturamento − custos variáveis − custos fixos` (valores arredondados a 2 casas). |
| **Margem** (`margem_liquida`) | `lucro ÷ faturamento × 100`; vazia se o faturamento for zero. |
| **pedidos_pagos** | Quantidade de Pedidos **e Encomendas** entregues do período (apesar do nome). |

## 3. Pontos de atenção (limitações; nenhum foi alterado)
1. **"Pago" é, na verdade, "entregue".** A coluna `pedidos_pagos` e o texto antigo da tela ("pedido(s) pago(s)") sugeriam pagamento, mas a função conta Pedidos entregues. O texto da tela foi corrigido para "entregue(s)"; a coluna do banco não foi renomeada.
2. **Itens sem receita não entram nos custos.** A ligação com `vw_custo_receita` é obrigatória (inner join): item de pedido sem receita correspondente conta no faturamento, mas não no custo de insumos, o que tende a superestimar o lucro.
3. **Custos fixos não têm data.** Todos os custos fixos cadastrados hoje são aplicados a qualquer período, inclusive passados. Um custo cadastrado agora altera o resultado de meses antigos.
4. **Faturamento ≠ dinheiro recebido.** Pedido entregue conta como faturamento mesmo que o pagamento não tenha sido registrado. Por isso o resultado é uma estimativa e não deve ser lido como caixa (para isso existe o Fluxo de Caixa).
5. **Encomendas entram no DRE desde a migration 10** (decisão do usuário; antes ficavam de fora). Cancelada, em andamento ou com entrega desfeita não entra, e o sinal retido de uma Encomenda cancelada **não** é contado como receita (decisão de negócio em aberto). A mudança é retroativa: Encomendas já entregues passam a compor o Lucro Estimado dos períodos em que foram entregues.

Se algum desses pontos precisar de correção, será uma decisão de vocês, com migration própria e testes; não foi mexido aqui.

## 4. Mapa da busca "lucro / líquido" no banco (resultado enviado)
| Objeto | O que é | Ação |
|---|---|---|
| `dre_periodo` (função) | O DRE; devolve `lucro_liquido` e `margem_liquida` | Mantida (renomear quebraria a tela). |
| `produtos.percentual_lucro`, `receitas.margem_lucro` | Margem de preço de venda; outro conceito | Fora do escopo. |
| `vw_clientes_resumo.total_recebido_liquido` | Recebido líquido (recebido − devolvido) por cliente | Fora do escopo. |

Nenhuma função ou view do banco usa `dre_periodo`, `faturamento_periodo` ou `insumos_giro` (bloco 3 sem linhas). Só o app as consome. Não existe objeto de banco chamado "lucro líquido real", então **nenhuma migration é necessária** para a troca de nome.

## 5. Mapa da busca no código (resultado enviado)
- `screens/FinanceiroScreen.tsx`: 1 ocorrência de "Lucro líquido real" → **trocada** por "Lucro Estimado". Também ajustados: título do card ("Resultado do período (estimativa)"), rótulos ("Custos de insumos (estimados)", "Custos fixos (rateio do período)"), "pedido(s) entregue(s)", "margem estimada", mensagem de período vazio, e inclusão do `AvisoLucroEstimado`. Identificadores (`dre.lucro_liquido`, `lucroPositivo`, `styles.lucro`) foram mantidos.
- `lib/textosFinanceiros.ts`: ocorrências de "lucro" e "lucro líquido" são os textos oficiais, que negam que o valor seja o lucro líquido efetivo.

## 6. Regras de uso
- Não chamar o resultado de "Lucro Líquido Real", "lucro real" ou equivalentes.
- Não exibir o Lucro Estimado como saldo em caixa; o saldo do período está no Fluxo de Caixa.
- O Fluxo de Caixa não recalcula nem alimenta o DRE (testes confirmam que `dre_periodo` não muda ao registrar movimentações).
- Nomes de colunas/funções do banco (`lucro_liquido`, `margem_liquida`, `pedidos_pagos`) não foram renomeados. Se quiserem, é possível criar depois um alias aditivo em nova migration, após listar os consumidores.

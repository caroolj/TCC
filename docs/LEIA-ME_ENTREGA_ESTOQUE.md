# Financeiro definitivo (entrega, baixa de estoque, compras, custos fixos) — passo a passo

> **Situação real:** as migrations `08` e `09` foram criadas e testadas em um PostgreSQL LOCAL. **Elas NÃO foram executadas no seu Supabase.** No seu banco real, só as migrations `06` e `07` foram aplicadas (por você). As telas novas **nunca foram abertas num celular/emulador** (só checadas por tipos e testes de serviço). Não considere nada aplicado antes de rodar os passos abaixo e conferir os resultados.

## 1. Antes de começar
- Faça backup/snapshot do projeto no Supabase.
- Pré-requisito: migrations `01` a `07` já aplicadas (você já fez 06 e 07).
- **Não edite** migrations antigas. A `08` e a `09` só criam/substituem objetos novos do Financeiro; nada é apagado.

## 2. Verificação ANTES (Supabase → SQL Editor)
Cole e rode cada consulta e guarde os números:

```sql
-- Entradas manuais de Pedido já existentes (serão anuladas/substituídas pela entrada automática na entrega)
select count(*) as entradas_manuais_pedido
from movimentacoes_caixa
where origem = 'pedido' and anulado_em is null;

-- Pedidos entregues (referência para o passo opcional de preenchimento)
select count(*) as pedidos_entregues from pedidos where status = 'entregue';

-- Pedidos entregues sem total_venda (não geram entrada; aparecem só no DRE via valor_total)
select count(*) as entregues_sem_total_venda
from pedidos where status = 'entregue' and total_venda is null;
```

Se der erro de coluna inexistente, me envie a mensagem antes de continuar.

## 3. Banco de dados — manual, nesta ordem
1. Abra `supabase/migrations/08_despesas_estoque_estrutura.sql`, copie tudo, cole no SQL Editor e execute. Aguarde "Success".
2. Só depois, abra `supabase/migrations/09_entrega_baixa_estoque.sql`, copie tudo e execute.
3. Se qualquer uma der erro, **pare** e me envie a mensagem completa. Não rode a seguinte.

O que elas fazem (resumo): criam `eventos_entrega` e `estoque_movimentacoes`; ampliam `movimentacoes_caixa` (origens compra e custo_fixo); criam as funções de compra de insumo, pagamento de custo fixo, baixa/estorno de estoque e o preenchimento de Pedidos já entregues; e criam os gatilhos que, ao marcar **Entregue**, geram a entrada de caixa (Pedidos) e a baixa de estoque (Pedidos e Encomendas).

## 4. Verificação DEPOIS
```sql
select to_regclass('public.eventos_entrega')        as eventos,
       to_regclass('public.estoque_movimentacoes')  as mov_estoque;

select tgname from pg_trigger
where tgname in ('trg_pedidos_apos_status','trg_encomendas_apos_status') and not tgisinternal;
```
Esperado: duas tabelas encontradas e dois gatilhos listados. Os dados de Pedidos, Estoque, Receitas, Custos Fixos e o DRE (`dre_periodo`) não foram alterados.

## 5. App — copiar/substituir arquivos (dentro de `src/`)
| Pasta | Arquivos |
|---|---|
| `src/types` | `fluxoCaixa.ts` |
| `src/lib` | `fluxoCaixa.ts` |
| `src/services` | `rpc.ts`, `fluxoCaixaService.ts` |
| `src/screens` | `FluxoCaixaScreen.tsx` |
| `src/components/caixa` | `MovimentacaoModal.tsx`, `DetalheMovimentacaoModal.tsx` (substituir) e **novos:** `CompraInsumoModal.tsx`, `PagarCustoFixoModal.tsx`, `DespesasFixasCard.tsx`, `PedidosSemEntradaCard.tsx` |

- Windows: ao colar, escolha **Substituir** nos arquivos que já existem.
- `FinanceiroScreen` (Análises) e `AppNavigator` **não mudam** nesta etapa.
- Reinicie o Metro: `npx expo start -c`.
- Se você aplicar os arquivos do app **antes** de rodar 08/09, a tela de Fluxo continua abrindo (os cartões novos ficam vazios), mas as ações novas darão erro até o banco ser atualizado.

## 6. O que conferir no app
1. **Fluxo de Caixa** abre com Entradas, Saídas e Saldo (efetivos).
2. Botão **+**: *Compra de insumos*, *Pagar custo fixo*, *Entrada manual*, *Saída manual*. (Recebimento manual de Pedido foi desativado: agora é automático.)
3. Marque um Pedido de teste como **Entregue** → surge **uma** entrada "Pedido entregue" com o `total_venda`, na data da entrega, e o estoque baixa pelos ingredientes da receita.
4. Marque a entrega como desfeita → a entrada é estornada e o estoque volta. Entregar de novo cria nova entrada e nova baixa.
5. Se faltar ingrediente, a entrega é **bloqueada** com mensagem do ingrediente e das quantidades; nada é alterado.
6. **Compra de insumos** (com estoque marcado) soma ao estoque e sai do caixa uma vez.
7. **Custos fixos do mês**: pagar muda de *pendente* para *pago*; pagar duas vezes a mesma competência é recusado.
8. *(Opcional)* Cartão **Pedidos entregues sem entrada de caixa**: mostra os Pedidos entregues antes da `09`. Revise a lista e confirme para gerar as entradas na data original de entrega. Isso **não** faz baixa de estoque retroativa.
9. Use dados de teste só em ambiente de teste; não registre lançamentos de teste na produção.

## 7. Pontos que preciso da sua decisão
- Compra de insumo atualiza o custo do estoque por **média ponderada**.
- Baixa de estoque reduz quantidade e valor total **proporcionalmente** (o custo unitário se mantém).
- Unidade incompatível entre receita e estoque: o ingrediente é pulado com aviso (não se inventa conversão).
- Recebimento manual de Pedido desativado; entradas manuais antigas de Pedido são anuladas ao entregar ou preencher.
- Encomendas no DRE: **decidido**; ver `LEIA-ME_DRE_ENCOMENDAS.md` (migration 10).

## 8. Tela de Pedidos (resolvido)
A `PedidosScreen` atual que você enviou já usa o fluxo recebido → confirmado → em produção → pronto para entrega → entregue, igual ao banco. Nenhum ajuste foi necessário. Ao marcar Entregue, a tela exibe a mensagem do banco; se a entrega for barrada por falta de insumo, o texto "ESTOQUE_INSUFICIENTE…" aparece no alerta. Se aparecer uma mensagem genérica no lugar, me envie o `pedidosService.ts`.

## 9. Limitações conhecidas
- Encomendas entregues antes da `09` não recebem baixa retroativa.
- Excluir um Pedido entregue mantém o histórico financeiro e de estoque (vínculos zerados, com cópia do nome/valor).
- Quando um insumo chega a quantidade zero, o valor total vai a zero e o custo unitário se perde até a próxima compra.
- Edições manuais na tela de Estoque sobrescrevem quantidade e preço sem gerar movimentação.

## 10. Documentação
- `docs/FLUXO_CAIXA_x_LUCRO_ESTIMADO.md`: o que cada indicador representa e por que divergem.
- `docs/LUCRO_ESTIMADO.md`: nomenclatura e fórmula do DRE (inalterada).

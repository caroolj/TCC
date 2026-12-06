# Fluxo de Caixa e Lucro Estimado — passo a passo

> **Situação real:** tudo foi criado e testado em um PostgreSQL LOCAL. As migrations `06` e `07` **ainda NÃO foram executadas no seu Supabase** e a tela nova **ainda NÃO foi aberta num celular ou emulador** (só checada por tipos e por testes de serviço). Siga os passos na ordem.

## 1. Antes de começar
- Faça um backup/snapshot do projeto no Supabase (ou, no mínimo, exporte as tabelas financeiras).
- Pré-requisito: migrations `01` a `05` já aplicadas e a Etapa 3 (Clientes e Encomendas) já instalada no app.
- Nenhuma dependência nova: `@react-native-community/datetimepicker` você já instalou na Etapa 3.

## 2. Banco de dados (Supabase → SQL Editor) — manual, uma vez
1. *(Opcional, recomendado)* Rode `supabase/impressao_digital_supabase.sql` e guarde o resultado. É a "foto" do banco ANTES.
2. Abra `supabase/migrations/06_fluxo_caixa.sql`, copie tudo, cole no SQL Editor e execute. **Se você já executou a 06 antes, pule este item.**
3. Abra `supabase/migrations/07_fluxo_caixa_filtros.sql`, copie tudo e execute (depois da 06).
4. *(Opcional)* Rode a impressão digital de novo e compare: os objetos antigos devem estar idênticos. Só aparecem os novos: tabela `movimentacoes_caixa`, view `vw_fluxo_caixa` e as funções `registrar_movimentacao_caixa`, `registrar_entrada_pedido`, `anular_movimentacao_caixa`, `fluxo_caixa_resumo`, `fn_categoria_caixa_valida` e `fluxo_caixa_totais`.

As duas migrations só CRIAM objetos novos. Não alteram Pedidos, Estoque, Encomendas, DRE nem tabelas existentes. Se algo der erro, copie a mensagem e me envie antes de continuar.

## 3. App — copiar os arquivos (10 arquivos, todos com nomes novos)
Extraia o `.tar.gz` e copie **só o conteúdo de `app/src`** para dentro do `src/` do seu projeto, mantendo as subpastas:

| Pasta | Arquivos |
|---|---|
| `src/types` | `fluxoCaixa.ts` |
| `src/lib` | `fluxoCaixa.ts`, `textosFinanceiros.ts` |
| `src/services` | `fluxoCaixaService.ts` |
| `src/components/caixa` | `MovimentacaoModal.tsx`, `AnularModal.tsx`, `CampoData.tsx`, `DetalheMovimentacaoModal.tsx` |
| `src/components/financeiro` | `AvisoLucroEstimado.tsx` |
| `src/screens` | `FluxoCaixaScreen.tsx` |

- **Windows:** ao colar, aparece "O destino tem N arquivos com os mesmos nomes". Se você já colou a versão anterior, escolha **Substituir** (a versão nova traz filtros por período, detalhes e totais filtrados). Se aparecer um nome que **não** está na tabela acima (por exemplo `rpc.ts`), escolha ignorar nesse arquivo.
- **Mac:** não substitua a pasta inteira. Cole arquivo por arquivo, ou use `cp -R app/src/ seu-projeto/src/`.
- Não copie `app/testes`, `supabase`, `scripts` nem `docs` para dentro do `src`.
- O Fluxo de Caixa reaproveita arquivos da Etapa 3 (`rpc.ts`, `useCarregar.ts`, `components/encomendas/*`, `lib/encomendas.ts`) e `lib/custo`. Se algum não existir no projeto, o app acusará erro de import.

## 4. Menu — `src/navigation/AppNavigator.tsx`
Só precisa ser feito **uma vez**. Se você já colou na etapa anterior, **não cole de novo** (rota duplicada quebra o app). Para conferir, procure por `FluxoCaixa` no arquivo: deve haver 1 `import` e 1 `<Drawer.Screen>`.

Se ainda não existir, no topo, junto dos outros imports:
```tsx
import FluxoCaixaScreen from '../screens/FluxoCaixaScreen';
```
E dentro do `<Drawer.Navigator>`, onde preferir no menu:
```tsx
<Drawer.Screen name="FluxoCaixa" component={FluxoCaixaScreen}
  options={{ title: 'Fluxo de Caixa', drawerIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} /> }} />
```
A tela de detalhe da Encomenda (`EncomendaDetalhe`) já existe da Etapa 3 e é usada pelo botão "Ver encomenda".

## 5. Rodar e conferir no app
Reinicie o Metro (`npx expo start -c`) e abra **Fluxo de Caixa** no menu. Confira:
1. A tela abre com os três indicadores: **Entradas efetivas**, **Saídas efetivas** e **Saldo do período**.
2. Filtros: Hoje, Últimos 7 dias, Este mês, Mês anterior e Personalizado (escolha "De" e "Até" e toque em **Aplicar período**).
3. Toque no **+**: **Entrada manual**, **Saída manual** e **Recebimento de pedido**. Registre uma entrada e uma saída de teste e veja os indicadores atualizarem.
4. Toque numa linha do histórico para ver os **detalhes**. Lançamentos manuais e de Pedido podem ser anulados ali (o original continua no histórico, com estorno).
5. Registre um recebimento numa **Encomenda** (na tela dela) e volte ao Fluxo de Caixa: ele aparece sozinho, uma vez, com origem **Encomenda**. Não lance de novo aqui.
6. Filtros de tipo (Tudo/Entradas/Saídas) e de categoria, com o total do filtro aplicado.

## 6. Como funciona (resumo)
- **Efetivo, nunca previsto:** só entra dinheiro realmente recebido ou pago. Previsões de pagamento ou devolução, estoque, custos estimados e custos fixos cadastrados **não** entram. Uma despesa só entra quando você registra o pagamento.
- **Fonte única para Encomendas:** recebimentos e devoluções ficam no registro das Encomendas e o caixa os lê de lá, sem cópia.
- **Pedidos:** só recebimentos lançados manualmente e vinculados ao pedido. Status e `status_pagamento` nunca geram entrada.
- **Data do caixa:** a data efetiva do recebimento ou pagamento, não a de criação do pedido ou da encomenda.
- **Histórico preservado:** lançamentos não são editados nem apagados, só anulados (com motivo), e o estorno aparece na data da anulação.
- **Segurança:** cada usuário só enxerga os próprios registros (RLS); a escrita é só pelas funções do banco.

## 7. Lucro Estimado — tela Financeira
Já existe uma versão atualizada de `src/screens/FinanceiroScreen.tsx` neste pacote (a partir do arquivo que você enviou, mantendo o fim de linha do Windows). Ela:
- troca "Lucro líquido real" por **Lucro Estimado**;
- rotula os custos como estimados/rateados e corrige "pedido(s) pago(s)" para "pedido(s) entregue(s)" (a função conta pedidos entregues), "margem líquida" para "margem estimada";
- adiciona o aviso `AvisoLucroEstimado` abaixo do card;
- **não mexe** na lógica, nas consultas nem nos nomes `lucro_liquido`, `margem_liquida`.

Passos:
1. Copie `app/src/screens/FinanceiroScreen.tsx` para `src/screens/` (substitua; se tiver mexido nesse arquivo desde que me enviou, avise antes).
2. Abra o app e a tela **Financeiro**: o resultado deve aparecer como **Lucro Estimado**, com o aviso abaixo.
3. Rode de novo `scripts\buscar_lucro_liquido_real.ps1`: o **Grupo A deve ficar vazio**. No Grupo B só devem restar os identificadores `lucro_liquido`/`margem_liquida` e os textos oficiais de `textosFinanceiros.ts`.
4. Fórmula atual, limitações e mapa da busca: `docs/LUCRO_ESTIMADO.md`.
5. **Nenhuma migration nova** é necessária para o Lucro Estimado.

## 8. Se algo der errado
| Sintoma | Causa provável |
|---|---|
| Erro "function ... does not exist" ao abrir a tela | A 06 ou a 07 não foi executada no Supabase (veja o passo 2). |
| "Cannot find module" ao abrir o app | Falta copiar algum dos 10 arquivos ou algum arquivo da Etapa 3 (passo 3). |
| Erro de rota duplicada | `FluxoCaixa` foi colado duas vezes no `AppNavigator` (passo 4). |
| Tela vazia, mas há movimentações | O período ou os filtros selecionados não incluem a data delas. |
| "Recebimento acima do total do pedido" | O pedido já tem entradas lançadas no caixa que somam o total. |

## 9. Testes que acompanham o pacote (rodaram só no banco local)
| Teste | Resultado |
|---|---|
| Suíte SQL (inclui os 10 cenários do caixa: entradas e saídas manuais, sinal, complementar, devolução parcial, cancelamento com e sem devolução, Pedido, duplicidade e isolamento) | 380/380 |
| Impressão digital dos objetos antigos | idêntica antes e depois |
| Camada de serviço do Fluxo de Caixa | 28/28 |
| Serviços anteriores | 58/58 |
| Interface e indicadores (períodos, histórico, textos, varredura de "Lucro Líquido Real") | 31/31 |
| Checagem de tipos TypeScript (modo estrito) | sem erros |

Resultados completos: `app/testes/` e `supabase/testes/`.

# Encomendas no DRE (Lucro Estimado) — passo a passo

> **Situação real:** a migration `10` foi criada e testada só em PostgreSQL LOCAL (com a definição real do `dre_periodo` que você me enviou). **Ela NÃO foi executada no seu Supabase.** Rode `08` e `09` antes, se ainda não rodou.

## O que muda
- `dre_periodo`, `faturamento_periodo` e `insumos_giro` passam a somar **Pedidos + Encomendas entregues**. Assinaturas e colunas são idênticas, então o app continua funcionando sem trocar nada.
- Encomenda entra pelo **valor vendido** (soma dos itens) na data de entrega, e o custo vem da **ficha técnica**, como nos Pedidos.
- **Não entram:** Encomenda aguardando, confirmada, em produção, pronta, cancelada ou com entrega desfeita. O sinal retido de uma Encomenda cancelada também não vira receita.
- **A mudança é retroativa:** o Lucro Estimado de meses passados vai mudar se houve Encomendas entregues neles.
- A coluna `pedidos_pagos` agora conta Pedidos **e** Encomendas. A tela mostra "entrega(s) concluída(s) (pedidos e encomendas)".
- Nova função `dre_encomendas_periodo(ini, fim)`: mostra só a parte das Encomendas, para conferência.
- Fluxo de Caixa não muda: continua só com dinheiro efetivo.

## 1. ANTES (Supabase → SQL Editor) — guarde o resultado de um mês que você conheça
```sql
select * from dre_periodo('2026-11-01', '2026-11-30');
select count(*) as encomendas_entregues from encomendas where status = 'entregue';
```

## 2. Executar a migration
Abra `supabase/migrations/10_dre_inclui_encomendas.sql`, copie tudo, cole no SQL Editor e execute. Ela só substitui funções, sem apagar nem alterar dados.

## 3. DEPOIS — conferência
```sql
select * from dre_periodo('2026-11-01', '2026-11-30');
select * from dre_encomendas_periodo('2026-11-01', '2026-11-30');
```
Conta de conferência: `faturamento` de depois = `faturamento` de antes + `faturamento` de `dre_encomendas_periodo`. O mesmo vale para `custos_variaveis`. Os custos fixos não mudam.

## 4. App
Substitua `src/screens/FinanceiroScreen.tsx` e `src/lib/textosFinanceiros.ts` (só mudaram textos: "pedidos e encomendas entregues"). Reinicie o Metro com `npx expo start -c` e abra Análises.

## 5. Atenção
- Encomenda com saldo a receber entra **inteira** no Lucro Estimado (é venda entregue), mas só o recebido entra no caixa. Por isso os dois números podem divergir.
- Itens de Encomenda com descrição livre (sem receita) contam no faturamento e não no custo, igual aos Pedidos.
- Decisão de negócio em aberto: contar ou não o sinal retido de Encomenda cancelada como receita. Hoje não conta.

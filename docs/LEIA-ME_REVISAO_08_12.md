# Revisão de 08/12/2026 (ajustes pedidos no parecer)

O que muda neste pacote (copie as pastas para a raiz do repositório, substituindo os arquivos):

- `tsconfig.json` (raiz): agora ignora a pasta `testes` (as declarações simplificadas de lá causavam erros falsos no `npx tsc --noEmit`).
- `src/screens/FinanceiroScreen.tsx`: corrige o contador de entregas do Financeiro, que aparecia vazio (lia `pedidos_entregues`, campo que não existe; passa a ler `pedidos_pagos`).
- `src/lib/textosFinanceiros.ts`, `src/screens/FluxoCaixaScreen.tsx`, `src/screens/AnalisesScreen.tsx`:
  rótulos que deixam explícito que a entrada do pedido entregue é PRESUMIDA e que as Análises
  consideram pedidos e encomendas entregues.
- `supabase/testes/t_h.py`: teste de concorrência reforçado (15 corridas) — agora detecta o mutante M69.
- `supabase/testes/resultado_execucao_com_migrations_10_11.txt`: 571 de 571 (reexecução).
- `supabase/teste_real_supabase_06_11.sql` e `supabase/testes/resultado_teste_real_supabase_06_11.txt`: NOVOS. O script verifica os fluxos críticos no Supabase REAL e desfaz tudo; o resultado (23 de 23, 08/12/2026) está registrado.
  Cole no SQL Editor e clique em Run. Resultado esperado: "OK: 23 verificações aprovadas (tudo desfeito)".
- `testes/rodar_testes_app.sh` (NOVO) e `testes/test_interface.js`, `testes/resultado_interface.txt`.

Depois de copiar:

```
git add -A
git commit -m "Revisao de 08/12/2026: entrada presumida, mutacao e verificacao no Supabase real"
git push
git rev-parse HEAD
git show -s --format=%cI HEAD
```

Envie o hash e a data para atualizar o Quadro 50 da monografia.

# Pergunta "Isso foi uma compra?" na tela de Estoque — passo a passo

> **Situação real:** a migration `11` e as telas foram criadas e testadas só no PostgreSQL LOCAL e por testes de lógica. **A migration 11 NÃO foi executada no seu Supabase.** As telas (Alert e modais) **nunca foram abertas num celular/emulador**: o que foi testado foi a lógica, o serviço e o banco, não a aparência. Pré-requisito: migrations `08` e `09` já aplicadas.

## Como funciona para o usuário
**Insumo novo** (botão **+** → preenche → Guardar): aparece **"Isso foi uma compra?"**
- **Voltar:** não salva nada, o formulário continua como estava.
- **Não, já tinha:** salva só no Estoque, como sempre foi. **Nada vai para o caixa.**
- **Sim, foi compra:** abre **Compra de insumos** já preenchida (insumo, quantidade, valor). Ela escolhe a forma de pagamento e a data, confirma, e o insumo é criado no Estoque **e** a saída aparece no Fluxo de Caixa (filtro Insumos). Se ela fechar a compra sem confirmar, **nada é gravado** e volta ao formulário.

**Editar um insumo e AUMENTAR a quantidade:** a mesma pergunta aparece, informando quanto aumentou.
- **Não, só corrigir:** o estoque é ajustado (quantidade e preço) sem mexer no caixa.
- **Sim, foi compra:** abre a compra só com a **diferença** (quantidade a mais e valor a mais). Se o preço total digitado não subiu, o valor vem em branco e ela informa o que pagou. O estoque soma quantidade e valor, e o caixa registra a saída.
- Reduzir a quantidade, mudar só preço/nome/mínimo ou trocar a unidade **não perguntam**: são correções e salvam direto, como antes.

## 1. Banco de dados (manual)
1. Faça um backup/snapshot.
2. Abra `supabase/migrations/11_compra_insumo_novo.sql`, copie tudo, cole no SQL Editor e execute. Ela só **cria uma função nova** (`registrar_compra_insumo_novo`), sem alterar dados nem migrations anteriores.
3. Conferência:
```sql
select proname from pg_proc where proname = 'registrar_compra_insumo_novo';
```
Deve voltar 1 linha. Sem a migration 11, só o caminho "Sim" para **insumo novo** falha (com mensagem de erro e sem criar nada); o aumento de quantidade usa a função que já existe.

## 2. App — copiar/substituir (dentro de `src/`)
| Pasta | Arquivo |
|---|---|
| `src/screens` | `EstoqueScreen.tsx` (substituir) |
| `src/lib` | `estoqueCompra.ts` (**novo**) |
| `src/components/caixa` | `CompraInsumoModal.tsx` (substituir) |
| `src/services` | `fluxoCaixaService.ts` (substituir) |

Reinicie com `npx expo start -c`.
- A `EstoqueScreen.tsx` foi feita a partir da versão que você enviou em 01/12. **Se você alterou a tela de Estoque depois disso, me envie a atual antes de substituir.**
- Mudei um rótulo: "Qtd Comprada *" virou "**Quantidade ***", porque agora nem todo cadastro é uma compra.

## 3. O que testar no celular
1. **+** → insumo novo (ex.: Farinha, 1000 g, R$ 12,50) → Guardar → **Sim, foi compra** → escolha Pix → Registrar. Confira: insumo no Estoque e saída de R$ 12,50 no Fluxo de Caixa, filtro **Insumos**.
2. **+** → outro insumo → **Não, já tinha**. Confira: está no Estoque e **o caixa não mudou**.
3. **+** → preencha → **Sim** → feche a compra sem confirmar. Confira: o formulário volta preenchido e nada foi criado.
4. Editar a Farinha: 1000 → 2500 g e preço total 12,50 → 32,50 → Guardar → **Sim, foi compra**. Confira: a compra vem com 1500 g e R$ 20; depois, o estoque fica 2500 g e R$ 32,50, e o caixa tem **uma** saída de R$ 20.
5. Editar diminuindo a quantidade: **não** deve perguntar.
6. Se algo der erro, me envie um print da mensagem.

## 4. Verificação no banco
```sql
select m.data_movimento, m.descricao, m.valor, m.categoria, m.origem
from movimentacoes_caixa m
where m.origem = 'compra' and m.anulado_em is null
order by m.data_movimento desc limit 10;

select tipo, quantidade_delta, preco_total_delta, insumo_snapshot
from estoque_movimentacoes order by created_at desc limit 10;
```

## 5. Limites conhecidos
- **Compra a prazo (fiado):** o app só registra pagamento efetivo. Se ainda não pagou, responda **Não** e registre a compra no caixa quando pagar, pelo botão **Compra de insumos** do Fluxo.
- **"Não" em edição** sobrescreve quantidade e preço, sem histórico de movimentação, como já era. Corrigir um erro de digitação de uma compra feita pelo app: anule a compra no Fluxo de Caixa (devolve o estoque, se ainda não foi consumido) e registre de novo.
- Insumos já cadastrados antes desta mudança continuam como estão, sem lançamento no caixa.
- Excluir um insumo mantém o histórico de compras e baixas (vínculos zerados, com cópia do nome).
- O Alert tem 3 botões; no Android, tocar fora dele equivale a **Voltar**.

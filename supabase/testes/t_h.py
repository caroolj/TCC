from runner import *
import re

def est(u, nome):
    return val(None, f"select trim_scale(quantidade)||'|'||trim_scale(preco_total)||'|'||unidade_medida||'|'||trim_scale(estoque_minimo) from estoque where user_id='{u}' and nome='{nome}'")
def nest(u): return val(None, f"select count(*) from estoque where user_id='{u}'")
def nmov(u, extra=""): return val(None, f"select count(*) from movimentacoes_caixa where user_id='{u}' {extra}")
def novo(u, nome="Farinha Nova", un="g", q=1000, v=12.5, mn=200, cat="insumos", forma="pix", chave=None):
    ch = "null" if chave is None else f"'{chave}'"
    return f"select registrar_compra_insumo_novo('{nome}','{un}',{q},{v},{mn},'{cat}','{forma}',null,'obs',{ch});"

group("H1 Insumo novo + compra, atômico")
A = newuser("h_a@t")
mid = val(A, novo(A, chave="k1"))
rec("1", "estoque nasce com a quantidade, o valor, a unidade e o mínimo informados", est(A, "Farinha Nova") == "1000|12.5|g|200", est(A, "Farinha Nova"))
rec("1b", "saída no caixa: origem compra, categoria insumos, valor 12,50, ligada ao insumo",
    val(None, f"select origem||'|'||natureza||'|'||categoria||'|'||valor||'|'||(estoque_id is not null) from movimentacoes_caixa where id='{mid}'") == "compra|saida|insumos|12.50|true")
rec("1c", "histórico do estoque: 1 movimento 'compra' (+1000 g, +12,50) ligado à saída",
    val(None, f"select count(*)||'|'||trim_scale(sum(quantidade_delta))||'|'||trim_scale(sum(preco_total_delta)) from estoque_movimentacoes where movimento_caixa_id='{mid}' and tipo='compra'") == "1|1000|12.5")
rec("1d", "o valor pago no caixa = valor guardado no estoque (coerência caixa × estoque)",
    val(None, f"select (select valor from movimentacoes_caixa where id='{mid}') = (select preco_total from estoque where user_id='{A}' and nome='Farinha Nova')") == "t")
rec("1e", "descrição da saída: 'Compra de Farinha Nova'", val(None, f"select descricao from movimentacoes_caixa where id='{mid}'") == "Compra de Farinha Nova")
rec("1f", "aparece no Fluxo de Caixa com o filtro 'insumos' (vw_fluxo_caixa)",
    val(A, "select count(*) from vw_fluxo_caixa where categoria='insumos' and origem='compra'") == "1")
rec("1g", "embalagem: categoria 'embalagens' aceita", val(A, novo(A, "Caixa 20cm", "un", 50, 30, 10, "embalagens")) is not None and est(A, "Caixa 20cm") == "50|30|un|10")

group("H2 Idempotência e concorrência")
mid2 = val(A, novo(A, chave="k1"))
rec("2", "mesma chave: devolve a mesma saída, sem novo insumo nem nova saída", mid2 == mid and nest(A) == "2" and nmov(A, "and origem='compra'") == "2", (mid2, nest(A)))
expect_fail("2b", "mesma chave com valor diferente é recusada (sem criar insumo)", A, novo(A, v=99, chave="k1"), "chave")
nA = nest(A)
# Uma única corrida pode não se sobrepor e deixar passar a ausência da trava (mutante M69). Por isso a verificação
# repete a corrida 15 vezes, com chaves e nomes diferentes; todas devem terminar com 1 insumo, 1 saída e nenhum erro.
falhas_2c = []
for i_2c in range(15):
    nome_2c, chave_2c = f"Paralelo{i_2c}", f"kp{i_2c}"
    rs = par([lambda: as_(A, novo(A, nome_2c, chave=chave_2c)), lambda: as_(A, novo(A, nome_2c, chave=chave_2c))])
    ok_2c = (val(None, f"select count(*) from estoque where user_id='{A}' and nome='{nome_2c}'") == "1"
             and val(None, f"select count(*) from movimentacoes_caixa where user_id='{A}' and chave_idempotencia='{chave_2c}'") == "1"
             and all(x[0] == 0 for x in rs))
    if not ok_2c: falhas_2c.append((i_2c, rs))
rec("2c", "15 corridas de duas chamadas simultâneas com a mesma chave: sempre 1 insumo e 1 saída, sem erro", not falhas_2c, falhas_2c[:1])

group("H3 Validações e atomicidade (nada pela metade)")
B = newuser("h_b@t")
casos = [
  ("3", "nome vazio", novo(B, nome="  "), "nome"),
  ("3b", "unidade inválida", novo(B, un="xx"), "unidade"),
  ("3c", "quantidade zero", novo(B, q=0), "quantidade"),
  ("3d", "valor zero", novo(B, v=0), None),
  ("3e", "valor negativo", novo(B, v=-5), None),
  ("3f", "categoria inválida (a saída falha DEPOIS de inserir o insumo)", novo(B, cat="luz"), "categoria"),
  ("3g", "forma de pagamento inválida (idem)", novo(B, forma="cheque"), "forma"),
  ("3h", "mínimo negativo", novo(B, mn=-1), "mínimo"),
]
for tid, d, sql, c in casos:
    expect_fail(tid, d + ": recusado", B, sql, c)
rec("3i", "depois de todas as falhas: zero insumos e zero lançamentos (atomicidade)", nest(B) == "0" and nmov(B) == "0", (nest(B), nmov(B)))
expect_fail("3k", "anônimo não executa a função", None, novo(B), None, role="anon")
rec("3l", "nome com 121 caracteres recusado", as_(B, novo(B, nome="x" * 121))[0] != 0 and nest(B) == "0")

group("H4 Isolamento")
C = newuser("h_c@t")
rec("4", "outro usuário não vê o insumo nem a compra", nest(C) == "0" and val(C, "select count(*) from vw_fluxo_caixa") == "0" and val(C, "select count(*) from estoque_movimentacoes") == "0")
rec("4b", "o insumo criado pertence ao usuário que chamou (user_id correto)", val(None, f"select e.user_id from estoque e join movimentacoes_caixa m on m.estoque_id=e.id where m.id='{mid}'") == A)

group("H5 Anulação")
D = newuser("h_d@t"); mD = val(D, novo(D, "Cacau", "g", 500, 25, 0, chave="kd"))
as_(D, f"select anular_compra_insumo('{mD}','digitei errado',true)")
rec("5", "anular revertendo estoque: caixa anulado e estoque volta a 0 | 0", est(D, "Cacau") == "0|0|g|0" and val(None, f"select anulado_em is not null from movimentacoes_caixa where id='{mD}'") == "t", est(D, "Cacau"))
rec("5b", "histórico preservado (compra + estorno_compra)", val(None, f"select string_agg(tipo,',' order by created_at) from estoque_movimentacoes where movimento_caixa_id='{mD}'") in ("compra,estorno_compra", "estorno_compra,compra"))
E = newuser("h_e@t"); mE = val(E, novo(E, "Leite", "ml", 1000, 6, 0))
as_(E, f"select anular_compra_insumo('{mE}','cancelou',false)")
rec("5c", "anular só o caixa: estoque intocado", est(E, "Leite") == "1000|6|ml|0")

group("H6 Aumento de quantidade em insumo existente (fluxo de edição)")
F = newuser("h_f@t"); su(f"insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total,estoque_minimo) values ('{F}','Açúcar',500,'g',10,0)")
fid = val(None, f"select id from estoque where user_id='{F}' and nome='Açúcar'")
cF = val(F, f"select registrar_compra_insumo(20,'{fid}',1000,'g','Compra de Açúcar','insumos','pix',null,true);")
rec("6", "estava 500 g / R$ 10; compra de 1000 g por R$ 20 → 1500 g / R$ 30 (igual ao que o usuário digitou na edição)", est(F, "Açúcar") == "1500|30|g|0", est(F, "Açúcar"))
rec("6b", "saída de R$ 20 no caixa (só a diferença, não o valor total do estoque)", val(None, f"select valor from movimentacoes_caixa where id='{cF}'") == "20.00")

group("H7 Compra ≠ consumo")
G = newuser("h_g@t"); cG = cliente(G, "Cli G")
rG = val(None, f"insert into receitas(user_id,nome,preco_venda,custo_operacional) values ('{G}','Bolo G',100,30) returning id;")
mG = val(G, novo(G, "Farinha G", "g", 1000, 10, 0))
fG = val(None, f"select id from estoque where user_id='{G}' and nome='Farinha G'")
su(f"insert into receita_ingredientes(user_id,receita_id,estoque_id,quantidade,unidade) values ('{G}','{rG}','{fG}',200,'g')")
antes = nmov(G)
p = val(None, f"insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status) values ('{G}','X',100,100,'recebido') returning id;")
su(f"insert into pedido_itens(pedido_id,receita_id,quantidade,preco_unitario,user_id) values ('{p}','{rG}',2,10,'{G}')")
entregar(p)
rec("7", "entrega baixa 400 g (1000 → 600) e o valor total cai proporcionalmente (10 → 6)", est(G, "Farinha G") == "600|6|g|0", est(G, "Farinha G"))
rec("7b", "a baixa não criou nenhuma saída de caixa nova (só a entrada do pedido): saídas continuam 1",
    val(None, f"select count(*) from movimentacoes_caixa where user_id='{G}' and natureza='saida' and anulado_em is null") == "1")

group("H8 Migration 11 é só uma função nova")
sql = open("/mnt/user-data/outputs/supabase/migrations/11_compra_insumo_novo.sql", encoding="utf-8").read()
cod = "\n".join(l for l in sql.split("\n") if not l.strip().startswith("--")).lower()
rec("8", "sem DROP, DELETE, UPDATE, TRUNCATE, ALTER nem CREATE TABLE/TRIGGER/POLICY",
    not re.search(r"\b(drop|delete\s+from|update\s+\w+\s+set|truncate|alter\s+table|alter\s+function|create\s+table|create\s+trigger|create\s+policy)\b", cod))
rec("8b", "cria exatamente 1 função", len(re.findall(r"create or replace function", cod)) == 1)
rec("8c", "revoga de public/anon e concede só a authenticated", "revoke all on function" in cod and "from public, anon" in cod and "to authenticated" in cod)
rec("8d", "nome 'Lucro Líquido Real' ausente", not re.search(r"l[uú]cro\s+l[ií]quido\s+real", sql, re.I))

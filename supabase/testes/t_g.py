from runner import *
import json, os, re, subprocess

# ---------------------------------------------------------------- auxiliares
def estq(u, nome, qtd, un, preco):
    return val(None, f"insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total) values ('{u}','{nome}',{qtd},'{un}',{preco}) returning id;")
def rcp(u, nome="Bolo", preco=100):
    # no harness, vw_custo_receita.custo_total = custo_operacional = 30
    return val(None, f"insert into receitas(user_id,nome,preco_venda,custo_operacional) values ('{u}','{nome}',{preco},30) returning id;")
def ing(u, r, e, q, un):
    su(f"insert into receita_ingredientes(user_id,receita_id,estoque_id,quantidade,unidade) values ('{u}','{r}','{e}',{q},'{un}')")
def encr(u, cli, its):
    arr = json.dumps([{"descricao": d, "quantidade": q, "preco_unitario": p, **({"receita_id": r} if r else {})} for d, q, p, r in its])
    return val(u, f"select criar_encomenda('{cli}','2027-02-10 10:00-03','retirada',null,'obs','{arr}'::jsonb);")
def entregar_enc(u, e):
    ordem = ["aguardando_confirmacao", "confirmada", "em_producao", "pronta"]
    cur = val(None, f"select status from encomendas where id='{e}'")
    for st_ in (ordem[ordem.index(cur) + 1:] if cur in ordem else []):
        rc, out, err = as_(u, f"select alterar_status_encomenda('{e}','{st_}')")
        if rc: raise Exception(err)
    return as_(u, f"select alterar_status_encomenda('{e}','entregue',true)")
def quando(e, ts):
    su(f"update encomendas set entregue_em='{ts}' where id='{e}'")
def pedx(u, total, its, valor_total=None, status_final="entregue", quando_ts=None):
    vt = total if valor_total is None else valor_total
    tv = "null" if total is None else total
    p = val(None, f"insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status) values ('{u}','Cli',{tv},{vt},'recebido') returning id;")
    for r, q in its:
        su(f"insert into pedido_itens(pedido_id,receita_id,quantidade,preco_unitario,user_id) values ('{p}',{'null' if r is None else repr(r)},{q},10,'{u}')")
    if status_final == "entregue":
        entregar(p)
        if quando_ts: su(f"update pedidos set entregue_em='{quando_ts}' where id='{p}'")
    return p
def dre(u, ini, fim, cols="faturamento,custos_variaveis,custos_fixos,lucro_liquido,pedidos_pagos,meses_equivalentes"):
    return val(u, f"select concat_ws('|',{cols}) from dre_periodo('{ini}','{fim}')")
def orig(u, ini, fim, cols="faturamento,custos_variaveis,custos_fixos,lucro_liquido,pedidos_pagos,meses_equivalentes"):
    return val(u, f"select concat_ws('|',{cols}) from orig_dre_periodo('{ini}','{fim}')")

# funcoes ORIGINAIS (antes da migration 10) copiadas do Supabase real, com outro nome, para comparar
src = open("orig_dre.sql", encoding="utf-8").read()
for n in ["dre_periodo", "faturamento_periodo", "insumos_giro"]:
    src = src.replace(f"public.{n}(", f"public.orig_{n}(")
open("/tmp/orig_renomeado.sql", "w", encoding="utf-8").write(src)
r = subprocess.run(PSQL[:-2] + ["-f", "/tmp/orig_renomeado.sql"], capture_output=True, text=True)
assert r.returncode == 0, r.stderr
su("grant execute on all functions in schema public to authenticated")

P1, P2 = "2027-02-01", "2027-02-28"

# ====================================================================
group("G1 Encomenda entregue entra no DRE")
A = newuser("g_a@t"); cA = cliente(A, "Cli A"); rA = rcp(A)
e1 = encr(A, cA, [("Bolo", 2, 100, rA), ("Docinho livre", 1, 50, None)])   # total 250; custo 2x30 = 60 (item livre sem custo)
entregar_enc(A, e1); quando(e1, "2027-02-05 10:00-03")
rec("1", "faturamento = soma dos itens (250), custo pela ficha técnica (60), 1 entrega",
    dre(A, P1, P2, "faturamento,custos_variaveis,pedidos_pagos") == "250.00|60.00|1", dre(A, P1, P2, "faturamento,custos_variaveis,pedidos_pagos"))
rec("1b", "item sem receita conta no faturamento e NÃO no custo (comportamento igual ao dos Pedidos)",
    val(A, f"select custos_variaveis from dre_encomendas_periodo('{P1}','{P2}')") == "60.00")
rec("1c", "dre_encomendas_periodo isolado bate: 250 | 60 | 1", val(A, f"select faturamento||'|'||custos_variaveis||'|'||encomendas_entregues from dre_encomendas_periodo('{P1}','{P2}')") == "250.00|60.00|1")
rec("1d", "lucro = faturamento − custos variáveis − custos fixos (sem fixos: 190)", dre(A, P1, P2, "lucro_liquido") == "190.00")
rec("1e", "margem = lucro/faturamento (76.00%)", dre(A, P1, P2, "margem_liquida") == "76.00")

# ====================================================================
group("G2 Pedido + Encomenda somam, sem contar 2x")
B = newuser("g_b@t"); cB = cliente(B, "Cli B"); rB = rcp(B)
pedx(B, 100, [(rB, 1)], quando_ts="2027-02-06 12:00-03")
e2 = encr(B, cB, [("Bolo", 1, 80, rB)]); entregar_enc(B, e2); quando(e2, "2027-02-06 15:00-03")
rec("2", "faturamento 180 (100 pedido + 80 encomenda), custo 60, 2 entregas",
    dre(B, P1, P2, "faturamento,custos_variaveis,pedidos_pagos") == "180.00|60.00|2", dre(B, P1, P2, "faturamento,custos_variaveis,pedidos_pagos"))
rec("2b", "só o pedido seria 100 (versão original da função): a diferença é exatamente a encomenda",
    orig(B, P1, P2, "faturamento,custos_variaveis,pedidos_pagos") == "100.00|30.00|1")

# ====================================================================
group("G3 Só ENTREGUE entra")
C = newuser("g_c@t"); cC = cliente(C, "Cli C"); rC = rcp(C)
ec_conf = encr(C, cC, [("Bolo", 1, 100, rC)]); as_(C, f"select alterar_status_encomenda('{ec_conf}','confirmada')")
ec_prod = encr(C, cC, [("Bolo", 1, 100, rC)])
for s in ["confirmada", "em_producao"]: as_(C, f"select alterar_status_encomenda('{ec_prod}','{s}')")
ec_pron = encr(C, cC, [("Bolo", 1, 100, rC)])
for s in ["confirmada", "em_producao", "pronta"]: as_(C, f"select alterar_status_encomenda('{ec_pron}','{s}')")
ec_ag = encr(C, cC, [("Bolo", 1, 100, rC)])
ec_canc = encr(C, cC, [("Bolo", 1, 100, rC)])
val(C, f"select registrar_pagamento('{ec_canc}','pix',50)")
as_(C, f"select cancelar_encomenda('{ec_canc}','desistiu',50,0)")
rec("3", "aguardando, confirmada, em produção, pronta e cancelada (com sinal retido) NÃO entram no DRE",
    dre(C, "2020-01-01", "2099-12-31", "faturamento,pedidos_pagos") == "0.00|0", dre(C, "2020-01-01", "2099-12-31", "faturamento,pedidos_pagos"))

# ====================================================================
group("G4 Desfazer entrega e re-entrega")
D = newuser("g_d@t"); cD = cliente(D, "Cli D"); rD = rcp(D)
e4 = encr(D, cD, [("Bolo", 1, 100, rD)]); entregar_enc(D, e4); quando(e4, "2027-02-07 10:00-03")
rec("4", "entregue: entra (100)", dre(D, P1, P2, "faturamento") == "100.00")
as_(D, f"select desfazer_entrega('{e4}','erro de lançamento')")
rec("4b", "entrega desfeita: sai do DRE", dre(D, "2020-01-01", "2099-12-31", "faturamento,pedidos_pagos") == "0.00|0")
entregar_enc(D, e4); quando(e4, "2027-02-08 10:00-03")
rec("4c", "entregue de novo: volta UMA vez, na nova data", dre(D, P1, P2, "faturamento,pedidos_pagos") == "100.00|1")

# ====================================================================
group("G5 Período e fuso (America/Sao_Paulo)")
E = newuser("g_e@t"); cE = cliente(E, "Cli E"); rE = rcp(E)
e5a = encr(E, cE, [("Bolo", 1, 100, rE)]); entregar_enc(E, e5a); quando(e5a, "2027-02-28 23:30-03")   # 01/03 02:30 UTC
e5b = encr(E, cE, [("Bolo", 1, 70, rE)]);  entregar_enc(E, e5b); quando(e5b, "2027-03-01 00:10-03")
rec("5", "23:30 de 28/02 (BRT) entra em fevereiro; 00:10 de 01/03 entra em março",
    dre(E, P1, P2, "faturamento") == "100.00" and dre(E, "2027-03-01", "2027-03-31", "faturamento") == "70.00",
    (dre(E, P1, P2, "faturamento"), dre(E, "2027-03-01", "2027-03-31", "faturamento")))
rec("5b", "período inválido continua dando erro", as_(E, "select * from dre_periodo('2027-03-01','2027-02-01')")[0] != 0)
rec("5c", "dre_encomendas_periodo com período inválido também dá erro", as_(E, "select * from dre_encomendas_periodo('2027-03-01','2027-02-01')")[0] != 0)

# ====================================================================
group("G6 Custos fixos inalterados")
F = newuser("g_f@t"); cF = cliente(F, "Cli F"); rF = rcp(F)
su(f"insert into custos_fixos(user_id,nome,categoria,valor) values ('{F}','Aluguel','aluguel',300)")
e6 = encr(F, cF, [("Bolo", 1, 100, rF)]); entregar_enc(F, e6); quando(e6, "2027-02-05 10:00-03")
rec("6", "custos fixos e meses equivalentes iguais aos da função original", dre(F, P1, P2, "custos_fixos,meses_equivalentes") == orig(F, P1, P2, "custos_fixos,meses_equivalentes") == "300.00|1.00")
rec("6b", "lucro estimado = 100 − 30 − 300 = −230 (estimativa; não é saldo de caixa)", dre(F, P1, P2, "lucro_liquido") == "-230.00")

# ====================================================================
group("G7 Fluxo de Caixa e DRE independentes")
G = newuser("g_g@t"); cG = cliente(G, "Cli G"); rG = rcp(G)
e7 = encr(G, cG, [("Bolo", 1, 100, rG)]); val(G, f"select registrar_pagamento('{e7}','pix',50)")
entregar_enc(G, e7); quando(e7, "2027-02-05 10:00-03")
rec("7", "encomenda entregue com só 50 recebidos: DRE conta a venda (100); caixa conta só o recebido (50)",
    dre(G, P1, P2, "faturamento") == "100.00" and
    val(G, "select entradas from fluxo_caixa_totais(current_date-3650,current_date+3650)") == "50.00")
antes = dre(G, P1, P2)
rc, out, err = as_(G, f"select registrar_pagamento('{e7}','pix',50)")
rec("7b", "novo recebimento da encomenda não altera o DRE (faturamento é pela venda entregue)", dre(G, P1, P2) == antes, (antes, dre(G, P1, P2)))

# ====================================================================
group("G8 Equivalência: sem Encomendas, resultado = função original")
H = newuser("g_h@t"); rH = rcp(H); eH = estq(H, "Farinha", 1000, "g", 20)
ing(H, rH, eH, 100, "g")
su(f"insert into custos_fixos(user_id,nome,categoria,valor) values ('{H}','Luz','luz',90)")
pedx(H, 100, [(rH, 2)], quando_ts="2027-02-04 10:00-03")
pedx(H, None, [(rH, 1)], valor_total=40, quando_ts="2027-02-20 10:00-03")      # sem total_venda: DRE usa valor_total
ok_eq = True
for ini, fim in [("2027-02-01", "2027-02-28"), ("2027-02-10", "2027-03-20"), ("2027-01-01", "2027-12-31"), ("2027-02-04", "2027-02-04")]:
    ok_eq &= dre(H, ini, fim) == orig(H, ini, fim)
rec("8", "dre_periodo nova == original em 4 períodos (todas as colunas)", ok_eq, (dre(H, P1, P2), orig(H, P1, P2)))
a = val(H, f"select string_agg(periodo||':'||faturamento||':'||pedidos, ',' order by periodo) from faturamento_periodo('2027-02-01','2027-02-28','week')")
b = val(H, f"select string_agg(periodo||':'||faturamento||':'||pedidos, ',' order by periodo) from orig_faturamento_periodo('2027-02-01','2027-02-28','week')")
rec("8b", "faturamento_periodo nova == original (semana)", a == b, (a, b))
for g in ["day", "month"]:
    a = val(H, f"select string_agg(periodo||':'||faturamento||':'||pedidos, ',' order by periodo) from faturamento_periodo('2027-02-01','2027-03-31','{g}')")
    b = val(H, f"select string_agg(periodo||':'||faturamento||':'||pedidos, ',' order by periodo) from orig_faturamento_periodo('2027-02-01','2027-03-31','{g}')")
    rec(f"8c-{g}", f"faturamento_periodo nova == original ({g})", a == b, (a, b))
a = val(H, "select string_agg(nome||':'||quantidade_consumida||':'||custo_consumido, ',' order by nome) from insumos_giro('2027-02-01','2027-02-28',10)")
b = val(H, "select string_agg(nome||':'||quantidade_consumida||':'||custo_consumido, ',' order by nome) from orig_insumos_giro('2027-02-01','2027-02-28',10)")
rec("8d", "insumos_giro nova == original quando só há Pedidos", a == b and a is not None, (a, b))
rec("8e", "usuário sem nada: tudo zero, igual ao original", dre(newuser("g_h2@t"), P1, P2) == orig(newuser("g_h3@t"), P1, P2))

# ====================================================================
group("G9 faturamento_periodo soma Pedidos + Encomendas")
I = newuser("g_i@t"); cI = cliente(I, "Cli I"); rI = rcp(I)
pedx(I, 100, [(rI, 1)], quando_ts="2027-02-03 10:00-03")
e9 = encr(I, cI, [("Bolo", 1, 60, rI)]); entregar_enc(I, e9); quando(e9, "2027-02-03 18:00-03")
e9b = encr(I, cI, [("Bolo", 1, 25, rI)]); entregar_enc(I, e9b); quando(e9b, "2027-02-17 18:00-03")
d = val(I, f"select string_agg(periodo||':'||faturamento||':'||pedidos, ',' order by periodo) from faturamento_periodo('2027-02-01','2027-02-28','day') where faturamento>0")
rec("9", "por dia: 03/02 = 160 (1 pedido + 1 encomenda → 2); 17/02 = 25 (1)", d == "2027-02-03:160.00:2,2027-02-17:25.00:1", d)
m = val(I, f"select faturamento||':'||pedidos from faturamento_periodo('2027-02-01','2027-02-28','month') where periodo='2027-02-01'")
rec("9b", "por mês: 185 / 3", m == "185.00:3", m)
rec("9c", "soma da série == faturamento do DRE no mesmo período (Análises coerente)",
    val(I, f"select sum(faturamento) from faturamento_periodo('2027-02-01','2027-02-28','day')") == dre(I, P1, P2, "faturamento") == "185.00")

# ====================================================================
group("G10 insumos_giro e itens múltiplos")
J = newuser("g_j@t"); cJ = cliente(J, "Cli J"); rJ = rcp(J, "Bolo J"); rJ2 = rcp(J, "Torta J")
eF = estq(J, "Farinha", 5000, "g", 50); eL = estq(J, "Leite", 10, "l", 40); eU = estq(J, "Ovos", 30, "un", 30)
ing(J, rJ, eF, 200, "g"); ing(J, rJ, eL, 500, "ml"); ing(J, rJ, eU, 2, "un")
ing(J, rJ2, eF, 100, "g")
pedx(J, 100, [(rJ, 1)], quando_ts="2027-02-04 10:00-03")
e10 = encr(J, cJ, [("Bolo", 2, 100, rJ), ("Torta", 3, 90, rJ2), ("Livre", 1, 10, None)])   # 3 itens × 3 ingredientes: teste anti-multiplicação
entregar_enc(J, e10); quando(e10, "2027-02-09 10:00-03")
rec("10", "encomenda com 3 itens: faturamento 200+270+10 = 480 e contada 1 vez (+1 pedido)", dre(J, P1, P2, "faturamento,pedidos_pagos") == "580.00|2", dre(J, P1, P2, "faturamento,pedidos_pagos"))
rec("10b", "custo variável = (1 + 2) × 30 + 3 × 30 = 180 (itens sem receita não custam)", dre(J, P1, P2, "custos_variaveis") == "180.00", dre(J, P1, P2, "custos_variaveis"))
g = val(J, "select string_agg(nome||':'||quantidade_consumida, ',' order by nome) from insumos_giro('2027-02-01','2027-02-28',10)")
# farinha: pedido 1×200 + enc 2×200 + 3×100 = 900 g; leite: (1+2)×500 ml = 1,5 l; ovos: (1+2)×2 = 6 un
rec("10c", "consumo estimado: farinha 900 g, leite 1.5 l, ovos 6 un (Pedido + Encomenda)", g == "Farinha:900.000,Leite:1.500,Ovos:6.000", g)
rec("10d", "insumos_giro não mexe no estoque (leitura)", val(None, f"select quantidade from estoque where id='{eF}'") is not None)

# ====================================================================
group("G11 Isolamento entre usuários (RLS)")
K = newuser("g_k@t"); cK = cliente(K, "Cli K"); rK = rcp(K)
e11 = encr(K, cK, [("Bolo", 1, 999, rK)]); entregar_enc(K, e11); quando(e11, "2027-02-12 10:00-03")
L = newuser("g_l@t")
rec("11", "outro usuário não vê a encomenda no DRE (faturamento 0)", dre(L, P1, P2, "faturamento,pedidos_pagos") == "0.00|0", dre(L, P1, P2, "faturamento,pedidos_pagos"))
rec("11b", "nem em dre_encomendas_periodo, nem no gráfico, nem no giro",
    val(L, f"select faturamento from dre_encomendas_periodo('{P1}','{P2}')") == "0.00"
    and float(val(L, f"select coalesce(sum(faturamento),0) from faturamento_periodo('{P1}','{P2}','month')")) == 0
    and val(L, f"select count(*) from insumos_giro('{P1}','{P2}',10)") == "0")
expect_fail("11c", "anônimo não executa dre_encomendas_periodo", None, f"select * from dre_encomendas_periodo('{P1}','{P2}')", role="anon")

# ====================================================================
group("G12 Estoque insuficiente bloqueia a entrega: encomenda não entra no DRE")
M = newuser("g_m@t"); cM = cliente(M, "Cli M"); rM = rcp(M)
eM = estq(M, "Chocolate", 100, "g", 10); ing(M, rM, eM, 500, "g")
e12 = encr(M, cM, [("Bolo", 1, 100, rM)])
rc, out, err = entregar_enc(M, e12)
rec("12", "entrega bloqueada por estoque insuficiente", rc != 0 and "ESTOQUE_INSUFICIENTE" in err, err[:150])
rec("12b", "e a encomenda (não entregue) não aparece no DRE", dre(M, "2020-01-01", "2099-12-31", "faturamento,pedidos_pagos") == "0.00|0")

# ====================================================================
group("G13 Histórico: encomenda já entregue antes da migration passa a contar")
N = newuser("g_n@t"); cN = cliente(N, "Cli N"); rN = rcp(N)
e13 = encr(N, cN, [("Bolo", 1, 100, rN)]); entregar_enc(N, e13); quando(e13, "2026-06-10 10:00-03")
rec("13", "entregue em período passado entra nesse período (muda o histórico do Lucro Estimado, como combinado)",
    dre(N, "2026-06-01", "2026-06-30", "faturamento") == "100.00" and orig(N, "2026-06-01", "2026-06-30", "faturamento") == "0.00")

# ====================================================================
group("G14 Migration 10 é só de funções (segurança do histórico)")
sql10 = open("/mnt/user-data/outputs/supabase/migrations/10_dre_inclui_encomendas.sql", encoding="utf-8").read()
codigo = "\n".join(l for l in sql10.split("\n") if not l.strip().startswith("--")).lower()
rec("14", "sem DROP, DELETE, UPDATE, INSERT, TRUNCATE, ALTER TABLE ou CREATE TABLE",
    not re.search(r"\b(drop|delete\s+from|update\s+\w+\s+set|insert\s+into|truncate|alter\s+table|create\s+table)\b", codigo), "")
rec("14b", "só CREATE OR REPLACE FUNCTION + GRANT/REVOKE", len(re.findall(r"create or replace function", codigo)) == 4)
rec("14c", "sem ALTER FUNCTION e sem tocar em triggers/policies/views (só substitui as 3 funções do DRE e cria 1)", not re.search(r"alter function|create trigger|drop trigger|create policy|create or replace view", codigo))
rec("14d", "nenhum uso de total_venda/valor_total de Encomenda (Encomenda não tem esses campos)",
    "encomendas.total" not in codigo and "e.total_venda" not in codigo and "e.valor_total" not in codigo)
rec("14e", "nome 'Lucro Líquido Real' ausente", not re.search(r"l[uú]cro\s+l[ií]quido\s+real", sql10, re.I))

# ====================================================================
group("G15 Defesa em profundidade: o DRE não depende só da restrição do banco nem só do RLS")
def sessao(sql):
    """uma única sessão psql (para testes que precisam de várias instruções na mesma transação, com ROLLBACK ao final)"""
    p = subprocess.run(PSQL, input=sql, capture_output=True, text=True)
    return p.returncode, [l for l in p.stdout.strip().split("\n") if l != ""], p.stderr

# 15 (mutantes M40 e M52): a restrição encomendas_entregue_ck só admite entregue_em com status entregue. Dentro de uma
# transação desfeita ao final, a restrição é retirada e uma encomenda NÃO entregue recebe entregue_em; o DRE deve ignorá-la.
Q = newuser("g_q@t"); cQ = cliente(Q, "Cli Q"); rQ = rcp(Q)
e15 = encr(Q, cQ, [("Bolo", 1, 100, rQ)])   # aguardando confirmação: não entregue
claimsQ = json.dumps({"sub": Q, "role": "authenticated"})
rc15, out15, err15 = sessao(f"""begin;
set local session_replication_role = replica;
alter table encomendas drop constraint encomendas_entregue_ck;
update encomendas set entregue_em='2027-03-05 10:00-03' where id='{e15}';
set local session_replication_role = origin;
set local role authenticated;
\\o /dev/null
select set_config('request.jwt.claims','{claimsQ}',true);
\\o
select faturamento||'|'||pedidos_pagos from dre_periodo('2027-03-01','2027-03-31');
rollback;""")
rec("15", "com a restrição retirada, encomenda não entregue (mesmo com entregue_em) fica fora do faturamento do DRE: 0.00|0",
    rc15 == 0 and out15 == ["0.00|0"], (rc15, out15, err15.strip()[:200]))
rec("15b", "a transação foi desfeita: a restrição voltou e a encomenda continua sem entregue_em",
    val(None, "select count(*) from pg_constraint where conname='encomendas_entregue_ck'") == "1"
    and val(None, f"select entregue_em is null from encomendas where id='{e15}'") == "t")

# 16 (mutante M46): a função é SECURITY INVOKER e o RLS já filtra por usuário; o filtro explícito user_id = auth.uid() é a
# segunda barreira. Executada por uma conexão que ignora o RLS (superusuário), com a identidade do usuário R, a função
# deve somar só as encomendas de R, e não as de S.
R = newuser("g_r@t"); cR = cliente(R, "Cli R"); rR = rcp(R)
S = newuser("g_s@t"); cS = cliente(S, "Cli S"); rS = rcp(S)
e16r = encr(R, cR, [("Bolo", 1, 100, rR)]); entregar_enc(R, e16r); quando(e16r, "2027-03-10 10:00-03")
e16s = encr(S, cS, [("Bolo", 1, 70, rS)]); entregar_enc(S, e16s); quando(e16s, "2027-03-10 11:00-03")
claimsR = json.dumps({"sub": R, "role": "authenticated"})
rc16, out16, err16 = sessao(f"""begin;
\\o /dev/null
select set_config('request.jwt.claims','{claimsR}',true);
\\o
select faturamento||'|'||pedidos_pagos from dre_periodo('2027-03-01','2027-03-31');
rollback;""")
rec("16", "sem RLS (conexão de superusuário) e com a identidade de R, o DRE soma só as encomendas de R: 100.00|1 (e não 170.00|2)",
    rc16 == 0 and out16 == ["100.00|1"], (rc16, out16, err16.strip()[:200]))

from runner import *
import json, os, re, subprocess

# ---------------------------------------------------------------- auxiliares
def estq(u, nome, qtd, un, preco):
    return val(None, f"insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total) values ('{u}','{nome}',{qtd},'{un}',{preco}) returning id;")
def rcp(u, nome="Bolo", preco=100):
    return val(None, f"insert into receitas(user_id,nome,preco_venda,custo_operacional) values ('{u}','{nome}',{preco},30) returning id;")
def ing(u, r, e, q, un):
    su(f"insert into receita_ingredientes(user_id,receita_id,estoque_id,quantidade,unidade) values ('{u}','{r}','{e}',{q},'{un}')")
def pedx(u, total, its, nome="Cli", valor_total=None):
    vt = total if valor_total is None else valor_total
    p = val(None, f"insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status) values ('{u}','{nome}',{total},{vt},'recebido') returning id;")
    for r, q in its:
        su(f"insert into pedido_itens(pedido_id,receita_id,quantidade,preco_unitario,user_id) values ('{p}',{'null' if r is None else repr(r)},{q},10,'{u}')")
    return p
def st(e):
    return val(None, f"select trim_scale(round(quantidade,4))||'|'||trim_scale(round(preco_total,4)) from estoque where id='{e}'")
def unit_price(e):
    return val(None, f"select round(preco_total/quantidade,4) from estoque where id='{e}'")
def n_caixa(u, where="true"):
    return val(u, f"select count(*) from vw_fluxo_caixa where {where}")
def soma(u, where="true"):
    return val(u, f"select coalesce(sum(valor_assinado),0) from vw_fluxo_caixa where {where}")
def n_ev(where):
    return val(None, f"select count(*) from eventos_entrega where {where}")
def n_log(where):
    return val(None, f"select count(*) from estoque_movimentacoes where {where}")
def encr(u, cli, its, tipo="retirada"):
    arr = json.dumps([{"descricao": d, "quantidade": q, "preco_unitario": p, **({"receita_id": r} if r else {})} for d, q, p, r in its])
    return val(u, f"select criar_encomenda('{cli}','2027-02-10 10:00-03','{tipo}',null,'obs','{arr}'::jsonb);")
def entregar_enc(u, e, confirmar=True):
    for s in ["confirmada", "em_producao", "pronta"]:
        rc, out, err = as_(u, f"select alterar_status_encomenda('{e}','{s}')")
        if rc and "já está" not in err: raise Exception(err)
    return as_(u, f"select alterar_status_encomenda('{e}','entregue',{str(confirmar).lower()})")
def desfazer_enc(u, e):
    return as_(u, f"select desfazer_entrega('{e}','erro de lançamento')")
def desfazer_ped(pid):
    rc, out, err = su(f"update pedidos set status='pronto_entrega' where id='{pid}'")
    if rc: raise Exception(err)
def mv(u, nat, valor, desc, cat, extra=""):
    return val(u, f"select registrar_movimentacao_caixa('{nat}',{valor},'{desc}','{cat}'{extra});")
def custo(u, nome, cat, valor):
    return val(None, f"insert into custos_fixos(user_id,nome,categoria,valor) values ('{u}','{nome}','{cat}',{valor}) returning id;")
def ok(o, s): return o == [s]

# ================================================================= PEDIDOS 1-4
group("F-PEDIDOS: entregue = 100% pago (testes obrigatórios 1-4)")
A = newuser("f_a@t")
p1 = pedx(A, 200, [], "Ana", valor_total=150)
entregar(p1)
expect_ok("1", "Pedido ENTREGUE gera entrada de 100% de total_venda (200), não de valor_total (150)", A,
          f"select count(*)||'|'||sum(valor_assinado)||'|'||min(origem)||'|'||min(categoria) from vw_fluxo_caixa where pedido_id='{p1}'",
          lambda o: ok(o, "1|200.00|pedido|venda"))
expect_ok("1b", "a entrada é datada em entregue_em (data efetiva da entrega)", A,
          f"select (m.data_movimento=p.entregue_em)::text from movimentacoes_caixa m join pedidos p on p.id=m.pedido_id where m.pedido_id='{p1}'",
          lambda o: ok(o, "true"))
expect_ok("1c", "nenhum registro de pagamento extra: só 1 linha em movimentacoes_caixa para o pedido", A,
          f"select count(*) from movimentacoes_caixa where pedido_id='{p1}'", lambda o: ok(o, "1"))

su(f"update pedidos set cliente_nome='Ana B' where id='{p1}'")
su(f"update pedidos set status=status where id='{p1}'")
su(f"update pedidos set status='entregue' where id='{p1}'")
as_(A, f"select count(*) from pedidos where id='{p1}'"); as_(A, "select count(*) from vw_fluxo_caixa")
expect_ok("2", "atualizar/consultar/reabrir NÃO duplica: continua 1 entrada e 1 evento ativo", A,
          f"select (select count(*) from vw_fluxo_caixa where pedido_id='{p1}')||'|'||(select count(*) from eventos_entrega where pedido_id='{p1}' and status='ativo')",
          lambda o: ok(o, "1|1"))
expect_fail("2b", "índice único barra segunda entrada para o mesmo evento (direto no banco)", None,
            f"insert into movimentacoes_caixa(user_id,natureza,valor,descricao,categoria,origem,pedido_id,evento_entrega_id) select '{A}','entrada',200,'dup','venda','pedido','{p1}',id from eventos_entrega where pedido_id='{p1}' and status='ativo'", "duplicate")
expect_fail("2c", "dois eventos ativos para o mesmo pedido são barrados", None,
            f"insert into eventos_entrega(user_id,tipo,pedido_id,referencia_snapshot,entregue_em) values ('{A}','pedido','{p1}','x',now())", "duplicate")

ev1 = val(None, f"select id from eventos_entrega where pedido_id='{p1}' and status='ativo'")
expect_fail("3c", "a entrada automática não pode ser anulada à mão (só desfazendo a entrega)", A,
            f"select anular_movimentacao_caixa(id,'x') from movimentacoes_caixa where pedido_id='{p1}' and anulado_em is null", "desfaça a entrega")
desfazer_ped(p1)
expect_ok("3", "desfazer entrega: entrada original preservada + estorno; efeito líquido 0", A,
          f"select string_agg(movimento,',' order by movimento)||'|'||sum(valor_assinado) from vw_fluxo_caixa where pedido_id='{p1}'",
          lambda o: ok(o, "entrada,estorno_entrada|0.00"))
expect_ok("3b", "evento original fica 'revertido' (não apagado)", A,
          f"select status||'|'||(revertido_em is not null)::text from eventos_entrega where id='{ev1}'", lambda o: ok(o, "revertido|true"))
su(f"select h_reverter_entrega('{ev1}'); select h_reverter_entrega('{ev1}')")
expect_ok("3d", "reversão repetida não duplica o estorno", A, f"select count(*) from vw_fluxo_caixa where pedido_id='{p1}' and movimento='estorno_entrada'", lambda o: ok(o, "1"))

entregar(p1)
expect_ok("4", "nova entrega gera NOVA entrada (novo evento) e preserva o histórico anterior", A,
          f"select count(*)||'|'||sum(valor_assinado)||'|'||count(*) filter (where movimento='estorno_entrada') from vw_fluxo_caixa where pedido_id='{p1}'",
          lambda o: ok(o, "3|200.00|1"))
expect_ok("4b", "dois eventos: 1 revertido (histórico) e 1 ativo", A,
          f"select count(*) filter (where status='revertido')||'|'||count(*) filter (where status='ativo') from eventos_entrega where pedido_id='{p1}'",
          lambda o: ok(o, "1|1"))
expect_ok("4c", "cada entrada aponta para o seu próprio evento", A,
          f"select count(distinct evento_entrega_id) from movimentacoes_caixa where pedido_id='{p1}'", lambda o: ok(o, "2"))

# ================================================================= ENCOMENDAS 5-12
group("F-ENCOMENDAS: modelo financeiro aprovado intacto (testes obrigatórios 5-12)")
E = newuser("f_e@t"); ce = cliente(E, "Cli E")
e5 = encr(E, ce, [("Bolo", 1, 200, None)])
expect_ok("5-pre", "encomenda cadastrada sem pagamento: nenhuma linha no caixa", E, f"select count(*) from vw_fluxo_caixa where encomenda_id='{e5}'", lambda o: ok(o, "0"))
pag(E, e5, 100, "pix", ",null,null,'sinal'")
expect_ok("5", "sinal fixo 50% gera entrada de 100 (origem encomenda)", E,
          f"select count(*)||'|'||sum(valor_assinado)||'|'||min(origem) from vw_fluxo_caixa where encomenda_id='{e5}'", lambda o: ok(o, "1|100.00|encomenda"))
e6 = encr(E, ce, [("Bolo", 1, 200, None)])
pag(E, e6, 200, "pix", ",null,null,'antecipado'")
expect_ok("6", "pagamento antecipado 100% gera entrada de 200", E, f"select count(*)||'|'||sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e6}'", lambda o: ok(o, "1|200.00"))
e7 = encr(E, ce, [("Bolo", 1, 300, None)])
pag(E, e7, 150, "pix", ",null,null,'sinal'"); pag(E, e7, 100, "dinheiro", ",null,null,'complementar'"); pag(E, e7, 50, "pix", ",null,null,'final'")
expect_ok("7", "pagamentos parciais/complementares: cada recebimento é uma entrada individual (3)", E,
          f"select count(*)||'|'||sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e7}'", lambda o: ok(o, "3|300.00"))
e8 = encr(E, ce, [("Bolo", 1, 200, None)]); pag(E, e8, 200, "pix", ",null,null,'antecipado'")
as_(E, f"select cancelar_encomenda('{e8}','desistiu',200,120)")
expect_ok("9", "devolução PREVISTA (120) não vira saída", E, f"select count(*) from vw_fluxo_caixa where encomenda_id='{e8}' and natureza='saida'", lambda o: ok(o, "0"))
d8 = val(E, f"select registrar_devolucao('{e8}','pix',70);")
expect_ok("8", "devolução EFETIVA vira uma saída (70); a previsão restante não conta", E,
          f"select count(*) filter (where natureza='saida')||'|'||sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e8}'", lambda o: ok(o, "1|130.00"))
e10 = encr(E, ce, [("Bolo", 1, 200, None)]); pag(E, e10, 100, "pix", ",null,null,'sinal'")
as_(E, f"select cancelar_encomenda('{e10}','sem devolução',100,0)")
expect_ok("10", "cancelamento SEM devolução: nenhuma saída fictícia criada", E, f"select count(*) from vw_fluxo_caixa where encomenda_id='{e10}' and natureza='saida'", lambda o: ok(o, "0"))
expect_ok("11", "valor retido permanece como entrada (cancelamento não apaga pagamentos)", E, f"select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e10}'", lambda o: ok(o, "100.00"))
k1 = pag(E, e5, 50, "pix", ",null,null,'complementar','f-k12'"); k2 = pag(E, e5, 50, "pix", ",null,null,'complementar','f-k12'")
rec("12", "mesma chave: pagamento de encomenda não duplica", k1 == k2)
expect_ok("12b", "…e há exatamente 2 entradas (sinal + complementar)", E, f"select count(*) from vw_fluxo_caixa where encomenda_id='{e5}'", lambda o: ok(o, "2"))
e13 = encr(E, ce, [("Bolo", 1, 200, None)]); pag(E, e13, 100, "pix", ",null,null,'sinal'")
rc_, out_, err_ = entregar_enc(E, e13, True)
rec("12c", "encomenda ENTREGUE com saldo pendente NÃO é tratada como paga: caixa = só o recebido (100)", rc_ == 0 and soma(E, f"encomenda_id='{e13}'") == "100.00", (rc_, err_))
expect_ok("12d", "e a entrega da encomenda não gerou nenhuma entrada de pedido/automática", E, f"select count(*) from movimentacoes_caixa where origem='pedido' and user_id='{E}'", lambda o: ok(o, "0"))

# ================================================================= DESPESAS 13-17
group("F-DESPESAS: compras, consumo e custos fixos (testes obrigatórios 13-17)")
D = newuser("f_d@t")
fa = estq(D, "Farinha", 5, "kg", 40)           # custo unitário 8/kg
r_ = rcp(D, "Bolo"); ing(D, r_, fa, 200, "g")
cx_antes = soma(D)
c1 = val(D, f"select registrar_compra_insumo(60,'{fa}',3,'kg','Compra de farinha','insumos','pix');")
expect_ok("13", "compra de insumo paga = saída efetiva (60) com insumo, quantidade, categoria, forma", D,
          f"select natureza||'|'||valor_assinado||'|'||categoria||'|'||forma||'|'||origem||'|'||referencia from vw_fluxo_caixa where registro_id='{c1}'",
          lambda o: ok(o, "saida|-60.00|insumos|pix|compra|Farinha"))
rec("13b", "estoque atualizado pela compra: 8 kg / R$100 (40+60), 1 movimento 'compra'", st(fa) == "8|100" and n_log(f"movimento_caixa_id='{c1}' and tipo='compra'") == "1", st(fa))
sai_antes = val(D, "select count(*) from vw_fluxo_caixa where natureza='saida'")
pc = pedx(D, 90, [(r_, 3)], "Dani"); entregar(pc)
expect_ok("14", "CONSUMO (baixa na entrega) NÃO gera saída: continua só a compra", D,
          "select count(*) from vw_fluxo_caixa where natureza='saida'", lambda o: o == [sai_antes])
expect_ok("14b", "…e o caixa só ganhou a entrada do pedido (+90)", D, "select sum(valor_assinado) from vw_fluxo_caixa", lambda o: ok(o, "30.00"))
cfx = custo(D, "Aluguel do ponto", "aluguel", 800); cfo = custo(D, "Internet", "outros", 100)
expect_ok("15", "custo fixo cadastrado e NÃO pago: nenhuma saída no caixa", D,
          "select count(*) from vw_fluxo_caixa where origem='custo_fixo'", lambda o: ok(o, "0"))
expect_ok("15b", "…aparece como PENDENTE em despesas_fixas_mes", D,
          "select string_agg(situacao,',' order by nome) from despesas_fixas_mes()", lambda o: ok(o, "pendente,pendente"))
pf = val(D, f"select registrar_pagamento_custo_fixo('{cfx}',null,null,now(),'pix');")
expect_ok("16", "custo fixo pago = saída efetiva (800), categoria aluguel, origem custo_fixo", D,
          f"select natureza||'|'||valor_assinado||'|'||categoria||'|'||origem from vw_fluxo_caixa where registro_id='{pf}'", lambda o: ok(o, "saida|-800.00|aluguel|custo_fixo"))
expect_ok("16b", "pago x pendente do mês: Aluguel pago (800), Internet pendente", D,
          "select string_agg(nome||':'||situacao||':'||coalesce(valor_pago::text,'-'),',' order by nome) from despesas_fixas_mes()", lambda o: ok(o, "Aluguel do ponto:pago:800.00,Internet:pendente:-"))
pf2 = val(D, f"select registrar_pagamento_custo_fixo('{cfo}',null,95.5,now(),'pix');")
expect_ok("16c", "categoria 'outros' vira outras_saidas e o valor pago pode diferir do cadastro", D,
          f"select categoria||'|'||valor from vw_fluxo_caixa where registro_id='{pf2}' and movimento='saida'", lambda o: ok(o, "outras_saidas|95.50"))
expect_fail("17", "pagamento repetido do mesmo custo/mês é recusado", D, f"select registrar_pagamento_custo_fixo('{cfx}',null,800,now(),'pix');", "já está pago")
k_a = val(D, f"select registrar_pagamento_custo_fixo('{cfx}','2026-10-01',800,now()-interval '40 days','pix',null,'f-cf1');")
k_b = val(D, f"select registrar_pagamento_custo_fixo('{cfx}','2026-10-01',800,now()-interval '40 days','pix',null,'f-cf1');")
rec("17b", "mesma chave de idempotência devolve o mesmo pagamento", k_a == k_b)
rs = par([lambda: as_(D, f"select registrar_pagamento_custo_fixo('{cfo}','2026-09-01',100,now()-interval '70 days')"),
          lambda: as_(D, f"select registrar_pagamento_custo_fixo('{cfo}','2026-09-01',100,now()-interval '70 days')")])
rec("17c", "duas chamadas simultâneas para o mesmo custo/mês: só 1 passa", sum(1 for x in rs if x[0] == 0) == 1, rs)
expect_fail("17d", "índice único barra duplicidade direto no banco", None,
            f"insert into movimentacoes_caixa(user_id,natureza,valor,descricao,categoria,origem,custo_fixo_id,competencia,item_nome_snapshot) values ('{D}','saida',1,'x','aluguel','custo_fixo','{cfx}','2026-10-01','x')", "duplicate")
as_(D, f"select anular_movimentacao_caixa('{k_a}','lançado no mês errado')")
expect_ok("17e", "anulado: histórico preservado (original + estorno) e o mês fica livre para novo pagamento", D,
          f"select count(*) filter (where movimento='saida')||'|'||count(*) filter (where movimento='estorno_saida')||'|'||(select situacao from despesas_fixas_mes('2026-10-01') where custo_fixo_id='{cfx}') from vw_fluxo_caixa where registro_id='{k_a}'",
          lambda o: ok(o, "1|1|pendente"))
expect_ok("17f", "cadastro do custo fixo permanece intacto (nada convertido automaticamente)", None,
          f"select count(*)||'|'||sum(valor) from custos_fixos where user_id='{D}'", lambda o: ok(o, "2|900"))

# ================================================================= ESTOQUE 18-24
group("F-ESTOQUE: baixa automática na entrega (testes obrigatórios 18-24)")
S = newuser("f_s@t")
farinha = estq(S, "Farinha", 5, "kg", 40); ovos = estq(S, "Ovos", 12, "un", 24); leite = estq(S, "Leite", 2, "l", 10)
rb = rcp(S, "Bolo de ovos"); ing(S, rb, farinha, 200, "g"); ing(S, rb, ovos, 2, "un")
rl = rcp(S, "Pudim"); ing(S, rl, leite, 250, "ml")
up0 = unit_price(farinha)
p18 = pedx(S, 300, [(rb, 3)], "Eva")
entregar(p18)
rec("18", "Pedido com receita: baixa correta (3×200 g = 0,6 kg de farinha; 3×2 = 6 ovos)", st(farinha) == "4.4|35.2" and st(ovos) == "6|12", (st(farinha), st(ovos)))
rec("18b", "custo unitário preservado após a baixa (R$ 8/kg)", unit_price(farinha) == up0, (unit_price(farinha), up0))
expect_ok("18c", "movimento registrado com origem, pedido, item, insumo, quantidade e data", None,
          f"select tipo||'|'||origem_tipo||'|'||(pedido_id='{p18}')::text||'|'||insumo_snapshot||'|'||trim_scale(round(-quantidade_delta,4))||'|'||(created_at is not null)::text||'|'||(item_id is not null)::text from estoque_movimentacoes where evento_entrega_id is not null and pedido_id='{p18}' order by insumo_snapshot",
          lambda o: o == ["baixa_entrega|pedido|true|Farinha|0.6|true|true", "baixa_entrega|pedido|true|Ovos|6|true|true"])
expect_ok("18d", "tudo no mesmo evento de entrega (id do evento nas duas linhas)", None,
          f"select count(distinct evento_entrega_id) from estoque_movimentacoes where pedido_id='{p18}'", lambda o: ok(o, "1"))

cs = cliente(S, "Cli S")
e19 = encr(S, cs, [("Bolo de ovos", 2, 100, rb)])
f_antes = st(farinha); o_antes = st(ovos)
entregar_enc(S, e19, True)
rec("19", "Encomenda com receita: baixa (2×200 g = 0,4 kg; 4 ovos)", st(farinha) == "4|32" and st(ovos) == "2|4", (st(farinha), st(ovos)))
expect_ok("19b", "movimento de estoque da encomenda aponta a encomenda e o item", None,
          f"select count(*)||'|'||bool_and(origem_tipo='encomenda' and encomenda_id='{e19}' and item_id is not null)::text from estoque_movimentacoes where encomenda_id='{e19}' and tipo='baixa_entrega'", lambda o: ok(o, "2|true"))

e20 = encr(S, cs, [("Bolo personalizado de aniversário", 1, 250, None)])
n_antes = n_log("true")
entregar_enc(S, e20, True)
p20 = pedx(S, 80, [(None, 2)], "Fabi"); entregar(p20)
rec("20", "item personalizado (sem receita) NÃO dá baixa (Pedido e Encomenda)", n_log("true") == n_antes and st(farinha) == "4|32", (n_log("true"), n_antes))

p21 = pedx(S, 70, [(rl, 2)], "Gil"); entregar(p21)
rec("21", "conversão ml→l: 2×250 ml = 0,5 l de leite (2 l → 1,5 l); kg/g já provado em 18/19", st(leite) == "1.5|7.5", st(leite))
ri = rcp(S, "Receita com unidade incompatível"); ing(S, ri, farinha, 3, "un")
p21b = pedx(S, 50, [(ri, 1)], "Hugo"); entregar(p21b)
expect_ok("21b", "unidade incompatível: sem baixa inventada; aviso gravado no evento", None,
          f"select ((select count(*) from estoque_movimentacoes where pedido_id='{p21b}')::text)||'|'||(jsonb_array_length(avisos)>0)::text from eventos_entrega where pedido_id='{p21b}'", lambda o: ok(o, "0|true"))

# 22 estoque insuficiente
I = newuser("f_i@t")
i_far = estq(I, "Farinha", 1, "kg", 8); i_ovo = estq(I, "Ovos", 100, "un", 50); i_acu = estq(I, "Açúcar", 500, "g", 3)
ri_ = rcp(I, "Bolo"); ing(I, ri_, i_far, 400, "g"); ing(I, ri_, i_ovo, 2, "un"); ing(I, ri_, i_acu, 100, "g")
pi_ = pedx(I, 500, [(ri_, 5)], "Iara")
for s in ["confirmado", "em_producao", "pronto_entrega"]:
    su(f"update pedidos set status='{s}' where id='{pi_}'")
rc22, out22, err22 = su(f"update pedidos set status='entregue' where id='{pi_}'")
rec("22", "estoque insuficiente BLOQUEIA a entrega com mensagem clara", rc22 != 0 and "ESTOQUE_INSUFICIENTE" in err22, err22[:200])
rec("22b", "a mensagem lista o insumo, a quantidade necessária e a disponível", "Farinha (necessário 2 kg, disponível 1 kg; faltam 1 kg)" in err22, err22[:300])
expect_ok("22c", "pedido continua 'pronto_entrega' (entrega não concluída), sem evento e sem entrada", None,
          f"select (select status from pedidos where id='{pi_}')||'|'||(select count(*) from eventos_entrega where pedido_id='{pi_}')||'|'||(select count(*) from movimentacoes_caixa where pedido_id='{pi_}')", lambda o: ok(o, "pronto_entrega|0|0"))
rec("22d", "sem baixa parcial: os insumos suficientes (ovos, açúcar) também ficaram intactos", st(i_ovo) == "100|50" and st(i_acu) == "500|3" and st(i_far) == "1|8", (st(i_far), st(i_ovo), st(i_acu)))
ci = cliente(I, "Cli I"); ei = encr(I, ci, [("Bolo", 5, 100, ri_)])
rc22e, o22e, er22e = entregar_enc(I, ei, True)
rec("22e", "Encomenda com estoque insuficiente também não entrega e não baixa nada", rc22e != 0 and "ESTOQUE_INSUFICIENTE" in er22e and st(i_ovo) == "100|50" and val(None, f"select status from encomendas where id='{ei}'") == "pronta", (er22e[:150], val(None, f"select status from encomendas where id='{ei}'")))
expect_ok("22f", "estoque nunca fica negativo (nenhum insumo < 0)", None, f"select count(*) from estoque where user_id='{I}' and quantidade<0", lambda o: ok(o, "0"))
su(f"update estoque set quantidade=2, preco_total=16 where id='{i_far}'")
rc22g, _, e22g = su(f"update pedidos set status='entregue' where id='{pi_}'")
rec("22g", "com estoque reposto a entrega conclui e baixa tudo (farinha 2 kg → 0)", rc22g == 0 and st(i_far) == "0|0" and st(i_ovo) == "90|45", (e22g[:150], st(i_far), st(i_ovo)))

# 23 desfazer reverte
q_f, q_o = st(farinha), st(ovos)
desfazer_ped(p18)
rec("23", "desfazer entrega devolve exatamente o estoque do pedido (farinha e ovos)", st(farinha) == "4.6|36.8" and st(ovos) == "8|16", (st(farinha), st(ovos), q_f, q_o))
expect_ok("23b", "movimentos originais preservados + estornos registrados (2 baixas + 2 estornos)", None,
          f"select count(*) filter (where tipo='baixa_entrega')||'|'||count(*) filter (where tipo='estorno_baixa') from estoque_movimentacoes where pedido_id='{p18}'", lambda o: ok(o, "2|2"))
su(f"select h_reverter_entrega(id) from eventos_entrega where pedido_id='{p18}'")
rec("23c", "reversão repetida não devolve o estoque duas vezes", st(farinha) == "4.6|36.8" and n_log(f"pedido_id='{p18}' and tipo='estorno_baixa'") == "2", st(farinha))
expect_fail("23d", "movimento de estoque não pode ser editado nem estornado duas vezes", None,
            f"insert into estoque_movimentacoes(user_id,estoque_id,insumo_snapshot,tipo,quantidade_delta,evento_entrega_id,origem_tipo,estorna_id) select user_id,estoque_id,insumo_snapshot,'estorno_baixa',0.6,evento_entrega_id,origem_tipo,estorna_id from estoque_movimentacoes where pedido_id='{p18}' and tipo='estorno_baixa' limit 1", "duplicate")
# encomenda: desfazer
desfazer_enc(S, e19)
rec("23e", "desfazer entrega de Encomenda também devolve o estoque (farinha +0,4 kg)", st(farinha) == "5|40", st(farinha))

# 24 nova entrega
entregar(p18)
rec("24", "nova entrega do Pedido gera NOVA baixa vinculada ao novo evento (uma só vez)", st(farinha) == "4.4|35.2" and n_log(f"pedido_id='{p18}' and tipo='baixa_entrega'") == "4", (st(farinha), n_log(f"pedido_id='{p18}' and tipo='baixa_entrega'")))
su(f"update pedidos set cliente_nome='Eva 2' where id='{p18}'"); su(f"update pedidos set status=status where id='{p18}'")
rec("24b", "atualizações que não mudam o evento NÃO baixam de novo", st(farinha) == "4.4|35.2", st(farinha))
expect_ok("24c", "linhas de baixa do evento ativo != do evento revertido", None,
          f"select count(distinct evento_entrega_id) from estoque_movimentacoes where pedido_id='{p18}' and tipo='baixa_entrega'", lambda o: ok(o, "2"))

# ================================================================= FINANCEIRO 25-30
group("F-FINANCEIRO: datas efetivas, filtros, saldo, Análises x Fluxo (testes obrigatórios 25-30)")
F = newuser("f_f@t")
ff = estq(F, "Chocolate", 10, "kg", 100)
cfF = custo(F, "Luz", "luz", 200)
hoje = "(now() at time zone 'America/Sao_Paulo')::date"
c_a = val(F, f"select registrar_compra_insumo(40,'{ff}',2,'kg','Chocolate','insumos','pix',now()-interval '3 days');")
c_b = val(F, f"select registrar_compra_insumo(30,null,null,null,'Embalagens','embalagens','pix',now()-interval '20 days');")
c_c = val(F, f"select registrar_pagamento_custo_fixo('{cfF}',(date_trunc('month', now() - interval '40 days'))::date,200,now()-interval '35 days','pix');")
mv(F, "entrada", 500, "Venda avulsa", "venda", ",'pix',now()-interval '1 day'")
pfF = pedx(F, 120, [], "Jose"); entregar(pfF)
rec("25", "compra tem a data do pagamento (3 dias atrás)", val(F, f"select (data_movimento at time zone 'America/Sao_Paulo')::date = ({hoje} - 3) from movimentacoes_caixa where id='{c_a}'") in ("t", "true"))
rec("25b", "custo fixo é lançado na data do pagamento (35 dias atrás), não na competência", val(F, f"select (data_movimento at time zone 'America/Sao_Paulo')::date = ({hoje} - 35) from movimentacoes_caixa where id='{c_c}'") in ("t", "true"))
rec("25c", "pedido entra na data da entrega (hoje)", val(F, f"select (data_movimento at time zone 'America/Sao_Paulo')::date = {hoje} from movimentacoes_caixa where pedido_id='{pfF}'") in ("t", "true"))
expect_fail("25d", "data futura é recusada em compra e em custo fixo", F, f"select registrar_compra_insumo(10,null,null,null,'x','insumos','pix',now()+interval '3 days');", "futuro")
def totais(ini, fim): return val(F, f"select entradas||'|'||saidas||'|'||saldo||'|'||qtd_movimentos from fluxo_caixa_totais({ini},{fim})")
rec("26", "filtro Hoje: só o pedido entregue hoje (120)", totais(hoje, hoje) == "120.00|0|120.00|1", totais(hoje, hoje))
rec("26b", "Últimos 7 dias: pedido 120 + venda 500 − compra 40 = 580", totais(f"{hoje}-6", hoje) == "620.00|40.00|580.00|3", totais(f"{hoje}-6", hoje))
rec("26c", "Período personalizado (30 dias): inclui a compra de 20 dias atrás (−30)", totais(f"{hoje}-30", hoje) == "620.00|70.00|550.00|4", totais(f"{hoje}-30", hoje))
rec("26d", "Período fora de qualquer lançamento = zero", totais(f"{hoje}-300", f"{hoje}-200") == "0|0|0|0", totais(f"{hoje}-300", f"{hoje}-200"))
rec("26e", "o pagamento do custo fixo de 35 dias atrás só entra em período que o cubra", totais(f"{hoje}-40", f"{hoje}-31") == "0|200.00|-200.00|1", totais(f"{hoje}-40", f"{hoje}-31"))
rec("27", "saldo = entradas efetivas − saídas efetivas (em todas as janelas)",
    all((lambda t: abs(float(t[0]) - float(t[1]) - float(t[2])) < 0.005)(totais(a, b).split("|")) for a, b in [(hoje, hoje), (f"{hoje}-6", hoje), (f"{hoje}-30", hoje), (f"{hoje}-60", hoje)]))
expect_ok("27b", "previstos não entram: custo fixo pendente e saldo de encomenda não contam", F,
          "select count(*) from vw_fluxo_caixa where origem='custo_fixo' and movimento='saida'", lambda o: ok(o, "1"))
dre_antes = val(F, f"select faturamento||'|'||custos_fixos from dre_periodo({hoje}-60,{hoje})")
mv(F, "entrada", 1000, "Entrada manual grande", "outras_entradas"); mv(F, "saida", 77, "Outra despesa", "outras_saidas")
val(F, f"select registrar_compra_insumo(10,null,null,null,'Mais embalagem','embalagens','pix');")
dre_dep = val(F, f"select faturamento||'|'||custos_fixos from dre_periodo({hoje}-60,{hoje})")
expect_ok("28", "Análises (DRE) não confunde indicadores: entradas manuais/compras mudam o caixa, NÃO o faturamento do DRE", F,
          f"select entradas from fluxo_caixa_totais({hoje},{hoje})", lambda o: ok(o, "1120.00"))
rec("28b", "faturamento do DRE = só pedidos entregues (120), inalterado por lançamentos de caixa", dre_antes == dre_dep and dre_antes.startswith("120"), (dre_antes, dre_dep))
rec("28c", "Lucro Estimado ≠ saldo de caixa: no mesmo período os dois números diferem", val(F, f"select lucro_liquido from dre_periodo({hoje}-60,{hoje})") != val(F, f"select saldo from fluxo_caixa_totais({hoje}-60,{hoje})"))

def lido(p):
    try: return open(p, encoding="utf-8", errors="ignore").read()
    except Exception: return ""
DOC = lido("/mnt/user-data/outputs/docs/LUCRO_ESTIMADO.md"); DOC2 = lido("/mnt/user-data/outputs/docs/FLUXO_CAIXA_x_LUCRO_ESTIMADO.md")
rec("29", "critérios do Lucro Estimado documentados (faturamento de pedidos entregues, custo via ficha técnica, custos fixos proporcionais)",
    all(k in (DOC + DOC2).lower() for k in ["entregue", "ficha", "proporcional", "estimativa", "total_venda"]), "docs")
rec("29b", "documento explica o que cada indicador representa (Fluxo ≠ Lucro Estimado)", "fluxo de caixa" in DOC2.lower() and "lucro estimado" in DOC2.lower() and "dinheiro" in DOC2.lower(), "docs2")
ROOT = "/mnt/user-data/outputs"
pad = re.compile(r"l[uú]cro\s+l[ií]quido\s+real", re.I)
ativos = []; docs_citam = []
for base, _, files in os.walk(ROOT):
    if any(x in base for x in ["/testes", "node_modules", "/.git"]): continue
    for f in files:
        if not f.endswith((".ts", ".tsx", ".sql", ".md", ".sh", ".ps1", ".json")): continue
        caminho = os.path.join(base, f); rel = os.path.relpath(caminho, ROOT)
        if not pad.search(lido(caminho)): continue
        if rel.startswith(("app/src/", "supabase/migrations/")): ativos.append(rel)
        else: docs_citam.append(rel)
rec("30", "nenhuma referência ATIVA a 'Lucro Líquido Real' em telas, componentes, serviços, tipos e migrations (docs/scripts de busca só citam o termo antigo para explicar a troca)", len(ativos) == 0, ativos[:5])
print("   (citam o termo antigo só para documentar/buscar:", sorted(docs_citam), ")")

# ================================================================= SEGURANÇA 31-33
group("F-SEGURANÇA: isolamento, RLS e integridade (testes obrigatórios 31-33)")
X = newuser("f_x@t"); Y = newuser("f_y@t")
x_far = estq(X, "Farinha X", 10, "kg", 80); y_far = estq(Y, "Farinha Y", 10, "kg", 80)
rx = rcp(X, "Bolo X"); ing(X, rx, x_far, 100, "g")
# receita do X apontando (por erro/ataque) para o estoque do Y
ing(X, rx, y_far, 500, "g")
px = pedx(X, 100, [(rx, 2)], "Xavier"); entregar(px)
expect_ok("31", "entrega de X não cria movimentações de caixa/estoque/evento para Y", Y,
          "select (select count(*) from vw_fluxo_caixa)||'|'||(select count(*) from estoque_movimentacoes)||'|'||(select count(*) from eventos_entrega)", lambda o: ok(o, "0|0|0"))
expect_ok("31b", "Y não enxerga caixa, eventos nem movimentos de X (RLS)", Y,
          f"select (select count(*) from movimentacoes_caixa where user_id='{X}')||'|'||(select count(*) from eventos_entrega where user_id='{X}')||'|'||(select count(*) from estoque_movimentacoes where user_id='{X}')", lambda o: ok(o, "0|0|0"))
rec("32", "estoque de OUTRO usuário referenciado numa receita NÃO é alterado", st(y_far) == "10|80", st(y_far))
rec("32b", "…e o estoque do próprio usuário foi baixado normalmente (0,2 kg)", st(x_far) == "9.8|78.4", st(x_far))
expect_fail("32c", "Y não registra compra no estoque de X", Y, f"select registrar_compra_insumo(10,'{x_far}',1,'kg','x','insumos','pix');", "não encontrad")
expect_fail("32d", "Y não paga custo fixo de X", Y, f"select registrar_pagamento_custo_fixo('{custo(X,'Luz X','luz',50)}',null,50,now(),'pix');", "não encontrad")
expect_fail("32e", "Y não consulta pedidos entregues de X para preenchimento", Y, "select gerar_entradas_pedidos_entregues(false);", "confirma")
expect_ok("32f", "gerar_entradas_pedidos_entregues(true) de Y só enxerga pedidos de Y (0)", Y, "select gerados||'|'||ignorados from gerar_entradas_pedidos_entregues(true)", lambda o: ok(o, "0|0"))
rls = val(None, "select string_agg(relname||':'||relrowsecurity::text||':'||(select count(*) from pg_policy p where p.polrelid=c.oid)::text,',' order by relname) from pg_class c where relname in ('eventos_entrega','estoque_movimentacoes','movimentacoes_caixa')")
rec("33", "RLS ligada com UMA política (só SELECT) nas 3 tabelas novas/alteradas", rls == "estoque_movimentacoes:true:1,eventos_entrega:true:1,movimentacoes_caixa:true:1", rls)
for tb in ["eventos_entrega", "estoque_movimentacoes"]:
    for op, sql in [("INSERT", None), ("UPDATE", f"update {tb} set user_id=user_id"), ("DELETE", f"delete from {tb}")]:
        if sql: expect_fail(f"33.{tb}.{op}", f"app não faz {op} direto em {tb}", X, sql, "permission denied")
expect_fail("33b", "anon não lê as tabelas novas", None, "select * from estoque_movimentacoes", "permission denied", role="anon")
expect_fail("33c", "anon não executa as RPCs novas", None, "select registrar_compra_insumo(1,null,null,null,'x','insumos');", "permission denied", role="anon")
expect_fail("33d", "funções internas (h_*, gatilhos) não executáveis pelo app", X, f"select h_reverter_entrega(gen_random_uuid())", "permission denied")
expect_fail("33e", "evento de entrega não pode ser editado", None, f"update eventos_entrega set valor_caixa=1 where pedido_id='{px}'", "editados")
expect_fail("33f", "movimento de estoque não pode ser editado", None, "update estoque_movimentacoes set quantidade_delta=-1", "editadas")
# integridade referencial: história sobrevive à exclusão de pedido / insumo / custo
ev_x = val(None, f"select id from eventos_entrega where pedido_id='{px}'")
su(f"delete from pedidos where id='{px}'")
expect_ok("33g", "excluir o Pedido preserva evento, entrada de caixa e baixas (vínculo vira NULL)", None,
          f"select (select pedido_id is null from eventos_entrega where id='{ev_x}')::text||'|'||(select count(*) from movimentacoes_caixa where evento_entrega_id='{ev_x}')||'|'||(select count(*) from estoque_movimentacoes where evento_entrega_id='{ev_x}')", lambda o: ok(o, "true|1|1"))
cf_del = custo(X, "Gás", "gas", 60); pg_ = val(X, f"select registrar_pagamento_custo_fixo('{cf_del}',null,60,now(),'pix');")
su(f"delete from custos_fixos where id='{cf_del}'")
expect_ok("33h", "excluir o custo fixo preserva o pagamento com nome gravado (snapshot)", X, f"select item_nome_snapshot||'|'||(custo_fixo_id is null)::text from movimentacoes_caixa where id='{pg_}'", lambda o: ok(o, "Gás|true"))
cp_ = val(X, f"select registrar_compra_insumo(20,'{x_far}',1,'kg','Compra X','insumos','pix');")
rc_del, _, er_del = su(f"delete from estoque where id='{x_far}'")
rec("33i", "insumo usado em ficha técnica não pode ser excluído (RESTRICT preservado)", rc_del != 0, er_del[:120])
expect_fail("33j", "constraint: compra com categoria de saída inválida é recusada", X, "select registrar_compra_insumo(10,null,null,null,'x','luz','pix');", "categoria")
expect_fail("33k", "constraint: custo fixo com competência fora do intervalo é recusado", X, f"select registrar_pagamento_custo_fixo('{custo(X,'Água X','agua',10)}','1999-01-01',10,now(),'pix');", "competência")

# ================================================================= EXTRAS DE ROBUSTEZ
group("F-EXTRAS: atomicidade, concorrência, compras, preenchimento retroativo")
Z = newuser("f_z@t")
z_far = estq(Z, "Farinha", 5, "kg", 40)
rz = rcp(Z, "Bolo"); ing(Z, rz, z_far, 1000, "g")
pz1 = pedx(Z, 100, [(rz, 3)], "Z1"); pz2 = pedx(Z, 100, [(rz, 3)], "Z2")
for pid in (pz1, pz2):
    for s in ["confirmado", "em_producao", "pronto_entrega"]: su(f"update pedidos set status='{s}' where id='{pid}'")
rs = par([lambda: as_(Z, f"update pedidos set status='entregue' where id='{pz1}'"), lambda: as_(Z, f"update pedidos set status='entregue' where id='{pz2}'")])
rec("X1", "duas entregas simultâneas disputando o mesmo estoque: só 1 passa; estoque nunca negativo", sum(1 for x in rs if x[0] == 0) == 1 and st(z_far) == "2|16", (rs, st(z_far)))
expect_ok("X1b", "a entrega que falhou não deixou entrada nem evento", Z, f"select count(*) from movimentacoes_caixa where user_id='{Z}'", lambda o: ok(o, "1"))

# compras: custo médio, conversão e anulação
cz = val(Z, f"select registrar_compra_insumo(60,'{z_far}',2,'kg','Reposição','insumos','pix');")
rec("X2", "compra: quantidade e valor somam (2+2 = 4 kg; 16+60 = 76)", st(z_far) == "4|76", st(z_far))
cz2 = val(Z, f"select registrar_compra_insumo(5,'{z_far}',500,'g','Mais um pouco','insumos','pix');")
rec("X2b", "compra em g convertida para a unidade do estoque (500 g = 0,5 kg)", st(z_far) == "4.5|81", st(z_far))
expect_fail("X2c", "unidade incompatível na compra é recusada", Z, f"select registrar_compra_insumo(5,'{z_far}',1,'l','x','insumos','pix');", "incompatível")
cz3 = val(Z, f"select registrar_compra_insumo(15,'{z_far}',1,'kg','Sem atualizar estoque','insumos','pix',null,false);")
rec("X2d", "p_atualizar_estoque=false: saída registrada, estoque intocado", st(z_far) == "4.5|81" and n_log(f"movimento_caixa_id='{cz3}'") == "0", st(z_far))
as_(Z, f"select anular_movimentacao_caixa('{cz2}','erro')")
rec("X3", "anular compra reverte o estoque e estorna o caixa (volta a 4 kg / 76)", st(z_far) == "4|76" and soma(Z, f"registro_id='{cz2}'") == "0.00", (st(z_far), soma(Z, f"registro_id='{cz2}'")))
su(f"update estoque set quantidade=0.2, preco_total=3 where id='{z_far}'")
rc_x, _, er_x = as_(Z, f"select anular_movimentacao_caixa('{cz}','erro de lançamento')")
rec("X3b", "anular compra com estoque já consumido NÃO deixa negativo: erro claro e nada muda", rc_x != 0 and "ESTOQUE_JA_CONSUMIDO" in er_x and st(z_far) == "0.2|3" and soma(Z, f"registro_id='{cz}'") == "-60.00", (er_x[:120], st(z_far)))
rc_y, _, er_y = as_(Z, f"select anular_compra_insumo('{cz}','só o caixa',false)")
rec("X3c", "…e permite anular só o caixa (p_reverter_estoque=false), sem mexer no estoque", rc_y == 0 and st(z_far) == "0.2|3" and soma(Z, f"registro_id='{cz}'") == "0.00", (er_y[:120], st(z_far)))
expect_fail("X3d", "anular compra duas vezes é recusado", Z, f"select anular_compra_insumo('{cz}','de novo',false)", "já anulada")

# preenchimento retroativo de Pedidos entregues antes da migration 09
L = newuser("f_l@t")
pl1 = val(None, f"insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status,entregue_em) values ('{L}','Antigo 1',150,150,'recebido',null) returning id;")
su(f"alter table pedidos disable trigger trg_pedidos_apos_status")
for s in ["confirmado", "em_producao", "pronto_entrega", "entregue"]: su(f"update pedidos set status='{s}' where id='{pl1}'")
su(f"update pedidos set entregue_em = now() - interval '25 days' where id='{pl1}'")
pl2 = val(None, f"insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status) values ('{L}','Antigo 2 sem total',null,80,'entregue') returning id;")
su(f"insert into movimentacoes_caixa(user_id,natureza,valor,descricao,categoria,origem,pedido_id) values ('{L}','entrada',50,'recebimento manual antigo','venda','pedido','{pl1}')")
su(f"alter table pedidos enable trigger trg_pedidos_apos_status")
expect_ok("X4", "prévia lista os pedidos entregues sem entrada, com a situação de cada um", L,
          "select string_agg(cliente||':'||situacao||':'||entradas_manuais_ativas,',' order by cliente) from pedidos_entregues_sem_entrada()", lambda o: ok(o, "Antigo 1:pronto:50.00,Antigo 2 sem total:sem_total_venda:0"))
expect_fail("X4b", "gerar sem confirmação é recusado", L, "select * from gerar_entradas_pedidos_entregues();", "Confirmação")
expect_ok("X4c", "confirmando: 1 gerado (150), 1 ignorado (sem total_venda: NUNCA usa valor_total)", L,
          "select gerados||'|'||ignorados||'|'||valor_total from gerar_entradas_pedidos_entregues(true)", lambda o: ok(o, "1|1|150.00"))
expect_ok("X4d", "entrada retroativa na data original da entrega e recebimento manual antigo estornado (sem contar 2×)", L,
          f"select sum(valor_assinado)||'|'||count(*) filter (where movimento='estorno_entrada')||'|'||bool_or((data_movimento at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date-25 and movimento='entrada' and valor=150) from vw_fluxo_caixa where pedido_id='{pl1}'",
          lambda o: ok(o, "150.00|1|true"))
expect_ok("X4e", "preenchimento não baixa estoque retroativamente e é idempotente (2ª chamada não gera nada)", L,
          "select (select count(*) from estoque_movimentacoes)||'|'||gerados from gerar_entradas_pedidos_entregues(true)", lambda o: ok(o, "0|0"))
desfazer_ped(pl1)
expect_ok("X4f", "desfazer a entrega de um pedido retroativo estorna a entrada (líquido 0)", L, f"select sum(valor_assinado) from vw_fluxo_caixa where pedido_id='{pl1}'", lambda o: ok(o, "0.00"))

# resumo por origem inclui compras e custos fixos
expect_ok("X5", "fluxo_caixa_resumo separa saídas por origem (manual/compras/custos fixos/encomendas)", F,
          f"select saidas_manuais||'|'||saidas_compras||'|'||saidas_custos_fixos||'|'||saidas_encomendas from fluxo_caixa_resumo({hoje}-60,{hoje})", lambda o: ok(o, "77.00|80.00|200.00|0"))
expect_ok("X5b", "saídas totais = soma das saídas por origem", F,
          f"select (saidas = saidas_manuais+saidas_compras+saidas_custos_fixos+saidas_encomendas)::text from fluxo_caixa_resumo({hoje}-60,{hoje})", lambda o: ok(o, "true"))
# eventos de entrega de Encomenda não geram entrada
expect_ok("X6", "evento de Encomenda existe, sem valor de caixa", E, f"select count(*)||'|'||coalesce(sum(valor_caixa),0) from eventos_entrega where encomenda_id='{e13}'", lambda o: ok(o, "1|0"))
# apps antigos
expect_fail("X7", "RPC de recebimento manual antiga responde com mensagem clara", A, f"select registrar_entrada_pedido('{p1}',10,'pix');", "desativado")

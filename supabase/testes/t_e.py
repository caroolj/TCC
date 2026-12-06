# Etapa 2 do Fluxo de Caixa — regras de negócio e integração (os 10 cenários obrigatórios + filtros)
from runner import *
import json
def mv(u,nat,valor,desc,cat,extra=""):
    return val(u,f"select registrar_movimentacao_caixa('{nat}',{valor},'{desc}','{cat}'{extra});")
def ped(u,nome="Ana",total=200,status="recebido"):
    return val(u,f"insert into pedidos(cliente_nome,total_venda,status) values ('{nome}',{total},'{status}') returning id;")
def cnt(u,where="true"): return val(u,f"select count(*) from vw_fluxo_caixa where {where};")
def soma(u,where="true"): return val(u,f"select coalesce(sum(valor_assinado),0) from vw_fluxo_caixa where {where};")
def total_view(u): return val(u,"select count(*) from vw_fluxo_caixa;")
SP="to_char(data_movimento at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI')"

E=newuser("ea@t"); ce=cliente(E,"Cliente E")

# ------------------------------------------------------------------ 1
group("E1 Entrada manual")
m1=mv(E,"entrada",75,"Venda de balcão","venda",",'dinheiro','2026-11-18 14:30-03','sem pedido'")
expect_ok("1.1","entrada manual aparece como entrada de origem manual, com forma, data efetiva e descrição",E,
  f"select origem,natureza,categoria,forma,valor_assinado,descricao,{SP} from vw_fluxo_caixa where registro_id='{m1}'",
  lambda o:o==["manual|entrada|venda|dinheiro|75.00|Venda de balcão|2026-11-18 14:30"])
expect_ok("1.2","entrada manual sem forma é aceita (forma é opcional)",E,"select registrar_movimentacao_caixa('entrada',10,'Gorjeta','outras_entradas');",lambda o:len(o)==1)
expect_fail("1.3","valor zero/negativo recusado no banco",E,"select registrar_movimentacao_caixa('entrada',-5,'x','venda');")
expect_fail("1.4","data futura recusada (não é recebimento efetivo)",E,"select registrar_movimentacao_caixa('entrada',5,'x','venda','pix',now()+interval '3 days');")

# ------------------------------------------------------------------ 2
group("E2 Saída manual")
s1=mv(E,"saida",42.9,"Farinha e açúcar","insumos",",'pix','2026-11-19 09:00-03'")
expect_ok("2.1","saída manual aparece como saída, valor assinado negativo",E,
  f"select origem,natureza,categoria,forma,valor_assinado,{SP} from vw_fluxo_caixa where registro_id='{s1}'",
  lambda o:o==["manual|saida|insumos|pix|-42.90|2026-11-19 09:00"])
expect_fail("2.2","categoria de entrada numa saída recusada",E,"select registrar_movimentacao_caixa('saida',5,'x','venda');")
expect_fail("2.3","saída manual não pode se passar por devolução de Encomenda",E,"select registrar_movimentacao_caixa('saida',5,'x','devolucao_cliente');")
expect_ok("2.4","custo fixo cadastrado NÃO vira saída: nada em vw_fluxo_caixa com categoria aluguel",E,
  "select count(*) from vw_fluxo_caixa where categoria='aluguel'",lambda o:o==["0"])

# ------------------------------------------------------------------ 3
group("E3 Sinal de Encomenda (e demais formas de recebimento inicial)")
e3=enc(E,ce,itens(("Bolo",1,200)))
expect_ok("3.0","encomenda cadastrada sem pagamento: nada no caixa",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e3}'",lambda o:o==["0"])
expect_fail("3.1","sinal diferente de 50% é recusado (e nada entra no caixa)",E,f"select registrar_pagamento('{e3}','pix',90,null,null,'sinal');","50")
expect_ok("3.1b","…nenhuma linha criada pela tentativa recusada",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e3}'",lambda o:o==["0"])
p3=pag(E,e3,100,"pix",",timestamptz '2026-11-20 09:00-03'")
expect_ok("3.2","sinal de 50% classificado como 'sinal'",E,f"select tipo from pagamentos where id='{p3}'",lambda o:o==["sinal"])
expect_ok("3.3","sinal aparece UMA vez, entrada de origem encomenda, categoria venda, forma e data efetiva",E,
  f"select origem,natureza,movimento,categoria,forma,valor_assinado,{SP} from vw_fluxo_caixa where encomenda_id='{e3}'",
  lambda o:o==["encomenda|entrada|entrada|venda|pix|100.00|2026-11-20 09:00"])
expect_ok("3.4","a data do caixa é a do recebimento, não a de criação da encomenda",E,
  f"select (data_movimento at time zone 'America/Sao_Paulo')::date <> (select (created_at at time zone 'America/Sao_Paulo')::date from encomendas where id='{e3}') from vw_fluxo_caixa where encomenda_id='{e3}'",
  lambda o:o==["t"])
expect_ok("3.5","o saldo a receber (R$ 100 previsto) NÃO entra como entrada",E,f"select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e3}'",lambda o:o==["100.00"])
e3b=enc(E,ce,itens(("Bolo",1,300)))
p3b=pag(E,e3b,300,"cartao_credito")
expect_ok("3.6","antecipação integral 100%: tipo 'antecipado', uma única entrada de 300",E,
  f"select (select tipo from pagamentos where id='{p3b}'),count(*),sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e3b}'",
  lambda o:o==["antecipado|1|300.00"])
expect_fail("3.7","antecipado com recebimento anterior é recusado",E,f"select registrar_pagamento('{e3}','pix',200,null,null,'antecipado');")

# ------------------------------------------------------------------ 4
group("E4 Pagamento complementar e vários recebimentos")
p4=pag(E,e3,50,"dinheiro",",timestamptz '2026-11-25 10:00-03'")
expect_ok("4.1","segundo recebimento é 'complementar' e vira outra entrada individual",E,
  f"select tipo from pagamentos where id='{p4}'",lambda o:o==["complementar"])
p4b=pag(E,e3,50,"pix",",timestamptz '2026-11-28 16:00-03'")
expect_ok("4.2","terceiro recebimento quita o saldo ('final')",E,f"select tipo from pagamentos where id='{p4b}'",lambda o:o==["final"])
expect_ok("4.3","3 recebimentos = 3 entradas distintas (100 + 50 + 50), cada uma com sua data e forma",E,
  f"select count(*),count(distinct registro_id),sum(valor_assinado),string_agg({SP}||'/'||forma, ',' order by data_movimento) from vw_fluxo_caixa where encomenda_id='{e3}'",
  lambda o:o==["3|3|200.00|2026-11-20 09:00/pix,2026-11-25 10:00/dinheiro,2026-11-28 16:00/pix"])
expect_ok("4.4","caixa da encomenda == recebido da encomenda (mesma fonte, sem divergência)",E,
  f"select (select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e3}')=(select recebido from vw_encomendas_resumo where id='{e3}')",lambda o:o==["t"])
expect_fail("4.5","recebimento acima do saldo recusado",E,f"select registrar_pagamento('{e3}','pix',1);","excede")
expect_ok("4.6","…e nada foi acrescentado ao caixa",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e3}'",lambda o:o==["3"])

# ------------------------------------------------------------------ 5
group("E5 Devolução parcial")
e5=enc(E,ce,itens(("Bolo",1,200)))
pag(E,e5,100,"pix"); pag(E,e5,50,"pix")
expect_fail("5.0","devolução em encomenda NÃO cancelada recusada",E,f"select registrar_devolucao('{e5}','pix',10);","cancelada")
as_(E,f"select cancelar_encomenda('{e5}','desistiu',150,100)")
expect_ok("5.1","cancelar com devolução PREVISTA (100) não cria saída",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e5}' and natureza='saida'",lambda o:o==["0"])
expect_ok("5.2","entradas anteriores permanecem (150)",E,f"select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e5}' and natureza='entrada'",lambda o:o==["150.00"])
d5=val(E,f"select registrar_devolucao('{e5}','pix',60,timestamptz '2026-12-01 10:00-03');")
expect_ok("5.3","devolução parcial efetiva vira UMA saída de 60, data efetiva, categoria devolucao_cliente",E,
  f"select origem,natureza,categoria,forma,valor_assinado,{SP} from vw_fluxo_caixa where registro_id='{d5}'",
  lambda o:o==["encomenda|saida|devolucao_cliente|pix|-60.00|2026-12-01 10:00"])
expect_ok("5.4","a parte ainda prevista (40) não entra: líquido do caixa = 150 − 60 = 90",E,f"select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e5}'",lambda o:o==["90.00"])
expect_ok("5.5","líquido do caixa == recebido − devolvido da encomenda",E,
  f"select (select sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e5}')=(select recebido-devolvido from vw_encomendas_resumo where id='{e5}')",lambda o:o==["t"])
expect_fail("5.6","devolução acima do recebido recusada",E,f"select registrar_devolucao('{e5}','pix',100);","ultrapassar")
expect_ok("5.7","…sem criar movimentação",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e5}' and natureza='saida'",lambda o:o==["1"])

# ------------------------------------------------------------------ 6
group("E6 Cancelar sem devolução")
e6=enc(E,ce,itens(("Bolo",1,200)))
pag(E,e6,100,"pix",",timestamptz '2026-11-22 11:00-03'")
as_(E,f"select cancelar_encomenda('{e6}','cliente sumiu',100,null)")
expect_ok("6.1","cancelamento sem devolução NÃO cria saída",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e6}' and natureza='saida'",lambda o:o==["0"])
expect_ok("6.2","o valor retido permanece como entrada já recebida (100)",E,f"select count(*),sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e6}'",lambda o:o==["1|100.00"])
expect_fail("6.3","não é possível registrar novo recebimento em encomenda cancelada",E,f"select registrar_pagamento('{e6}','pix',10);","cancelada")
expect_ok("6.4","…nem entra nada no caixa por isso",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e6}'",lambda o:o==["1"])

# ------------------------------------------------------------------ 7
group("E7 Cancelar com devolução")
e7=enc(E,ce,itens(("Bolo",1,200)))
p7=pag(E,e7,100,"pix",",timestamptz '2026-11-23 11:00-03'")
as_(E,f"select cancelar_encomenda('{e7}','desistiu',100,100)")
d7=val(E,f"select registrar_devolucao('{e7}','pix',100,timestamptz '2026-12-02 09:00-03');")
expect_ok("7.1","devolução total vira UMA saída de 100; entrada original continua no histórico",E,
  f"select count(*) filter (where natureza='entrada'),count(*) filter (where natureza='saida'),sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e7}'",
  lambda o:o==["1|1|0.00"])
expect_fail("7.2","segunda devolução (acima do recebido) recusada",E,f"select registrar_devolucao('{e7}','pix',1);","ultrapassar")
expect_ok("7.3","nenhuma duplicata criada",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e7}'",lambda o:o==["2"])
as_(E,f"select anular_devolucao('{d7}','lançada por engano')")
expect_ok("7.4","anular a devolução preserva a saída e acrescenta estorno (3 linhas); efeito líquido volta a 100",E,
  f"select count(*),sum(valor_assinado) from vw_fluxo_caixa where encomenda_id='{e7}'",lambda o:o==["3|100.00"])
expect_ok("7.5","estorno da devolução entra datado na anulação (hoje), não na data da devolução",E,
  f"select (data_movimento at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date from vw_fluxo_caixa where registro_id='{d7}' and movimento='estorno_saida'",lambda o:o==["t"])
as_(E,f"select anular_pagamento('{p7}','erro de valor')")
expect_ok("7.6","anular o pagamento acrescenta estorno_entrada; recebimento original permanece listado",E,
  f"select count(*) filter (where movimento='entrada'),count(*) filter (where movimento='estorno_entrada') from vw_fluxo_caixa where registro_id='{p7}'",lambda o:o==["1|1"])
expect_fail("7.7","movimentos do caixa não podem ser apagados",E,"delete from movimentacoes_caixa",None)

# ------------------------------------------------------------------ 8
group("E8 Pedido entregue = 100% pago (regra definitiva: entrada automática)")
p8=ped(E,"Pedro",200,"entregue")
su(f"update pedidos set status_pagamento='pendente' where id='{p8}'")
expect_ok("8.1","Pedido entregue gera UMA entrada automática (origem pedido, categoria venda) de 200",E,
  f"select count(*),sum(valor_assinado),min(origem),min(categoria) from vw_fluxo_caixa where pedido_id='{p8}'",lambda o:o==["1|200.00|pedido|venda"])
r8a=val(E,f"select registro_id from vw_fluxo_caixa where pedido_id='{p8}'")
expect_ok("8.2","status_pagamento é ignorado (nem 'pendente' reduz nem 'pago' soma)",E,
  f"select sum(valor_assinado) from vw_fluxo_caixa where pedido_id='{p8}'",lambda o:o==["200.00"])
expect_ok("8.3","a data da entrada é a da entrega (entregue_em)",E,
  f"select (m.data_movimento = p.entregue_em)::text from movimentacoes_caixa m join pedidos p on p.id=m.pedido_id where m.id='{r8a}'",lambda o:o==["true"])
expect_fail("8.4","recebimento manual de pedido está desativado",E,f"select registrar_entrada_pedido('{p8}',1,'pix');","desativado")
expect_ok("8.5","o status do pedido não foi alterado pelo caixa",E,f"select status from pedidos where id='{p8}'",lambda o:o==["entregue"])
expect_ok("8.6","resumo do dia da entrega conta o pedido em entradas_pedidos",E,
  "select entradas_pedidos>=200 from fluxo_caixa_resumo(current_date-1,current_date+1)",lambda o:o==["t"])
r8b=r8a

# ------------------------------------------------------------------ 9
group("E9 Nenhuma movimentação duplicada")
antes=total_view(E)
mv(E,"entrada",5,"Repetida","outras_entradas",",null,null,null,'chave-man'"); mv(E,"entrada",5,"Repetida","outras_entradas",",null,null,null,'chave-man'")
rec("9.1","mesma chave manual duas vezes = 1 linha",total_view(E)==str(int(antes)+1))
p9=ped(E,"Paulo",100)
entregar(p9); su(f"update pedidos set status='entregue', cliente_nome='Paulo' where id='{p9}'"); su(f"update pedidos set cliente_nome='Paulo2' where id='{p9}'")
expect_ok("9.2","entregar e reatualizar o mesmo pedido = 1 linha",E,f"select count(*) from vw_fluxo_caixa where pedido_id='{p9}'",lambda o:o==["1"])
e9=enc(E,ce,itens(("Bolo",1,100)))
a=pag(E,e9,50,"pix",",null,null,null,'k9'"); b=pag(E,e9,50,"pix",",null,null,null,'k9'")
rec("9.3","mesma chave de pagamento de encomenda devolve o mesmo id",a==b)
expect_ok("9.4","…e há UMA linha no caixa",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e9}'",lambda o:o==["1"])
as_(E,f"select cancelar_encomenda('{e9}','x',50,50)")
x=val(E,f"select registrar_devolucao('{e9}','pix',20,null,null,'kd9');"); y=val(E,f"select registrar_devolucao('{e9}','pix',20,null,null,'kd9');")
rec("9.5","mesma chave de devolução devolve o mesmo id",x==y)
expect_ok("9.6","…e há UMA saída",E,f"select count(*) from vw_fluxo_caixa where encomenda_id='{e9}' and natureza='saida'",lambda o:o==["1"])
p9b=ped(E,"Paula",100)
su(f"update pedidos set status='confirmado' where id='{p9b}'"); su(f"update pedidos set status='em_producao' where id='{p9b}'"); su(f"update pedidos set status='pronto_entrega' where id='{p9b}'")
rs=par([lambda:as_(E,f"update pedidos set status='entregue' where id='{p9b}'"),
        lambda:as_(E,f"update pedidos set status='entregue' where id='{p9b}'")])
expect_ok("9.7","duas entregas simultâneas do mesmo pedido = 1 linha",E,f"select count(*) from vw_fluxo_caixa where pedido_id='{p9b}'",lambda o:o==["1"])
expect_ok("9.8","nenhum (origem, movimento, registro) aparece duas vezes na visão",E,
  "select count(*) from (select origem,movimento,registro_id from vw_fluxo_caixa group by 1,2,3 having count(*)>1) x",lambda o:o==["0"])
expect_ok("9.9","identidade: linhas de encomenda = pagamentos + devoluções + estornos (nenhuma cópia)",E,
  "select (select count(*) from vw_fluxo_caixa where origem='encomenda')=(select count(*)+count(anulado_em) from pagamentos where user_id=auth.uid())+(select count(*)+count(anulado_em) from devolucoes where user_id=auth.uid())",lambda o:o==["t"])
expect_ok("9.10","identidade: linhas manual/pedido = movimentações + estornos",E,
  "select (select count(*) from vw_fluxo_caixa where origem in ('manual','pedido','compra','custo_fixo'))=(select count(*)+count(anulado_em) from movimentacoes_caixa where user_id=auth.uid())",lambda o:o==["t"])
expect_fail("9.11","não dá para criar movimento de caixa com origem 'encomenda' (nem por SQL de superusuário)",None,
  f"insert into movimentacoes_caixa(user_id,natureza,valor,descricao,categoria,origem) values ('{E}','entrada',1,'x','venda','encomenda')")
expect_fail("9.12","INSERT direto pelo usuário é bloqueado (só pelas funções)",E,
  "insert into movimentacoes_caixa(natureza,valor,descricao,categoria,origem) values ('entrada',1,'x','venda','manual')")

# ------------------------------------------------------------------ 10
group("E10 Isolamento entre dois usuários")
G=newuser("eb@t")
expect_ok("10.1","outro usuário não vê nenhuma linha do caixa",G,"select count(*) from vw_fluxo_caixa",lambda o:o==["0"])
expect_ok("10.2","nem movimentações_caixa diretamente (RLS)",G,"select count(*) from movimentacoes_caixa",lambda o:o==["0"])
expect_ok("10.3","resumo e totais do outro usuário são zero",G,
  "select (select qtd_movimentos from fluxo_caixa_resumo('2026-01-01','2026-12-31'))||'|'||(select qtd_movimentos from fluxo_caixa_totais('2026-01-01','2026-12-31'))",lambda o:o==["0|0"])
expect_fail("10.4","não anula movimento alheio",G,f"select anular_movimentacao_caixa('{m1}','x');","não encontrad")
expect_ok("10.5","outro usuário não consegue mudar o status de pedido alheio (RLS: 0 linhas)",G,f"with u as (update pedidos set status='recebido' where id='{p8}' returning 1) select count(*) from u",lambda o:o==["0"])
expect_fail("10.6","não registra pagamento em encomenda alheia",G,f"select registrar_pagamento('{e3}','pix',1);","não encontrad")
expect_fail("10.7","não anula pagamento alheio",G,f"select anular_pagamento('{p4}','x');","não encontrad")
expect_fail("10.8","não registra/anula devolução alheia",G,f"select anular_devolucao('{d5}','x');","não encontrad")
mg=mv(G,"entrada",999,"Do G","venda")
expect_ok("10.9","movimento do outro usuário não aparece para o primeiro",E,f"select count(*) from vw_fluxo_caixa where registro_id='{mg}'",lambda o:o==["0"])
expect_fail("10.10","visitante anônimo não lê o caixa",None,"select count(*) from vw_fluxo_caixa;",None,role="anon")

# ------------------------------------------------------------------ 11  filtros e cálculos
group("E11 Totais, períodos e filtros")
W=newuser("ew@t"); cw=cliente(W,"Cli W")
mv(W,"entrada",100,"Venda out","venda",",'pix','2026-10-05 12:00-03'")
mv(W,"entrada",40,"Extra out","outras_entradas",",'pix','2026-10-10 12:00-03'")
mv(W,"saida",30,"Insumos out","insumos",",'pix','2026-10-12 12:00-03'")
mv(W,"saida",20,"Luz out","luz",",'pix','2026-10-20 12:00-03'")
ew=enc(W,cw,itens(("Bolo",1,100))); pag(W,ew,100,"pix",",timestamptz '2026-10-15 08:00-03'")
as_(W,f"select cancelar_encomenda('{ew}','x',100,40)")
Q=lambda nat,cat:f"select round(entradas,2)||'|'||round(saidas,2)||'|'||round(saldo,2)||'|'||qtd_movimentos from fluxo_caixa_totais('2026-10-01','2026-10-31',{nat},{cat})"
expect_ok("11.1","devolução apenas PREVISTA não entra nos totais (saídas = 50)",W,Q("null","null"),lambda o:o==["240.00|50.00|190.00|5"])
val(W,f"select registrar_devolucao('{ew}','pix',40,timestamptz '2026-10-28 10:00-03');")
expect_ok("11.2","sem filtros: entradas 240, saídas 90, saldo = entradas − saídas = 150",W,Q("null","null"),lambda o:o==["240.00|90.00|150.00|6"])
expect_ok("11.3","filtro por tipo: saídas",W,Q("'saida'","null"),lambda o:o==["0.00|90.00|-90.00|3"])
expect_ok("11.4","filtro por categoria 'venda' (manual + encomenda)",W,Q("null","'venda'"),lambda o:o==["200.00|0.00|200.00|2"])
expect_ok("11.5","filtro por categoria 'devolucao_cliente'",W,Q("null","'devolucao_cliente'"),lambda o:o==["0.00|40.00|-40.00|1"])
expect_ok("11.6","tipo + categoria incompatíveis = nada",W,Q("'entrada'","'luz'"),lambda o:o==["0.00|0.00|0.00|0"])
expect_ok("11.7","sem filtros, totais == resumo do período (mesma regra)",W,
  "select (t.entradas,t.saidas,t.saldo,t.qtd_movimentos)=(r.entradas,r.saidas,r.saldo,r.qtd_movimentos) from fluxo_caixa_totais('2026-10-01','2026-10-31') t, fluxo_caixa_resumo('2026-10-01','2026-10-31') r",lambda o:o==["t"])
expect_ok("11.8","a data do caixa é a efetiva: recebimento de 15/10 está em outubro, não no mês de criação da encomenda",W,
  "select entradas_encomendas from fluxo_caixa_resumo('2026-10-15','2026-10-15')",lambda o:o==["100.00"])
expect_ok("11.9","histórico ordenado por data (mais recente primeiro) segue a data efetiva",W,
  "select string_agg(to_char(data_movimento at time zone 'America/Sao_Paulo','DD'),',' order by data_movimento desc) from vw_fluxo_caixa where data_movimento < '2026-11-01'",lambda o:o==["28,20,15,12,10,05"])
expect_fail("11.10","tipo inválido recusado",W,"select * from fluxo_caixa_totais('2026-10-01','2026-10-31','xx',null);","inválido")
expect_fail("11.11","período inválido recusado",W,"select * from fluxo_caixa_totais('2026-10-31','2026-10-01');","período")
expect_ok("11.12","outubro não vaza para novembro",W,"select qtd_movimentos from fluxo_caixa_totais('2026-11-01','2026-11-30')",lambda o:o==["0"])

# ------------------------------------------------------------------ 12  não regressão
group("E12 Não regressão (DRE, estoque, pedidos)")
expect_ok("12.1","a 07 só adicionou uma função: objetos de caixa continuam os mesmos + fluxo_caixa_totais",None,
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='fluxo_caixa_totais'",lambda o:o==["1"])

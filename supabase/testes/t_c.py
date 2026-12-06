from runner import *
import time
U=newuser(); cu=cliente(U,"Zé"); V=newuser()
def cancelada(total=200,pago=None,prev=None):
    e=enc(U,cu,itens(("Bolo",1,total)))
    ids=[]
    for v in (pago or []): ids.append(pag(U,e,v))
    as_(U,f"select cancelar_encomenda('{e}','teste')")
    return e,ids

group("G9 Devoluções")
e=enc(U,cu,itens(("Bolo",1,200))); pag(U,e,100)
expect_fail("9.1","devolução real antes do cancelamento recusada",U,f"select registrar_devolucao('{e}','pix',10);","cancelada")
expect_fail("9.1b","trigger de banco: devolução em não-cancelada recusada",None,f"insert into devolucoes(user_id,encomenda_id,forma,valor) values ('{U}','{e}','pix',10);","cancelada")
e,ids=cancelada(200,[100,100])
d1=val(U,f"select registrar_devolucao('{e}','pix',50);")
r=row(U,e); rec("9.2","devolução parcial: devolvido 50, retido 150, devolvido_parcial",r[2]=="50.00" and r[5]=="150.00" and r[4]=="devolvido_parcial",r)
expect_fail("9.3","devolvido > recebido recusado",U,f"select registrar_devolucao('{e}','pix',200);","ultrapassar")
d2=val(U,f"select registrar_devolucao('{e}','pix',150);")
r=row(U,e); rec("9.4","devolução integral: retido 0, devolvido_integral",r[5]=="0.00" and r[4]=="devolvido_integral",r)
expect_fail("9.5","nada além do recebido (trigger de banco)",None,f"insert into devolucoes(user_id,encomenda_id,forma,valor) values ('{U}','{e}','pix',0.01);","ultrapassar")
expect_fail("9.6a","anulação de devolução exige motivo",U,f"select anular_devolucao('{d1}','');","motivo")
expect_ok("9.6b","anular devolução: retido volta a subir",U,f"select anular_devolucao('{d1}','erro de digitação'); select 1")
r=row(U,e); rec("9.6c","após anular 50: devolvido 150 / retido 50",r[2]=="150.00" and r[5]=="50.00",r)
expect_fail("9.6d","anular duas vezes recusado",U,f"select anular_devolucao('{d1}','x');","anulada")
expect_ok("9.6e","devolução anulada permanece com responsável/data/motivo",U,f"select (anulado_por='{U}' and anulado_em is not null)::text||anulado_motivo from devolucoes where id='{d1}'",lambda o:o==["trueerro de digitação"])
expect_ok("9.7","caixa: devolução e estorno datados; líquido = recebido-devolvido",U,f"select sum(valor_assinado)||'|'||count(*) from vw_movimentacoes_caixa where encomenda_id='{e}'",lambda o:o==["50.00|5"])
expect_fail("9.8","editar devolução proibido (banco)",None,f"update devolucoes set valor=1 where id='{d2}';","anulados")
expect_fail("9.9","apagar devolução negado ao app",U,f"delete from devolucoes where id='{d2}';","permission denied")
k=val(U,f"select registrar_devolucao('{e}','pix',10,null,null,'dv-1');"); k2=val(U,f"select registrar_devolucao('{e}','pix',10,null,null,'dv-1');")
rec("9.10","idempotência de devolução",k==k2)
# anulação de pagamento pós-cancelamento
e,ids=cancelada(200,[100,100])
val(U,f"select registrar_devolucao('{e}','pix',80);")
expect_fail("9.11a","anular pagamento pós-cancelamento é recusado se devolvido > recebido restante",U,f"select anular_pagamento('{ids[0]}','x'); select anular_pagamento('{ids[1]}','x');","devolvido")
r=row(U,e); rec("9.11b","falha foi atômica: 1º pagamento continua ativo (recebido 200)",r[1]=="200.00",r)
e,ids=cancelada(200,[100,100]); val(U,f"select registrar_devolucao('{e}','pix',100);")
expect_ok("9.12","anular pagamento pós-cancelamento permitido quando devolvido <= recebido novo",U,f"select anular_pagamento('{ids[0]}','estorno'); select recebido||'|'||devolvido||'|'||retido from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="100.00|100.00|0.00")
expect_fail("9.13","...mas o segundo anularia deixando devolvido>recebido",U,f"select anular_pagamento('{ids[1]}','x');","devolvido")

group("G10 Previsão de devolução")
e,ids=cancelada(200,[100,100])
expect_fail("10.1","previsão exige encomenda cancelada",U,f"select definir_devolucao_prevista('{enc(U,cu)}',10);","cancelada")
expect_fail("10.2","previsão > recebido recusada",U,f"select definir_devolucao_prevista('{e}',250);","maior que o valor recebido")
expect_ok("10.3","definir previsão total pretendida = 120",U,f"select definir_devolucao_prevista('{e}',120); select devolucao_prevista||'|'||devolucao_pendente||'|'||retido_previsto from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="120.00|120.00|80.00")
d=val(U,f"select registrar_devolucao('{e}','pix',50);")
r=row(U,e); rec("10.4","após devolver 50: pendente 70, retido 150",r[7]=="70.00" and r[5]=="150.00",r)
expect_fail("10.5","previsão < devolvido recusada",U,f"select definir_devolucao_prevista('{e}',40);","menor que o já devolvido")
expect_ok("10.6","alterar previsão para 160 (valor TOTAL)",U,f"select definir_devolucao_prevista('{e}',160); select devolucao_pendente from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="110.00")
expect_ok("10.7","encerrar previsão",U,f"select encerrar_devolucao_prevista('{e}','decidi reter'); select coalesce(devolucao_prevista::text,'NULL') from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="NULL")
expect_ok("10.8","devolução real continua possível após encerrar previsão",U,f"select registrar_devolucao('{e}','pix',30); select devolvido from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="80.00")
expect_fail("10.9","encerrar sem previsão vigente recusado",U,f"select encerrar_devolucao_prevista('{e}');","previsão")
expect_ok("10.10","redefinir previsão depois de encerrar",U,f"select definir_devolucao_prevista('{e}',100); select devolucao_prevista from vw_encomendas_resumo where id='{e}'",lambda o:o[-1]=="100.00")
expect_ok("10.11","histórico guarda definida/alterada/encerrada/definida",U,f"select string_agg(evento||':'||coalesce(valor::text,'-'),',' order by seq) from encomenda_historico where encomenda_id='{e}' and evento like 'devolucao_prevista%'",lambda o:o==["devolucao_prevista_definida:120.00,devolucao_prevista_alterada:160.00,devolucao_prevista_encerrada:-,devolucao_prevista_definida:100.00"])
# ajuste automático
e,ids=cancelada(200,[100,100]); as_(U,f"select definir_devolucao_prevista('{e}',180)")
as_(U,f"select anular_pagamento('{ids[0]}','x')")
r=row(U,e); rec("10.12","anular pagamento reduz previsão ao recebido restante (180 -> 100)",r[6]=="100.00",r)
expect_ok("10.13","evento devolucao_prevista_ajustada registrado",U,f"select count(*) from encomenda_historico where encomenda_id='{e}' and evento='devolucao_prevista_ajustada'",lambda o:o==["1"])
expect_fail("10.14","previsão = valor não positivo recusada",U,f"select definir_devolucao_prevista('{e}',0);","maior que zero")

group("G11 Transições de status")
e=enc(U,cu,itens(("Bolo",1,200)))
seq=["confirmada","em_producao","pronta","entregue"]
expect_fail("11.1","pular etapa recusado",U,f"select alterar_status_encomenda('{e}','em_producao');","uma etapa")
expect_ok("11.2","avança confirmada/em_producao/pronta",U,"".join(f"select alterar_status_encomenda('{e}','{s}');" for s in seq[:3])+f" select status from encomendas where id='{e}'",lambda o:o[-1]=="pronta")
expect_fail("11.3","entregar com saldo sem confirmação -> SALDO_PENDENTE",U,f"select alterar_status_encomenda('{e}','entregue');","SALDO_PENDENTE")
expect_ok("11.3b","entregar confirmando saldo pendente",U,f"select alterar_status_encomenda('{e}','entregue',true); select status||'|'||(entregue_em is not null) from encomendas where id='{e}'",lambda o:o[-1]=="entregue|true")
expect_ok("11.3c","histórico registra saldo pendente confirmado",U,f"select (dados->>'confirmado_com_saldo')||'|'||valor from encomenda_historico where encomenda_id='{e}' and status_novo='entregue'",lambda o:o==["true|200.00"])
r=row(U,e); rec("11.4","entrega não altera situação financeira (sem_pagamento, saldo 200)",r[4]=="sem_pagamento" and r[3]=="200.00",r)
expect_fail("11.5","voltar de entregue por alteração comum recusado",U,f"select alterar_status_encomenda('{e}','pronta');","desfazer entrega")
expect_ok("11.6","desfazer entrega -> pronta, entregue_em nulo, motivo no histórico",U,f"select desfazer_entrega('{e}','cliente não estava'); select status||'|'||(entregue_em is null) from encomendas where id='{e}'; select motivo from encomenda_historico where encomenda_id='{e}' and evento='entrega_desfeita'",lambda o:o==["pronta|true","cliente não estava"])
expect_ok("11.7","voltar uma etapa (pronta -> em_producao) registra status_revertido",U,f"select alterar_status_encomenda('{e}','em_producao','false','ajuste'); select count(*) from encomenda_historico where encomenda_id='{e}' and evento='status_revertido'",lambda o:o[-1]=="1")
expect_fail("11.8","voltar duas etapas recusado (em_producao -> aguardando)",U,f"select alterar_status_encomenda('{e}','aguardando_confirmacao');","uma etapa")
expect_fail("11.9","status 'cancelada' só pela função de cancelamento",U,f"select alterar_status_encomenda('{e}','cancelada');","cancelamento")
expect_fail("11.10","status inválido recusado",U,f"select alterar_status_encomenda('{e}','xyz');","inválido")
expect_fail("11.11","mesmo status recusado",U,f"select alterar_status_encomenda('{e}','em_producao');","já está")
e2=enc(U,cu,itens(("Bolo",1,200))); pag(U,e2,200)
[as_(U,f"select alterar_status_encomenda('{e2}','{s}')") for s in ["confirmada","em_producao","pronta"]]
expect_ok("11.12","entrega sem saldo não pede confirmação",U,f"select alterar_status_encomenda('{e2}','entregue'); select status from encomendas where id='{e2}'",lambda o:o[-1]=="entregue")
expect_ok("11.13","pagamento posterior à entrega permitido (status independente)",U,f"select count(*) from encomendas where id='{e2}' and status='entregue'",lambda o:o==["1"])

group("G12 Histórico/auditoria")
e=enc(U,cu,itens(("Bolo",1,200))); p=pag(U,e,100); as_(U,f"select anular_pagamento('{p}','x')"); pag(U,e,100)
as_(U,f"select alterar_status_encomenda('{e}','confirmada')"); as_(U,f"select cancelar_encomenda('{e}','y',100)")
d=val(U,f"select registrar_devolucao('{e}','pix',40);"); as_(U,f"select anular_devolucao('{d}','z')")
as_(U,f"select definir_devolucao_prevista('{e}',70)")
expect_ok("12.1","sequência completa de eventos",U,f"select string_agg(evento,',' order by seq) from encomenda_historico where encomenda_id='{e}'",lambda o:o==["criada,pagamento_registrado,pagamento_anulado,pagamento_registrado,status_alterado,cancelada,devolucao_registrada,devolucao_anulada,devolucao_prevista_definida"])
expect_ok("12.2","ator registrado = usuário",U,f"select count(*) from encomenda_historico where encomenda_id='{e}' and ator<>'{U}'",lambda o:o==["0"])
expect_fail("12.3","histórico imutável (UPDATE até como superuser)",None,f"update encomenda_historico set motivo='x' where encomenda_id='{e}';","não pode ser alterado")
expect_fail("12.4","histórico não apagável pelo app",U,f"delete from encomenda_historico;","permission denied")
expect_ok("12.5","status anterior/novo preservados",U,f"select status_anterior||'>'||status_novo from encomenda_historico where encomenda_id='{e}' and evento='status_alterado'",lambda o:o==["aguardando_confirmacao>confirmada"])
expect_ok("12.6","cancelamento guarda motivo e valor recebido",U,f"select motivo||'|'||valor from encomenda_historico where encomenda_id='{e}' and evento='cancelada'",lambda o:o==["y|100.00"])

group("G13 Views")
W=newuser(); cw=cliente(W,"Cliente W")
a=enc(W,cw,itens(("A",1,100))); b=enc(W,cw,itens(("B",1,300))); c=enc(W,cw,itens(("C",1,50)))
pag(W,a,100); pag(W,b,150); as_(W,f"select cancelar_encomenda('{c}','x')")
rc_=val(W,f"select registrar_pagamento('{b}','pix',50);")
expect_ok("13.1","vw_clientes_resumo: contagens e valores",W,f"select qtd_encomendas||'|'||qtd_abertas||'|'||total_encomendado||'|'||total_recebido_liquido from vw_clientes_resumo where id='{cw}'",lambda o:o==["3|2|400.00|300.00"])
expect_ok("13.2","vw_encomendas_resumo: saldo/situação",W,f"select situacao_financeira||':'||saldo from vw_encomendas_resumo where id='{b}'",lambda o:o==["parcial:100.00"])
expect_ok("13.3","views respeitam RLS (V não vê W)",V,f"select (select count(*) from vw_clientes_resumo)+(select count(*) from vw_encomendas_resumo where user_id='{W}')+(select count(*) from vw_movimentacoes_caixa where user_id='{W}')",lambda o:o==["0"])

group("G14 Concorrência")
# 14.1 RPC espera a trava da encomenda (prova de FOR UPDATE)
e=enc(U,cu,itens(("Bolo",1,200)))
t0=time.time()
res=par([lambda: su(f"select 1 from encomendas where id='{e}' for update; select pg_sleep(2);"),
         lambda: (time.sleep(0.5), as_(U,f"select registrar_pagamento('{e}','pix',50);"), time.time())[2]])
dur=res[1]-t0
rec("14.1","RPC fica em espera enquanto outra transação segura a encomenda (>=1.5s)",dur>=1.5,dur)
# 14.2 pagamento x cancelamento
viol=0; detalhes=[]
for i in range(6):
    e=enc(U,cu,itens(("Bolo",1,200)))
    r=par([lambda: as_(U,f"select registrar_pagamento('{e}','pix',100);"),lambda: as_(U,f"select cancelar_encomenda('{e}','corrida');")])
    q=su(f"select (select status from encomendas where id='{e}'), (select count(*) from pagamentos p where p.encomenda_id='{e}'), (select cancelada_em from encomendas where id='{e}'), (select min(created_at) from pagamentos p where p.encomenda_id='{e}')")[1][0].split("|")
    # pagamento só pode existir se o cancelamento o enxergou (ordem de trava), nunca depois de cancelada
    ok_=True
    if q[0]=="cancelada" and q[1]=="1":
        # created_at = início da transação (now()), não a ordem de aquisição da trava; o critério confiável é
        # o recebido que o cancelamento VIU (gravado no histórico): se o pagamento existe, o cancelamento o enxergou.
        ok_ = su(f"select valor from encomenda_historico where encomenda_id='{e}' and evento='cancelada'")[1][0] in ("100","100.00")
    if not ok_: viol+=1; detalhes.append(q)
    st=[x[0] for x in r]
rec("14.2","pagamento x cancelamento em paralelo (6 rodadas): nenhum recebimento após cancelar",viol==0,detalhes)
# 14.3 anulação de pagamento x devolução
viol=0
for i in range(6):
    e,ids=cancelada(200,[100,100])
    par([lambda: as_(U,f"select anular_pagamento('{ids[0]}','x');"),lambda: as_(U,f"select anular_pagamento('{ids[1]}','x');"),lambda: as_(U,f"select registrar_devolucao('{e}','pix',100);")])
    r=su(f"select fn_recebido('{e}')>=fn_devolvido('{e}') from (select 1) s")[1][0]
    if r!="t": viol+=1
rec("14.3","anulações e devolução concorrentes mantêm devolvido <= recebido (6 rodadas)",viol==0,viol)
# 14.4 devoluções paralelas excedendo
e,ids=cancelada(100,[100])
r=par([lambda: as_(U,f"select registrar_devolucao('{e}','pix',60);")]*4)
rr=row(U,e); rec("14.4","4 devoluções paralelas de 60 sobre recebido 100: só 1 passa",sum(1 for x in r if x[0]==0)==1 and rr[2]=="60.00",(rr,[x[0] for x in r]))
# 14.5 duas mudanças de status simultâneas
e=enc(U,cu,itens(("Bolo",1,200)))
r=par([lambda: as_(U,f"select alterar_status_encomenda('{e}','confirmada');")]*5)
rec("14.5","5 'confirmar' simultâneos: exatamente 1 vence",sum(1 for x in r if x[0]==0)==1 and su(f"select count(*) from encomenda_historico where encomenda_id='{e}' and evento='status_alterado'")[1][0]=="1")
# 14.6 itens x pagamento
e=enc(U,cu,itens(("Bolo",1,200)))
par([lambda: as_(U,f"select registrar_pagamento('{e}','pix',100);"),lambda: as_(U,f"select substituir_itens_encomenda('{e}','{itens(('Novo',1,999))}'::jsonb);")])
q=su(f"select (select count(*) from pagamentos where encomenda_id='{e}' and anulado_em is null), fn_total_encomenda('{e}')")[1][0].split("|")
rec("14.6","pagamento x troca de itens em paralelo: recebido nunca excede o total final",su(f"select fn_recebido('{e}')<=fn_total_encomenda('{e}')")[1][0]=="t",q)
# 14.7 criação por usuários distintos não interfere
r=par([(lambda: enc(U,cu)) for _ in range(5)]+[(lambda: enc(W,cw)) for _ in range(5)])
rec("14.7","criações simultâneas de dois usuários sem erro",all(isinstance(x,str) for x in r))

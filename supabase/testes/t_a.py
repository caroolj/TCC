from runner import *
A=newuser("a@t"); B=newuser("b@t")
ca=cliente(A,"Cliente A1"); cb=cliente(B,"Cliente B1")
ra=receita(A,"Bolo A",120); rb=receita(B,"Bolo B",80)

group("G1 Isolamento entre confeiteiros")
ea=enc(A,ca,itens(("Bolo",1,200)))
pa=pag(A,ea,100)
da=None
for t in ["clientes","encomendas","encomenda_itens","encomenda_historico","pagamentos","devolucoes","vw_encomendas_resumo","vw_movimentacoes_caixa","vw_clientes_resumo"]:
    expect_ok("1.1."+t,f"B não enxerga {t} de A",B,f"select count(*) from {t} where user_id='{A}';",lambda o:o==["0"])
expect_ok("1.1.x","B vê apenas o que é seu (clientes=1)",B,"select count(*) from clientes",lambda o:o==["1"])
expect_fail("1.2","B não cria encomenda usando cliente de A",B,f"select criar_encomenda('{ca}','2027-01-10','retirada',null,null,'{itens(('x',1,10))}'::jsonb);","Cliente não encontrado")
for tid,desc,sql in [
 ("1.3a","B não registra pagamento em encomenda de A",f"select registrar_pagamento('{ea}','pix',10);"),
 ("1.3b","B não anula pagamento de A",f"select anular_pagamento('{pa}','x');"),
 ("1.3c","B não cancela encomenda de A",f"select cancelar_encomenda('{ea}','x');"),
 ("1.3d","B não altera status de encomenda de A",f"select alterar_status_encomenda('{ea}','confirmada');"),
 ("1.3e","B não altera itens de encomenda de A",f"select substituir_itens_encomenda('{ea}','{itens(('x',1,10))}'::jsonb);"),
 ("1.3f","B não registra devolução em encomenda de A",f"select registrar_devolucao('{ea}','pix',10);"),
 ("1.3g","B não define previsão em encomenda de A",f"select definir_devolucao_prevista('{ea}',10);"),
 ("1.3h","B não altera dados de encomenda de A",f"select atualizar_dados_encomenda('{ea}','2027-02-01','retirada',null,'x');"),
 ("1.3i","B não desfaz entrega de A",f"select desfazer_entrega('{ea}','x');"),
]: expect_fail(tid,desc,B,sql,"não encontrad")
expect_fail("1.4a","B não insere cliente em nome de A (RLS)",B,f"insert into clientes(user_id,nome) values ('{A}','invasor');","row-level security")
expect_ok("1.4b","B não altera cliente de A (0 linhas)",B,f"with u as (update clientes set nome='hack' where id='{ca}' returning 1) select count(*) from u;",lambda o:o==["0"])
expect_ok("1.4c","B não exclui cliente de A (0 linhas)",B,f"with u as (delete from clientes where id='{ca}' returning 1) select count(*) from u;",lambda o:o==["0"])
expect_fail("1.5","B não usa receita de A em item",B,f"select criar_encomenda('{cb}','2027-01-10','retirada',null,null,'[{{\"receita_id\":\"{ra}\",\"quantidade\":1}}]'::jsonb);","Receita não encontrada")
expect_fail("1.6a","anon não lê encomendas",None,"select * from encomendas;","permission denied",role="anon")
expect_fail("1.6b","anon não executa RPC",None,f"select criar_encomenda('{ca}','2027-01-10','retirada',null,null,'[]'::jsonb);","permission denied",role="anon")
expect_fail("1.7","RPC sem login (sem auth.uid) é recusada",None,f"select criar_encomenda('{ca}','2027-01-10','retirada',null,null,'{itens(('x',1,1))}'::jsonb);","não autenticado",role="authenticated_nologin")
expect_fail("1.8a","FK composta: encomenda com cliente de outro usuário",None,f"insert into encomendas(user_id,numero,cliente_id,cliente_nome_snapshot,data_entrega,tipo_entrega) values ('{B}',999,'{ca}','x','2027-01-01','retirada');","foreign key")
expect_fail("1.8b","FK composta: pagamento com user_id diferente da encomenda",None,f"insert into pagamentos(user_id,encomenda_id,tipo,forma,valor) values ('{B}','{ea}','complementar','pix',1);","foreign key")
expect_fail("1.8c","FK composta: item com user_id diferente da encomenda",None,f"insert into encomenda_itens(user_id,encomenda_id,descricao,quantidade,preco_unitario) values ('{B}','{ea}','x',1,1);","foreign key")
for t in ["encomendas","encomenda_itens","encomenda_historico","pagamentos","devolucoes"]:
    expect_fail("1.9."+t+".ins",f"escrita direta (INSERT) em {t} negada ao app",A,f"insert into {t}(user_id) values ('{A}');","permission denied")
    expect_fail("1.9."+t+".upd",f"escrita direta (UPDATE) em {t} negada ao app",A,f"update {t} set user_id=user_id;","permission denied")
    expect_fail("1.9."+t+".del",f"escrita direta (DELETE) em {t} negada ao app",A,f"delete from {t};","permission denied")
expect_fail("1.9.seq","contador de numeração inacessível ao app",A,"select * from sequencias_modulo;","permission denied")
expect_fail("1.9.fn","função interna proximo_numero_modulo inacessível ao app",A,f"select proximo_numero_modulo('{A}','encomendas');","permission denied")
expect_fail("1.10","status não muda por UPDATE direto mesmo com privilégio total",None,f"update encomendas set status='confirmada' where id='{ea}';","funções do sistema")

group("G2 Clientes")
expect_fail("2.1","user_id do cliente não pode ser trocado",A,f"update clientes set user_id='{B}' where id='{ca}';")
c2=cliente(A,"Arquivável","(11) 98888-7777")
expect_ok("2.2","arquivar preenche arquivado_em e reativar limpa",A,f"update clientes set ativo=false where id='{c2}'; select arquivado_em is not null from clientes where id='{c2}'; update clientes set ativo=true where id='{c2}'; select arquivado_em is null from clientes where id='{c2}';",lambda o:o==["t","t"])
expect_ok("2.3","telefone_digitos gerado",A,f"select telefone_digitos from clientes where id='{c2}'",lambda o:o==["11988887777"])
expect_fail("2.4","cliente com encomendas não pode ser excluído",A,f"delete from clientes where id='{ca}';","foreign key")
expect_fail("2.5","nome vazio rejeitado",A,"insert into clientes(nome) values ('  ');","check")
expect_fail("2.6","encomenda para cliente arquivado é recusada",A,f"update clientes set ativo=false where id='{c2}'; select criar_encomenda('{c2}','2027-01-10','retirada',null,null,'{itens(('x',1,1))}'::jsonb);","arquivado")
su(f"update clientes set ativo=true,arquivado_em=null where id='{c2}'")

group("G3 Numeração")
C=newuser(); D=newuser(); cc=cliente(C); cd=cliente(D)
n=[]
for i in range(3): n.append(val(C,f"select numero from encomendas where id='{enc(C,cc)}'"))
rec("3.1","numeração sequencial por usuário (1,2,3)",n==["1","2","3"],n)
nd=val(D,f"select numero_visual from encomendas where id='{enc(D,cd)}'")
rec("3.2","outro usuário começa em #000001 (independente)",nd=="#000001",nd)
e4=enc(C,cc); rec("3.3","formato visual #000004",val(C,f"select numero_visual from encomendas where id='{e4}'")=="#000004")
expect_ok("3.4a","cancelar encomenda",C,f"select cancelar_encomenda('{e4}','teste'); select 1;")
e5=enc(C,cc); rec("3.4b","número de encomenda cancelada não é reaproveitado (próxima=5)",val(C,f"select numero from encomendas where id='{e5}'")=="5")
expect_fail("3.5a","número é imutável (update direto)",None,f"update encomendas set numero=99 where id='{e5}';","não podem ser alterados")
expect_fail("3.5b","duplicidade de número por usuário é rejeitada",None,f"insert into encomendas(user_id,numero,cliente_id,cliente_nome_snapshot,data_entrega,tipo_entrega) values ('{C}',1,'{cc}','x','2027-01-01','retirada');","duplicate key")
# concorrência: 20 criações paralelas por C (a partir do 6) e 20 por D
def mk(u,c,i): return lambda: enc(u,c,chave=None)
par([ (lambda u=u,c=c: enc(u,c)) for u,c in [(C,cc)]*20+[(D,cd)]*20 ])
nums=lambda u:[int(x) for x in su(f"select numero from encomendas where user_id='{u}' order by numero")[1]]
nc=nums(C); nd=nums(D)
rec("3.6a","concorrência: 20 criações paralelas -> C sem duplicados/lacunas",nc==list(range(1,26)),nc)
rec("3.6b","concorrência: D independente sem duplicados/lacunas",nd==list(range(1,22)),nd)
k1=enc(D,cd,chave="k-1"); k2=enc(D,cd,chave="k-1")
rec("3.7a","idempotência: mesma chave devolve a mesma encomenda",k1==k2)
before=val(None,f"select count(*) from encomendas where user_id='{D}'")
r=par([lambda: enc(D,cd,chave="k-par")]*8)
after=val(None,f"select count(*) from encomendas where user_id='{D}'")
rec("3.7b","idempotência sob concorrência (8 paralelas, 1 criada)",len(set(r))==1 and int(after)-int(before)==1,(set(r),before,after))
nd2=nums(D); rec("3.7c","sem lacunas após chaves repetidas",nd2==list(range(1,len(nd2)+1)),nd2)

group("G4 Cadastro de encomenda")
E=newuser(); ce=cliente(E,"Ana Souza","(21) 97777-1111"); re_=receita(E,"Torta",150)
its=json.dumps([{"receita_id":re_,"quantidade":2},{"descricao":"Topo personalizado","quantidade":1,"preco_unitario":35.5}])
e1=val(E,f"select criar_encomenda('{ce}','2027-03-01 15:30-03','entrega','Rua das Flores, 10','sem glúten','{its}'::jsonb);")
rec("4.1","total = soma dos itens (2x150 + 35,50 = 335,50)",row(E,e1)[0]=="335.50",row(E,e1))
expect_ok("4.2","item de receita usa nome/preço da receita; personalizado preservado",E,f"select string_agg(descricao||':'||preco_unitario,',' order by descricao) from encomenda_itens where encomenda_id='{e1}'",lambda o:o==["Topo personalizado:35.50,Torta:150.00"])
expect_ok("4.3","entrega: endereço copiado para a encomenda",E,f"select endereco_entrega from encomendas where id='{e1}'",lambda o:o==["Rua das Flores, 10"])
e2=enc(E,ce,tipo="retirada",end="Rua que deve ser ignorada")
expect_ok("4.4","retirada não grava endereço",E,f"select endereco_entrega is null from encomendas where id='{e2}'",lambda o:o==["t"])
expect_fail("4.5a","entrega sem endereço é recusada",E,f"select criar_encomenda('{ce}','2027-03-01','entrega',null,null,'{itens(('x',1,1))}'::jsonb);","endereço")
expect_fail("4.5b","entrega com endereço em branco é recusada",E,f"select criar_encomenda('{ce}','2027-03-01','entrega','   ',null,'{itens(('x',1,1))}'::jsonb);","endereço")
expect_fail("4.5c","constraint no banco: entrega sem endereço (insert direto)",None,f"insert into encomendas(user_id,numero,cliente_id,cliente_nome_snapshot,data_entrega,tipo_entrega) values ('{E}',777,'{ce}','x','2027-01-01','entrega');","encomendas_endereco_ck")
expect_fail("4.6a","sem itens é recusada",E,f"select criar_encomenda('{ce}','2027-03-01','retirada',null,null,'[]'::jsonb);","ao menos um item")
expect_fail("4.6b","quantidade zero é recusada",E,f"select criar_encomenda('{ce}','2027-03-01','retirada',null,null,'{itens(('x',0,10))}'::jsonb);","Quantidade")
expect_fail("4.6c","total zero é recusado",E,f"select criar_encomenda('{ce}','2027-03-01','retirada',null,null,'{itens(('x',1,0))}'::jsonb);","maior que zero")
expect_fail("4.6d","sem data é recusada",E,f"select criar_encomenda('{ce}',null,'retirada',null,null,'{itens(('x',1,10))}'::jsonb);","data")
expect_fail("4.6e","tipo inválido é recusado",E,f"select criar_encomenda('{ce}','2027-03-01','correio',null,null,'{itens(('x',1,10))}'::jsonb);","Tipo")
expect_ok("4.7","snapshots de nome/telefone gravados",E,f"select cliente_nome_snapshot||'|'||cliente_telefone_snapshot from encomendas where id='{e1}'",lambda o:o==["Ana Souza|(21) 97777-1111"])
su(f"update clientes set nome='Ana Renomeada', telefone='(99) 90000-0000' where id='{ce}'")
expect_ok("4.8","alterar cliente depois NÃO altera snapshot da encomenda",E,f"select cliente_nome_snapshot||'|'||cliente_telefone_snapshot from encomendas where id='{e1}'",lambda o:o==["Ana Souza|(21) 97777-1111"])
ce2=cliente(E,"Outro cliente")
expect_fail("4.9a","reatribuir cliente da encomenda é proibido (banco)",None,f"update encomendas set cliente_id='{ce2}' where id='{e1}';","não podem ser alterados")
expect_fail("4.9b","alterar snapshot é proibido",None,f"update encomendas set cliente_nome_snapshot='X' where id='{e1}';","não podem ser alterados")
expect_ok("4.10","status inicial = aguardando_confirmacao",E,f"select status from encomendas where id='{e1}'",lambda o:o==["aguardando_confirmacao"])
expect_ok("4.11","atualizar dados (data/endereço) registra histórico",E,f"select atualizar_dados_encomenda('{e1}','2027-03-02 10:00-03','entrega','Rua Nova, 5','x'); select count(*) from encomenda_historico where encomenda_id='{e1}' and evento='dados_alterados';",lambda o:o[-1]=="1")

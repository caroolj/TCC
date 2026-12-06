import subprocess, json, sys, uuid, time, threading, re, os
PSQL=["psql","-h","/tmp/pgtest","-p","54329","-U","postgres","-d",os.environ.get("TESTDB","t0"),"-At","-F","|","-q","-v","ON_ERROR_STOP=1"]
RES=[]; CUR=[""]
def _run(user, sql, role="authenticated"):
    pre=""
    if user is not None:
        pre=f"begin;\nset local role {role};\n\\o /dev/null\nselect set_config('request.jwt.claims','{json.dumps({'sub':user,'role':role})}',true);\n\\o\n"
        post="\n;\ncommit;"
    elif role=="anon":
        pre="begin;\nset local role anon;\n"; post="\n;\ncommit;"
    elif role=="authenticated_nologin":
        pre="begin;\nset local role authenticated;\n"; post="\n;\ncommit;"
    else:
        pre="begin;\n"; post="\n;\ncommit;"
    p=subprocess.run(PSQL,input=pre+sql+post,capture_output=True,text=True)
    return p.returncode,[l for l in p.stdout.strip().split("\n") if l!=""],p.stderr
def su(sql): return _run(None,sql,role="su")
def as_(user,sql): return _run(user,sql)
def rec(tid,desc,passed,detail=""):
    RES.append((tid,CUR[0],desc,bool(passed),detail))
    print(("PASS" if passed else "FAIL"),tid,desc,("" if passed else "-> "+str(detail)[:300]),flush=True)
def expect_ok(tid,desc,user,sql,check=None):
    rc,out,err=su(sql) if user is None else as_(user,sql)
    good = rc==0 and (check(out) if check else True)
    rec(tid,desc,good,f"rc={rc} out={out} err={err.strip()[:200]}")
    return out
def expect_fail(tid,desc,user,sql,contains=None,role=None):
    if role: rc,out,err=_run(user,sql,role=role)
    else: rc,out,err=su(sql) if user is None else as_(user,sql)
    good= rc!=0 and (contains is None or contains.lower() in err.lower())
    rec(tid,desc,good,f"rc={rc} err={err.strip()[:250]}")
def val(user,sql):
    rc,out,err=su(sql) if user is None else as_(user,sql)
    if rc!=0: raise Exception(err)
    return out[0] if out else None
def newuser(email=None):
    u=str(uuid.uuid4()); su(f"insert into auth.users(id,email) values ('{u}','{email or u[:8]+'@t'}')"); return u
def cliente(u,nome="Maria",tel="(11) 99999-0000"):
    return val(u,f"insert into clientes(nome,telefone) values ('{nome}','{tel}') returning id;")
def receita(u,nome="Bolo",preco=100):
    return val(u,f"insert into receitas(nome,preco_venda,custo_operacional) values ('{nome}',{preco},30) returning id;")
def itens(*its):
    return json.dumps([{"descricao":d,"quantidade":q,"preco_unitario":p} for d,q,p in its])
def enc(u,cli,its=None,tipo="retirada",end=None,chave=None):
    its=its or itens(("Bolo",1,200))
    e="null" if end is None else f"'{end}'"
    ch="null" if chave is None else f"'{chave}'"
    return val(u,f"select criar_encomenda('{cli}','2027-01-10 10:00-03','{tipo}',{e},'obs','{its}'::jsonb,{ch});")
def pag(u,e,valor,forma="pix",extra=""):
    return val(u,f"select registrar_pagamento('{e}','{forma}',{valor}{extra});")
def row(u,e):
    rc,out,err=as_(u,f"select total,recebido,devolvido,saldo,situacao_financeira,coalesce(retido::text,''),coalesce(devolucao_prevista::text,''),coalesce(devolucao_pendente::text,''),status from vw_encomendas_resumo where id='{e}'")
    if rc: raise Exception(err)
    return out[0].split("|") if out else None
def par(fns):
    out=[None]*len(fns)
    def w(i): out[i]=fns[i]()
    th=[threading.Thread(target=w,args=(i,)) for i in range(len(fns))]
    [t.start() for t in th]; [t.join() for t in th]; return out
def group(name): CUR[0]=name; print("\n==",name,flush=True)

def entregar(pid, user=None):
    """leva o pedido pelo fluxo REAL (uma etapa por vez) até 'entregue'"""
    cur=val(user,f"select status from pedidos where id='{pid}'")
    ordem=['recebido','confirmado','em_producao','pronto_entrega','entregue']
    i=ordem.index(cur)
    for s in ordem[i+1:]:
        rc,out,err=(su if user is None else (lambda q:as_(user,q)))(f"update pedidos set status='{s}' where id='{pid}'")
        if rc: raise Exception(err)

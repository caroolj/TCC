import subprocess, re, statistics
U='aaaaaaaa-0000-0000-0000-000000000001'
PSQL=["psql","-h","/tmp/pgtest","-p","54329","-U","postgres","-d","t_perf","-At","-q"]
Q=[
 ("dre_periodo, 1 mês","select * from dre_periodo('2026-06-01','2026-06-30')"),
 ("dre_periodo, 1 ano","select * from dre_periodo('2026-01-01','2026-12-31')"),
 ("dre_periodo, 3 anos","select * from dre_periodo('2024-01-01','2026-12-31')"),
 ("faturamento_periodo, 1 ano, por mês","select * from faturamento_periodo('2026-01-01','2026-12-31','month')"),
 ("faturamento_periodo, 3 anos, por dia","select * from faturamento_periodo('2024-01-01','2026-12-31','day')"),
 ("insumos_giro, 1 ano","select * from insumos_giro('2026-01-01','2026-12-31',10)"),
 ("fluxo_caixa_resumo, 1 mês","select * from fluxo_caixa_resumo('2026-06-01','2026-06-30')"),
 ("fluxo_caixa_resumo, 3 anos","select * from fluxo_caixa_resumo('2024-01-01','2026-12-31')"),
 ("fluxo_caixa_totais, 1 ano","select * from fluxo_caixa_totais('2026-01-01','2026-12-31')"),
 ("despesas_fixas_mes","select * from despesas_fixas_mes('2026-12-01')"),
 ("lista do Fluxo de Caixa (50 últimos, vw_fluxo_caixa)","select * from vw_fluxo_caixa order by data_movimento desc limit 50"),
 ("lista do Fluxo de Caixa, 1 mês (vw_fluxo_caixa)","select * from vw_fluxo_caixa where data_movimento >= '2026-06-01' and data_movimento < '2026-07-01' order by data_movimento desc"),
]
REP=7
sql="set session_replication_role = origin;\nset role authenticated;\nselect set_config('request.jwt.claims','{\"sub\":\"%s\"}',false) \\g /dev/null\n\\timing on\n"%U
for _,q in Q:
    for _ in range(REP): sql+=q+" \\g /dev/null\n"
p=subprocess.run(PSQL,input=sql,capture_output=True,text=True)
if p.returncode or "ERROR" in p.stderr: print(p.stderr[:800])
times=[float(x) for x in re.findall(r"Time: ([\d.]+) ms",p.stdout+p.stderr)]
assert len(times)==len(Q)*REP,(len(times),p.stdout[:200],p.stderr[:300])
print("%-58s %8s %8s"%("consulta","mediana","máx (ms)"))
for i,(n,_) in enumerate(Q):
    t=times[i*REP:(i+1)*REP]
    print("%-58s %8.1f %8.1f"%(n,statistics.median(t),max(t)))

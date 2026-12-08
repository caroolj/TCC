import importlib, sys, json, traceback
import runner
mods=sys.argv[1:] or ["t_a","t_b","t_c"]
for m in mods:
    try:
        importlib.import_module(m)
    except Exception:
        # uma exceção não tratada no meio de um módulo (por exemplo, uma função que passa a falhar onde antes funcionava)
        # é registrada como FALHA do teste, e não como interrupção silenciosa da execução
        runner.rec("EXC", "exceção não tratada em %s: o módulo foi interrompido" % m, False, traceback.format_exc().strip().splitlines()[-1])
tot=len(runner.RES); ok=sum(1 for r in runner.RES if r[3])
print(f"\nTOTAL {tot}  PASS {ok}  FAIL {tot-ok}")
json.dump(runner.RES,open("results.json","w"),ensure_ascii=False,default=str)

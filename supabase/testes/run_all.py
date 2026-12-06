import importlib, sys, json
import runner
mods=sys.argv[1:] or ["t_a","t_b","t_c"]
for m in mods: importlib.import_module(m)
tot=len(runner.RES); ok=sum(1 for r in runner.RES if r[3])
print(f"\nTOTAL {tot}  PASS {ok}  FAIL {tot-ok}")
json.dump(runner.RES,open("results.json","w"),ensure_ascii=False,default=str)

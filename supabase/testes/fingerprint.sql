-- impressão digital: hash por objeto preexistente (colunas, constraints, policies, triggers, índices, definição de views/funções, grants, RLS)
with objs as (
 select 'tabela:'||c.relname as obj,
   md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),''),'|' order by a.attnum)
       ||'#rls='||c.relrowsecurity::text||'#force='||c.relforcerowsecurity::text
       ||'#con='||coalesce((select string_agg(pg_get_constraintdef(k.oid),'|' order by k.conname) from pg_constraint k where k.conrelid=c.oid),'')
       ||'#pol='||coalesce((select string_agg(p.polname||pg_get_expr(p.polqual,p.polrelid)||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),'|' order by p.polname) from pg_policy p where p.polrelid=c.oid),'')
       ||'#trg='||coalesce((select string_agg(pg_get_triggerdef(g.oid),'|' order by g.tgname) from pg_trigger g where g.tgrelid=c.oid and not g.tgisinternal and g.tgname not in ('trg_pedidos_apos_status')),'')
       ||'#idx='||coalesce((select string_agg(pg_get_indexdef(i.indexrelid),'|' order by i.indexrelid::regclass::text) from pg_index i where i.indrelid=c.oid),'')
       ||'#acl='||coalesce(c.relacl::text,'')) h
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
 where c.relkind='r' and c.relname in ('receitas','estoque','receita_ingredientes','pedidos','pedido_itens','custos_fixos')
 group by c.oid,c.relname
 union all
 select 'view:'||c.relname, md5(pg_get_viewdef(c.oid)||coalesce(c.reloptions::text,'')||coalesce(c.relacl::text,''))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where c.relkind='v' and c.relname='vw_custo_receita'
 union all
 select 'funcao:'||p.proname, md5(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public' where p.proname='dre_periodo'
)
select obj, h from objs order by obj;

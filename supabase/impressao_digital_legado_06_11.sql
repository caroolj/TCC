-- =====================================================================
-- ESTRUTURA DOS OBJETOS DA 1ª VERSÃO, NO BANCO ATUAL (somente leitura)
-- Rode no SQL Editor do Supabase real (depois das migrações 06 a 11) e
-- exporte o resultado em CSV. Não altera nada: só consulta o catálogo.
-- Mostra a estrutura legível (não só hash) para comparação com o esquema
-- documentado na monografia e com a instância local.
-- =====================================================================
with legado(nome) as (values
 ('receitas'),('estoque'),('receita_ingredientes'),('pedidos'),('pedido_itens'),('custos_fixos'))
select ordem, objeto, detalhe from (
 -- colunas
 select 1 as ordem, 'tabela:'||c.relname as objeto,
        'col '||lpad(a.attnum::text,2,'0')||' '||a.attname||' '||format_type(a.atttypid,a.atttypmod)
        ||case when a.attnotnull then ' not null' else '' end
        ||coalesce(' default '||pg_get_expr(d.adbin,d.adrelid),'') as detalhe
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
 where c.relkind='r' and c.relname in (select nome from legado)
 union all
 -- RLS
 select 2, 'tabela:'||c.relname, 'rls='||c.relrowsecurity::text
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relkind='r' and c.relname in (select nome from legado)
 union all
 -- restrições
 select 3, 'tabela:'||c.relname, 'con '||k.conname||' '||pg_get_constraintdef(k.oid)
 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relname in (select nome from legado)
 union all
 -- políticas
 select 4, 'tabela:'||c.relname, 'pol '||p.polname||' cmd='||p.polcmd::text||' using('||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||') check('||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')||')'
 from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relname in (select nome from legado)
 union all
 -- gatilhos
 select 5, 'tabela:'||c.relname, 'trg '||g.tgname
 from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relname in (select nome from legado) and not g.tgisinternal
 union all
 -- índices
 select 6, 'tabela:'||c.relname, 'idx '||pg_get_indexdef(i.indexrelid)
 from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relname in (select nome from legado)
 union all
 -- visão legada
 select 7, 'view:vw_custo_receita', 'md5 '||md5(pg_get_viewdef(c.oid))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relkind='v' and c.relname='vw_custo_receita'
 union all
 -- dre_periodo: assinatura e marcadores do corpo (migração 10)
 select 8, 'funcao:dre_periodo',
        pg_get_function_identity_arguments(p.oid)||' | security_definer='||p.prosecdef::text
        ||' | menciona_encomendas='||(position('encomendas' in pg_get_functiondef(p.oid)) > 0)::text
        ||' | usa_total_venda='||(position('total_venda' in pg_get_functiondef(p.oid)) > 0)::text
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
 where p.proname='dre_periodo'
) t
order by objeto, ordem, detalhe;

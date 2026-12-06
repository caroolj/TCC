-- =====================================================================
-- Busca de "Lucro Líquido Real" e variantes DENTRO do banco (Supabase → SQL Editor).
-- SOMENTE LEITURA: só consulta o catálogo. Não altera nada.
-- Rode cada bloco separadamente e me envie o resultado do bloco 2.
-- =====================================================================

-- 1) Onde aparecem "lucro" / "líquido" no banco (funções, views, colunas, comentários)
select 'funcao' as tipo, n.nspname || '.' || p.proname as objeto, null::text as detalhe
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind in ('f', 'p')
   and pg_get_functiondef(p.oid) ~* 'l(i|í)quido|lucro'
union all
select 'view', schemaname || '.' || viewname, null
  from pg_views
 where schemaname = 'public' and definition ~* 'l(i|í)quido|lucro'
union all
select 'coluna', table_name || '.' || column_name, data_type
  from information_schema.columns
 where table_schema = 'public' and column_name ~* 'lucro|liquid'
union all
select 'comentario', coalesce(c.relname, 'oid ' || d.objoid::text), d.description
  from pg_description d left join pg_class c on c.oid = d.objoid
 where d.description ~* 'l(i|í)quido|lucro'
order by 1, 2;

-- 2) Definição atual das consultas financeiras (para documentar a fórmula do Lucro Estimado)
select p.proname as funcao, pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('dre_periodo', 'faturamento_periodo', 'insumos_giro');

-- 3) Quem usa essas funções dentro do próprio banco (dependências antes de renomear qualquer coisa)
select 'funcao' as tipo, p.proname as objeto
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind in ('f', 'p')
   and pg_get_functiondef(p.oid) ~* 'dre_periodo|faturamento_periodo|insumos_giro'
   and p.proname not in ('dre_periodo', 'faturamento_periodo', 'insumos_giro')
union all
select 'view', viewname from pg_views
 where schemaname = 'public' and definition ~* 'dre_periodo|faturamento_periodo|insumos_giro';

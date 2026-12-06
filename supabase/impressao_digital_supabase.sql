-- =====================================================================
-- IMPRESSÃO DIGITAL DO BANCO REAL (somente leitura) — rode no SQL Editor
-- ANTES e DEPOIS das migrations 01..05 e compare as linhas.
-- Cobre tudo que existe em public e NÃO é objeto novo da Etapa 1/2.
-- =====================================================================
with novos(nome) as (values
 ('clientes'),('sequencias_modulo'),('encomendas'),('encomenda_itens'),('encomenda_historico'),
 ('pagamentos'),('devolucoes'),('vw_encomendas_resumo'),('vw_movimentacoes_caixa'),('vw_clientes_resumo')),
tabelas as (
 select 'tabela:'||c.relname as obj,
   md5(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),''),'|' order by a.attnum)
     ||'#rls='||c.relrowsecurity::text
     ||'#con='||coalesce((select string_agg(pg_get_constraintdef(k.oid),'|' order by k.conname) from pg_constraint k where k.conrelid=c.oid and k.contype<>'f'),'')
     ||'#fk='||coalesce((select string_agg(pg_get_constraintdef(k.oid),'|' order by k.conname) from pg_constraint k where k.conrelid=c.oid and k.contype='f'),'')
     ||'#pol='||coalesce((select string_agg(p.polname||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),'|' order by p.polname) from pg_policy p where p.polrelid=c.oid),'')
     ||'#trg='||coalesce((select string_agg(pg_get_triggerdef(g.oid),'|' order by g.tgname) from pg_trigger g where g.tgrelid=c.oid and not g.tgisinternal),'')
     ||'#idx='||coalesce((select string_agg(pg_get_indexdef(i.indexrelid),'|' order by i.indexrelid::regclass::text) from pg_index i where i.indrelid=c.oid),'')
     ||'#acl='||coalesce(c.relacl::text,'')) as h
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
 where c.relkind='r' and c.relname not in (select nome from novos)
 group by c.oid,c.relname),
views as (
 select 'view:'||c.relname, md5(pg_get_viewdef(c.oid)||coalesce(c.reloptions::text,'')||coalesce(c.relacl::text,''))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
 where c.relkind='v' and c.relname not in (select nome from novos)),
funcoes as (
 select 'funcao:'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')', md5(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
 where p.prokind='f'
   and p.proname not like 'h\_%' and p.proname not like 'fn\_%'
   and p.proname not in ('impedir_troca_user_id','clientes_sync_arquivamento','proximo_numero_modulo','historico_somente_insercao',
     'encomendas_protege','itens_valida','pagamentos_antes_insert','lancamento_antes_update','pagamentos_depois_anulacao','devolucoes_antes_insert',
     'criar_encomenda','atualizar_dados_encomenda','substituir_itens_encomenda','alterar_status_encomenda','desfazer_entrega','cancelar_encomenda',
     'registrar_pagamento','anular_pagamento','registrar_devolucao','anular_devolucao','definir_devolucao_prevista','encerrar_devolucao_prevista'))
select * from tabelas union all select * from views union all select * from funcoes order by 1;

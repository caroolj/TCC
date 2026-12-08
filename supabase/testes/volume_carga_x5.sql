-- carga de volume (instância local): 2 usuários, cada um com o volume abaixo
-- pedidos 15000 | pedido_itens 45000 | encomendas 4000 | encomenda_itens 12000 | movimentacoes_caixa 20000
\timing off
set session_replication_role = replica;
create index if not exists pedidos_user_status_idx on public.pedidos (user_id, status);   -- existe no banco real (CSV)
create index if not exists custos_fixos_user_idx on public.custos_fixos (user_id);        -- existe no banco real (CSV)
do $$
declare u uuid; n int := 0; cli uuid; rec uuid[]; 
begin
  foreach u in array array['aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002']::uuid[] loop
    insert into auth.users(id) values (u) on conflict do nothing;
    insert into receitas(user_id,nome,preco_venda,custo_operacional) select u,'Receita '||g,50+g,30 from generate_series(1,100) g;
    insert into estoque(user_id,nome,quantidade,unidade_medida,preco_total) select u,'Insumo '||g,1000,'g',40 from generate_series(1,200) g;
    insert into custos_fixos(user_id,nome,categoria,valor) values (u,'Aluguel','aluguel',300),(u,'Luz','luz',90),(u,'Água','agua',60);
    insert into clientes(user_id,nome,telefone) select u,'Cliente '||g,'2199999'||lpad(g::text,4,'0') from generate_series(1,500) g;
    -- pedidos entregues em ~3 anos
    insert into pedidos(user_id,cliente_nome,total_venda,valor_total,status,entregue_em,created_at,status_pagamento,status_pedido)
      select u,'Cli '||(g%500),50+(g%200),50+(g%200),'entregue',
             timestamptz '2024-01-01 12:00-03' + ((g*1095/75000.0)||' days')::interval,
             timestamptz '2024-01-01 10:00-03' + ((g*1095/75000.0)||' days')::interval,'pago','entregue'
      from generate_series(1,75000) g;
    insert into pedido_itens(user_id,pedido_id,receita_id,quantidade,preco_unitario)
      select p.user_id,p.id,r.id,1+(x%3),10
      from (select id,user_id from pedidos where user_id=u) p
      cross join generate_series(1,3) x
      join lateral (select id from receitas where user_id=u order by id offset ((abs(hashtext(p.id::text))+x)%100) limit 1) r on true;
    -- encomendas entregues
    insert into encomendas(user_id,numero,cliente_id,cliente_nome_snapshot,data_entrega,tipo_entrega,status,entregue_em,created_at)
      select u,g,(select id from clientes where user_id=u order by id offset (g%500) limit 1),'Cliente '||(g%500),
             timestamptz '2024-01-01 12:00-03' + ((g*1095/20000.0)||' days')::interval,'retirada','entregue',
             timestamptz '2024-01-01 12:00-03' + ((g*1095/20000.0)||' days')::interval,
             timestamptz '2024-01-01 09:00-03' + ((g*1095/20000.0)||' days')::interval
      from generate_series(1,20000) g;
    insert into encomenda_itens(user_id,encomenda_id,receita_id,descricao,quantidade,preco_unitario)
      select e.user_id,e.id,(select id from receitas where user_id=u order by id offset (x*7)%100 limit 1),'Item '||x,1+(x%2),40+x*10
      from (select id,user_id from encomendas where user_id=u) e cross join generate_series(1,3) x;
    -- caixa: 14000 entradas e 6000 saídas manuais
    insert into movimentacoes_caixa(user_id,natureza,valor,data_movimento,descricao,categoria,origem)
      select u,case when g%10<7 then 'entrada' else 'saida' end, 10+(g%90),
             timestamptz '2024-01-01 08:00-03' + ((g*1095/100000.0)||' days')::interval,'Lançamento '||g,
             case when g%10<7 then 'outras_entradas' else 'outras_saidas' end,'manual'
      from generate_series(1,100000) g;
  end loop;
end $$;
analyze;
select 'pedidos',count(*) from pedidos union all select 'pedido_itens',count(*) from pedido_itens union all select 'encomendas',count(*) from encomendas union all select 'encomenda_itens',count(*) from encomenda_itens union all select 'movimentacoes_caixa',count(*) from movimentacoes_caixa;

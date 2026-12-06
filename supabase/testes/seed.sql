insert into auth.users(id,email) values ('11111111-1111-1111-1111-111111111111','leg1@t'),('22222222-2222-2222-2222-222222222222','leg2@t');
insert into receitas(id,user_id,nome,custo_operacional,preco_venda) values
 ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Bolo legado',30,100);
insert into custos_fixos(user_id,nome,categoria,valor) values
 ('11111111-1111-1111-1111-111111111111','Aluguel','aluguel',500),('22222222-2222-2222-2222-222222222222','Luz','luz',80);
insert into pedidos(user_id,cliente_nome,status,total_venda,valor_total,entregue_em,created_at) values
 ('11111111-1111-1111-1111-111111111111','L1','Entregue',250,250,'2027-01-05 12:00-03','2026-12-20'),
 ('11111111-1111-1111-1111-111111111111','L2','Pendente',90,90,null,'2026-12-21'),
 ('22222222-2222-2222-2222-222222222222','L3','Entregue',400,400,'2027-01-06 23:30-03','2026-12-22');

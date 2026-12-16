-- Devolução de avulso que desistiu: ao excluir a participação, o pagamento
-- fica no histórico (participacao_id vira null) e a saída do caixa é
-- registrada como movimentação negativa. Idempotente.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.pagamentos'::regclass and contype = 'f'
      and pg_get_constraintdef(oid) like '%participacoes%'
  loop
    execute format('alter table public.pagamentos drop constraint %I', c.conname);
  end loop;
  for c in
    select conname from pg_constraint
    where conrelid = 'public.pagamentos'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%participacao_id%'
  loop
    execute format('alter table public.pagamentos drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.pagamentos
  add constraint pagamentos_participacao_id_fkey
  foreign key (participacao_id) references public.participacoes(id) on delete set null;

alter table public.pagamentos
  add constraint pagamentos_vinculo_check
  check (not (mensalista_periodo_id is not null and participacao_id is not null));

-- FUT ARENA — migração combinada (idempotente, pode rodar mais de uma vez):
-- 1) Devolução do avulso que desistiu;
-- 2) Mensalista que não renovar (jogadores.mensalista_ativo);
-- 3) Índice único de nome em jogadores (sem duplicar cadastro).
-- Rode inteiro no Supabase: SQL Editor > New query > Run.

-- 1) Devolução do avulso: ao excluir a participação, o pagamento fica no
-- histórico (participacao_id vira null) e a saída do caixa é registrada
-- como movimentação negativa pelo site.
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

-- 2) Não renovar: false = fora dos próximos mensais e das confirmações de
-- mensalista; continua podendo jogar como avulso e reativar quando quiser.
alter table public.jogadores
  add column if not exists mensalista_ativo boolean not null default true;

-- Visão pública passa a expor mensalista_ativo (coluna nova no fim).
create or replace view public.publico_jogadores as
  select id, nome, apelido, modalidade, situacao_cadastro, criado_em, mensalista_ativo
  from public.jogadores;
grant select on public.publico_jogadores to anon, authenticated;

-- 3) Nome único (sem diferenciar caixa/espaços das pontas). Só cria o
-- índice se ainda não houver nomes duplicados; se houver, avisa e segue
-- sem travar a migração — resolva os duplicados e rode de novo.
do $$
begin
  if exists (
    select 1 from public.jogadores
    group by lower(trim(nome)) having count(*) > 1
  ) then
    raise notice 'Há jogadores com nome duplicado: índice único NÃO criado. Junte os cadastros duplicados e rode esta migração de novo.';
  else
    create unique index if not exists jogadores_nome_unico
      on public.jogadores (lower(trim(nome)));
  end if;
end $$;

-- Migração: aluguel da quadra passa a ser MENSAL (por período/mensal),
-- não por jogo. Rode este arquivo inteiro no Supabase do sistema já criado:
-- SQL Editor > New query > Run. Pode rodar mais de uma vez sem problema.
-- Depois de rodar, suba os arquivos novos do site no GitHub.

-- 1) O mensal ganha o valor do aluguel do mês e a baixa (quadra paga).
alter table public.mensais
  add column if not exists aluguel_centavos int not null default 0
    check (aluguel_centavos >= 0);
alter table public.mensais
  add column if not exists quadra_paga_em timestamptz;

comment on column public.mensais.aluguel_centavos is
  'Aluguel mensal da quadra neste período (centavos).';
comment on column public.mensais.quadra_paga_em is
  'Quando o aluguel mensal foi pago ao dono da quadra (baixa no caixa).';

-- 2) As colunas de aluguel dos jogos viram legado: ficam zeradas e sem uso.
--    Por jogo só existem confirmações e jogadores avulsos.
update public.jogos
set aluguel_centavos = 0, quadra_paga_em = null
where aluguel_centavos <> 0 or quadra_paga_em is not null;

comment on column public.jogos.aluguel_centavos is
  'Legado sem uso: o aluguel é mensal e fica em mensais.aluguel_centavos.';
comment on column public.jogos.quadra_paga_em is
  'Legado sem uso: a baixa do aluguel é mensal, em mensais.quadra_paga_em.';

-- 3) Visões públicas atualizadas (a pública só lê estas visões).
create or replace view public.publico_mensais as
  select id, nome, inicio, encerramento, vencimento, valor_centavos, situacao,
    aluguel_centavos, quadra_paga_em
  from public.mensais;

drop view if exists public.publico_jogos;
create view public.publico_jogos as
  select id, data, horario, valor_avulso_centavos
  from public.jogos;

grant select on public.publico_mensais, public.publico_jogos
  to anon, authenticated;

-- Pronto. Agora, na área administrativa, abra Gestão dos Mensais, edite o
-- período vigente e informe o "Aluguel mensal da quadra". O campo verde/
-- vermelho da visão pública passa a mostrar a cobertura desse aluguel.

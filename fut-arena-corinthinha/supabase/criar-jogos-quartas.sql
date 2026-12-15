-- Cria os jogos das quartas-feiras de dezembro/2026 (02, 09, 16, 23 e 30/12)
-- às 21:00, sem duplicar datas que já existirem, e vincula os mensalistas do
-- período vigente como participações aguardando confirmação individual.
-- Rode uma vez no Supabase: SQL Editor > New query > Run.
-- (Rode depois da migração supabase/migracao-aluguel-mensal.sql.)
-- Pode rodar de novo sem duplicar jogos nem participações.

-- 1) Jogos das quartas de dezembro/2026 que ainda não existem.
insert into public.jogos (data, horario, aluguel_centavos, quadra_paga_em,
  valor_avulso_centavos, observacoes)
select d.data, '21:00', 0, null,
  coalesce((select valor_avulso_centavos from public.configuracoes where id = 1), 1200),
  ''
from (values (date '2026-12-02'), (date '2026-12-09'), (date '2026-12-16'),
             (date '2026-12-23'), (date '2026-12-30')) as d(data)
where not exists (select 1 from public.jogos j where j.data = d.data);

-- 2) Mensalistas do período vigente entram aguardando confirmação.
--    Período vigente = mensal aberto que cobre dezembro/2026
--    (se houver mais de um, vale o que começou por último).
insert into public.participacoes (jogo_id, jogador_id, tipo, confirmado, valor_centavos)
select j.id, mp.jogador_id, 'mensalista', false, 0
from public.jogos j
cross join public.mensalistas_periodos mp
where j.data in (date '2026-12-02', date '2026-12-09', date '2026-12-16',
                 date '2026-12-23', date '2026-12-30')
  and mp.mensal_id = (
    select m.id from public.mensais m
    where m.situacao = 'aberto'
      and m.inicio <= date '2026-12-31'
      and m.encerramento >= date '2026-12-01'
    order by m.inicio desc
    limit 1)
on conflict (jogo_id, jogador_id) do nothing;

-- Conferência: jogos de dezembro/2026 e quantos mensalistas em cada um.
select j.data, j.horario, count(p.id) as mensalistas_aguardando
from public.jogos j
left join public.participacoes p
  on p.jogo_id = j.id and p.tipo = 'mensalista' and not p.confirmado
where j.data between date '2026-12-01' and date '2026-12-31'
group by j.data, j.horario
order by j.data;

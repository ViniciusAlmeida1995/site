-- Cadastra de uma vez os mensais de dezembro/2026 até dezembro/2027, com os
-- jogos de todas as quartas-feiras de cada mês.
-- Rode UMA vez no Supabase: SQL Editor > New query > Run.
-- ORDEM: rode primeiro supabase/migracao-aluguel-mensal.sql, depois este.
-- É idempotente: pode rodar de novo que não duplica período, cobrança,
-- jogo nem participação. Nada é apagado.
--
-- Cada período: início dia 1, encerramento no último dia do mês,
-- vencimento dia 5, mensalidade R$ 30,00 e aluguel mensal vindo de
-- Configurações (aluguel mensal padrão). Dezembro/2026 entra como
-- 'aberto' e os meses seguintes como 'planejado' — depois você pode
-- ajustar mensalistas e o aluguel de cada mês na Gestão dos Mensais.

-- 1) Mensais de dezembro/2026 a dezembro/2027 (sem duplicar o mesmo início).
insert into public.mensais (nome, inicio, encerramento, vencimento,
  valor_centavos, aluguel_centavos, situacao)
select
  'Mensal de ' || (array['janeiro','fevereiro','março','abril','maio','junho',
    'julho','agosto','setembro','outubro','novembro','dezembro'])
    [extract(month from mes)::int]
    || case when extract(year from mes) > 2026
         then ' de ' || extract(year from mes)::int else '' end,
  mes::date,
  (mes + interval '1 month - 1 day')::date,
  (mes + interval '4 days')::date,
  3000,
  coalesce((select aluguel_padrao_centavos from public.configuracoes where id = 1), 0),
  case when mes = date '2026-12-01' then 'aberto' else 'planejado' end
from generate_series(date '2026-12-01', date '2027-12-01', interval '1 month') as mes
where not exists (
  select 1 from public.mensais m where m.inicio = mes::date);

-- 2) Todos os mensalistas ativos vinculados a cada período (cobrança R$ 30).
insert into public.mensalistas_periodos (mensal_id, jogador_id, valor_centavos)
select m.id, j.id, 3000
from public.mensais m
cross join public.jogadores j
where m.inicio between date '2026-12-01' and date '2027-12-01'
  and m.situacao <> 'encerrado'
  and j.modalidade = 'mensalista'
  and j.situacao_cadastro = 'ativo'
on conflict (mensal_id, jogador_id) do nothing;

-- 3) Jogos de todas as quartas-feiras de cada período, às 21:00
--    (horário e valor do avulso vêm das Configurações), sem duplicar data.
insert into public.jogos (data, horario, aluguel_centavos, quadra_paga_em,
  valor_avulso_centavos, observacoes)
select d::date,
  coalesce((select horario_jogo from public.configuracoes where id = 1), '21:00'),
  0, null,
  coalesce((select valor_avulso_centavos from public.configuracoes where id = 1), 1200),
  ''
from generate_series(date '2026-12-01', date '2027-12-31', interval '1 day') as d
where extract(dow from d) = 3  -- 3 = quarta-feira
  and not exists (select 1 from public.jogos j where j.data = d::date);

-- 4) Mensalistas do período de cada jogo aguardando confirmação individual.
insert into public.participacoes (jogo_id, jogador_id, tipo, confirmado, valor_centavos)
select j.id, mp.jogador_id, 'mensalista', false, 0
from public.jogos j
join public.mensais m
  on j.data between m.inicio and m.encerramento
 and m.inicio between date '2026-12-01' and date '2027-12-01'
join public.mensalistas_periodos mp on mp.mensal_id = m.id
where j.data between date '2026-12-01' and date '2027-12-31'
on conflict (jogo_id, jogador_id) do nothing;

-- Conferência: períodos criados, mensalistas por período e jogos de quarta.
select m.nome, m.inicio, m.encerramento, m.vencimento, m.situacao,
  count(distinct mp.id) as mensalistas,
  count(distinct j.id) as jogos_de_quarta
from public.mensais m
left join public.mensalistas_periodos mp on mp.mensal_id = m.id
left join public.jogos j on j.data between m.inicio and m.encerramento
where m.inicio between date '2026-12-01' and date '2027-12-01'
group by m.id, m.nome, m.inicio, m.encerramento, m.vencimento, m.situacao
order by m.inicio;

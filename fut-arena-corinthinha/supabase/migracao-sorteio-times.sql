-- Migração: sorteio de times por jogo (times de 6, só confirmados).
-- Rode este arquivo inteiro no Supabase do sistema já criado:
-- SQL Editor > New query > Run. Pode rodar mais de uma vez sem problema.
-- Depois de rodar, suba os arquivos novos do site no GitHub.

-- 1) Cada participação guarda em qual time caiu no sorteio
--    (null = ainda sem time / não confirmado).
alter table public.participacoes
  add column if not exists time_numero int
    check (time_numero is null or time_numero >= 1);

comment on column public.participacoes.time_numero is
  'Time do sorteio deste jogo (1, 2, 3...). Null = sem time.';

-- 2) A visão pública passa a enxergar o time de cada confirmado.
create or replace view public.publico_participacoes as
  select id, jogo_id, jogador_id, tipo, confirmado, valor_centavos, time_numero
  from public.participacoes;

grant select on public.publico_participacoes to anon, authenticated;

-- Pronto. Na área administrativa, abra Jogos, confirme os jogadores do jogo
-- e toque em "Sortear times". Os times aparecem também na visão pública.

-- Migração completa: sorteio de times + perfis de usuário + punição manual.
-- Rode este arquivo INTEIRO, uma vez, no Supabase do sistema já criado:
-- SQL Editor > New query > cole tudo > Run. Pode rodar mais de uma vez.
-- Ele junta, na ordem certa, migracao-sorteio-times.sql e
-- migracao-perfis-usuarios.sql (não precisa rodar os dois separados).
-- Depois: publique a Edge Function gerenciar-usuarios (uma vez) e suba
-- os arquivos novos do site no GitHub, sem trocar o js/config.js.

-- =====================================================================
-- PARTE 1: sorteio de times por jogo (times de 6, só confirmados)
-- =====================================================================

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


-- =====================================================================
-- PARTE 2: perfis de usuário (administrador, sorteio e confirmação)
-- =====================================================================

-- Migração: perfis de usuário (administrador, sorteio e confirmação).
-- Rode este arquivo inteiro no Supabase do sistema já criado:
-- SQL Editor > New query > Run. Pode rodar mais de uma vez sem problema.
-- Depois de rodar, suba os arquivos novos do site no GitHub e só então
-- crie os usuários novos no Authentication (veja o README).

-- 1) Coluna do perfil. Quem já é administrador continua 'admin'.
alter table public.administradores
  add column if not exists papel text not null default 'admin';

update public.administradores
set papel = 'admin'
where papel is null or papel not in ('admin', 'sorteio', 'confirmacao');

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'administradores_papel_check') then
    alter table public.administradores
      add constraint administradores_papel_check
      check (papel in ('admin', 'sorteio', 'confirmacao'));
  end if;
end $$;

-- 2) Garante a coluna do sorteio (caso a migração de times não tenha rodado).
alter table public.participacoes
  add column if not exists time_numero int
    check (time_numero is null or time_numero >= 1);

-- 3) Funções de papel, políticas de acesso e RPCs de escrita limitada.
-- Perfis de usuário: 'admin' (acesso total), 'sorteio' (só sortear times)
-- e 'confirmacao' (só confirmar/desconfirmar jogadores por jogo).
create or replace function public.papel_atual() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.administradores where id = auth.uid()
$$;

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.papel_atual() = 'admin', false)
$$;

revoke execute on function public.papel_atual() from public, anon;
revoke execute on function public.eh_admin() from public, anon;
grant execute on function public.papel_atual() to authenticated;
grant execute on function public.eh_admin() to authenticated;

-- Segurança: administrador tem acesso total às tabelas. Os perfis limitados
-- (sorteio/confirmacao) só leem jogos e participações direto na tabela;
-- nomes/configurações eles leem pelas visões públicas (sem telefone nem
-- observações), e a escrita deles é só pelas funções RPC abaixo.
-- A visão pública lê apenas as visões publico_*.
do $$
declare t text;
begin
  foreach t in array array['administradores','configuracoes','jogadores','mensais',
      'mensalistas_periodos','jogos','participacoes','pagamentos','punicoes',
      'movimentacoes_caixa','auditoria'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists admin_total on public.%I', t);
    execute format('create policy admin_total on public.%I for all to authenticated
                    using (public.eh_admin()) with check (public.eh_admin())', t);
  end loop;
end $$;

-- Cada usuário logado lê só o próprio registro, para o site saber o papel.
drop policy if exists proprio_perfil on public.administradores;
create policy proprio_perfil on public.administradores
  for select to authenticated using (id = auth.uid());

-- Leitura direta mínima dos perfis limitados (jogos e participações).
-- Sem policy de insert/update/delete: escrita só via RPC.
drop policy if exists perfil_leitura on public.jogos;
create policy perfil_leitura on public.jogos
  for select to authenticated
  using (public.papel_atual() in ('sorteio', 'confirmacao'));

drop policy if exists perfil_leitura on public.participacoes;
create policy perfil_leitura on public.participacoes
  for select to authenticated
  using (public.papel_atual() in ('sorteio', 'confirmacao'));

-- RPC do sorteio: só admin ou perfil 'sorteio'. Recebe as atribuições
-- [{participacao_id, time_numero}] e valida tudo no servidor: precisam
-- cobrir exatamente os confirmados daquele jogo, em times de até 6
-- (Time 1, Time 2...; o último pode ser o "Próximo", incompleto).
-- Limpa o time de quem não está confirmado. Devolve quantos foram sorteados.
create or replace function public.sortear_times(p_jogo_id uuid, p_atribuicoes jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_papel text := public.papel_atual();
  v_confirmados int;
  v_times int;
begin
  if v_papel is null or v_papel not in ('admin', 'sorteio') then
    raise exception 'Sem permissão para sortear times.' using errcode = '42501';
  end if;
  if p_atribuicoes is null or jsonb_typeof(p_atribuicoes) <> 'array' then
    raise exception 'Atribuições do sorteio inválidas.';
  end if;
  select count(*) into v_confirmados
  from public.participacoes
  where jogo_id = p_jogo_id and confirmado;
  if v_confirmados < 2 then
    raise exception 'Confirme pelo menos 2 jogadores para sortear os times.';
  end if;
  if jsonb_array_length(p_atribuicoes) <> v_confirmados then
    raise exception 'O sorteio precisa incluir todos os jogadores confirmados do jogo.';
  end if;
  v_times := ceil(v_confirmados / 6.0)::int;
  if exists (
    select 1
    from jsonb_to_recordset(p_atribuicoes)
      as a(participacao_id uuid, time_numero int)
    left join public.participacoes p
      on p.id = a.participacao_id and p.jogo_id = p_jogo_id and p.confirmado
    where p.id is null or a.time_numero is null
       or a.time_numero < 1 or a.time_numero > v_times
  ) then
    raise exception 'Atribuição inválida: só jogadores confirmados deste jogo, em times de 1 a %.', v_times;
  end if;
  if (select count(distinct a.participacao_id)
      from jsonb_to_recordset(p_atribuicoes) as a(participacao_id uuid, time_numero int))
     <> v_confirmados then
    raise exception 'Jogador repetido no sorteio.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_atribuicoes) as a(participacao_id uuid, time_numero int)
    group by a.time_numero
    having count(*) > 6
       or (a.time_numero < v_times and count(*) <> 6)
  ) then
    raise exception 'Cada time tem 6 jogadores; só o último (Próximo) pode ficar incompleto.';
  end if;

  update public.participacoes
  set time_numero = null
  where jogo_id = p_jogo_id and not confirmado and time_numero is not null;

  update public.participacoes p
  set time_numero = a.time_numero
  from jsonb_to_recordset(p_atribuicoes) as a(participacao_id uuid, time_numero int)
  where p.id = a.participacao_id;

  return v_confirmados;
end $$;

-- RPC de confirmação: só admin ou perfil 'confirmacao'. Desconfirmar limpa
-- o time sorteado. Perfil limitado não confirma jogador punido/impedido;
-- a liberação expressa continua sendo só do administrador.
create or replace function public.confirmar_participacao(p_participacao_id uuid, p_confirmado boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_papel text := public.papel_atual();
  v_jogador uuid;
begin
  if v_papel is null or v_papel not in ('admin', 'confirmacao') then
    raise exception 'Sem permissão para confirmar jogadores.' using errcode = '42501';
  end if;
  select jogador_id into v_jogador
  from public.participacoes where id = p_participacao_id;
  if v_jogador is null then
    raise exception 'Participação não encontrada.';
  end if;
  if p_confirmado and v_papel <> 'admin' and exists (
    select 1 from public.punicoes
    where jogador_id = v_jogador and impedido
      and (now() at time zone 'America/Sao_Paulo')::date between inicio and encerramento
  ) then
    raise exception 'Jogador punido e impedido. Só o administrador pode liberar.';
  end if;
  update public.participacoes
  set confirmado = p_confirmado,
      time_numero = case when p_confirmado then time_numero else null end
  where id = p_participacao_id;
  return p_confirmado;
end $$;

revoke execute on function public.sortear_times(uuid, jsonb) from public, anon;
revoke execute on function public.confirmar_participacao(uuid, boolean) from public, anon;
grant execute on function public.sortear_times(uuid, jsonb) to authenticated;
grant execute on function public.confirmar_participacao(uuid, boolean) to authenticated;

-- 4) Resultado do sorteio continua público, sem login.
create or replace view public.publico_participacoes as
  select id, jogo_id, jogador_id, tipo, confirmado, valor_centavos, time_numero
  from public.participacoes;

grant select on public.publico_participacoes to anon, authenticated;

-- Pronto. Agora suba os arquivos novos no GitHub e crie os usuários
-- 'sorteio' e 'confirmacao' no Authentication, vinculando o papel de cada
-- um com os comandos do README (seção "Perfis de usuário").

-- =====================================================================
-- PARTE 3: punição manual (nome sem cadastro) + motivo público
-- =====================================================================
-- Punido não precisa ter cadastro de jogador: nome_manual guarda o nome
-- digitado (ex.: pessoa que não é mais bem-vinda no grupo). Ou jogador_id
-- ou nome_manual, nunca os dois vazios. Idempotente.
alter table public.punicoes add column if not exists nome_manual text;
alter table public.punicoes alter column jogador_id drop not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'punicoes_jogador_ou_nome_manual'
      and conrelid = 'public.punicoes'::regclass
  ) then
    alter table public.punicoes
      add constraint punicoes_jogador_ou_nome_manual
      check ((jogador_id is not null)
        <> (nome_manual is not null and btrim(nome_manual) <> ''));
  end if;
end $$;

-- Motivo e nome manual passam a ser públicos (visão pública mostra o
-- motivo após as colunas de valores, zeradas para o punido).
create or replace view public.publico_punicoes as
  select id, jogador_id, nome_manual, motivo, inicio, encerramento, impedido
  from public.punicoes;

grant select on public.publico_punicoes to anon, authenticated;

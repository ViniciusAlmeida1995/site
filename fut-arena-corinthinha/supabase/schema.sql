-- FUT ARENA CORINTHINHA - 21h
-- Rode este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Valores financeiros ficam em centavos (números inteiros).

create extension if not exists pgcrypto;

create table if not exists public.administradores (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default 'Administrador',
  -- Perfil de acesso: admin (total), sorteio ou confirmacao (limitados).
  papel text not null default 'admin'
    check (papel in ('admin', 'sorteio', 'confirmacao')),
  criado_em timestamptz not null default now()
);

create table if not exists public.configuracoes (
  id int primary key default 1 check (id = 1),
  nome_grupo text not null default 'FUT ARENA CORINTHINHA - 21h',
  valor_mensalista_centavos int not null default 3000 check (valor_mensalista_centavos >= 0),
  valor_avulso_centavos int not null default 1200 check (valor_avulso_centavos >= 0),
  aluguel_padrao_centavos int not null default 0 check (aluguel_padrao_centavos >= 0),
  dia_jogo text not null default '',
  horario_jogo text not null default '21:00',
  saldo_inicial_centavos int not null default 0,
  responsavel_financeiro text not null default '',
  pix_tipo_chave text not null default 'CPF',
  pix_chave text not null default '',
  pix_beneficiario text not null default '',
  pix_banco text not null default '',
  telefone_comprovante text not null default '',
  regras text not null default '',
  atualizado_em timestamptz not null default now()
);

create table if not exists public.jogadores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  apelido text not null default '',
  telefone text not null default '',
  modalidade text not null default 'avulso' check (modalidade in ('mensalista','avulso')),
  -- false = mensalista que não renovou: fora dos próximos mensais e das
  -- confirmações de mensalista, mas pode jogar como avulso e reativar.
  mensalista_ativo boolean not null default true,
  situacao_cadastro text not null default 'ativo'
    check (situacao_cadastro in ('ativo','suspenso','inativo')),
  observacoes text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists jogadores_nome_unico
  on public.jogadores (lower(trim(nome)));

create table if not exists public.mensais (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  inicio date not null,
  encerramento date not null,
  vencimento date not null,
  valor_centavos int not null check (valor_centavos >= 0),
  -- Aluguel da quadra é MENSAL: um valor por período, baixado uma vez.
  aluguel_centavos int not null default 0 check (aluguel_centavos >= 0),
  quadra_paga_em timestamptz,
  situacao text not null default 'aberto'
    check (situacao in ('planejado','aberto','encerrado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (encerramento >= inicio)
);

create table if not exists public.mensalistas_periodos (
  id uuid primary key default gen_random_uuid(),
  mensal_id uuid not null references public.mensais(id) on delete cascade,
  jogador_id uuid not null references public.jogadores(id) on delete restrict,
  valor_centavos int not null check (valor_centavos >= 0),
  criado_em timestamptz not null default now(),
  unique (mensal_id, jogador_id)
);

-- Por jogo só existem confirmações e avulsos. As colunas aluguel_centavos e
-- quadra_paga_em são legadas (o aluguel é mensal, fica em mensais), mantidas
-- zeradas e sem uso para não quebrar bancos já criados.
create table if not exists public.jogos (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  horario text not null default '21:00',
  aluguel_centavos int not null default 0 check (aluguel_centavos >= 0),
  valor_avulso_centavos int not null default 1200 check (valor_avulso_centavos >= 0),
  observacoes text not null default '',
  quadra_paga_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.participacoes (
  id uuid primary key default gen_random_uuid(),
  jogo_id uuid not null references public.jogos(id) on delete cascade,
  jogador_id uuid not null references public.jogadores(id) on delete restrict,
  tipo text not null check (tipo in ('mensalista','avulso')),
  confirmado boolean not null default false,
  valor_centavos int not null default 0 check (valor_centavos >= 0),
  liberacao_excecao text not null default '',
  time_numero int check (time_numero is null or time_numero >= 1),
  criado_em timestamptz not null default now(),
  unique (jogo_id, jogador_id)
);

create table if not exists public.pagamentos (
  id uuid primary key default gen_random_uuid(),
  jogador_id uuid not null references public.jogadores(id) on delete restrict,
  mensalista_periodo_id uuid references public.mensalistas_periodos(id) on delete cascade,
  participacao_id uuid references public.participacoes(id) on delete set null,
  valor_centavos int not null check (valor_centavos > 0),
  forma text not null check (forma in ('pix','dinheiro')),
  confirmado boolean not null default false,
  data_pagamento date not null default current_date,
  observacao text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (not (mensalista_periodo_id is not null and participacao_id is not null))
);

create table if not exists public.punicoes (
  id uuid primary key default gen_random_uuid(),
  -- Jogador cadastrado OU nome manual (sem cadastro): exatamente um dos dois.
  jogador_id uuid references public.jogadores(id) on delete restrict,
  nome_manual text,
  motivo text not null,
  inicio date not null,
  encerramento date not null,
  observacao text not null default '',
  impedido boolean not null default true,
  criado_em timestamptz not null default now(),
  check (encerramento >= inicio),
  check ((jogador_id is not null) <> (nome_manual is not null and btrim(nome_manual) <> ''))
);

create table if not exists public.movimentacoes_caixa (
  id uuid primary key default gen_random_uuid(),
  motivo text not null,
  valor_centavos int not null check (valor_centavos <> 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.auditoria (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid,
  tabela text not null,
  acao text not null,
  registro_id text,
  detalhes jsonb,
  criado_em timestamptz not null default now()
);

-- Atualização automática de atualizado_em e registro de auditoria.
create or replace function public.tocar_atualizado_em() returns trigger
language plpgsql as $$
begin new.atualizado_em = now(); return new; end $$;

create or replace function public.registrar_auditoria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.auditoria (usuario_id, tabela, acao, registro_id, detalhes)
  values (auth.uid(), tg_table_name, tg_op,
    coalesce((case when tg_op = 'DELETE' then old.id else new.id end)::text, ''),
    jsonb_build_object('antes', case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
                       'depois', case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end));
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['configuracoes','jogadores','mensais','jogos','pagamentos','movimentacoes_caixa'] loop
    execute format('drop trigger if exists trg_tocar on public.%I', t);
    execute format('create trigger trg_tocar before update on public.%I
                    for each row execute function public.tocar_atualizado_em()', t);
  end loop;
  foreach t in array array['configuracoes','jogadores','mensais','mensalistas_periodos',
      'jogos','participacoes','pagamentos','punicoes','movimentacoes_caixa'] loop
    execute format('drop trigger if exists trg_auditoria on public.%I', t);
    execute format('create trigger trg_auditoria after insert or update or delete on public.%I
                    for each row execute function public.registrar_auditoria()', t);
  end loop;
end $$;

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

create or replace view public.publico_configuracoes as
  select id, nome_grupo, valor_mensalista_centavos, valor_avulso_centavos,
    aluguel_padrao_centavos, dia_jogo, horario_jogo, saldo_inicial_centavos,
    responsavel_financeiro, pix_tipo_chave, pix_chave, pix_beneficiario,
    pix_banco, telefone_comprovante, regras
  from public.configuracoes;

create or replace view public.publico_jogadores as
  select id, nome, apelido, modalidade, situacao_cadastro, criado_em, mensalista_ativo
  from public.jogadores;

create or replace view public.publico_mensais as
  select id, nome, inicio, encerramento, vencimento, valor_centavos, situacao,
    aluguel_centavos, quadra_paga_em
  from public.mensais;

create or replace view public.publico_mensalistas_periodos as
  select id, mensal_id, jogador_id, valor_centavos from public.mensalistas_periodos;

create or replace view public.publico_jogos as
  select id, data, horario, valor_avulso_centavos
  from public.jogos;

create or replace view public.publico_participacoes as
  select id, jogo_id, jogador_id, tipo, confirmado, valor_centavos, time_numero
  from public.participacoes;

create or replace view public.publico_pagamentos as
  select id, jogador_id, mensalista_periodo_id, participacao_id, valor_centavos,
    forma, confirmado, data_pagamento
  from public.pagamentos;

-- Motivo e nome manual são públicos: aparecem na visão pública, logo após
-- as colunas de valores (zeradas para quem está punido).
create or replace view public.publico_punicoes as
  select id, jogador_id, nome_manual, motivo, inicio, encerramento, impedido
  from public.punicoes;

create or replace view public.publico_movimentacoes_caixa as
  select id, valor_centavos, criado_em from public.movimentacoes_caixa;

grant select on public.publico_configuracoes, public.publico_jogadores,
  public.publico_mensais, public.publico_mensalistas_periodos, public.publico_jogos,
  public.publico_participacoes, public.publico_pagamentos, public.publico_punicoes,
  public.publico_movimentacoes_caixa to anon, authenticated;

-- Dados iniciais do grupo (editáveis depois na área administrativa).
insert into public.configuracoes (
  id, valor_mensalista_centavos, valor_avulso_centavos, horario_jogo,
  pix_tipo_chave, pix_chave, pix_beneficiario, pix_banco, telefone_comprovante, regras
) values (
  1, 3000, 1200, '21:00', 'CPF', '40801062896', 'Leonardo Wesley', 'Nubank',
  '11 94269-50988',
$regras$## MENSALISTAS
- Se não for jogar ou perceber que não vai chegar a tempo, retire seu nome da lista. Se possível, faça isso até 1 dia antes do jogo.
- O pagamento não será reembolsado caso não vá jogar. Ao decidir ser mensalista, você assume esse compromisso por sua conta e risco.

## AVULSOS
- O pagamento deverá ser realizado até 5 horas antes do jogo.
- Em caso de desistência, informar, se possível, até 5 horas antes do jogo.
- Só será realizada a devolução do pagamento em casos de trabalho, problemas médicos, familiares ou se não houver jogo.
- Quem colocar o nome na lista e não pagar até 5 horas antes do jogo não poderá jogar e será substituído por outra pessoa da lista de espera, salvo se avisar que realizará o pagamento em dinheiro na quadra.

## TODOS DO GRUPO
- Caso convide alguém, ficará responsável por adicionar a pessoa ao grupo ou cobrar sua presença e pagamento no privado.
- Não será permitido reservar vaga para a próxima semana. Fique atento à abertura da lista; caso contrário, ficará na lista de espera.
- Enviar COMPROVANTE DE PAGAMENTO para o número 11 94269-50988, para atualização do controle financeiro.
- Tentar chegar com 10 minutos de antecedência ao jogo para organizarmos os times.
- O time que perder, assim que sair da quadra, deverá tirar dedos iguais para definir quem jogará no próximo jogo. Não deixar para fazer isso em cima da hora.
- Todos são responsáveis. Portanto, fiquem atentos às regras para evitar cobranças no grupo.$regras$
) on conflict (id) do nothing;

-- Tempo real para a área administrativa (a pública também se atualiza sozinha).
do $$
declare t text;
begin
  foreach t in array array['configuracoes','jogadores','mensais','mensalistas_periodos',
      'jogos','participacoes','pagamentos','punicoes','movimentacoes_caixa'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- A função gerenciar-usuarios usa a chave de serviço (service_role) no
-- servidor para listar/criar usuários; ela precisa de permissão nas tabelas.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

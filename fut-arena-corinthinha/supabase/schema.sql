-- FUT ARENA CORINTHINHA - 21h
-- Rode este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Valores financeiros ficam em centavos (números inteiros).

create extension if not exists pgcrypto;

create table if not exists public.administradores (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default 'Administrador',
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
  criado_em timestamptz not null default now(),
  unique (jogo_id, jogador_id)
);

create table if not exists public.pagamentos (
  id uuid primary key default gen_random_uuid(),
  jogador_id uuid not null references public.jogadores(id) on delete restrict,
  mensalista_periodo_id uuid references public.mensalistas_periodos(id) on delete cascade,
  participacao_id uuid references public.participacoes(id) on delete cascade,
  valor_centavos int not null check (valor_centavos > 0),
  forma text not null check (forma in ('pix','dinheiro')),
  confirmado boolean not null default false,
  data_pagamento date not null default current_date,
  observacao text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check ((mensalista_periodo_id is not null) <> (participacao_id is not null))
);

create table if not exists public.punicoes (
  id uuid primary key default gen_random_uuid(),
  jogador_id uuid not null references public.jogadores(id) on delete restrict,
  motivo text not null,
  inicio date not null,
  encerramento date not null,
  observacao text not null default '',
  impedido boolean not null default true,
  criado_em timestamptz not null default now(),
  check (encerramento >= inicio)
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

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.administradores where id = auth.uid())
$$;

-- Segurança: tabelas só para o administrador autenticado.
-- A visão pública lê apenas as visões publico_* (sem telefone, sem observações).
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

create or replace view public.publico_configuracoes as
  select id, nome_grupo, valor_mensalista_centavos, valor_avulso_centavos,
    aluguel_padrao_centavos, dia_jogo, horario_jogo, saldo_inicial_centavos,
    responsavel_financeiro, pix_tipo_chave, pix_chave, pix_beneficiario,
    pix_banco, telefone_comprovante, regras
  from public.configuracoes;

create or replace view public.publico_jogadores as
  select id, nome, apelido, modalidade, situacao_cadastro, criado_em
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
  select id, jogo_id, jogador_id, tipo, confirmado, valor_centavos
  from public.participacoes;

create or replace view public.publico_pagamentos as
  select id, jogador_id, mensalista_periodo_id, participacao_id, valor_centavos,
    forma, confirmado, data_pagamento
  from public.pagamentos;

create or replace view public.publico_punicoes as
  select id, jogador_id, inicio, encerramento, impedido from public.punicoes;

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

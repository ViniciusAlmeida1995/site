# FUT ARENA CORINTHINHA - 21h — sistema de gestão

Sistema web com duas visões:

- **Pública** (`/`): sem login, só leitura. Campo de futsal que se preenche em
  verde (valor coberto) e vermelho (valor que falta), controle de mensalistas
  e avulsos, times sorteados do jogo, painel financeiro, Pix e regras do grupo. Atualiza sozinha a
  cada 15 segundos quando o administrador altera algo.
- **Administrativa** (`/admin`): login obrigatório, com três perfis:
  **administrador** (acesso total: jogadores, mensais, jogos, pagamentos,
  caixa, punições, inadimplentes, configurações, histórico e cópia de
  segurança), **sorteio** (só ver os jogos/confirmados e sortear os times)
  e **confirmação** (só confirmar/desconfirmar jogadores por jogo). O
  resultado do sorteio continua público, sem login.

O banco de dados é o **Supabase** (gratuito para este uso): os dados ficam
guardados lá, aparecem em qualquer aparelho e a senha nunca fica no código —
quem protege as tabelas são as políticas de acesso (RLS) do `schema.sql`.
A visão pública só enxerga visões resumidas, sem telefone nem observações.

## Passo 1 — Criar o banco no Supabase

1. Crie uma conta em supabase.com e um projeto novo (região São Paulo, se aparecer).
2. No projeto, abra **SQL Editor → New query**.
3. Cole todo o conteúdo de `supabase/schema.sql` e clique em **Run**.
   Isso cria as tabelas, a segurança, o histórico automático e já cadastra os
   valores iniciais (mensalista R$ 30,00, avulso R$ 12,00, chave Pix, regras).

## Passo 2 — Conectar o site ao banco

1. No Supabase, abra **Settings → API** e copie a **Project URL** e a chave
   **anon public**.
2. Abra `js/config.js` e cole os dois valores.
   Nunca use a chave `service_role` no site.

## Passo 3 — Publicar o site

Opção A — **Vercel** (vercel.com): crie conta, **Add New → Project**, envie esta
pasta (ou conecte um repositório Git com estes arquivos) e clique em Deploy.
O `vercel.json` já faz o endereço `/admin` funcionar.

Opção B — **Netlify** (netlify.com): **Add new site → Deploy manually** e arraste
esta pasta. O `netlify.toml` já cuida do `/admin`.

Você recebe um endereço público (ex.: `fut-arena-corinthinha.vercel.app`).
Esse é o link para mandar no grupo. A área administrativa é o mesmo endereço
com `/admin` no fim.

## Passo 4 — Criar o login do administrador

1. No Supabase, abra **Authentication → Users → Add user → Create new user**.
2. E-mail: `administrador@fut-arena-corinthinha.local`
   (é o e-mail interno que o sistema usa para o usuário `administrador`).
3. Senha: a senha inicial que você definiu. Marque **Auto Confirm User**.
4. Copie o **UID** do usuário criado e rode no SQL Editor, trocando o UID:

```sql
insert into public.administradores (id, nome, papel)
values ('COLE-O-UID-AQUI', 'Administrador', 'admin');
```

5. Abra `seu-endereco/admin`, entre com usuário `administrador` e a senha.
6. **Troque a senha** em Configurações → Senha do administrador.

Sem o passo 4, ninguém consegue gravar nada — nem com login válido.

## Como usar no dia a dia

1. **Jogadores**: cadastre cada pessoa uma única vez (mensalista ou avulso).
   Pesquise antes para não duplicar. Inativar não apaga o histórico.
2. **Gestão dos Mensais**: crie o período e marque quem continua. Cada
   selecionado ganha a cobrança do período. O formulário já sugere o mês
   seguinte ao último período (início dia 1, encerramento no último dia,
   vencimento dia 5), tudo editável — qualquer intervalo vale.
   **O início e o encerramento são a referência única do período**: a
   cobrança nova só nasce ao criar um novo período selecionando os
   mensalistas, os jogos das quartas-feiras são gerados só dentro dessas
   datas, e é o **vencimento** que define a inadimplência. No mesmo
   formulário você informa o **aluguel mensal da quadra** (uma vez por
   período, não por jogo) e pode deixar marcada a opção de criar
   automaticamente os jogos de todas as quartas-feiras do período, às
   21:00 (horário das configurações), sem duplicar datas existentes e com
   os mensalistas selecionados aguardando confirmação individual.
3. **Jogos**: por jogo só confirmações e avulsos (R$ 12,00) — não há campo
   de aluguel no jogo. Novo jogo avulso já sugere 7 dias depois do último,
   copia o valor do avulso e traz os mensalistas do período aguardando
   confirmação. Adicione os avulsos já cadastrados. Com os jogadores
   confirmados, toque em **Sortear times** no detalhe do jogo: ele monta
   times de 6 (Time 1, Time 2...) só entre os confirmados; quem sobrar
   forma o próximo time, aguardando completar. Dá para refazer o sorteio
   e copiar os times prontos para o WhatsApp. Os times aparecem também
   na visão pública. Quem for desconfirmado sai do time.
4. **Pagamentos**: registre Pix (entra no caixa na hora) ou dinheiro físico
   (só entra depois de confirmar a entrega). Aceita pagamento parcial.
5. **Paguei a quadra**: no período (Gestão dos Mensais ou Painel), registra
   a baixa do aluguel **mensal** no caixa uma única vez por mês. Dá para
   desfazer. A cobertura (campo verde) e a quitação são informações
   separadas: o campo pode estar 100% verde antes de você pagar o dono.
6. **Caixa**: saldo, entradas e saídas manuais, totais por modalidade.
7. **Punições e inadimplentes**: punição com motivo e período bloqueia a
   confirmação (liberação só expressa, registrada). O punido pode ser um
   jogador cadastrado ou um **nome manual, sem cadastro** (ex.: pessoa que
   não é mais bem-vinda no grupo): em Punições, escolha "Nome manual (sem
   cadastro)", digite o nome, o motivo e o período. Nome manual não entra
   em cobrança, mensal, sorteio nem confirmação. Na visão pública, quem
   está punido aparece com os valores **zerados** e o **motivo da punição**
   logo após as colunas de valores, além da seção "Punidos" (o admin segue
   vendo os valores reais e o caixa não muda). Mensal vencido sem
   pagamento vira inadimplente automaticamente, com dias de atraso.

## Regras das contas (sem contar nada duas vezes)

- Saldo do caixa = saldo inicial + pagamentos **recebidos** + movimentos
  manuais − aluguéis já baixados.
- Pagamento pendente ou dinheiro só avisado **não** entra no saldo.
- O aluguel da quadra é **mensal**: cada período tem o seu valor e a sua
  baixa. Por jogo só existem confirmações e avulsos.
- Campo da visão pública: cobertura do aluguel mensal do período. Valor
  coberto = saldo disponível do caixa, que já inclui mensalidades e
  avulsos recebidos — nenhum valor entra duas vezes.
- Se o aluguel do mês já foi baixado, ele é somado de volta só para mostrar
  a cobertura daquele período; o saldo real continua sendo o do caixa.
- Excedente fica no caixa para os próximos meses: mensalista pago fica pago
  o período inteiro, e a sobra ajuda a cobrir o aluguel do mês seguinte
  (ela não abate a mensalidade seguinte automaticamente).
- Cobrança nova só nasce ao criar um novo período selecionando os
  mensalistas. Início/encerramento definem o período (e quais quartas-feiras
  viram jogo); o vencimento define a inadimplência.

## Backup e manutenção

- **Cópia manual**: Configurações → Baixar cópia (JSON). Guarde o arquivo;
  para restaurar, envie o arquivo na mesma tela.
- **Backup do Supabase**: no plano gratuito, use a cópia manual de vez em
  quando. Nos planos pagos há backup automático diário (Database → Backups).
- **Trocar valores/Pix/regras**: Configurações. Valores padrão novos não
  alteram cobranças antigas.
- **Esqueceu a senha**: Supabase → Authentication → Users → usuário →
  **Send password recovery** ou defina uma nova senha por lá.

## Testes

```
node tests/finance.test.mjs
node tests/sorteio.test.mjs
node tests/perfis.test.mjs
node tests/whatsapp.test.mjs
node tests/punicoes.test.mjs
```

Confere o campo do aluguel mensal, caixa, inadimplência, quartas-feiras do
período, sugestão do próximo mensal, leitura de valores e a divisão do
sorteio em times de 6 (12 = 2 times, 18 = 3, 14 = 6+6+2). O sistema é entregue **sem jogadores, pagamentos ou dados de teste**:
só com os valores padrão, o Pix e as regras que você passou.

## Atualização: aluguel mensal + jogos das quartas

Para quem já tinha o sistema no ar com aluguel por jogo:

1. No Supabase, rode `supabase/migracao-aluguel-mensal.sql` no SQL Editor
   (cria o aluguel mensal no período e zera as colunas legadas dos jogos).
2. Suba os arquivos novos do site por cima dos antigos no GitHub
   (o `js/config.js` já preenchido não precisa ser trocado).
3. Na área administrativa, abra **Gestão dos Mensais**, edite o período
   vigente e informe o **Aluguel mensal da quadra**.
4. Para criar de uma vez os jogos das quartas de dezembro/2026
   (02, 09, 16, 23 e 30/12 às 21:00), rode uma vez
   `supabase/criar-jogos-quartas.sql` no SQL Editor: ele não duplica datas
   existentes e vincula os mensalistas do período vigente aguardando
   confirmação. Nos próximos meses, os jogos das quartas nascem sozinhos
   ao criar o novo mensal, com a opção marcada no formulário.
5. Para deixar tudo cadastrado até dezembro/2027, rode depois da migração
   (passo 1) o arquivo `supabase/cadastrar-ate-dezembro-2027.sql` uma vez
   no SQL Editor. Ele cria os mensais de dezembro/2026 a dezembro/2027
   (dia 1 ao último dia, vencimento dia 5, mensalidade R$ 30,00, aluguel
   mensal das Configurações), vincula todos os mensalistas ativos a cada
   período, cria os jogos de todas as quartas-feiras às 21:00 e as
   participações aguardando confirmação — sem duplicar nada se rodar de
   novo. Dezembro/2026 fica **aberto** e os meses seguintes ficam
   **planejados**: quando cada mês chegar, confira os mensalistas e o
   aluguel daquele período na Gestão dos Mensais e mude a situação para
   aberto. Quem entrar ou sair depois você ajusta período a período.

## Atualização: sorteio de times

Para quem já tinha o sistema no ar:

1. No Supabase, rode `supabase/migracao-sorteio-times.sql` no SQL Editor
   (cria a coluna do time em cada participação e atualiza a visão pública).
2. Suba os arquivos novos do site por cima dos antigos no GitHub
   (o `js/config.js` já preenchido não precisa ser trocado).
3. Na área administrativa, abra **Jogos**, confirme os jogadores do jogo
   e toque em **Sortear times**. Os times de 6 aparecem no admin e na
   visão pública, com botão para copiar e colar no WhatsApp.

## Perfis de usuário

Dá para criar outros administradores (acesso total, cada um com login próprio) e dois logins limitados.
A proteção é no banco (políticas de acesso + funções RPC com checagem de
papel), não só escondendo botões: mesmo chamando a API direto, o perfil
limitado não lê pagamentos/caixa nem grava fora do que pode.

| Login na tela | O que pode fazer |
|---|---|
| `administrador` | Tudo: financeiro, cadastro, configurações, sorteio e confirmação |
| `sorteio` | Ver os jogos e os confirmados, sortear/refazer os times e copiar para o WhatsApp |
| `confirmacao` | Ver os jogos e confirmar/desconfirmar jogadores de cada jogo |

O resultado do sorteio continua **público**: aparece na visão pública, sem
login, para todo o grupo.

### Criar usuários pela tela (recomendado)

Depois de publicar a função uma única vez (passo abaixo), o administrador
cria, redefine a senha e revoga administradores e os usuários de sorteio
e confirmação direto na aba **Usuários**, sem abrir o Supabase. Ao criar um
administrador, defina o nome de login dele (ex.: `leonardo`); sorteio e
confirmação têm login fixo. Ninguém revoga o próprio acesso nem o último
administrador restante.

**Passo único: publicar a função `gerenciar-usuarios`**

1. No Supabase, abra **Edge Functions** no menu da esquerda.
2. Clique em **Deploy a new function** e escolha a opção de escrever/colar
   o código no editor do painel.
3. Nome da função: `gerenciar-usuarios`.
4. Apague o código de exemplo, cole todo o conteúdo de
   `supabase/functions/gerenciar-usuarios/index.ts` e clique em **Deploy**.

Pronto. A função roda no servidor do Supabase e é a única que usa a chave
`service_role` (injetada pela plataforma); essa chave nunca vai para o site
nem para o GitHub. A função só aceita chamadas de quem estiver logado como
administrador.

Alternativa pela linha de comando, com o Supabase CLI instalado e logado:

```
supabase functions deploy gerenciar-usuarios --project-ref SEU-PROJECT-REF
```

### Criar os usuários manualmente pelo painel (alternativa)

1. No Supabase, abra **Authentication → Users → Add user → Create new user**
   e crie os dois usuários, marcando **Auto Confirm User** e com senhas
   definidas por você:
   - E-mail: `sorteio@fut-arena-corinthinha.local`
   - E-mail: `confirmacao@fut-arena-corinthinha.local`
2. Rode no **SQL Editor** para vincular o papel de cada um:

```sql
insert into public.administradores (id, nome, papel)
select id, 'Sorteio', 'sorteio' from auth.users
where email = 'sorteio@fut-arena-corinthinha.local'
on conflict (id) do update set papel = 'sorteio';

insert into public.administradores (id, nome, papel)
select id, 'Confirmação', 'confirmacao' from auth.users
where email = 'confirmacao@fut-arena-corinthinha.local'
on conflict (id) do update set papel = 'confirmacao';
```

3. Cada pessoa entra em `seu-endereco/admin` com o login curto (`sorteio`
   ou `confirmacao`) e a senha dela. Digitar o e-mail completo também
   funciona. Login válido sem papel vinculado é recusado pelo site.

Para tirar o acesso de alguém, apague o usuário em **Authentication →
Users** ou apague o registro dele em `public.administradores`.

## Atualização: perfis de usuário

Para quem já tinha o sistema no ar, nesta ordem:

1. No Supabase, rode `supabase/migracao-perfis-usuarios.sql` no SQL Editor
   (cria a coluna de papel — o administrador atual continua `admin` —,
   as políticas de acesso e as funções de sorteio/confirmação).
2. Suba os arquivos novos do site por cima dos antigos no GitHub
   (o `js/config.js` já preenchido não precisa ser trocado) e aguarde o
   site republicar.
3. Crie os usuários `sorteio` e `confirmacao` e vincule os papéis,
   como na seção **Perfis de usuário** acima.

## Atualização: usuários pela tela do administrador

Para quem já tinha os perfis no ar, nesta ordem:

1. Publique a função `gerenciar-usuarios` uma única vez, como na seção
   **Perfis de usuário** acima (Edge Functions → Deploy a new function,
   colando `supabase/functions/gerenciar-usuarios/index.ts`).
2. Suba os arquivos novos do site por cima dos antigos no GitHub
   (o `js/config.js` já preenchido não precisa ser trocado) e aguarde o
   site republicar.
3. Entre como administrador e use a aba **Usuários** para criar
   administradores e os usuários de sorteio e confirmação, redefinir
   senhas e revogar acessos. Não precisa de migração nova no banco.

## Atualização completa (sorteio + perfis + usuários pela tela + cobrança no WhatsApp)

Pacote único para quem está na versão do aluguel mensal e ainda não aplicou
o sorteio de times, os perfis de usuário nem a criação de usuários pela
tela. Ordem única de aplicação:

1. No Supabase, **SQL Editor → New query**, rode
   `supabase/migracao-completa.sql` inteiro (junta sorteio + perfis, na
   ordem certa; pode rodar mais de uma vez). Não precisa rodar as
   migrações individuais.
2. Publique uma vez a Edge Function `gerenciar-usuarios`
   (**Edge Functions → Deploy a new function**, colando
   `supabase/functions/gerenciar-usuarios/index.ts`). É ela que permite
   criar os usuários de sorteio/confirmação pela tela do administrador.
3. Suba os arquivos do pacote por cima no GitHub
   (**Add file → Upload files**), **sem trocar o `js/config.js`** já
   preenchido, e aguarde o Pages republicar.
4. Entre como administrador na aba **Usuários** e crie os usuários de
   **sorteio** e **confirmação** com as senhas (e outros administradores,
   se quiser, cada um com o próprio login).
5. Cadastre o **telefone** de cada jogador na ficha dele
   (aba **Jogadores → Editar**): é ele que o botão **Cobrar no WhatsApp**
   usa para abrir a conversa com a mensagem pronta. Sem telefone, o botão
   aparece desabilitado com o aviso.

A cobrança no WhatsApp é semiautomática e gratuita: ao lado de cada
jogador com valor em aberto (inadimplentes, cobranças do mensal e avulsos
pendentes no jogo), o botão abre o `wa.me` do jogador com a mensagem já
escrita (valor restante, vencimento, dias de atraso, chave Pix e pedido
de comprovante). Nada é enviado sozinho: o administrador confere e toca
em enviar. Só o perfil administrador vê o botão.

## Atualização: devolução do avulso + filtros + não renovar

Pacote `atualizacao-filtros-renovacao.zip`, com tudo junto:

- **Devolução do avulso que desiste**: ao excluir um avulso que já pagou,
  o site avisa o valor a devolver e registra a saída no caixa
  automaticamente ("Devolução ao avulso ..."). O pagamento fica no
  histórico. Desfazer a exclusão desfaz a devolução também.
- **Filtros na aba Jogadores**: busca por nome/apelido, status (ativo,
  inativo, não renovou, punido, inadimplente) e tipo (mensalista/avulso),
  combináveis, com contador de resultados e botão "Limpar filtros".
- **Não renovar**: botão "Não renovar" na lista de jogadores e nas
  cobranças do mensal. O mensalista fica inativo como mensalista
  (`mensalista_ativo = false`): não entra nos próximos mensais nem nas
  confirmações de mensalista dos jogos futuros, o histórico fica
  guardado e ele **pode jogar como avulso** normalmente. "Reativar
  mensalista" traz ele de volta (entra no próximo mensal; no período
  atual, adicione na Gestão dos Mensais).
- **Sem cadastro duplicado**: cadastrar/editar com nome já existente
  (ignorando acento, caixa e espaços extras) é bloqueado com aviso para
  reativar/editar o cadastro existente. No banco, índice único em
  `lower(trim(nome))`; se já houver nomes duplicados, a migração avisa
  (notice) e não cria o índice — junte os duplicados e rode de novo.

Ordem de aplicação:

1. No Supabase, **SQL Editor → New query**, rode
   `supabase/migracao-filtros-renovacao.sql` inteiro (junta a devolução
   do avulso, o `mensalista_ativo` e o índice único; pode rodar mais de
   uma vez). Não precisa rodar a `migracao-devolucao-avulso.sql` separada.
2. Suba os arquivos do pacote por cima no GitHub
   (**Add file → Upload files**), **sem trocar o `js/config.js`**, e
   aguarde o Pages republicar.

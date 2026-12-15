# FUT ARENA CORINTHINHA - 21h — sistema de gestão

Sistema web com duas visões:

- **Pública** (`/`): sem login, só leitura. Campo de futsal que se preenche em
  verde (valor coberto) e vermelho (valor que falta), controle de mensalistas
  e avulsos, painel financeiro, Pix e regras do grupo. Atualiza sozinha a
  cada 15 segundos quando o administrador altera algo.
- **Administrativa** (`/admin`): login obrigatório. Jogadores, mensais, jogos,
  pagamentos, caixa, punições, inadimplentes, configurações, histórico e
  cópia de segurança.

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
insert into public.administradores (id, nome)
values ('COLE-O-UID-AQUI', 'Administrador');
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
   confirmação. Adicione os avulsos já cadastrados.
4. **Pagamentos**: registre Pix (entra no caixa na hora) ou dinheiro físico
   (só entra depois de confirmar a entrega). Aceita pagamento parcial.
5. **Paguei a quadra**: no período (Gestão dos Mensais ou Painel), registra
   a baixa do aluguel **mensal** no caixa uma única vez por mês. Dá para
   desfazer. A cobertura (campo verde) e a quitação são informações
   separadas: o campo pode estar 100% verde antes de você pagar o dono.
6. **Caixa**: saldo, entradas e saídas manuais, totais por modalidade.
7. **Punições e inadimplentes**: punição com motivo e período bloqueia a
   confirmação (liberação só expressa, registrada). Mensal vencido sem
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
```

Confere o campo do aluguel mensal, caixa, inadimplência, quartas-feiras do
período, sugestão do próximo mensal e leitura de valores. O sistema é entregue **sem jogadores, pagamentos ou dados de teste**:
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

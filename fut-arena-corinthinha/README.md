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
2. **Gestão dos Mensais**: crie o período (datas livres, valor, vencimento) e
   marque quem continua. Cada selecionado ganha a cobrança do período.
3. **Jogos**: novo jogo já sugere 7 dias depois do último, copia aluguel e
   valor do avulso e traz os mensalistas do período aguardando confirmação.
   Adicione os avulsos já cadastrados.
4. **Pagamentos**: registre Pix (entra no caixa na hora) ou dinheiro físico
   (só entra depois de confirmar a entrega). Aceita pagamento parcial.
5. **Paguei a quadra**: no jogo, registra a baixa do aluguel no caixa uma
   única vez. Dá para desfazer. A cobertura (campo verde) e a quitação são
   informações separadas, como pedido.
6. **Caixa**: saldo, entradas e saídas manuais, totais por modalidade.
7. **Punições e inadimplentes**: punição com motivo e período bloqueia a
   confirmação (liberação só expressa, registrada). Mensal vencido sem
   pagamento vira inadimplente automaticamente, com dias de atraso.

## Regras das contas (sem contar nada duas vezes)

- Saldo do caixa = saldo inicial + pagamentos **recebidos** + movimentos
  manuais − aluguéis já baixados.
- Pagamento pendente ou dinheiro só avisado **não** entra no saldo.
- Campo do jogo: valor coberto = caixa aplicável + recebidos dos avulsos do
  jogo. Como o saldo já inclui todos os recebidos, o "caixa aplicável" é o
  saldo menos os recebidos daquele jogo — assim nenhum valor entra duas
  vezes, e as mensalidades recebidas contam na cobertura pelo caixa.
- Se a quadra já foi paga, o aluguel é somado de volta só para mostrar a
  cobertura daquele jogo; o saldo real continua sendo o do caixa.
- Excedente fica no caixa para os próximos jogos.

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

Confere os 5 exemplos do campo financeiro, caixa, inadimplência e leitura de
valores. O sistema é entregue **sem jogadores, pagamentos ou dados de teste**:
só com os valores padrão, o Pix e as regras que você passou.

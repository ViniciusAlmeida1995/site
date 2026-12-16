# Publicar no GitHub Pages — FUT ARENA CORINTHINHA - 21h

O GitHub Pages hospeda só a parte visual do site (HTML, CSS e JavaScript).
O banco de dados, o login do administrador e os dados compartilhados ficam no
Supabase. Os dois juntos fazem o sistema funcionar: link público para os
jogadores e área administrativa protegida.

## Antes: Supabase (uma vez)

1. Crie um projeto gratuito em https://supabase.com
2. No projeto, abra **SQL Editor**, cole todo o conteúdo de
   `supabase/schema.sql` e clique em **Run**.
3. Em **Authentication > Users**, crie o usuário administrador:
   e-mail `administrador@fut-arena-corinthinha.local` e a senha que você
   escolheu. Depois rode no SQL Editor o comando do passo 4 do `README.md`
   para liberar esse usuário como administrador.
4. Em **Settings > API**, copie a **Project URL** e a chave **anon/public**
   e cole as duas em `js/config.js`. Nunca coloque a chave `service_role`
   nem a senha do administrador no código.

## Publicar no GitHub

1. Crie uma conta em https://github.com (se ainda não tiver).
2. Clique em **New repository**, dê um nome (por exemplo
   `fut-arena-corinthinha`), deixe **Public** e crie o repositório.
3. Na página do repositório, clique em **Add file > Upload files** e envie
   **o conteúdo** desta pasta (index.html, admin/, css/, js/, supabase/,
   README.md etc.), não o arquivo .zip. Confirme com **Commit changes**.
   - Atenção: arquivos que começam com ponto, como `.nojekyll`, podem não
     ir pelo arrastar-e-soltar. Ele é opcional neste projeto; se não subir,
     tudo bem.
4. No repositório, abra **Settings > Pages**. Em **Build and deployment**,
   escolha **Deploy from a branch**, branch `main`, pasta `/ (root)` e
   clique em **Save**.
5. Aguarde 1 ou 2 minutos. O endereço aparece na mesma tela de Pages:
   `https://SEU-USUARIO.github.io/fut-arena-corinthinha/`
   - Visão pública (para o grupo): esse endereço.
   - Área administrativa: o mesmo endereço com `admin/` no fim:
     `https://SEU-USUARIO.github.io/fut-arena-corinthinha/admin/`

## Atualizar o site depois

Envie os arquivos alterados de novo pelo **Upload files** (ou edite direto no
GitHub) e faça commit. O GitHub Pages republica sozinho em 1 ou 2 minutos.
Os dados não ficam no GitHub, então atualizar o site não apaga jogadores,
pagamentos nem o caixa.

## Cuidados

- O repositório público mostra o código para qualquer pessoa. Isso é normal
  neste sistema: a chave `anon/public` pode ficar visível porque quem protege
  os dados são as políticas de acesso (RLS) do Supabase. A senha do
  administrador e a chave `service_role` nunca vão para o GitHub.
- Se a página abrir pedindo para conectar o banco, confira se `js/config.js`
  no GitHub está com a URL e a chave anon preenchidas.
- Backup: use o botão de cópia de segurança na área administrativa e também
  os backups do Supabase (Database > Backups).

## Atualizar o site (ex.: aluguel mensal, sorteio de times, perfis de usuário)

1. Se a atualização tiver arquivo de migração em `supabase/`
   (ex.: `migracao-aluguel-mensal.sql`, `migracao-sorteio-times.sql`,
   `migracao-perfis-usuarios.sql`), rode ele primeiro no SQL Editor
   do Supabase.
2. Suba os arquivos alterados por cima dos antigos no GitHub
   (**Add file > Upload files**). Não precisa trocar o `js/config.js`
   já preenchido.
3. Aguarde 1 ou 2 minutos e recarregue o site. Os dados ficam no Supabase,
   então atualizar o site não apaga jogadores, pagamentos nem o caixa.

Na atualização de **perfis de usuário**, depois da migração e de subir os
arquivos, crie no Supabase (**Authentication → Users**) os usuários
`sorteio@fut-arena-corinthinha.local` e
`confirmacao@fut-arena-corinthinha.local` e vincule os papéis com os
comandos da seção "Perfis de usuário" do `README.md`. Eles entram no
`/admin` com os logins curtos `sorteio` e `confirmacao`.

## Pacote de atualização completa (sorteio + perfis + usuários + WhatsApp)

1. Rode `supabase/migracao-completa.sql` no SQL Editor do Supabase
   (um arquivo só, no lugar das migrações individuais).
2. Publique uma vez a Edge Function `gerenciar-usuarios`
   (Edge Functions → Deploy a new function, colando
   `supabase/functions/gerenciar-usuarios/index.ts`).
3. Suba os arquivos do pacote por cima no GitHub, sem trocar o
   `js/config.js`, e aguarde o Pages republicar.
4. Crie os usuários de sorteio e confirmação pela tela (aba **Usuários**);
   outros administradores também podem ser criados ali, cada um com o
   próprio login.
5. Cadastre os telefones dos jogadores para o botão
   **Cobrar no WhatsApp** funcionar.

// Gerenciar usuários dos perfis limitados (sorteio e confirmação) pela tela
// do administrador, sem abrir o painel do Supabase.
//
// Segurança: esta função roda no servidor do Supabase. A chave service_role
// vem das variáveis injetadas pela plataforma e NUNCA vai para o site.
// Quem chama precisa estar logado e ter papel 'admin' em
// public.administradores; qualquer outro perfil recebe 403. A função nunca
// cria, altera ou apaga um administrador.

import { createClient } from "jsr:@supabase/supabase-js@2";

const EMAILS: Record<string, string> = {
  sorteio: "sorteio@fut-arena-corinthinha.local",
  confirmacao: "confirmacao@fut-arena-corinthinha.local",
};
const NOMES: Record<string, string> = {
  sorteio: "Sorteio",
  confirmacao: "Confirmação",
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
const erro = (mensagem: string, status = 400) => json({ erro: mensagem }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return erro("Método não permitido.", 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    return erro("Função sem as variáveis do Supabase. Publique de novo pelo painel.", 500);
  }

  // 1) Quem está chamando? Precisa de login válido.
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return erro("Faça login como administrador para gerenciar usuários.", 401);

  const clienteUsuario = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await clienteUsuario.auth.getUser(token);
  if (userError || !userData?.user) return erro("Sessão inválida. Entre de novo.", 401);

  // 2) O chamador é administrador? (consulta com o próprio JWT, via RLS)
  const { data: perfil } = await clienteUsuario
    .from("administradores")
    .select("papel")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (perfil?.papel !== "admin") {
    return erro("Só o administrador pode gerenciar usuários.", 403);
  }

  // 3) Daqui em diante, operações administrativas com service role.
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return erro("Pedido inválido."); }
  const acao = String(body.acao || "");
  const papel = String(body.papel || "");
  const senha = String(body.senha || "");
  const nome = String(body.nome || "").trim();

  async function listar() {
    const { data: perfis, error } = await admin
      .from("administradores")
      .select("id, nome, papel, criado_em")
      .order("criado_em");
    if (error) return erro("Não foi possível listar os usuários: " + error.message, 500);
    const { data: lista } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const emailPorId = new Map((lista?.users || []).map((u) => [u.id, u.email || ""]));
    return json({
      usuarios: (perfis || []).map((p) => ({
        id: p.id, nome: p.nome, papel: p.papel,
        email: emailPorId.get(p.id) || "", criado_em: p.criado_em,
      })),
    });
  }

  if (acao === "listar") return listar();

  // Ações de escrita: só perfis limitados, nunca admin.
  if (!EMAILS[papel]) {
    return erro("Perfil inválido. Use sorteio ou confirmacao. Administrador não é gerenciado por aqui.");
  }
  const email = EMAILS[papel];

  async function acharUsuario() {
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    return (data?.users || []).find((u) => (u.email || "").toLowerCase() === email) || null;
  }

  if (acao === "criar") {
    if (senha.length < 8) return erro("A senha precisa ter pelo menos 8 caracteres.");
    const existente = await acharUsuario();
    if (existente) {
      return erro(`O usuário de ${NOMES[papel].toLowerCase()} já existe. Use "Redefinir senha" se ele esqueceu a senha.`, 409);
    }
    const { data: criado, error } = await admin.auth.admin.createUser({
      email, password: senha, email_confirm: true,
    });
    if (error || !criado?.user) {
      return erro("Não foi possível criar o usuário: " + (error?.message || "erro desconhecido"), 500);
    }
    const { error: vinculoError } = await admin.from("administradores").upsert({
      id: criado.user.id, nome: nome || NOMES[papel], papel,
    });
    if (vinculoError) {
      await admin.auth.admin.deleteUser(criado.user.id);
      return erro("Usuário criado, mas o vínculo de perfil falhou e foi desfeito: " + vinculoError.message, 500);
    }
    return listar();
  }

  if (acao === "redefinir_senha") {
    if (senha.length < 8) return erro("A senha precisa ter pelo menos 8 caracteres.");
    const existente = await acharUsuario();
    if (!existente) return erro(`Ainda não existe usuário de ${NOMES[papel].toLowerCase()}. Crie primeiro.`, 404);
    const { error } = await admin.auth.admin.updateUserById(existente.id, { password: senha });
    if (error) return erro("Não foi possível redefinir a senha: " + error.message, 500);
    // Garante o vínculo de perfil, caso tenha sido criado manualmente antes.
    await admin.from("administradores").upsert({
      id: existente.id, nome: nome || NOMES[papel], papel,
    });
    return listar();
  }

  if (acao === "revogar") {
    const existente = await acharUsuario();
    if (!existente) return erro(`Não existe usuário de ${NOMES[papel].toLowerCase()} para revogar.`, 404);
    const { error } = await admin.auth.admin.deleteUser(existente.id);
    if (error) return erro("Não foi possível revogar o acesso: " + error.message, 500);
    // O registro em administradores cai junto (on delete cascade); garante:
    await admin.from("administradores").delete().eq("id", existente.id);
    return listar();
  }

  return erro("Ação inválida. Use listar, criar, redefinir_senha ou revogar.");
});

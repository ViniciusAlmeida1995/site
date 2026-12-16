import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL } from "./config.js";
import { emailDoUsuario, papelValido } from "./utils.js";

export const configured =
  SUPABASE_URL.startsWith("https://") && SUPABASE_ANON_KEY.length > 30;

export const supabase = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const PUBLIC_VIEWS = {
  config: "publico_configuracoes",
  jogadores: "publico_jogadores",
  mensais: "publico_mensais",
  mensalistas: "publico_mensalistas_periodos",
  jogos: "publico_jogos",
  participacoes: "publico_participacoes",
  pagamentos: "publico_pagamentos",
  punicoes: "publico_punicoes",
  movimentos: "publico_movimentacoes_caixa",
};

const ADMIN_TABLES = {
  config: "configuracoes",
  jogadores: "jogadores",
  mensais: "mensais",
  mensalistas: "mensalistas_periodos",
  jogos: "jogos",
  participacoes: "participacoes",
  pagamentos: "pagamentos",
  punicoes: "punicoes",
  movimentos: "movimentacoes_caixa",
  auditoria: "auditoria",
};

async function loadAll(map) {
  const entries = Object.entries(map);
  const results = await Promise.all(entries.map(([, table]) =>
    supabase.from(table).select("*").limit(5000)));
  const state = {};
  results.forEach((r, i) => {
    if (r.error) throw new Error(`${entries[i][1]}: ${r.error.message}`);
    state[entries[i][0]] = r.data || [];
  });
  state.config = state.config[0] || null;
  state.auditoria = (state.auditoria || [])
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  return state;
}

export const loadPublic = () => loadAll(PUBLIC_VIEWS);
export const loadAdmin = () => loadAll(ADMIN_TABLES);

// Perfis limitados (sorteio/confirmacao) carregam só o necessário para a
// tela de jogos, pelas visões públicas (sem telefone, observações nem
// financeiro). O restante vem vazio para a tela não quebrar.
const LIMITED_VIEWS = {
  config: "publico_configuracoes",
  jogadores: "publico_jogadores",
  jogos: "publico_jogos",
  participacoes: "publico_participacoes",
};
export async function loadLimited() {
  const state = await loadAll(LIMITED_VIEWS);
  return { mensais: [], mensalistas: [], pagamentos: [], punicoes: [],
    movimentos: [], auditoria: [], ...state };
}
export const loadByRole = (papel) =>
  papel === "admin" ? loadAdmin() : loadLimited();

export async function currentSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function login(usuario, senha) {
  // "administrador" usa o e-mail do config.js; qualquer outro login curto
  // (sorteio, confirmacao ou outro administrador) vira e-mail interno;
  // e-mail completo digitado passa direto.
  const email = String(usuario).trim().toLowerCase() === "administrador"
    ? ADMIN_EMAIL : emailDoUsuario(usuario);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error("Usuário ou senha incorretos.");
  return data.session;
}

export const logout = () => supabase.auth.signOut();

// Papel do usuário logado ('admin' | 'sorteio' | 'confirmacao') ou null
// se ele não tiver perfil cadastrado. A política proprio_perfil só deixa
// cada um ler o próprio registro.
export async function getPapel(userId) {
  const { data, error } = await supabase.from("administradores")
    .select("nome, papel").eq("id", userId).maybeSingle();
  if (error || !data || !papelValido(data.papel)) return null;
  return { papel: data.papel, nome: data.nome || "" };
}
export async function isAdmin(userId) {
  return (await getPapel(userId))?.papel === "admin";
}

// Escritas dos perfis limitados: só via RPC, com checagem de papel e
// validação no servidor (ver supabase/migracao-perfis-usuarios.sql).
export async function sortearTimesRpc(jogoId, atribuicoes) {
  const { data, error } = await supabase.rpc("sortear_times",
    { p_jogo_id: jogoId, p_atribuicoes: atribuicoes });
  if (error) throw new Error(error.message);
  return data;
}
export async function confirmarParticipacaoRpc(participacaoId, confirmado) {
  const { data, error } = await supabase.rpc("confirmar_participacao",
    { p_participacao_id: participacaoId, p_confirmado: confirmado });
  if (error) throw new Error(error.message);
  return data;
}

export async function changePassword(novaSenha) {
  const { error } = await supabase.auth.updateUser({ password: novaSenha });
  if (error) throw new Error(error.message);
}

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export const insertRow = (table, row) =>
  run(supabase.from(table).insert(row).select().single());
export const insertRows = (table, rows) =>
  run(supabase.from(table).insert(rows).select());
export const updateRow = (table, id, patch) =>
  run(supabase.from(table).update(patch).eq("id", id).select().single());
export const deleteRow = (table, id) =>
  run(supabase.from(table).delete().eq("id", id));
export const upsertRows = (table, rows) =>
  run(supabase.from(table).upsert(rows).select());

// Criar/redefinir/revogar usuários dos perfis limitados pela tela do
// administrador. Quem executa é a Edge Function "gerenciar-usuarios", no
// servidor do Supabase; o site nunca vê a chave service_role.
export async function gerenciarUsuarios(body) {
  const { data, error } = await supabase.functions.invoke("gerenciar-usuarios", { body });
  if (error) {
    let mensagem = "";
    try { mensagem = (await error.context?.json())?.erro || ""; } catch { /* sem corpo */ }
    if (!mensagem) {
      mensagem = /not found|404|failed to fetch|network/i.test(error.message || "")
        ? "A função de gerenciar usuários ainda não foi publicada no Supabase. Veja o passo único no README (Edge Functions > Deploy a new function, nome gerenciar-usuarios)."
        : (error.message || "Não foi possível gerenciar os usuários.");
    }
    throw new Error(mensagem);
  }
  if (data?.erro) throw new Error(data.erro);
  return data;
}

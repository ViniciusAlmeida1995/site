import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL } from "./config.js";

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

export async function currentSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function login(usuario, senha) {
  const email = usuario.trim().toLowerCase() === "administrador"
    ? ADMIN_EMAIL : usuario.trim();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error("Usuário ou senha incorretos.");
  return data.session;
}

export const logout = () => supabase.auth.signOut();

export async function isAdmin(userId) {
  const { data, error } = await supabase.from("administradores")
    .select("id").eq("id", userId).maybeSingle();
  return !error && !!data;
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

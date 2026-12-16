import {
  fmtBRL, parseMoneyToCents, centsToInput, todaySP, fmtDate, fmtDateTime,
  addDays, wednesdaysBetween, nextPeriodSuggestion, escapeHtml as esc, norm, paymentReceived, obligationSummary,
  coverage, cashBalance, sortearTimes, PAPEL_LABEL, podeSortear, podeConfirmar,
  linkCobrancaWhatsApp, punicaoVigente, punicaoAtivaDoJogador,
  nomeDaPunicao, valoresPublicos, jogadorDuplicado, ehMensalistaAtivo,
  naoRenovou, mensalistasParaNovoPeriodo, filtrarJogadores,
} from "./utils.js";
import {
  configured, supabase, loadPublic, loadByRole, currentSession, login, logout,
  getPapel, sortearTimesRpc, confirmarParticipacaoRpc, gerenciarUsuarios,
  changePassword, insertRow, insertRows, updateRow, deleteRow, upsertRows,
} from "./data.js";

const app = document.getElementById("app");
const toastEl = document.getElementById("toast");
const state = {
  route: location.pathname.includes("/admin") ? "admin" : "publico",
  data: null, session: null, papel: null, nomeUsuario: "", tab: "painel",
  selGame: null, selMensal: null, edit: {}, filters: {}, search: "",
  detailPlayer: null, signature: "", usuarios: undefined, usuariosErro: "",
};

const D = () => state.data;
const cfg = () => D().config || {};
const byId = (arr, id) => arr.find((x) => x.id === id);
const player = (id) => byId(D().jogadores, id);
const playerName = (id) => { const p = player(id); return p ? (p.apelido || p.nome) : "—"; };
const mensal = (id) => byId(D().mensais, id);
const jogo = (id) => byId(D().jogos, id);
const sortedGames = () => [...D().jogos].sort((a, b) => b.data.localeCompare(a.data));
const sortedMensais = () => [...D().mensais].sort((a, b) => b.inicio.localeCompare(a.inicio));
const balance = () => cashBalance(cfg(), D().pagamentos, D().movimentos, D().mensais);

function currentMensal() {
  const t = todaySP(), list = sortedMensais();
  return list.find((m) => m.situacao === "aberto" && m.inicio <= t && t <= m.encerramento)
    || list.find((m) => m.situacao === "aberto")
    || [...list].reverse().find((m) => m.situacao === "planejado")
    || list[0] || null;
}
function nextGame() {
  const t = todaySP();
  const futuros = [...D().jogos].filter((j) => j.data >= t)
    .sort((a, b) => a.data.localeCompare(b.data));
  return futuros[0] || sortedGames()[0] || null;
}
const selGame = () => jogo(state.selGame) || nextGame();
const selMensal = () => mensal(state.selMensal) || currentMensal();

const paymentsOfMensalista = (id) => D().pagamentos.filter((p) => p.mensalista_periodo_id === id);
const paymentsOfParticipacao = (id) => D().pagamentos.filter((p) => p.participacao_id === id);

function mensalObligation(mp) {
  const m = mensal(mp.mensal_id);
  return { tipo: "mensal", id: mp.id, jogador_id: mp.jogador_id, mensal_id: mp.mensal_id,
    rotulo: m ? m.nome : "Mensal", vencimento: m?.vencimento,
    ...obligationSummary(mp.valor_centavos, paymentsOfMensalista(mp.id), m?.vencimento) };
}
function avulsoObligation(part) {
  const j = jogo(part.jogo_id);
  return { tipo: "avulso", id: part.id, jogador_id: part.jogador_id, jogo_id: part.jogo_id,
    rotulo: j ? `Jogo de ${fmtDate(j.data)}` : "Jogo", vencimento: j?.data,
    ...obligationSummary(part.valor_centavos, paymentsOfParticipacao(part.id), j?.data) };
}

// Botão "Cobrar no WhatsApp" (só administrador): abre o wa.me do jogador com
// a mensagem pronta; nada é enviado automaticamente. Sem telefone válido na
// ficha, o botão fica desabilitado com o aviso para cadastrar.
function cobrarWhatsBtn(o) {
  if (state.papel !== "admin" || !o || o.restante <= 0) return "";
  const jog = player(o.jogador_id);
  const c = cfg();
  const link = linkCobrancaWhatsApp({
    telefone: jog?.telefone, nome: playerName(o.jogador_id), tipo: o.tipo,
    rotulo: o.rotulo, restanteCentavos: o.restante, vencimento: o.vencimento,
    diasAtraso: o.diasAtraso, pixChave: c.pix_chave,
    pixBeneficiario: c.pix_beneficiario,
    telefoneComprovante: c.telefone_comprovante, nomeGrupo: c.nome_grupo,
  });
  if (!link)
    return `<button type="button" class="small" disabled title="Cadastre o telefone na ficha do jogador (aba Jogadores > Editar) para cobrar pelo WhatsApp">Cobrar no WhatsApp (sem telefone)</button>`;
  return `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">Cobrar no WhatsApp</a>`;
}

const allObligations = () => [
  ...D().mensalistas.map(mensalObligation),
  ...D().participacoes.filter((p) => p.tipo === "avulso").map(avulsoObligation),
];
const activePunishment = (jogadorId) => punicaoAtivaDoJogador(D().punicoes, jogadorId);
const punishmentName = (p) => nomeDaPunicao(p, p.jogador_id ? playerName(p.jogador_id) : null);
const activePunishments = () => D().punicoes.filter((p) => punicaoVigente(p));
function playerStatus(p) {
  if (activePunishment(p.id)) return "punido";
  const obs = allObligations().filter((o) => o.jogador_id === p.id);
  if (obs.some((o) => o.situacao === "inadimplente" && o.tipo === "mensal")) return "inadimplente";
  if (obs.some((o) => o.restante > 0)) return "pendente";
  return p.situacao_cadastro === "ativo" ? "ativo" : p.situacao_cadastro;
}

// Cobertura do aluguel MENSAL do período, sem contar nada duas vezes: o saldo
// do caixa já inclui mensalidades e avulsos recebidos. Se o aluguel do mês já
// foi baixado, ele é somado de volta só para o campo continuar mostrando a
// cobertura (o saldo real segue sendo o do caixa).
function mensalCoverage(m) {
  const aluguel = m.aluguel_centavos || 0;
  const disponivel = balance() + (m.quadra_paga_em ? aluguel : 0);
  return { disponivel, aluguel, ...coverage(disponivel, aluguel) };
}
// Recebido dos avulsos de um jogo (informativo; já está dentro do saldo).
function avulsosRecebidosJogo(j) {
  const partIds = D().participacoes.filter((p) => p.jogo_id === j.id).map((p) => p.id);
  return D().pagamentos
    .filter((p) => partIds.includes(p.participacao_id) && paymentReceived(p))
    .reduce((a, p) => a + p.valor_centavos, 0);
}

// Times sorteados de um jogo: só confirmados com time_numero, agrupados
// por número (Time 1, Time 2...). Desconfirmado nunca aparece num time.
function teamsOfGame(j) {
  const parts = D().participacoes.filter((x) =>
    x.jogo_id === j.id && x.confirmado && x.time_numero != null);
  const times = new Map();
  for (const part of parts) {
    if (!times.has(part.time_numero)) times.set(part.time_numero, []);
    times.get(part.time_numero).push(part);
  }
  return [...times.entries()].sort((a, b) => a[0] - b[0])
    .map(([numero, membros]) => ({ numero, membros }));
}
function teamsGridHtml(j) {
  const times = teamsOfGame(j);
  if (!times.length)
    return `<p class="muted">O sorteio dos times ainda não foi feito para este jogo.</p>`;
  return `<div class="grid c3">${times.map(({ numero, membros }) => `
    <div class="stat"><div class="l">${membros.length < 6
      ? `Próximo — aguardando completar (${membros.length} de 6)` : `Time ${numero}`}</div>
      <ol style="margin:8px 0 0;padding-left:22px">${membros.map((x) =>
        `<li>${esc(playerName(x.jogador_id))}</li>`).join("")}</ol></div>`).join("")}</div>`;
}
function teamsWhatsText(j) {
  const times = teamsOfGame(j);
  const linhas = [`FUT ARENA CORINTHINHA - 21h`,
    `Times do jogo de ${fmtDate(j.data)} às ${j.horario}`, ""];
  for (const { numero, membros } of times) {
    linhas.push(membros.length < 6 ? "Próximo (aguardando completar):" : `Time ${numero}:`);
    membros.forEach((x, i) => linhas.push(`${i + 1}. ${playerName(x.jogador_id)}`));
    linhas.push("");
  }
  return linhas.join("\n").trim();
}

const STATUS_LABEL = {
  pago: "Pago", parcial: "Parcial", pendente: "Pendente", avisou: "Avisou que vai trazer",
  inadimplente: "Inadimplente", punido: "Punido", ativo: "Ativo",
  suspenso: "Suspenso", inativo: "Inativo",
};
function badge(situacao, contexto) {
  let label = STATUS_LABEL[situacao] || situacao;
  if (contexto === "avulso" && situacao === "inadimplente") label = "Não regularizado";
  const cls = { pago: "b-pago", ativo: "b-pago", pendente: "b-pendente", parcial: "b-pendente",
    inadimplente: "b-inadimplente", punido: "b-punido", avisou: "b-avisou" }[situacao] || "b-info";
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function courtSvg(pctVerde) {
  const w = Math.max(0, Math.min(100, pctVerde)) * 6.4;
  return `<svg class="court" viewBox="0 0 640 400" role="img"
    aria-label="Quadra ${Math.round(pctVerde)}% verde (valor coberto) e ${Math.round(100 - pctVerde)}% vermelha (valor que falta)">
    <defs><clipPath id="courtClip"><rect x="0" y="0" width="640" height="400" rx="14"/></clipPath></defs>
    <g clip-path="url(#courtClip)">
      <rect width="640" height="400" fill="#c62828"/>
      <rect width="${w}" height="400" fill="#1e9e4a"/>
      <g fill="none" stroke="#fff" stroke-width="4">
        <rect x="24" y="24" width="592" height="352"/>
        <line x1="320" y1="24" x2="320" y2="376"/>
        <circle cx="320" cy="200" r="62"/>
        <rect x="24" y="110" width="92" height="180"/>
        <rect x="524" y="110" width="92" height="180"/>
        <path d="M116 158 A62 62 0 0 1 116 242"/>
        <path d="M524 158 A62 62 0 0 0 524 242"/>
      </g>
      <circle cx="320" cy="200" r="5" fill="#fff"/>
      <rect x="6" y="168" width="18" height="64" fill="none" stroke="#fff" stroke-width="4"/>
      <rect x="616" y="168" width="18" height="64" fill="none" stroke="#fff" stroke-width="4"/>
    </g></svg>`;
}

function renderRules(texto) {
  let html = "", inList = false;
  for (const line of String(texto || "").split("\n")) {
    const l = line.trim();
    if (l.startsWith("## ")) {
      if (inList) { html += "</ul>"; inList = false; }
      html += `<h3>${esc(l.slice(3))}</h3>`;
    } else if (l.startsWith("- ")) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += `<li>${esc(l.slice(2))}</li>`;
    } else if (l) {
      if (inList) { html += "</ul>"; inList = false; }
      html += `<p>${esc(l)}</p>`;
    }
  }
  if (inList) html += "</ul>";
  return html;
}

let toastTimer = null;
function toast(msg, undoFn) {
  clearTimeout(toastTimer);
  toastEl.hidden = false;
  toastEl.innerHTML = `<span>${esc(msg)}</span>` +
    (undoFn ? `<button type="button" id="toastUndo">Desfazer</button>` : "");
  if (undoFn) document.getElementById("toastUndo").onclick = async () => {
    toastEl.hidden = true;
    try { await undoFn(); await refresh(); } catch (e) { toast(`Erro ao desfazer: ${e.message}`); }
  };
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, undoFn ? 9000 : 4500);
}

const stat = (label, value, cls = "") =>
  `<div class="stat"><div class="l">${esc(label)}</div><div class="v ${cls}">${value}</div></div>`;
const field = (label, inner) => `<div class="field"><label>${esc(label)}${inner}</label></div>`;

function publicHtml() {
  const c = cfg(), j = selGame(), m = selMensal();
  const cov = m ? mensalCoverage(m) : null;
  const mensalObs = m ? D().mensalistas.filter((x) => x.mensal_id === m.id).map(mensalObligation) : [];
  const avulsoParts = j ? D().participacoes.filter((p) => p.jogo_id === j.id && p.tipo === "avulso") : [];
  const avulsoObs = avulsoParts.map(avulsoObligation);
  const mensalRecebido = mensalObs.reduce((a, o) => a + o.pago, 0);
  const avulsoRecebido = avulsoObs.reduce((a, o) => a + o.pago, 0);
  const pendente = [...mensalObs, ...avulsoObs].reduce((a, o) => a + o.restante, 0);
  const confirmados = j ? D().participacoes.filter((p) => p.jogo_id === j.id && p.confirmado).length : 0;
  const frase = !m ? "" : cov.sobra > 0 ? `Aluguel mensal coberto! Sobra ${fmtBRL(cov.sobra)} no caixa.`
    : cov.falta === 0 ? "Aluguel mensal totalmente coberto!"
    : `Já cobrimos ${fmtBRL(Math.max(0, cov.coberto))} de ${fmtBRL(cov.aluguel)}. Faltam ${fmtBRL(cov.falta)} para completar o aluguel mensal.`;

  let html = `<header class="top"><div class="wrap topbar">
    <div><h1>${esc(c.nome_grupo || "FUT ARENA CORINTHINHA - 21h")}</h1>
    <p>${j ? `Próximo jogo: ${fmtDate(j.data)} às ${esc(j.horario)}` : "Nenhum jogo cadastrado ainda."}
    ${c.dia_jogo ? ` · ${esc(c.dia_jogo)}` : ""}</p></div>
    <a class="btn" href="admin/">Área administrativa</a></div></header>
  <main class="wrap" id="conteudo">`;

  if (m) {
    html += `<section class="card"><div class="row between"><h2>Cobertura do aluguel mensal</h2>
      ${field("Período", `<select data-change="selMensal">${sortedMensais().map((x) =>
        `<option value="${x.id}" ${x.id === m.id ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}</select>`)}
      </div>
      <p class="muted">O aluguel da quadra é mensal, uma vez por período. As mensalidades e os avulsos recebidos entram no caixa e cobrem esse valor.</p>
      ${courtSvg(cov.pctVerde)}
      <div class="legend">
        <span><i class="sw" style="background:#1e9e4a"></i> Verde: valor coberto (${fmtBRL(Math.max(0, cov.coberto))})</span>
        <span><i class="sw" style="background:#c62828"></i> Vermelho: valor que falta (${fmtBRL(cov.falta)})</span>
        <span>Aluguel mensal: <strong>${fmtBRL(cov.aluguel)}</strong></span>
      </div>
      <p class="big">${esc(frase)}</p>
      <p>${m.quadra_paga_em
        ? `<span class="badge b-pago">QUADRA PAGA</span> <span class="muted">aluguel do mês pago em ${fmtDateTime(m.quadra_paga_em)}</span>`
        : `<span class="badge b-pendente">QUADRA NÃO PAGA</span> <span class="muted">a cobertura acima é o dinheiro disponível; o pagamento do aluguel do mês ao dono ainda não foi confirmado.</span>`}</p>
    </section>`;
  }
  if (m || j) {
    html += `<section class="card"><h2>Painel financeiro</h2><div class="grid c4">
      ${stat("Aluguel mensal da quadra", m ? fmtBRL(cov.aluguel) : "—")}
      ${stat("Saldo do caixa", fmtBRL(balance()), balance() < 0 ? "neg" : "pos")}
      ${stat("Arrecadado dos avulsos neste jogo", fmtBRL(avulsoRecebido), "pos")}
      ${stat("Mensalidades recebidas no período", fmtBRL(mensalRecebido), "pos")}
      ${stat("Total pendente", fmtBRL(pendente), pendente ? "neg" : "")}
      ${stat("Valor coberto do aluguel mensal", m ? fmtBRL(Math.max(0, cov.coberto)) : "—", "pos")}
      ${stat("Quadra do mês", m ? (m.quadra_paga_em ? "PAGA" : "NÃO PAGA") : "—")}
      ${stat("Jogadores confirmados no próximo jogo", confirmados)}
    </div></section>`;
  }
  return { html, m, j, mensalObs, avulsoObs, avulsoRecebido };
}

function publicTablesHtml({ m, j, mensalObs, avulsoObs, avulsoRecebido }) {
  const c = cfg();
  const pagos = mensalObs.filter((o) => o.situacao === "pago").length;
  const inad = mensalObs.filter((o) => o.situacao === "inadimplente").length;
  let html = `<section class="card"><div class="row between"><h2>Controle dos mensalistas</h2>
    ${field("Período", `<select data-change="selMensal">${sortedMensais().map((x) =>
      `<option value="${x.id}" ${m && x.id === m.id ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}</select>`)}
    </div>`;
  if (m) {
    html += `<p class="muted">${fmtDate(m.inicio)} a ${fmtDate(m.encerramento)} · vencimento ${fmtDate(m.vencimento)} ·
      ${mensalObs.length} mensalistas · ${pagos} pagos · ${mensalObs.length - pagos - inad} pendentes · ${inad} inadimplentes</p>
    <div class="tablewrap"><table><thead><tr><th>Jogador</th><th>Devido</th><th>Pago</th><th>Restante</th><th>Motivo da punição</th><th>Situação</th></tr></thead><tbody>
    ${mensalObs.map((o) => {
      const p = player(o.jogador_id);
      const pun = activePunishment(o.jogador_id);
      const v = valoresPublicos(o, pun);
      const st = pun ? "punido" : o.situacao;
      return `<tr><td>${esc(playerName(o.jogador_id))}${p?.apelido ? ` <span class="muted">(${esc(p.nome)})</span>` : ""}</td>
        <td>${fmtBRL(v.devido)}</td><td>${fmtBRL(v.pago)}</td><td>${fmtBRL(v.restante)}</td>
        <td>${pun ? esc(pun.motivo || "—") : `<span class="muted">—</span>`}</td>
        <td>${badge(st)}${!pun && o.diasAtraso ? ` <span class="small neg">${o.diasAtraso} dias de atraso</span>` : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="6" class="muted">Nenhum mensalista neste período.</td></tr>`}
    </tbody></table></div>`;
  } else html += `<p class="muted">Nenhum mensal cadastrado ainda.</p>`;
  html += `</section>`;

  if (j) {
    html += `<section class="card"><h2>Times sorteados — jogo de ${fmtDate(j.data)} às ${esc(j.horario)}</h2>
    <p class="muted">Times de 6, sorteados entre os jogadores confirmados.</p>
    ${teamsGridHtml(j)}</section>`;
    const pendAv = avulsoObs.reduce((a, o) => a + o.restante, 0);
    html += `<section class="card"><div class="row between"><h2>Controle dos avulsos — jogo de ${fmtDate(j.data)}</h2>
    ${field("Jogo", `<select data-change="selGame">${sortedGames().map((g) =>
      `<option value="${g.id}" ${g.id === j.id ? "selected" : ""}>${fmtDate(g.data)} às ${esc(g.horario)}</option>`).join("")}</select>`)}
    </div>
    <p class="muted">${avulsoObs.length} avulsos · recebido ${fmtBRL(avulsoRecebido)} · pendente ${fmtBRL(pendAv)}</p>
    <div class="tablewrap"><table><thead><tr><th>Jogador</th><th>Cobrado</th><th>Pago</th><th>Restante</th><th>Motivo da punição</th><th>Situação</th></tr></thead><tbody>
    ${avulsoObs.map((o) => {
      const pun = activePunishment(o.jogador_id);
      const v = valoresPublicos(o, pun);
      return `<tr><td>${esc(playerName(o.jogador_id))}</td><td>${fmtBRL(v.devido)}</td>
      <td>${fmtBRL(v.pago)}</td><td>${fmtBRL(v.restante)}</td>
      <td>${pun ? esc(pun.motivo || "—") : `<span class="muted">—</span>`}</td>
      <td>${badge(pun ? "punido" : o.situacao, "avulso")}</td></tr>`;
    }).join("")
      || `<tr><td colspan="6" class="muted">Nenhum avulso neste jogo ainda.</td></tr>`}
    </tbody></table></div></section>`;
  }

  const punidosAtivos = activePunishments()
    .sort((a, b) => punishmentName(a).localeCompare(punishmentName(b)));
  if (punidosAtivos.length) {
    html += `<section class="card"><h2>Punidos</h2>
    <p class="muted">Jogadores e nomes punidos no momento. Os valores aparecem zerados enquanto a punição estiver vigente.</p>
    <div class="tablewrap"><table><thead><tr><th>Nome</th><th>Devido</th><th>Pago</th><th>Restante</th><th>Motivo da punição</th><th>Situação</th></tr></thead><tbody>
    ${punidosAtivos.map((p) => `<tr><td>${esc(punishmentName(p))}${p.jogador_id ? "" : ` <span class="muted small">(sem cadastro)</span>`}</td>
      <td>${fmtBRL(0)}</td><td>${fmtBRL(0)}</td><td>${fmtBRL(0)}</td>
      <td>${esc(p.motivo || "—")}</td>
      <td>${badge("punido")} <span class="muted small">${fmtDate(p.inicio)} a ${fmtDate(p.encerramento)}</span></td></tr>`).join("")}
    </tbody></table></div></section>`;
  }

  html += `<section class="card tint"><h2>Faça seu pagamento</h2>
    <p>Chave Pix (${esc(c.pix_tipo_chave || "CPF")}):</p>
    <p class="pixkey">${esc(c.pix_chave || "—")}</p>
    <p>Beneficiário: <strong>${esc(c.pix_beneficiario || "—")}</strong> · Banco: ${esc(c.pix_banco || "—")}</p>
    <button type="button" class="primary" data-action="copyPix">Copiar chave Pix</button>
    <p>Após realizar o pagamento, envie o comprovante para o número <strong>${esc(c.telefone_comprovante || "")}</strong> para atualização do controle financeiro.</p>
    ${c.responsavel_financeiro ? `<p class="muted">Responsável financeiro: ${esc(c.responsavel_financeiro)}</p>` : ""}
  </section>
  <section class="card rules"><h2>Regras do Fut Arena Corinthinha</h2>${renderRules(c.regras)}</section>
  </main>`;
  return html;
}

function renderPublic() {
  const parts = publicHtml();
  app.innerHTML = parts.html + publicTablesHtml(parts);
}

const TABS = [["painel", "Painel"], ["jogadores", "Jogadores"], ["mensais", "Gestão dos Mensais"],
  ["jogos", "Jogos"], ["pagamentos", "Pagamentos"], ["caixa", "Caixa"],
  ["punicoes", "Punições e inadimplentes"], ["usuarios", "Usuários"], ["config", "Configurações"], ["historico", "Histórico"]];

function loginHtml(msg = "") {
  return `<header class="top"><div class="wrap"><h1>FUT ARENA CORINTHINHA - 21h</h1>
    <p>Área restrita — administrador, sorteio ou confirmação</p></div></header>
  <main class="wrap" id="conteudo"><section class="card" style="max-width:440px;margin:auto">
    <h2>Entrar</h2>${msg ? `<p class="neg">${esc(msg)}</p>` : ""}
    <form data-form="login">
      ${field("Usuário", `<input name="usuario" autocomplete="username" required>`)}
      ${field("Senha", `<input name="senha" type="password" autocomplete="current-password" required>`)}
      <button class="primary" type="submit" style="width:100%">Entrar</button>
    </form>
    <p class="muted small"><a href="../">Voltar para a visão pública</a></p>
  </section></main>`;
}

function dashboardHtml() {
  const j = nextGame(), m = currentMensal();
  const mensalObs = m ? D().mensalistas.filter((x) => x.mensal_id === m.id).map(mensalObligation) : [];
  const avulsoObs = j ? D().participacoes.filter((p) => p.jogo_id === j.id && p.tipo === "avulso").map(avulsoObligation) : [];
  const obs = allObligations();
  const inad = new Set(obs.filter((o) => o.tipo === "mensal" && o.situacao === "inadimplente").map((o) => o.jogador_id));
  const punidos = new Set(activePunishments().map((p) => p.jogador_id || `manual:${p.id}`));
  const sum = (list, k) => list.reduce((a, o) => a + o[k], 0);
  return `<section class="card"><h2>Painel</h2><div class="grid c4">
    ${stat("Saldo do caixa", fmtBRL(balance()), balance() < 0 ? "neg" : "pos")}
    ${stat("Próximo jogo", j ? `${fmtDate(j.data)} ${esc(j.horario)}` : "—")}
    ${stat("Aluguel mensal da quadra", m ? fmtBRL(m.aluguel_centavos || 0) : "—")}
    ${stat("Quadra do mês", m ? (m.quadra_paga_em ? "PAGA" : "NÃO PAGA") : "—")}
    ${stat("Mensalistas no período", mensalObs.length)}
    ${stat("Avulsos no próximo jogo", avulsoObs.length)}
    ${stat("Recebido no mensal vigente", fmtBRL(sum(mensalObs, "pago")), "pos")}
    ${stat("Pendente no mensal", fmtBRL(sum(mensalObs, "restante")), "neg")}
    ${stat("Recebido dos avulsos", fmtBRL(sum(avulsoObs, "pago")), "pos")}
    ${stat("Pendente dos avulsos", fmtBRL(sum(avulsoObs, "restante")), "neg")}
    ${stat("Inadimplentes", inad.size, inad.size ? "neg" : "")}
    ${stat("Punidos", punidos.size, punidos.size ? "neg" : "")}
    ${stat("Confirmados no próximo jogo", j ? D().participacoes.filter((p) => p.jogo_id === j.id && p.confirmado).length : 0)}
  </div>
  <h3>Atalhos</h3><div class="row">
    ${[["jogos", "Novo jogo"], ["jogadores", "Novo jogador"], ["mensais", "Gestão dos mensais"],
      ["pagamentos", "Registrar pagamento"], ["punicoes", "Aplicar punição"],
      ["punicoes", "Consultar inadimplentes"], ["caixa", "Entrada/saída no caixa"]]
      .map(([t, l]) => `<button type="button" data-action="tab" data-tab="${t}">${l}</button>`).join("")}
    ${m && !m.quadra_paga_em ? `<button type="button" class="primary" data-action="payCourt" data-id="${m.id}">Paguei a quadra do mês (${esc(m.nome)})</button>` : ""}
  </div></section>`;
}

function playerFormHtml(p = {}) {
  return `<form data-form="player" data-id="${p.id || ""}"><div class="grid c2">
    ${field("Nome completo", `<input name="nome" required value="${esc(p.nome || "")}">`)}
    ${field("Apelido", `<input name="apelido" value="${esc(p.apelido || "")}">`)}
    ${field("Telefone", `<input name="telefone" inputmode="tel" value="${esc(p.telefone || "")}">`)}
    ${field("Modalidade", `<select name="modalidade">
      <option value="mensalista" ${p.modalidade === "mensalista" ? "selected" : ""}>Mensalista</option>
      <option value="avulso" ${p.modalidade !== "mensalista" ? "selected" : ""}>Avulso</option></select>`)}
    ${field("Situação do cadastro", `<select name="situacao_cadastro">
      ${["ativo", "suspenso", "inativo"].map((s) =>
        `<option value="${s}" ${p.situacao_cadastro === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}</select>`)}
    ${field("Observações administrativas", `<input name="observacoes" value="${esc(p.observacoes || "")}">`)}
    <label class="check"><input type="checkbox" name="mensalista_ativo" ${p.mensalista_ativo !== false ? "checked" : ""}>
      Mensalista ativo (renova nos próximos períodos; desmarque se ele não renovar — continua podendo jogar como avulso)</label>
  </div><div class="row"><button class="primary" type="submit">${p.id ? "Salvar jogador" : "Cadastrar jogador"}</button>
  ${p.id ? `<button type="button" data-action="cancelEdit" data-kind="player">Cancelar</button>` : ""}</div></form>`;
}

function playerHistoryHtml(p) {
  const obs = allObligations().filter((o) => o.jogador_id === p.id);
  const pays = D().pagamentos.filter((x) => x.jogador_id === p.id)
    .sort((a, b) => b.data_pagamento.localeCompare(a.data_pagamento));
  const parts = D().participacoes.filter((x) => x.jogador_id === p.id);
  const puns = D().punicoes.filter((x) => x.jogador_id === p.id);
  return `<section class="card"><div class="row between"><h2>Ficha de ${esc(p.nome)}</h2>
    <button type="button" data-action="closeDetail">Fechar</button></div>
    <p>${badge(playerStatus(p))} <span class="muted">${p.modalidade === "mensalista" ? "Mensalista" : "Avulso"} ·
    cadastrado em ${fmtDateTime(p.criado_em)}${p.telefone ? ` · ${esc(p.telefone)}` : ""}</span></p>
    <div class="grid c4">
      ${stat("Total pago", fmtBRL(pays.filter(paymentReceived).reduce((a, x) => a + x.valor_centavos, 0)), "pos")}
      ${stat("Total pendente", fmtBRL(obs.reduce((a, o) => a + o.restante, 0)), "neg")}
      ${stat("Participações em jogos", parts.length)}
      ${stat("Punições", puns.length)}
    </div>
    <h3>Obrigações</h3><div class="tablewrap"><table><thead><tr><th>Referência</th><th>Devido</th><th>Pago</th><th>Restante</th><th>Situação</th></tr></thead><tbody>
    ${obs.map((o) => `<tr><td>${o.tipo === "mensal" ? "Mensal" : "Avulso"} — ${esc(o.rotulo)}</td><td>${fmtBRL(o.devido)}</td>
      <td>${fmtBRL(o.pago)}</td><td>${fmtBRL(o.restante)}</td><td>${badge(o.situacao)}</td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">Sem obrigações.</td></tr>`}</tbody></table></div>
    <h3>Pagamentos</h3><p class="small">${pays.map((x) =>
      `${fmtDate(x.data_pagamento)} — ${fmtBRL(x.valor_centavos)} (${x.forma === "pix" ? "Pix" : "Dinheiro"}${paymentReceived(x) ? "" : ", não confirmado"})`).join("<br>") || "Nenhum."}</p>
    <h3>Punições</h3><p class="small">${puns.map((x) =>
      `${fmtDate(x.inicio)} a ${fmtDate(x.encerramento)} — ${esc(x.motivo)}`).join("<br>") || "Nenhuma."}</p>
  </section>`;
}

function playersHtml() {
  const status = state.filters.playerStatus || "todos";
  const tipo = state.filters.playerTipo || "todos";
  const list = filtrarJogadores(D().jogadores,
    { busca: state.search, status, tipo }, playerStatus)
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const editing = state.edit.player ? player(state.edit.player) : null;
  const detail = state.detailPlayer ? player(state.detailPlayer) : null;
  const sel = (v, atual) => v === atual ? "selected" : "";
  return `${detail ? playerHistoryHtml(detail) : ""}
  <section class="card"><h2>${editing ? "Editar jogador" : "Novo jogador"}</h2>
    <p class="muted small">Pesquise antes na lista abaixo para não criar cadastro duplicado. Se a pessoa já existe e não renovou, reative o cadastro dela em vez de criar outro. O histórico é mantido mesmo se o jogador ficar inativo.</p>
    ${playerFormHtml(editing || {})}</section>
  <section class="card"><h2>Jogadores (${list.length} de ${D().jogadores.length})</h2>
    <div class="grid c2">
    ${field("Pesquisar", `<input data-search value="${esc(state.search)}" placeholder="Nome ou apelido">`)}
    ${field("Status", `<select data-filter="playerStatus">
      <option value="todos" ${sel("todos", status)}>Todos</option>
      <option value="ativo" ${sel("ativo", status)}>Ativo</option>
      <option value="inativo" ${sel("inativo", status)}>Inativo</option>
      <option value="nao_renovou" ${sel("nao_renovou", status)}>Não renovou (mensalista inativo)</option>
      <option value="punido" ${sel("punido", status)}>Punido</option>
      <option value="inadimplente" ${sel("inadimplente", status)}>Inadimplente</option>
    </select>`)}
    ${field("Tipo", `<select data-filter="playerTipo">
      <option value="todos" ${sel("todos", tipo)}>Todos</option>
      <option value="mensalista" ${sel("mensalista", tipo)}>Mensalista</option>
      <option value="avulso" ${sel("avulso", tipo)}>Avulso</option>
    </select>`)}
    </div>
    <div class="row"><span class="muted small">${list.length} resultado(s)</span>
      <button type="button" class="small" data-action="clearPlayerFilters">Limpar filtros</button></div>
    <div class="tablewrap"><table><thead><tr><th>Nome</th><th>Modalidade</th><th>Status</th><th>Telefone</th><th>Ações</th></tr></thead><tbody>
    ${list.map((p) => `<tr><td><strong>${esc(p.nome)}</strong>${p.apelido ? ` <span class="muted">(${esc(p.apelido)})</span>` : ""}</td>
      <td>${p.modalidade === "mensalista" ? (naoRenovou(p) ? "Mensalista (não renovou)" : "Mensalista") : "Avulso"}</td><td>${badge(playerStatus(p))}</td>
      <td>${esc(p.telefone || "—")}</td>
      <td><div class="row"><button type="button" class="small" data-action="detailPlayer" data-id="${p.id}">Ficha</button>
      <button type="button" class="small" data-action="edit" data-kind="player" data-id="${p.id}">Editar</button>
      ${p.modalidade === "mensalista" ? (naoRenovou(p)
        ? `<button type="button" class="small primary" data-action="reativarMensalista" data-id="${p.id}">Reativar mensalista</button>`
        : `<button type="button" class="small" data-action="naoRenovar" data-id="${p.id}">Não renovar</button>`) : ""}
      </div></td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">Nenhum jogador encontrado com esses filtros.</td></tr>`}
    </tbody></table></div></section>`;
}

function mensalFormHtml(m = {}) {
  // Novo mensal já vem sugerido como o mês seguinte ao último período
  // (dia 1 ao último dia, vencimento dia 5), tudo editável.
  const sug = m.id ? {} : nextPeriodSuggestion(sortedMensais()[0]?.encerramento);
  const mensalistas = mensalistasParaNovoPeriodo(D().jogadores);
  const vinculados = m.id ? D().mensalistas.filter((x) => x.mensal_id === m.id).map((x) => x.jogador_id) : [];
  return `<form data-form="mensal" data-id="${m.id || ""}">
  ${m.id ? "" : `<p class="muted small">O início e o encerramento definem o período: a cobrança nova só nasce aqui, ao criar o período e selecionar os mensalistas, e os jogos das quartas-feiras são gerados só dentro dessas datas. O vencimento é o que define a inadimplência. As datas já vêm sugeridas como o mês seguinte ao último período, mas você pode mudar.</p>`}
  <div class="grid c2">
    ${field("Nome do período", `<input name="nome" required placeholder="Ex.: Mensal de dezembro" value="${esc(m.nome || sug.nome || "")}">`)}
    ${field("Valor da mensalidade (R$)", `<input name="valor" inputmode="decimal" required value="${centsToInput(m.valor_centavos ?? cfg().valor_mensalista_centavos)}">`)}
    ${field("Aluguel mensal da quadra (R$)", `<input name="aluguel_mensal" inputmode="decimal" required value="${centsToInput(m.aluguel_centavos ?? sortedMensais()[0]?.aluguel_centavos ?? cfg().aluguel_padrao_centavos)}">`)}
    ${field("Início do período", `<input name="inicio" type="date" required value="${m.inicio || sug.inicio || ""}">`)}
    ${field("Encerramento do período", `<input name="encerramento" type="date" required value="${m.encerramento || sug.encerramento || ""}">`)}
    ${field("Vencimento", `<input name="vencimento" type="date" required value="${m.vencimento || sug.vencimento || ""}">`)}
    ${field("Situação", `<select name="situacao">${["planejado", "aberto", "encerrado"].map((s) =>
      `<option value="${s}" ${m.situacao === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select>`)}
  </div>
  ${m.id ? "" : `<label class="check" style="margin-top:12px"><input type="checkbox" name="criar_quartas" checked>
    Criar os jogos das quartas-feiras do período (às ${esc(cfg().horario_jogo || "21:00")}, sem duplicar datas já existentes)</label>
  <h3>Quem continua neste período?</h3>
    <p class="muted small">Os selecionados recebem a cobrança do período. Quem não for selecionado não é cobrado. Quem não renovou não aparece aqui; reative o mensalista na aba Jogadores para ele voltar.</p>
    <div class="grid c2">${mensalistas.map((p) =>
      `<label class="check"><input type="checkbox" name="jogador" value="${p.id}" checked> ${esc(p.nome)}</label>`).join("")
      || `<p class="muted">Nenhum mensalista cadastrado.</p>`}</div>`}
  <div class="row" style="margin-top:12px"><button class="primary" type="submit">${m.id ? "Salvar mensal" : "Criar mensal"}</button>
  ${m.id ? `<button type="button" data-action="cancelEdit" data-kind="mensal">Cancelar</button>` : ""}</div></form>`;
}

function mensaisHtml() {
  const editing = state.edit.mensal ? mensal(state.edit.mensal) : null;
  const m = selMensal();
  const obs = m ? D().mensalistas.filter((x) => x.mensal_id === m.id).map(mensalObligation) : [];
  const fora = m ? D().jogadores.filter((p) => ehMensalistaAtivo(p)
    && !D().mensalistas.some((x) => x.mensal_id === m.id && x.jogador_id === p.id)) : [];
  return `<section class="card"><h2>${editing ? "Editar mensal" : "Novo mensal"}</h2>${mensalFormHtml(editing || {})}</section>
  <section class="card"><h2>Períodos</h2>
    <div class="tablewrap"><table><thead><tr><th>Período</th><th>Datas</th><th>Mensalidade</th><th>Aluguel mensal</th><th>Quadra do mês</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
    ${sortedMensais().map((x) => { const c = mensalCoverage(x); return `<tr><td><strong>${esc(x.nome)}</strong></td>
      <td>${fmtDate(x.inicio)} a ${fmtDate(x.encerramento)}<br><span class="small muted">vence ${fmtDate(x.vencimento)}</span></td>
      <td>${fmtBRL(x.valor_centavos)}</td>
      <td>${fmtBRL(x.aluguel_centavos || 0)}<br><span class="small muted">cobertura ${Math.round(c.pctVerde)}%</span></td>
      <td>${x.quadra_paga_em ? `<span class="badge b-pago">QUADRA PAGA</span><br><span class="small muted">${fmtDateTime(x.quadra_paga_em)}</span>` : `<span class="badge b-pendente">NÃO PAGA</span>`}</td>
      <td>${esc(x.situacao)}</td>
      <td><div class="row"><button type="button" class="small" data-action="selMensalAdmin" data-id="${x.id}">Ver</button>
      <button type="button" class="small" data-action="edit" data-kind="mensal" data-id="${x.id}">Editar</button>
      ${x.quadra_paga_em
        ? `<button type="button" class="small" data-action="undoPayCourt" data-id="${x.id}">Desfazer baixa</button>`
        : `<button type="button" class="small primary" data-action="payCourt" data-id="${x.id}">Paguei a quadra</button>`}
      ${x.situacao !== "encerrado" ? `<button type="button" class="small" data-action="closeMensal" data-id="${x.id}">Encerrar</button>` : ""}</div></td></tr>`; }).join("")
      || `<tr><td colspan="7" class="muted">Nenhum período.</td></tr>`}</tbody></table></div></section>
  ${m ? `<section class="card"><h2>${esc(m.nome)} — cobranças</h2>
    <p class="muted">Recebido ${fmtBRL(obs.reduce((a, o) => a + o.pago, 0))} · pendente ${fmtBRL(obs.reduce((a, o) => a + o.restante, 0))}</p>
    <div class="tablewrap"><table><thead><tr><th>Mensalista</th><th>Devido</th><th>Pago</th><th>Restante</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
    ${obs.map((o) => `<tr><td>${esc(playerName(o.jogador_id))}</td><td>${fmtBRL(o.devido)}</td><td>${fmtBRL(o.pago)}</td>
      <td>${fmtBRL(o.restante)}</td><td>${badge(activePunishment(o.jogador_id) ? "punido" : o.situacao)}
      ${o.diasAtraso ? `<span class="small neg">${o.diasAtraso} dias</span>` : ""}</td>
      <td><div class="row"><button type="button" class="small" data-action="payObligation" data-kind="mensal" data-id="${o.id}">Registrar pagamento</button>${cobrarWhatsBtn(o)}${naoRenovou(player(o.jogador_id))
        ? `<button type="button" class="small primary" data-action="reativarMensalista" data-id="${o.jogador_id}">Reativar mensalista</button>`
        : `<button type="button" class="small" data-action="naoRenovar" data-id="${o.jogador_id}">Não renovar</button>`}</div></td></tr>`).join("")
      || `<tr><td colspan="6" class="muted">Sem mensalistas vinculados.</td></tr>`}</tbody></table></div>
    ${fora.length ? `<form data-form="addMensalista" data-id="${m.id}"><h3>Adicionar mensalista ao período</h3>
      <div class="row">${field("Jogador", `<select name="jogador_id">${fora.map((p) =>
        `<option value="${p.id}">${esc(p.nome)}</option>`).join("")}</select>`)}
      <button type="submit">Adicionar</button></div></form>` : ""}
  </section>` : ""}`;
}

function gameFormHtml(j = {}) {
  const last = sortedGames()[0];
  const dataSugerida = j.data || (last ? addDays(last.data, 7) : todaySP());
  return `<form data-form="game" data-id="${j.id || ""}"><div class="grid c2">
    ${field("Data", `<input name="data" type="date" required value="${dataSugerida}">`)}
    ${field("Horário", `<input name="horario" type="time" required value="${esc(j.horario || cfg().horario_jogo || "21:00")}">`)}
    ${field("Valor do avulso (R$)", `<input name="valor_avulso" inputmode="decimal" required
      value="${centsToInput(j.valor_avulso_centavos ?? last?.valor_avulso_centavos ?? cfg().valor_avulso_centavos)}">`)}
    ${field("Observações", `<input name="observacoes" value="${esc(j.observacoes || "")}">`)}
  </div><div class="row"><button class="primary" type="submit">${j.id ? "Salvar jogo" : "Criar jogo"}</button>
  ${j.id ? `<button type="button" data-action="cancelEdit" data-kind="game">Cancelar</button>` : ""}</div>
  ${j.id ? "" : `<p class="muted small">O aluguel da quadra é mensal e fica no período (Gestão dos Mensais), não no jogo. Ao criar, os mensalistas do período vigente entram na lista aguardando confirmação individual.</p>`}
  </form>`;
}

function gamesHtml() {
  const editing = state.edit.game ? jogo(state.edit.game) : null;
  const j = selGame();
  const parts = j ? D().participacoes.filter((p) => p.jogo_id === j.id) : [];
  const mensalParts = parts.filter((p) => p.tipo === "mensalista");
  const avulsoParts = parts.filter((p) => p.tipo === "avulso");
  const fora = j ? D().jogadores.filter((p) => p.situacao_cadastro === "ativo"
    && !parts.some((x) => x.jogador_id === p.id)) : [];
  const partRow = (p) => {
    const o = p.tipo === "avulso" ? avulsoObligation(p) : null;
    const pun = activePunishment(p.jogador_id);
    return `<tr><td>${esc(playerName(p.jogador_id))} ${pun ? badge("punido") : ""}</td>
      <td>${p.confirmado ? `<span class="badge b-pago">Confirmado</span>` : `<span class="badge b-pendente">Aguardando</span>`}</td>
      <td>${o ? `${fmtBRL(o.pago)} de ${fmtBRL(o.devido)} ${badge(o.situacao, "avulso")}` : "Mensalidade do período"}</td>
      <td><div class="row">
        <button type="button" class="small" data-action="toggleConfirm" data-id="${p.id}">${p.confirmado ? "Desconfirmar" : "Confirmar"}</button>
        ${o ? `<button type="button" class="small" data-action="payObligation" data-kind="avulso" data-id="${p.id}">Pagamento</button>${cobrarWhatsBtn(o)}` : ""}
        <button type="button" class="small danger" data-action="removePart" data-id="${p.id}">${o ? "Excluir avulso" : "Remover"}</button>
      </div></td></tr>`;
  };
  return `<section class="card"><h2>${editing ? "Editar jogo" : "Novo jogo"}</h2>${gameFormHtml(editing || {})}</section>
  <section class="card"><h2>Jogos</h2>
    <p class="muted small">Por jogo só confirmações e avulsos. O aluguel da quadra é mensal, na Gestão dos Mensais.</p>
    <div class="tablewrap"><table>
    <thead><tr><th>Data</th><th>Valor do avulso</th><th>Confirmados</th><th>Avulsos recebidos</th><th>Ações</th></tr></thead><tbody>
    ${sortedGames().map((g) => `<tr>
      <td><strong>${fmtDate(g.data)}</strong> ${esc(g.horario)}</td><td>${fmtBRL(g.valor_avulso_centavos)}</td>
      <td>${D().participacoes.filter((x) => x.jogo_id === g.id && x.confirmado).length}</td>
      <td>${fmtBRL(avulsosRecebidosJogo(g))}</td>
      <td><div class="row"><button type="button" class="small" data-action="selGameAdmin" data-id="${g.id}">Ver</button>
      <button type="button" class="small" data-action="edit" data-kind="game" data-id="${g.id}">Editar</button>
      <button type="button" class="small danger" data-action="deleteGame" data-id="${g.id}">Excluir</button></div></td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">Nenhum jogo.</td></tr>`}</tbody></table></div></section>
  ${j ? `<section class="card"><h2>Jogo de ${fmtDate(j.data)} às ${esc(j.horario)}</h2>
    <p class="muted">Avulsos recebidos neste jogo: <strong>${fmtBRL(avulsosRecebidosJogo(j))}</strong>
      · pendente dos avulsos: ${fmtBRL(avulsoParts.map(avulsoObligation).reduce((a, o) => a + o.restante, 0))}
      · o aluguel da quadra é mensal e fica no período.</p>
    <h3>Sorteio de times</h3>
    <p class="muted">Times de 6, sorteados só entre os ${parts.filter((p) => p.confirmado).length} confirmados deste jogo. Quem sobrar fica no Próximo, aguardando completar. Ninguém confirmado fica de fora.</p>
    <div class="row" style="margin-bottom:12px">
      <button type="button" class="primary" data-action="drawTeams" data-id="${j.id}">${teamsOfGame(j).length ? "Refazer sorteio" : "Sortear times"}</button>
      ${teamsOfGame(j).length ? `<button type="button" data-action="copyTeams" data-id="${j.id}">Copiar times para o WhatsApp</button>` : ""}
    </div>
    ${teamsGridHtml(j)}
    <h3>Mensalistas do período (${mensalParts.filter((p) => p.confirmado).length}/${mensalParts.length} confirmados)</h3>
    <div class="tablewrap"><table><tbody>${mensalParts.map(partRow).join("") || `<tr><td class="muted">Nenhum.</td></tr>`}</tbody></table></div>
    <h3>Avulsos (${avulsoParts.length})</h3>
    <div class="tablewrap"><table><tbody>${avulsoParts.map(partRow).join("") || `<tr><td class="muted">Nenhum.</td></tr>`}</tbody></table></div>
    ${fora.length ? `<form data-form="addPart" data-id="${j.id}"><h3>Adicionar jogador ao jogo</h3>
      <div class="grid c2">
      ${field("Jogador cadastrado", `<select name="jogador_id">${fora.map((p) =>
        `<option value="${p.id}">${esc(p.nome)} (${p.modalidade === "mensalista" ? (naoRenovou(p) ? "não renovou — só avulso" : "mensalista") : "avulso"})</option>`).join("")}</select>`)}
      ${field("Tipo neste jogo", `<select name="tipo"><option value="avulso">Avulso (cobra ${fmtBRL(j.valor_avulso_centavos)})</option>
        <option value="mensalista">Mensalista (sem cobrança no jogo)</option></select>`)}
      </div>
      <label class="check"><input type="checkbox" name="liberacao"> Liberar mesmo se estiver punido/impedido (fica registrado)</label>
      <button type="submit" style="margin-top:10px">Adicionar</button></form>` : ""}
  </section>` : ""}`;
}

function obligationOptions(selected) {
  const opts = [];
  for (const mp of D().mensalistas) {
    const o = mensalObligation(mp);
    opts.push({ value: `mensal:${mp.id}`, label: `${playerName(mp.jogador_id)} — mensal ${o.rotulo} (restam ${fmtBRL(o.restante)})` });
  }
  for (const p of D().participacoes.filter((x) => x.tipo === "avulso")) {
    const o = avulsoObligation(p);
    opts.push({ value: `avulso:${p.id}`, label: `${playerName(p.jogador_id)} — avulso ${o.rotulo} (restam ${fmtBRL(o.restante)})` });
  }
  return opts.map((o) => `<option value="${o.value}" ${o.value === selected ? "selected" : ""}>${esc(o.label)}</option>`).join("");
}

function paymentFormHtml(p = {}) {
  const selected = state.edit.obligation
    || (p.mensalista_periodo_id ? `mensal:${p.mensalista_periodo_id}` : "")
    || (p.participacao_id ? `avulso:${p.participacao_id}` : "");
  let restante = null;
  if (selected) {
    const [kind, id] = selected.split(":");
    const o = kind === "mensal"
      ? mensalObligation(byId(D().mensalistas, id))
      : avulsoObligation(byId(D().participacoes, id));
    restante = o.restante;
  }
  return `<form data-form="payment" data-id="${p.id || ""}"><div class="grid c2">
    ${field("Obrigação (jogador e referência)", `<select name="obrigacao" data-change="obligation" required>${obligationOptions(selected)}</select>`)}
    ${field("Valor (R$)", `<input name="valor" inputmode="decimal" required
      value="${centsToInput(p.valor_centavos ?? restante ?? 0)}">`)}
    ${field("Forma", `<select name="forma">
      <option value="pix" ${p.forma !== "dinheiro" ? "selected" : ""}>Pix (recebido na hora)</option>
      <option value="dinheiro" ${p.forma === "dinheiro" ? "selected" : ""}>Dinheiro físico</option></select>`)}
    ${field("Data do pagamento", `<input name="data_pagamento" type="date" required value="${p.data_pagamento || todaySP()}">`)}
    ${field("Observação", `<input name="observacao" value="${esc(p.observacao || "")}">`)}
  </div>
  <label class="check"><input type="checkbox" name="confirmado" ${p.confirmado ? "checked" : ""}>
    Dinheiro físico já entregue e confirmado (sem marcar, fica como "avisou que vai trazer" e não entra no caixa)</label>
  <div class="row" style="margin-top:12px"><button class="primary" type="submit">${p.id ? "Salvar pagamento" : "Registrar pagamento"}</button>
  ${p.id ? `<button type="button" data-action="cancelEdit" data-kind="payment">Cancelar</button>` : ""}</div></form>`;
}

function paymentsHtml() {
  const editing = state.edit.payment ? byId(D().pagamentos, state.edit.payment) : null;
  const f = state.filters;
  let list = [...D().pagamentos].sort((a, b) => b.data_pagamento.localeCompare(a.data_pagamento));
  if (f.forma) list = list.filter((p) => p.forma === f.forma);
  if (f.situacao === "recebido") list = list.filter(paymentReceived);
  if (f.situacao === "avisado") list = list.filter((p) => !paymentReceived(p));
  if (f.jogador) list = list.filter((p) => p.jogador_id === f.jogador);
  const ref = (p) => p.mensalista_periodo_id
    ? `Mensal ${mensal(byId(D().mensalistas, p.mensalista_periodo_id)?.mensal_id)?.nome || ""}`
    : `Avulso — jogo de ${fmtDate(jogo(byId(D().participacoes, p.participacao_id)?.jogo_id)?.data)}`;
  return `<section class="card"><h2>${editing ? "Editar pagamento" : "Registrar pagamento"}</h2>
    ${paymentFormHtml(editing || {})}</section>
  <section class="card"><h2>Pagamentos (${list.length})</h2>
    <div class="grid c3">
      ${field("Forma", `<select data-filter="forma"><option value="">Todas</option>
        <option value="pix" ${f.forma === "pix" ? "selected" : ""}>Pix</option>
        <option value="dinheiro" ${f.forma === "dinheiro" ? "selected" : ""}>Dinheiro físico</option></select>`)}
      ${field("Situação", `<select data-filter="situacao"><option value="">Todas</option>
        <option value="recebido" ${f.situacao === "recebido" ? "selected" : ""}>Recebido</option>
        <option value="avisado" ${f.situacao === "avisado" ? "selected" : ""}>Avisado (não confirmado)</option></select>`)}
      ${field("Jogador", `<select data-filter="jogador"><option value="">Todos</option>
        ${[...D().jogadores].sort((a, b) => a.nome.localeCompare(b.nome)).map((p) =>
          `<option value="${p.id}" ${f.jogador === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>`)}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Data</th><th>Jogador</th><th>Referência</th><th>Valor</th><th>Forma</th><th>Ações</th></tr></thead><tbody>
    ${list.map((p) => `<tr><td>${fmtDate(p.data_pagamento)}</td><td>${esc(playerName(p.jogador_id))}</td>
      <td>${esc(ref(p))}</td><td>${fmtBRL(p.valor_centavos)}</td>
      <td>${p.forma === "pix" ? "Pix" : "Dinheiro"} ${paymentReceived(p) ? badge("pago") : badge("avisou")}</td>
      <td><div class="row">
        ${!paymentReceived(p) ? `<button type="button" class="small primary" data-action="confirmCash" data-id="${p.id}">Confirmar entrega</button>` : ""}
        <button type="button" class="small" data-action="edit" data-kind="payment" data-id="${p.id}">Editar</button>
        <button type="button" class="small danger" data-action="deletePayment" data-id="${p.id}">Remover</button>
      </div></td></tr>`).join("") || `<tr><td colspan="6" class="muted">Nenhum pagamento.</td></tr>`}
    </tbody></table></div></section>`;
}

function cashHtml() {
  const recebidos = D().pagamentos.filter(paymentReceived);
  const deMensal = recebidos.filter((p) => p.mensalista_periodo_id).reduce((a, p) => a + p.valor_centavos, 0);
  const deAvulso = recebidos.filter((p) => p.participacao_id).reduce((a, p) => a + p.valor_centavos, 0);
  const pendente = allObligations().reduce((a, o) => a + o.restante, 0);
  const despesas = D().movimentos.filter((m) => m.valor_centavos < 0).reduce((a, m) => a - m.valor_centavos, 0);
  const alugueis = D().mensais.filter((m) => m.quadra_paga_em).reduce((a, m) => a + (m.aluguel_centavos || 0), 0);
  const editing = state.edit.movement ? byId(D().movimentos, state.edit.movement) : null;
  const movs = [...D().movimentos].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  return `<section class="card"><h2>Caixa do grupo</h2>
    <p class="big ${balance() < 0 ? "neg" : "pos"}">${fmtBRL(balance())}</p>
    <p class="muted">Saldo inicial ${fmtBRL(cfg().saldo_inicial_centavos)} + pagamentos recebidos + movimentos manuais − aluguéis baixados. Pagamento pendente ou só avisado não entra.</p>
    <div class="grid c4">
      ${stat("Recebido de mensalistas", fmtBRL(deMensal), "pos")}
      ${stat("Recebido de avulsos", fmtBRL(deAvulso), "pos")}
      ${stat("Total pendente", fmtBRL(pendente), "neg")}
      ${stat("Despesas manuais", fmtBRL(despesas), "neg")}
      ${stat("Aluguéis mensais pagos", fmtBRL(alugueis), "neg")}
      ${stat("Sobras/déficit (saldo)", fmtBRL(balance()), balance() < 0 ? "neg" : "pos")}
    </div></section>
  <section class="card tint"><h2>${editing ? "Editar movimento" : "Entrada ou saída manual"}</h2>
    <form data-form="movement" data-id="${editing?.id || ""}"><div class="grid c3">
      ${field("Motivo", `<input name="motivo" required value="${esc(editing?.motivo || "")}">`)}
      ${field("Valor (R$)", `<input name="valor" inputmode="decimal" required value="${editing ? centsToInput(Math.abs(editing.valor_centavos)) : ""}">`)}
      ${field("Tipo", `<select name="tipo">
        <option value="entrada" ${editing && editing.valor_centavos > 0 ? "selected" : ""}>Entrou</option>
        <option value="saida" ${editing && editing.valor_centavos < 0 ? "selected" : ""}>Saiu</option></select>`)}
    </div><div class="row"><button class="primary" type="submit">Salvar movimento</button>
    ${editing ? `<button type="button" data-action="cancelEdit" data-kind="movement">Cancelar</button>` : ""}</div></form>
    <h3>Movimentos manuais</h3>
    <div class="tablewrap"><table><thead><tr><th>Data e hora</th><th>Motivo</th><th>Valor</th><th>Ações</th></tr></thead><tbody>
    ${movs.map((m) => `<tr><td>${fmtDateTime(m.criado_em)}</td><td>${esc(m.motivo)}</td>
      <td class="${m.valor_centavos < 0 ? "neg" : "pos"}">${fmtBRL(m.valor_centavos)}</td>
      <td><div class="row"><button type="button" class="small" data-action="edit" data-kind="movement" data-id="${m.id}">Editar</button>
      <button type="button" class="small danger" data-action="deleteMovement" data-id="${m.id}">Remover</button></div></td></tr>`).join("")
      || `<tr><td colspan="4" class="muted">Nenhum movimento manual.</td></tr>`}</tbody></table></div>
    <h3>Aluguéis baixados</h3>
    <p class="small">${[...D().mensais].filter((m) => m.quadra_paga_em)
      .sort((a, b) => String(b.quadra_paga_em).localeCompare(String(a.quadra_paga_em))).map((m) =>
      `${esc(m.nome)}: −${fmtBRL(m.aluguel_centavos || 0)} em ${fmtDateTime(m.quadra_paga_em)}`).join("<br>") || "Nenhum."}</p>
  </section>`;
}

function punishmentsHtml() {
  const editing = state.edit.punishment ? byId(D().punicoes, state.edit.punishment) : null;
  const inad = allObligations().filter((o) => o.tipo === "mensal" && o.situacao === "inadimplente");
  return `<section class="card"><h2>Inadimplentes (mensal vencido)</h2>
    <div class="tablewrap"><table><thead><tr><th>Jogador</th><th>Período</th><th>Devido</th><th>Pago</th><th>Restante</th><th>Atraso</th><th>Ações</th></tr></thead><tbody>
    ${inad.map((o) => `<tr><td>${esc(playerName(o.jogador_id))}</td><td>${esc(o.rotulo)}</td><td>${fmtBRL(o.devido)}</td>
      <td>${fmtBRL(o.pago)}</td><td>${fmtBRL(o.restante)}</td><td class="neg">${o.diasAtraso} dias</td>
      <td><div class="row"><button type="button" class="small" data-action="payObligation" data-kind="mensal" data-id="${o.id}">Registrar pagamento</button>${cobrarWhatsBtn(o)}</div></td></tr>`).join("")
      || `<tr><td colspan="7" class="muted">Ninguém inadimplente.</td></tr>`}</tbody></table></div></section>
  <section class="card"><h2>${editing ? "Editar punição" : "Aplicar punição"}</h2>
    <form data-form="punishment" data-id="${editing?.id || ""}">
    <div class="row" role="radiogroup" aria-label="Tipo de punição">
      <label class="check"><input type="radio" name="tipo_punicao" value="cadastrado" data-change="tipoPunicao" ${editing?.nome_manual ? "" : "checked"}> Jogador cadastrado</label>
      <label class="check"><input type="radio" name="tipo_punicao" value="manual" data-change="tipoPunicao" ${editing?.nome_manual ? "checked" : ""}> Nome manual (sem cadastro)</label>
    </div>
    <p class="muted small">Nome manual é para quem não tem cadastro de jogador (ex.: pessoa que não é mais bem-vinda no grupo). Não entra em cobrança, mensal, sorteio nem confirmação.</p>
    <div class="grid c2">
      ${field("Jogador cadastrado", `<select name="jogador_id" ${editing?.nome_manual ? "disabled" : ""}>${[...D().jogadores].sort((a, b) => a.nome.localeCompare(b.nome)).map((p) =>
        `<option value="${p.id}" ${editing?.jogador_id === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>`)}
      ${field("Nome manual (sem cadastro)", `<input name="nome_manual" placeholder="Ex.: Fulano" value="${esc(editing?.nome_manual || "")}" ${editing?.nome_manual ? "" : "disabled"}>`)}
      ${field("Motivo", `<input name="motivo" required value="${esc(editing?.motivo || "")}">`)}
      ${field("Início", `<input name="inicio" type="date" required value="${editing?.inicio || todaySP()}">`)}
      ${field("Encerramento", `<input name="encerramento" type="date" required value="${editing?.encerramento || ""}">`)}
      ${field("Observação", `<input name="observacao" value="${esc(editing?.observacao || "")}">`)}
    </div>
    <label class="check"><input type="checkbox" name="impedido" ${!editing || editing.impedido ? "checked" : ""}>
      Impedido de participar enquanto a punição estiver vigente</label>
    <div class="row" style="margin-top:12px"><button class="primary" type="submit">Salvar punição</button>
    ${editing ? `<button type="button" data-action="cancelEdit" data-kind="punishment">Cancelar</button>` : ""}</div></form>
    <h3>Punições registradas</h3>
    <div class="tablewrap"><table><thead><tr><th>Jogador</th><th>Período</th><th>Motivo</th><th>Impedido</th><th>Ações</th></tr></thead><tbody>
    ${[...D().punicoes].sort((a, b) => b.inicio.localeCompare(a.inicio)).map((p) => `<tr>
      <td>${esc(punishmentName(p))}${p.jogador_id ? "" : ` <span class="muted small">(sem cadastro)</span>`} ${punicaoVigente(p) ? badge("punido") : ""}</td>
      <td>${fmtDate(p.inicio)} a ${fmtDate(p.encerramento)}</td><td>${esc(p.motivo)}</td>
      <td>${p.impedido ? "Sim" : "Não"}</td>
      <td><div class="row"><button type="button" class="small" data-action="edit" data-kind="punishment" data-id="${p.id}">Editar</button>
      <button type="button" class="small danger" data-action="deletePunishment" data-id="${p.id}">Remover</button></div></td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">Nenhuma punição.</td></tr>`}</tbody></table></div></section>`;
}


const PAPEL_USUARIO_LABEL = { admin: "Administrador", sorteio: "Sorteio", confirmacao: "Confirmação" };

async function carregarUsuarios() {
  try {
    const data = await gerenciarUsuarios({ acao: "listar" });
    state.usuarios = data.usuarios || []; state.usuariosErro = "";
  } catch (err) {
    state.usuarios = null; state.usuariosErro = err.message;
  }
  if (state.tab === "usuarios" && state.papel === "admin") renderAdmin();
}

function usuariosHtml() {
  if (state.usuarios === undefined) {
    carregarUsuarios();
    return `<p class="muted">Carregando usuários…</p>`;
  }
  if (state.usuariosErro) {
    return `<p class="neg">${esc(state.usuariosErro)}</p>
      <button type="button" data-action="recarregarUsuarios">Tentar de novo</button>`;
  }
  const lista = state.usuarios || [];
  const meuId = state.session?.user?.id;
  const linha = (u) => {
    const eu = u.id === meuId;
    const loginCurto = u.usuario || String(u.email || "").split("@")[0];
    return `<tr><td><strong>${esc(u.nome || PAPEL_USUARIO_LABEL[u.papel] || u.papel)}</strong>${eu ? ` <span class="muted small">(você)</span>` : ""}
      <div class="muted small">Login: ${esc(loginCurto)} · ${esc(u.email || "")}</div></td>
    <td>${esc(PAPEL_USUARIO_LABEL[u.papel] || u.papel)}${u.papel === "admin" ? `<div class="muted small">Acesso total</div>` : ""}</td>
    <td><form data-form="redefinirSenhaUsuario" data-id="${esc(u.id)}" class="row">
        <input name="senha" type="password" minlength="8" required placeholder="Nova senha" autocomplete="new-password" aria-label="Nova senha">
        <button type="submit" class="small">Redefinir senha</button>
        ${eu ? `<span class="muted small">Você não pode revogar o próprio acesso.</span>`
          : `<button type="button" class="small danger" data-action="revogarUsuario" data-id="${esc(u.id)}" data-nome="${esc(u.nome || loginCurto)}" data-papel="${esc(u.papel)}">Revogar acesso</button>`}
      </form></td></tr>`;
  };
  return `<div class="tablewrap"><table><thead><tr><th>Usuário</th><th>Perfil</th><th>Ações</th></tr></thead>
    <tbody>${lista.map(linha).join("") || `<tr><td colspan="3" class="muted">Nenhum usuário.</td></tr>`}</tbody></table></div>
  <h3>Criar usuário</h3>
  <form data-form="criarUsuario"><div class="grid c3">
    ${field("Perfil", `<select name="papel" data-change="papelUsuario">
      <option value="admin">Administrador (acesso total)</option>
      <option value="sorteio">Sorteio (só sortear times)</option>
      <option value="confirmacao">Confirmação (só confirmar jogadores)</option></select>`)}
    <div class="field" data-campo-usuario><label>Nome de login<input name="usuario" placeholder="Ex.: leonardo" autocomplete="off" required pattern="[A-Za-z0-9.-]{3,30}" title="3 a 30 caracteres: letras, números, ponto ou hífen, sem espaços nem acentos"></label></div>
    ${field("Nome (opcional)", `<input name="nome" placeholder="Ex.: Nome de quem vai usar">`)}
    ${field("Senha", `<input name="senha" type="password" minlength="8" required autocomplete="new-password">`)}
  </div><button class="primary" type="submit">Criar usuário</button>
  <p class="muted small">Administrador novo entra com o nome de login que você definir (ex.: "leonardo"). Sorteio e confirmação têm login fixo ("sorteio" e "confirmacao"), um usuário por perfil; se já existir, use Redefinir senha na lista acima. Você não pode revogar o próprio acesso nem o último administrador.</p></form>`;
}

function usuariosPageHtml() {
  return `<section class="card"><h2>Usuários de acesso</h2>
    <p class="muted">Crie aqui novos <strong>administradores</strong> e os acessos de <strong>sorteio</strong> e de <strong>confirmação</strong>, sem abrir o Supabase. Todos entram no mesmo endereço do admin, com o login curto e a senha que você definir. O resultado do sorteio continua público, sem login.</p>
    ${usuariosHtml()}
  </section>`;
}

function configHtml() {
  const c = cfg();
  return `<section class="card"><h2>Configurações</h2>
  <form data-form="config"><div class="grid c2">
    ${field("Nome do grupo", `<input name="nome_grupo" required value="${esc(c.nome_grupo || "")}">`)}
    ${field("Responsável financeiro", `<input name="responsavel_financeiro" value="${esc(c.responsavel_financeiro || "")}">`)}
    ${field("Valor padrão do mensalista (R$)", `<input name="valor_mensalista" inputmode="decimal" value="${centsToInput(c.valor_mensalista_centavos)}">`)}
    ${field("Valor padrão do avulso (R$)", `<input name="valor_avulso" inputmode="decimal" value="${centsToInput(c.valor_avulso_centavos)}">`)}
    ${field("Aluguel mensal padrão da quadra (R$)", `<input name="aluguel_padrao" inputmode="decimal" value="${centsToInput(c.aluguel_padrao_centavos)}">`)}
    ${field("Saldo inicial do caixa (R$)", `<input name="saldo_inicial" inputmode="decimal" value="${centsToInput(c.saldo_inicial_centavos)}">`)}
    ${field("Dia dos jogos", `<input name="dia_jogo" placeholder="Ex.: Terças-feiras" value="${esc(c.dia_jogo || "")}">`)}
    ${field("Horário dos jogos", `<input name="horario_jogo" type="time" value="${esc(c.horario_jogo || "21:00")}">`)}
    ${field("Tipo de chave Pix", `<input name="pix_tipo_chave" value="${esc(c.pix_tipo_chave || "")}">`)}
    ${field("Chave Pix", `<input name="pix_chave" value="${esc(c.pix_chave || "")}">`)}
    ${field("Beneficiário", `<input name="pix_beneficiario" value="${esc(c.pix_beneficiario || "")}">`)}
    ${field("Banco", `<input name="pix_banco" value="${esc(c.pix_banco || "")}">`)}
    ${field("Telefone para comprovante", `<input name="telefone_comprovante" value="${esc(c.telefone_comprovante || "")}">`)}
  </div>
  ${field("Regras do grupo (linhas com ## viram título; linhas com - viram item)", `<textarea name="regras" rows="14">${esc(c.regras || "")}</textarea>`)}
  <p class="muted small">Alterar os valores padrão não muda cobranças já criadas: cada mensal guarda a mensalidade e o aluguel mensal dele, e cada jogo guarda o valor do avulso dele.</p>
  <button class="primary" type="submit">Salvar configurações</button></form></section>
  <section class="card"><h2>Senha do administrador</h2>
    <form data-form="password"><div class="grid c2">
      ${field("Nova senha", `<input name="nova" type="password" minlength="8" required autocomplete="new-password">`)}
      ${field("Repita a nova senha", `<input name="repete" type="password" minlength="8" required autocomplete="new-password">`)}
    </div><button type="submit">Alterar senha</button></form></section>

  <section class="card"><h2>Cópia de segurança</h2>
    <p class="muted">Baixe um arquivo com todos os dados. Para restaurar, envie o arquivo: os registros são gravados por cima dos atuais com o mesmo identificador.</p>
    <div class="row"><button type="button" data-action="exportBackup">Baixar cópia (JSON)</button>
    ${field("Restaurar cópia", `<input type="file" accept="application/json" data-backup-file>`)}
    </div></section>`;
}

function historyHtml() {
  const rows = (D().auditoria || []).slice(0, 200);
  const acao = { INSERT: "Criou", UPDATE: "Alterou", DELETE: "Excluiu" };
  return `<section class="card"><h2>Histórico administrativo</h2>
  <div class="tablewrap"><table><thead><tr><th>Data e hora</th><th>Ação</th><th>Área</th></tr></thead><tbody>
  ${rows.map((r) => `<tr><td>${fmtDateTime(r.criado_em)}</td><td>${acao[r.acao] || esc(r.acao)}</td><td>${esc(r.tabela)}</td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">Sem registros.</td></tr>`}</tbody></table></div></section>`;
}

// Tela dos perfis limitados: só a lista de jogos e o detalhe do jogo
// selecionado, com as ações do perfil. Nada de financeiro, cadastro ou
// configurações — e o banco também bloqueia (RLS + RPC).
function limitedGamesHtml() {
  const j = selGame();
  const parts = j ? D().participacoes.filter((x) => x.jogo_id === j.id) : [];
  const confirmados = parts.filter((x) => x.confirmado);
  const partRow = (part) => `<tr>
    <td>${esc(playerName(part.jogador_id))} <span class="muted">(${part.tipo === "mensalista" ? "mensalista" : "avulso"})</span></td>
    <td>${part.confirmado ? `<span class="badge b-pago">Confirmado</span>` : `<span class="badge b-pendente">Aguardando</span>`}</td>
    ${state.papel === "confirmacao" ? `<td><button type="button" class="small${part.confirmado ? "" : " primary"}"
      data-action="toggleConfirm" data-id="${part.id}">${part.confirmado ? "Desconfirmar" : "Confirmar"}</button></td>` : ""}
  </tr>`;
  const lista = [...parts].sort((a, b) =>
    a.tipo.localeCompare(b.tipo) || playerName(a.jogador_id).localeCompare(playerName(b.jogador_id)));
  return `<section class="card"><h2>Jogos</h2>
    <div class="tablewrap"><table>
    <thead><tr><th>Data</th><th>Confirmados</th><th>Ações</th></tr></thead><tbody>
    ${sortedGames().map((g) => `<tr>
      <td><strong>${fmtDate(g.data)}</strong> ${esc(g.horario)}</td>
      <td>${D().participacoes.filter((x) => x.jogo_id === g.id && x.confirmado).length}</td>
      <td><button type="button" class="small" data-action="selGameAdmin" data-id="${g.id}">Ver</button></td></tr>`).join("")
      || `<tr><td colspan="3" class="muted">Nenhum jogo.</td></tr>`}</tbody></table></div></section>
  ${j ? `<section class="card"><h2>Jogo de ${fmtDate(j.data)} às ${esc(j.horario)}</h2>
    <p class="muted">${confirmados.length} jogador(es) confirmado(s) de ${parts.length} na lista.</p>
    ${state.papel === "sorteio" ? `
    <h3>Sorteio de times</h3>
    <p class="muted">Times de 6, sorteados só entre os confirmados deste jogo. Quem sobrar fica no Próximo, aguardando completar. Ninguém confirmado fica de fora. O resultado aparece na visão pública.</p>
    <div class="row" style="margin-bottom:12px">
      <button type="button" class="primary" data-action="drawTeams" data-id="${j.id}">${teamsOfGame(j).length ? "Refazer sorteio" : "Sortear times"}</button>
      ${teamsOfGame(j).length ? `<button type="button" data-action="copyTeams" data-id="${j.id}">Copiar times para o WhatsApp</button>` : ""}
    </div>
    ${teamsGridHtml(j)}
    <h3>Confirmados (${confirmados.length})</h3>
    <div class="tablewrap"><table><tbody>
    ${confirmados.map(partRow).join("") || `<tr><td class="muted">Nenhum jogador confirmado ainda.</td></tr>`}
    </tbody></table></div>` : `
    <h3>Confirmar jogadores</h3>
    <p class="muted">Toque em Confirmar ou Desconfirmar para atualizar a lista deste jogo. Quem for desconfirmado sai do time sorteado.</p>
    <div class="tablewrap"><table><tbody>
    ${lista.map(partRow).join("") || `<tr><td class="muted">Nenhum jogador neste jogo ainda.</td></tr>`}
    </tbody></table></div>`}
  </section>` : ""}`;
}

function renderLimited() {
  app.innerHTML = `<header class="top"><div class="wrap topbar">
    <div><h1>${esc(cfg().nome_grupo || "FUT ARENA CORINTHINHA - 21h")}</h1>
    <p>${esc(PAPEL_LABEL[state.papel] || "Área restrita")}${state.nomeUsuario ? ` — ${esc(state.nomeUsuario)}` : ""}</p></div>
    <div class="row"><a class="btn" href="../">Visão pública</a>
    <button type="button" data-action="logout">Encerrar sessão</button></div></div></header>
  <main class="wrap" id="conteudo">${limitedGamesHtml()}</main>`;
}

function renderAdmin() {
  if (state.papel !== "admin") { renderLimited(); return; }
  const body = { painel: dashboardHtml, jogadores: playersHtml, mensais: mensaisHtml,
    jogos: gamesHtml, pagamentos: paymentsHtml, caixa: cashHtml,
    punicoes: punishmentsHtml, usuarios: usuariosPageHtml, config: configHtml, historico: historyHtml }[state.tab]();
  app.innerHTML = `<header class="top"><div class="wrap topbar">
    <div><h1>${esc(cfg().nome_grupo || "FUT ARENA CORINTHINHA - 21h")}</h1><p>Área administrativa</p></div>
    <div class="row"><a class="btn" href="../">Visão pública</a>
    <button type="button" data-action="logout">Encerrar sessão</button></div></div></header>
  <main class="wrap" id="conteudo">
    <nav class="tabs" aria-label="Áreas">${TABS.map(([t, l]) =>
      `<button type="button" data-action="tab" data-tab="${t}" ${state.tab === t ? `aria-current="page"` : ""}>${l}</button>`).join("")}</nav>
    ${body}</main>`;
}

async function refresh() {
  state.data = state.route === "admin" && state.session ? await loadByRole(state.papel) : await loadPublic();
  state.signature = JSON.stringify(state.data);
  if (state.route === "admin") renderAdmin(); else renderPublic();
}

function money(fd, name, { allowZero = true, allowNegative = false } = {}) {
  const v = parseMoneyToCents(fd.get(name));
  if (v === null || (!allowZero && v === 0) || (!allowNegative && v < 0))
    throw new Error("Valor inválido. Use algo como 30, 30,50 ou 1.200,50.");
  return v;
}

const formHandlers = {
  async login(fd) {
    state.session = await login(fd.get("usuario"), fd.get("senha"));
    const perfil = await getPapel(state.session.user.id);
    if (!perfil) {
      await logout(); state.session = null;
      throw new Error("Login válido, mas este usuário não tem perfil de acesso. Peça ao administrador para vincular o perfil (veja o README).");
    }
    state.papel = perfil.papel; state.nomeUsuario = perfil.nome;
    state.tab = state.papel === "admin" ? "painel" : "jogos";
    await refresh();
    toast("Bem-vindo!");
  },
  async player(fd, id) {
    const nome = String(fd.get("nome")).trim().replace(/\s+/g, " ");
    const dup = jogadorDuplicado(D().jogadores, nome, id);
    if (dup) {
      const dica = naoRenovou(dup) || dup.situacao_cadastro === "inativo"
        ? ` Ele já existe e está ${naoRenovou(dup) ? "como mensalista que não renovou" : "inativo"}: reative o cadastro existente na lista (botão "Reativar mensalista") em vez de criar outro.`
        : " Pesquise na lista e edite o cadastro existente em vez de criar outro.";
      throw new Error(`Já existe um jogador chamado "${dup.nome}".${dica}`);
    }
    const modalidade = fd.get("modalidade");
    const row = { nome, apelido: fd.get("apelido").trim(), telefone: fd.get("telefone").trim(),
      modalidade, situacao_cadastro: fd.get("situacao_cadastro"),
      mensalista_ativo: modalidade === "mensalista" ? fd.get("mensalista_ativo") === "on" : true,
      observacoes: fd.get("observacoes").trim() };
    try {
      if (id) await updateRow("jogadores", id, row); else await insertRow("jogadores", row);
    } catch (err) {
      if (/duplicate|unique|jogadores_nome_unico/i.test(err.message || ""))
        throw new Error(`Já existe um jogador chamado "${nome}". Reative ou edite o cadastro existente em vez de criar outro.`);
      throw err;
    }
    state.edit.player = null; await refresh(); toast("Jogador salvo.");
  },
  async mensal(fd, id) {
    const row = { nome: fd.get("nome").trim(), inicio: fd.get("inicio"),
      encerramento: fd.get("encerramento"), vencimento: fd.get("vencimento"),
      valor_centavos: money(fd, "valor"),
      aluguel_centavos: money(fd, "aluguel_mensal"), situacao: fd.get("situacao") };
    let jogosCriados = 0;
    if (id) { await updateRow("mensais", id, row); state.edit.mensal = null; }
    else {
      const novo = await insertRow("mensais", row);
      const ids = fd.getAll("jogador");
      if (ids.length) await insertRows("mensalistas_periodos", ids.map((jogador_id) =>
        ({ mensal_id: novo.id, jogador_id, valor_centavos: row.valor_centavos })));
      // Jogos de todas as quartas-feiras do período, sem duplicar datas.
      if (fd.get("criar_quartas") === "on") {
        const datas = wednesdaysBetween(row.inicio, row.encerramento);
        const existentes = new Map(D().jogos.map((g) => [g.data, g]));
        const jogosDoPeriodo = [];
        for (const data of datas) {
          if (existentes.has(data)) { jogosDoPeriodo.push(existentes.get(data)); continue; }
          const jogoNovo = await insertRow("jogos", { data,
            horario: cfg().horario_jogo || "21:00",
            aluguel_centavos: 0, quadra_paga_em: null,
            valor_avulso_centavos: cfg().valor_avulso_centavos ?? 1200,
            observacoes: "" });
          jogosDoPeriodo.push(jogoNovo); jogosCriados++;
        }
        const parts = [];
        for (const g of jogosDoPeriodo) for (const jogador_id of ids) {
          if (!D().participacoes.some((x) => x.jogo_id === g.id && x.jogador_id === jogador_id))
            parts.push({ jogo_id: g.id, jogador_id, tipo: "mensalista",
              confirmado: false, valor_centavos: 0 });
        }
        if (parts.length) await insertRows("participacoes", parts);
      }
      state.selMensal = novo.id;
    }
    await refresh();
    toast(jogosCriados ? `Mensal salvo e ${jogosCriados} jogo(s) de quarta-feira criado(s).` : "Mensal salvo.");
  },
  async addMensalista(fd, mensalId) {
    await insertRow("mensalistas_periodos", { mensal_id: mensalId,
      jogador_id: fd.get("jogador_id"), valor_centavos: mensal(mensalId).valor_centavos });
    await refresh(); toast("Mensalista adicionado ao período.");
  },
  async game(fd, id) {
    const row = { data: fd.get("data"), horario: fd.get("horario"),
      aluguel_centavos: 0, quadra_paga_em: null,
      valor_avulso_centavos: money(fd, "valor_avulso"),
      observacoes: fd.get("observacoes").trim() };
    if (id) { await updateRow("jogos", id, row); state.edit.game = null; }
    else {
      const novo = await insertRow("jogos", row);
      const periodo = D().mensais.find((m) => m.situacao !== "encerrado"
        && m.inicio <= row.data && row.data <= m.encerramento) || currentMensal();
      const membros = periodo ? D().mensalistas.filter((x) => x.mensal_id === periodo.id
        && ehMensalistaAtivo(player(x.jogador_id))) : [];
      if (membros.length) await insertRows("participacoes", membros.map((x) => ({
        jogo_id: novo.id, jogador_id: x.jogador_id, tipo: "mensalista",
        confirmado: false, valor_centavos: 0 })));
      state.selGame = novo.id;
    }
    await refresh(); toast("Jogo salvo.");
  },
  async addPart(fd, jogoId) {
    const jogadorId = fd.get("jogador_id"), tipo = fd.get("tipo");
    if (tipo === "mensalista" && !ehMensalistaAtivo(player(jogadorId)))
      throw new Error(`${playerName(jogadorId)} não é mensalista ativo (não renovou ou é avulso). Adicione como avulso, ou reative o mensalista na aba Jogadores.`);
    const pun = activePunishment(jogadorId);
    const liberado = fd.get("liberacao") === "on";
    if (pun?.impedido && !liberado)
      throw new Error(`${playerName(jogadorId)} está punido e impedido. Marque a liberação expressa para registrar a exceção.`);
    await insertRow("participacoes", { jogo_id: jogoId, jogador_id: jogadorId, tipo,
      confirmado: true, valor_centavos: tipo === "avulso" ? jogo(jogoId).valor_avulso_centavos : 0,
      liberacao_excecao: pun && liberado ? `Liberado pelo administrador em ${fmtDateTime(new Date())}` : "" });
    await refresh(); toast("Jogador adicionado ao jogo.");
  },
};

Object.assign(formHandlers, {
  async payment(fd, id) {
    const [kind, refId] = String(fd.get("obrigacao")).split(":");
    const link = kind === "mensal" ? byId(D().mensalistas, refId) : byId(D().participacoes, refId);
    if (!link) throw new Error("Escolha a obrigação do pagamento.");
    const forma = fd.get("forma");
    const row = { jogador_id: link.jogador_id,
      mensalista_periodo_id: kind === "mensal" ? refId : null,
      participacao_id: kind === "avulso" ? refId : null,
      valor_centavos: money(fd, "valor", { allowZero: false }), forma,
      confirmado: forma === "pix" ? true : fd.get("confirmado") === "on",
      data_pagamento: fd.get("data_pagamento"), observacao: fd.get("observacao").trim() };
    if (id) await updateRow("pagamentos", id, row); else await insertRow("pagamentos", row);
    state.edit.payment = null; state.edit.obligation = null;
    await refresh(); toast(paymentReceived(row) ? "Pagamento registrado e já no caixa." : "Anotado como avisado. Entra no caixa quando confirmar a entrega.");
  },
  async movement(fd, id) {
    const valor = money(fd, "valor", { allowZero: false });
    const row = { motivo: fd.get("motivo").trim(),
      valor_centavos: fd.get("tipo") === "saida" ? -valor : valor };
    if (id) await updateRow("movimentacoes_caixa", id, row);
    else await insertRow("movimentacoes_caixa", row);
    state.edit.movement = null; await refresh(); toast("Movimento salvo.");
  },
  async punishment(fd, id) {
    const manual = fd.get("tipo_punicao") === "manual";
    const nomeManual = String(fd.get("nome_manual") || "").trim();
    if (manual && !nomeManual) throw new Error("Digite o nome manual da pessoa punida.");
    if (!manual && !fd.get("jogador_id")) throw new Error("Escolha o jogador cadastrado ou use o nome manual.");
    const row = { jogador_id: manual ? null : fd.get("jogador_id"),
      nome_manual: manual ? nomeManual : null, motivo: fd.get("motivo").trim(),
      inicio: fd.get("inicio"), encerramento: fd.get("encerramento"),
      observacao: fd.get("observacao").trim(), impedido: fd.get("impedido") === "on" };
    if (id) await updateRow("punicoes", id, row); else await insertRow("punicoes", row);
    state.edit.punishment = null; await refresh(); toast("Punição salva.");
  },
  async config(fd) {
    await updateRow("configuracoes", 1, {
      nome_grupo: fd.get("nome_grupo").trim(),
      responsavel_financeiro: fd.get("responsavel_financeiro").trim(),
      valor_mensalista_centavos: money(fd, "valor_mensalista"),
      valor_avulso_centavos: money(fd, "valor_avulso"),
      aluguel_padrao_centavos: money(fd, "aluguel_padrao"),
      saldo_inicial_centavos: money(fd, "saldo_inicial", { allowNegative: true }),
      dia_jogo: fd.get("dia_jogo").trim(), horario_jogo: fd.get("horario_jogo"),
      pix_tipo_chave: fd.get("pix_tipo_chave").trim(), pix_chave: fd.get("pix_chave").trim(),
      pix_beneficiario: fd.get("pix_beneficiario").trim(), pix_banco: fd.get("pix_banco").trim(),
      telefone_comprovante: fd.get("telefone_comprovante").trim(), regras: fd.get("regras"),
    });
    await refresh(); toast("Configurações salvas.");
  },
  async criarUsuario(fd) {
    const papel = fd.get("papel");
    const data = await gerenciarUsuarios({ acao: "criar", papel,
      usuario: papel === "admin" ? (fd.get("usuario") || "").trim() : "",
      nome: fd.get("nome").trim(), senha: fd.get("senha") });
    state.usuarios = data.usuarios || []; state.usuariosErro = "";
    renderAdmin(); toast("Usuário criado. Ele já pode entrar com o login definido.");
  },
  async redefinirSenhaUsuario(fd, id) {
    const data = await gerenciarUsuarios({ acao: "redefinir_senha", id, senha: fd.get("senha") });
    state.usuarios = data.usuarios || []; state.usuariosErro = "";
    renderAdmin(); toast("Senha redefinida.");
  },
  async password(fd) {
    if (fd.get("nova") !== fd.get("repete")) throw new Error("As senhas não conferem.");
    await changePassword(fd.get("nova"));
    toast("Senha alterada.");
  },
});

const clickHandlers = {
  recarregarUsuarios() { state.usuarios = undefined; state.usuariosErro = ""; renderAdmin(); },
  async revogarUsuario(el) {
    const quem = el.dataset.nome || "este usuário";
    const rotulo = PAPEL_USUARIO_LABEL[el.dataset.papel] || el.dataset.papel || "";
    if (!confirm(`Revogar o acesso de ${quem} (${rotulo})? Ele não conseguirá mais entrar.`)) return;
    const data = await gerenciarUsuarios({ acao: "revogar", id: el.dataset.id });
    state.usuarios = data.usuarios || []; state.usuariosErro = "";
    renderAdmin(); toast("Acesso revogado.");
  },
  tab: (el) => { state.tab = el.dataset.tab; renderAdmin(); window.scrollTo(0, 0); },
  async logout() { await logout(); state.session = null; state.papel = null; state.nomeUsuario = ""; app.innerHTML = loginHtml(); },
  async copyPix() {
    await navigator.clipboard.writeText(cfg().pix_chave || "");
    toast("Chave Pix copiada.");
  },
  edit: (el) => { state.edit[el.dataset.kind] = el.dataset.id; renderAdmin(); window.scrollTo(0, 0); },
  cancelEdit: (el) => { state.edit[el.dataset.kind] = null; renderAdmin(); },
  detailPlayer: (el) => { state.detailPlayer = el.dataset.id; renderAdmin(); window.scrollTo(0, 0); },
  clearPlayerFilters() {
    state.search = ""; state.filters.playerStatus = "todos"; state.filters.playerTipo = "todos";
    renderAdmin();
  },
  async naoRenovar(el) {
    const p = player(el.dataset.id);
    const hoje = todaySP();
    const futuras = D().participacoes.filter((x) => x.jogador_id === p.id
      && x.tipo === "mensalista" && (jogo(x.jogo_id)?.data || "") >= hoje);
    if (!confirm(`${p.nome} não vai renovar como mensalista?\n\nEle sai dos próximos mensais e das confirmações de mensalista dos jogos futuros (${futuras.length} jogo(s)), o histórico fica guardado e ele pode continuar jogando como avulso. Dá para reativar quando quiser.`)) return;
    await updateRow("jogadores", p.id, { mensalista_ativo: false });
    for (const part of futuras) await deleteRow("participacoes", part.id);
    await refresh();
    toast(`${p.nome} não renovou. Pode jogar como avulso e reativar quando quiser.`, async () => {
      await updateRow("jogadores", p.id, { mensalista_ativo: true });
      if (futuras.length) await insertRows("participacoes", futuras);
    });
  },
  async reativarMensalista(el) {
    const p = player(el.dataset.id);
    await updateRow("jogadores", p.id, { modalidade: "mensalista", situacao_cadastro: "ativo", mensalista_ativo: true });
    await refresh();
    toast(`${p.nome} reativado como mensalista. Ele entra no próximo mensal; para o período atual, adicione na Gestão dos Mensais.`);
  },
  closeDetail: () => { state.detailPlayer = null; renderAdmin(); },
  selGameAdmin: (el) => { state.selGame = el.dataset.id; renderAdmin(); },
  selMensalAdmin: (el) => { state.selMensal = el.dataset.id; renderAdmin(); },
  payObligation: (el) => {
    state.edit.obligation = `${el.dataset.kind}:${el.dataset.id}`;
    state.edit.payment = null; state.tab = "pagamentos"; renderAdmin(); window.scrollTo(0, 0);
  },
  async closeMensal(el) {
    if (!confirm("Encerrar este mensal? O histórico continua guardado.")) return;
    await updateRow("mensais", el.dataset.id, { situacao: "encerrado" });
    await refresh(); toast("Mensal encerrado.");
  },
  async toggleConfirm(el) {
    if (!podeConfirmar(state.papel)) { toast("Seu perfil não confirma jogadores."); return; }
    const p = byId(D().participacoes, el.dataset.id);
    if (state.papel === "confirmacao") {
      await confirmarParticipacaoRpc(p.id, !p.confirmado);
      await refresh();
      return;
    }
    const pun = activePunishment(p.jogador_id);
    const patch = { confirmado: !p.confirmado };
    if (p.confirmado) patch.time_numero = null; // desconfirmou: sai do time sorteado
    if (!p.confirmado && pun?.impedido) {
      if (!confirm(`${playerName(p.jogador_id)} está punido e impedido. Liberar mesmo assim? A exceção fica registrada.`)) return;
      patch.liberacao_excecao = `Liberado pelo administrador em ${fmtDateTime(new Date())}`;
    }
    await updateRow("participacoes", p.id, patch);
    await refresh();
  },
  async drawTeams(el) {
    if (!podeSortear(state.papel)) { toast("Seu perfil não sorteia times."); return; }
    const j = jogo(el.dataset.id);
    const parts = D().participacoes.filter((x) => x.jogo_id === j.id);
    const confirmados = parts.filter((x) => x.confirmado);
    if (confirmados.length < 2) {
      toast("Confirme pelo menos 2 jogadores para sortear os times.");
      return;
    }
    if (teamsOfGame(j).length &&
        !confirm("Já existe um sorteio para este jogo. Refazer e trocar todos os times?")) return;
    const times = sortearTimes(confirmados, 6);
    const atribuicoes = times.flatMap((membros, i) =>
      membros.map((part) => ({ participacao_id: part.id, time_numero: i + 1 })));
    await sortearTimesRpc(j.id, atribuicoes);
    await refresh();
    toast(`Times sorteados: ${times.length} time${times.length > 1 ? "s" : ""} de até 6.`);
  },
  async copyTeams(el) {
    const j = jogo(el.dataset.id);
    await navigator.clipboard.writeText(teamsWhatsText(j));
    toast("Times copiados. É só colar no WhatsApp.");
  },
  async removePart(el) {
    const p = byId(D().participacoes, el.dataset.id);
    const pays = paymentsOfParticipacao(p.id);
    const nome = playerName(p.jogador_id);
    const recebido = p.tipo === "avulso"
      ? pays.filter(paymentReceived).reduce((a, x) => a + x.valor_centavos, 0) : 0;
    const aviso = recebido > 0
      ? ` Ele já pagou ${fmtBRL(recebido)}: você vai precisar devolver esse valor, e a saída entra automaticamente no caixa.` : "";
    if (!confirm(`${p.tipo === "avulso" ? "Excluir o avulso" : "Remover"} ${nome} deste jogo?${aviso}`)) return;
    await deleteRow("participacoes", p.id);
    let movimento = null;
    if (recebido > 0) {
      movimento = await insertRow("movimentacoes_caixa", {
        motivo: `Devolução ao avulso ${nome} — desistiu do jogo de ${fmtDate(jogo(p.jogo_id)?.data)}`,
        valor_centavos: -recebido,
      });
    }
    await refresh();
    if (recebido > 0) {
      alert(`Você precisa devolver ${fmtBRL(recebido)} para ${nome}.\nA movimentação de saída já foi registrada automaticamente no caixa.`);
    }
    toast(p.tipo === "avulso" ? "Avulso excluído deste jogo." : "Participação removida.", async () => {
      if (movimento) await deleteRow("movimentacoes_caixa", movimento.id);
      await insertRow("participacoes", p);
      for (const pay of pays) await updateRow("pagamentos", pay.id, { participacao_id: p.id });
    });
  },
  async confirmCash(el) {
    await updateRow("pagamentos", el.dataset.id,
      { confirmado: true, data_pagamento: todaySP() });
    await refresh(); toast("Entrega confirmada. Valor entrou no caixa.");
  },
  async deletePayment(el) {
    const p = byId(D().pagamentos, el.dataset.id);
    if (!confirm("Remover este pagamento?")) return;
    await deleteRow("pagamentos", p.id); await refresh();
    toast("Pagamento removido.", () => insertRow("pagamentos", p));
  },
  async deleteMovement(el) {
    const m = byId(D().movimentos, el.dataset.id);
    if (!confirm("Remover este movimento do caixa?")) return;
    await deleteRow("movimentacoes_caixa", m.id); await refresh();
    toast("Movimento removido.", () => insertRow("movimentacoes_caixa", m));
  },
  async deletePunishment(el) {
    if (!confirm("Remover esta punição?")) return;
    await deleteRow("punicoes", el.dataset.id); await refresh(); toast("Punição removida.");
  },
  async payCourt(el) {
    const m = mensal(el.dataset.id);
    if (!confirm(`Confirmar que você pagou ${fmtBRL(m.aluguel_centavos || 0)} do aluguel mensal da quadra (${m.nome})? O valor sai do caixa uma única vez.`)) return;
    await updateRow("mensais", m.id, { quadra_paga_em: new Date().toISOString() });
    await refresh(); toast("Quadra do mês paga. Baixa registrada no caixa.");
  },
  async undoPayCourt(el) {
    if (!confirm("Desfazer a baixa do aluguel mensal? O valor volta ao saldo do caixa.")) return;
    await updateRow("mensais", el.dataset.id, { quadra_paga_em: null });
    await refresh(); toast("Baixa desfeita.");
  },
  async deleteGame(el) {
    const j = jogo(el.dataset.id);
    const parts = D().participacoes.filter((p) => p.jogo_id === j.id);
    const pays = D().pagamentos.filter((p) => parts.some((x) => x.id === p.participacao_id));
    if (!confirm(`Excluir o jogo de ${fmtDate(j.data)} com participações e pagamentos dos avulsos?`)) return;
    await deleteRow("jogos", j.id); state.selGame = null; await refresh();
    toast("Jogo excluído.", async () => {
      await insertRow("jogos", j);
      if (parts.length) await insertRows("participacoes", parts);
      if (pays.length) await insertRows("pagamentos", pays);
    });
  },
  exportBackup() {
    const blob = new Blob([JSON.stringify({ exportado_em: new Date().toISOString(), dados: D() }, null, 2)],
      { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fut-arena-corinthinha-backup-${todaySP()}.json`;
    a.click(); URL.revokeObjectURL(a.href);
  },
};

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  try { await clickHandlers[el.dataset.action]?.(el); }
  catch (err) { toast(`Erro: ${err.message}`); }
});

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-form]");
  if (!form) return;
  e.preventDefault();
  const btn = form.querySelector("[type=submit]");
  if (btn) btn.disabled = true;
  try { await formHandlers[form.dataset.form](new FormData(form), form.dataset.id || null); }
  catch (err) {
    if (form.dataset.form === "login") app.innerHTML = loginHtml(err.message);
    else toast(`Erro: ${err.message}`);
  } finally { if (btn) btn.disabled = false; }
});

document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.change === "selGame") { state.selGame = el.value; renderPublic(); }
  if (el.dataset.change === "selMensal") { state.selMensal = el.value; renderPublic(); }
  if (el.dataset.filter) { state.filters[el.dataset.filter] = el.value; renderAdmin(); }
  if (el.dataset.change === "obligation") { state.edit.obligation = el.value; renderAdmin(); }
  if (el.dataset.change === "papelUsuario") {
    const campo = el.closest("form").querySelector("[data-campo-usuario]");
    const admin = el.value === "admin";
    campo.style.display = admin ? "" : "none";
    campo.querySelector("input").required = admin;
    if (admin) campo.querySelector("input").focus();
  }
  if (el.dataset.change === "tipoPunicao") {
    const form = el.closest("form");
    const manual = el.value === "manual";
    form.querySelector("[name=jogador_id]").disabled = manual;
    const nome = form.querySelector("[name=nome_manual]");
    nome.disabled = !manual;
    if (manual) nome.focus();
  }
  if (el.hasAttribute("data-backup-file") && el.files[0]) {
    try {
      const parsed = JSON.parse(await el.files[0].text());
      const d = parsed.dados || parsed;
      if (!confirm("Restaurar esta cópia por cima dos dados atuais?")) return;
      const order = [["jogadores", d.jogadores], ["mensais", d.mensais],
        ["mensalistas_periodos", d.mensalistas], ["jogos", d.jogos],
        ["participacoes", d.participacoes], ["pagamentos", d.pagamentos],
        ["punicoes", d.punicoes], ["movimentacoes_caixa", d.movimentos]];
      for (const [table, rows] of order) if (rows?.length) await upsertRows(table, rows);
      if (d.config) await upsertRows("configuracoes", [d.config]);
      await refresh(); toast("Cópia restaurada.");
    } catch (err) { toast(`Erro ao restaurar: ${err.message}`); }
  }
});

document.addEventListener("input", (e) => {
  if (!e.target.hasAttribute("data-search")) return;
  state.search = e.target.value;
  const pos = e.target.selectionStart;
  renderAdmin();
  const input = document.querySelector("[data-search]");
  input.focus(); input.setSelectionRange(pos, pos);
});

function setupHtml() {
  return `<main class="wrap" id="conteudo" style="padding-top:40px"><section class="card">
    <h1>FUT ARENA CORINTHINHA - 21h</h1>
    <p>Falta conectar o banco de dados. Siga o <strong>README.md</strong> do pacote:</p>
    <ol><li>Crie o projeto no Supabase e rode <code>supabase/schema.sql</code>.</li>
    <li>Cole a URL e a chave anon em <code>js/config.js</code>.</li>
    <li>Publique a pasta (Vercel ou Netlify) e crie o usuário administrador.</li></ol>
  </section></main>`;
}

async function boot() {
  if (!configured) { app.innerHTML = setupHtml(); return; }
  try {
    if (state.route === "admin") {
      state.session = await currentSession();
      if (!state.session) { app.innerHTML = loginHtml(); return; }
      const perfil = await getPapel(state.session.user.id);
      if (!perfil) {
        app.innerHTML = loginHtml("Este usuário não tem perfil de acesso. Peça ao administrador para vincular o perfil (veja o README).");
        await logout(); state.session = null; return;
      }
      state.papel = perfil.papel; state.nomeUsuario = perfil.nome;
      state.tab = state.papel === "admin" ? "painel" : "jogos";
      await refresh();
      const canal = supabase.channel("admin-realtime");
      if (state.papel === "admin") {
        canal.on("postgres_changes", { event: "*", schema: "public" }, () => {
          const tag = document.activeElement?.tagName;
          if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) refresh().catch(() => {});
        });
      } else {
        for (const table of ["jogos", "participacoes"])
          canal.on("postgres_changes", { event: "*", schema: "public", table }, () => {
            const tag = document.activeElement?.tagName;
            if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) refresh().catch(() => {});
          });
      }
      canal.subscribe();
    } else {
      await refresh();
      setInterval(async () => {
        try {
          const data = await loadPublic();
          const sig = JSON.stringify(data);
          const tag = document.activeElement?.tagName;
          if (sig !== state.signature && !["INPUT", "SELECT", "TEXTAREA"].includes(tag)) {
            state.data = data; state.signature = sig; renderPublic();
          }
        } catch { /* mantém a última versão na tela */ }
      }, 15000);
    }
  } catch (err) {
    app.innerHTML = `<main class="wrap" style="padding-top:40px"><section class="card">
      <h1>FUT ARENA CORINTHINHA - 21h</h1>
      <p class="neg">Não foi possível carregar os dados: ${esc(err.message)}</p>
      <p>Confira a URL e a chave em <code>js/config.js</code> e se o <code>schema.sql</code> foi executado.</p>
      </section></main>`;
  }
}
boot();

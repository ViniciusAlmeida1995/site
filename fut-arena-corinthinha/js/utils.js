// Funções puras: dinheiro (sempre em centavos), datas e regras financeiras.

export const fmtBRL = (centavos) =>
  (Number(centavos || 0) / 100).toLocaleString("pt-BR", {
    style: "currency", currency: "BRL",
  });

// Aceita 15, 15,5, 15.50, 1.200 e 1.200,50. Devolve centavos ou null.
export function parseMoneyToCents(texto) {
  if (typeof texto === "number") return Math.round(texto * 100);
  let s = String(texto ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!s) return null;
  const neg = s.startsWith("-");
  if (neg) s = s.slice(1);
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return neg ? -cents : cents;
}

export const centsToInput = (c) => (Number(c || 0) / 100).toFixed(2).replace(".", ",");

export function todaySP() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function fmtDateTime(ts) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  }).format(new Date(ts));
}

export const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// Todas as quartas-feiras entre início e encerramento (inclusive), em AAAA-MM-DD.
export function wednesdaysBetween(inicio, encerramento) {
  const out = [];
  if (!inicio || !encerramento || encerramento < inicio) return out;
  const d = new Date(`${inicio}T12:00:00Z`);
  while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1); // 3 = quarta
  while (d.toISOString().slice(0, 10) <= encerramento) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

export const daysBetween = (a, b) =>
  Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);

export const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const norm = (s) => String(s ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Pix registrado é recebido. Dinheiro físico só após confirmação.
export const paymentReceived = (p) => p.forma === "pix" || p.confirmado === true;

export function obligationSummary(valorDevido, pagamentos, vencimento, hoje = todaySP()) {
  const pago = pagamentos.filter(paymentReceived).reduce((a, p) => a + p.valor_centavos, 0);
  const avisado = pagamentos.filter((p) => !paymentReceived(p))
    .reduce((a, p) => a + p.valor_centavos, 0);
  const restante = Math.max(0, valorDevido - pago);
  let situacao = "pendente";
  if (restante === 0) situacao = "pago";
  else if (vencimento && hoje > vencimento) situacao = "inadimplente";
  else if (pago > 0) situacao = "parcial";
  else if (avisado > 0) situacao = "avisou";
  return { devido: valorDevido, pago, avisado, restante, situacao,
    diasAtraso: situacao === "inadimplente" ? daysBetween(vencimento, hoje) : 0 };
}

// Campo financeiro do aluguel MENSAL: verde = coberto, vermelho = falta.
// "disponivel" é o saldo do caixa (que já inclui mensalidades e avulsos
// recebidos), somando o aluguel de volta se ele já foi baixado no período,
// para o campo continuar mostrando a cobertura. Nunca passa de 100%.
export function coverage(disponivel, aluguel) {
  const coberto = disponivel;
  const falta = Math.max(0, aluguel - coberto);
  const sobra = Math.max(0, coberto - aluguel);
  const pctVerde = aluguel > 0
    ? Math.min(100, Math.max(0, (coberto / aluguel) * 100)) : 100;
  return { coberto, falta, sobra, pctVerde, pctVermelho: 100 - pctVerde };
}

// Saldo do caixa: saldo inicial + pagamentos recebidos + movimentos manuais
// - aluguéis MENSAIS já baixados (um por período/mensal, nunca por jogo).
// Cada valor entra uma única vez, porque pagamentos e baixas não geram
// movimentos duplicados no caixa.
export function cashBalance(config, pagamentos, movimentos, mensais) {
  const recebidos = pagamentos.filter(paymentReceived)
    .reduce((a, p) => a + p.valor_centavos, 0);
  const manual = movimentos.reduce((a, m) => a + m.valor_centavos, 0);
  const alugueis = (mensais || []).filter((m) => m.quadra_paga_em)
    .reduce((a, m) => a + (m.aluguel_centavos || 0), 0);
  return (config?.saldo_inicial_centavos || 0) + recebidos + manual - alugueis;
}

// Sugestão para o próximo mensal: mês de calendário seguinte ao último
// período (início dia 1, encerramento no último dia, vencimento dia 5).
// Sem período anterior, sugere o mês atual. É só sugestão editável: o
// administrador pode usar qualquer intervalo, e é o início/encerramento
// do período que manda nas cobranças novas e nos jogos das quartas.
export function nextPeriodSuggestion(ultimoEncerramento, hoje = todaySP()) {
  const base = ultimoEncerramento || hoje;
  let [ano, mes] = base.slice(0, 7).split("-").map(Number);
  if (ultimoEncerramento) { mes += 1; if (mes > 12) { mes = 1; ano += 1; } }
  const mm = String(mes).padStart(2, "0");
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const nomes = ["janeiro","fevereiro","março","abril","maio","junho","julho",
    "agosto","setembro","outubro","novembro","dezembro"];
  return {
    nome: `Mensal de ${nomes[mes - 1]}`,
    inicio: `${ano}-${mm}-01`,
    encerramento: `${ano}-${mm}-${String(ultimoDia).padStart(2, "0")}`,
    vencimento: `${ano}-${mm}-05`,
  };
}

// Sorteio de times: embaralha (Fisher-Yates) e divide em times do tamanho
// pedido (padrão 6). Quem sobra forma o próximo time incompleto; ninguém
// confirmado fica fora. Com menos de 2 pessoas, devolve null (não sorteia).
// randomInt(n) deve devolver inteiro de 0 a n-1; o padrão usa
// crypto.getRandomValues quando disponível.
export function sortearTimes(lista, tamanho = 6, randomInt) {
  const itens = [...(lista || [])];
  if (itens.length < 2) return null;
  const rand = randomInt || ((n) => {
    if (globalThis.crypto?.getRandomValues) {
      const a = new Uint32Array(1);
      const limite = Math.floor(0x100000000 / n) * n;
      do { globalThis.crypto.getRandomValues(a); } while (a[0] >= limite);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  });
  for (let i = itens.length - 1; i > 0; i--) {
    const k = rand(i + 1);
    [itens[i], itens[k]] = [itens[k], itens[i]];
  }
  const times = [];
  for (let i = 0; i < itens.length; i += tamanho)
    times.push(itens.slice(i, i + tamanho));
  return times;
}

// Perfis de usuário: admin (acesso total), sorteio (só sortear times) e
// confirmacao (só confirmar/desconfirmar jogadores por jogo). O login usa
// nomes curtos que o sistema traduz para e-mails internos do Supabase Auth;
// digitar o e-mail completo também funciona.
export const EMAILS_POR_USUARIO = {
  administrador: "administrador@fut-arena-corinthinha.local",
  sorteio: "sorteio@fut-arena-corinthinha.local",
  confirmacao: "confirmacao@fut-arena-corinthinha.local",
};
// Login curto de administrador criado pela tela: minúsculas sem acento,
// letras/números/ponto/hífen, 3 a 30 caracteres, começando e terminando
// com letra ou número. Devolve o login normalizado ou null se inválido.
export function validarUsuarioLogin(usuario) {
  const u = norm(usuario);
  if (u.length < 3 || u.length > 30) return null;
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(u)) return null;
  if (u.includes("..") || u.includes("--") || u.includes(".-") || u.includes("-.")) return null;
  return u;
}
export function emailDoUsuario(usuario) {
  const bruto = String(usuario ?? "").trim();
  if (bruto.includes("@")) return bruto.toLowerCase();
  const u = norm(usuario);
  if (EMAILS_POR_USUARIO[u]) return EMAILS_POR_USUARIO[u];
  // Qualquer outro login curto (ex.: outro administrador) vira e-mail interno.
  const login = validarUsuarioLogin(u);
  return login ? `${login}@fut-arena-corinthinha.local` : bruto;
}
export const PAPEL_LABEL = {
  admin: "Administrador",
  sorteio: "Sorteio de times",
  confirmacao: "Confirmação de jogadores",
};
export const papelValido = (papel) =>
  Object.prototype.hasOwnProperty.call(PAPEL_LABEL, papel);
export const podeSortear = (papel) => papel === "admin" || papel === "sorteio";
export const podeConfirmar = (papel) => papel === "admin" || papel === "confirmacao";

// Cobrança semiautomática no WhatsApp: monta o link wa.me com a mensagem
// pronta. Nada é enviado sozinho; o administrador toca em enviar no WhatsApp.
// Normaliza telefone brasileiro: só dígitos, com 55 na frente sem duplicar.
// Devolve null se não parecer um telefone válido (10 ou 11 dígitos com DDD).
export function normalizePhoneBR(telefone) {
  let d = String(telefone ?? "").replace(/\D/g, "");
  if (d.startsWith("0055")) d = d.slice(2);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return null;
}

// Mensagem de cobrança educada, em português. tipo: "mensal" ou "avulso".
export function mensagemCobranca({ nome, tipo, rotulo, restanteCentavos,
  vencimento, diasAtraso, pixChave, pixBeneficiario, telefoneComprovante,
  nomeGrupo }) {
  const grupo = nomeGrupo || "FUT ARENA CORINTHINHA - 21h";
  const valor = fmtBRL(restanteCentavos);
  const linhas = [`Olá, ${nome}! Tudo bem?`];
  if (tipo === "avulso") {
    linhas.push(`Passando para lembrar do valor de ${valor} do ${String(rotulo || "jogo").toLowerCase()} do ${grupo}, que ainda está em aberto.`);
  } else if (diasAtraso > 0) {
    linhas.push(`Sua mensalidade do ${grupo} (${rotulo || "mensal"}) de ${valor} venceu em ${fmtDate(vencimento)} e está em aberto há ${diasAtraso} ${diasAtraso === 1 ? "dia" : "dias"}.`);
  } else {
    linhas.push(`Passando para lembrar da sua mensalidade do ${grupo} (${rotulo || "mensal"}) de ${valor}, com vencimento em ${fmtDate(vencimento)}, que ainda está em aberto.`);
  }
  if (pixChave)
    linhas.push(`Chave Pix: ${pixChave}${pixBeneficiario ? ` (${pixBeneficiario})` : ""}.`);
  linhas.push(telefoneComprovante
    ? `Após pagar, envie o comprovante para o número ${telefoneComprovante} para atualizarmos o controle. Obrigado!`
    : "Após pagar, envie o comprovante para atualizarmos o controle. Obrigado!");
  return linhas.join("\n");
}

// Link wa.me pronto, ou null se o telefone não for válido.
export function linkCobrancaWhatsApp(dados) {
  const fone = normalizePhoneBR(dados?.telefone);
  if (!fone) return null;
  return `https://wa.me/${fone}?text=${encodeURIComponent(mensagemCobranca(dados))}`;
}

// Punições: jogador cadastrado (jogador_id) OU nome manual (nome_manual,
// pessoa sem cadastro, ex.: quem não é mais bem-vindo no grupo). A punição
// manual não é jogador: não entra em cobrança, mensal, sorteio nem
// confirmação. Na visão pública, punido aparece com valores ZERADOS e o
// motivo logo após as colunas de valores (só exibição; o caixa não muda).
export const punicaoVigente = (p, hoje = todaySP()) =>
  !!p && p.inicio <= hoje && hoje <= p.encerramento;
export function punicaoAtivaDoJogador(punicoes, jogadorId, hoje = todaySP()) {
  if (!jogadorId) return null;
  return (punicoes || []).find((p) => p.jogador_id === jogadorId && punicaoVigente(p, hoje)) || null;
}
export const nomeDaPunicao = (p, nomeJogador) =>
  (p?.nome_manual || "").trim() || nomeJogador || "—";
// Valores para exibição pública: punido vigente -> tudo R$ 0,00.
export function valoresPublicos(obrigacao, punicao) {
  if (!punicao) return { devido: obrigacao.devido, pago: obrigacao.pago, restante: obrigacao.restante };
  return { devido: 0, pago: 0, restante: 0 };
}

// Jogadores: busca/filtros, duplicidade e renovação de mensalista.
// nomeNormalizado ignora acento, caixa e espaços extras ("José  Silva"
// casa com "jose silva"), para não criar cadastro duplicado.
export const nomeNormalizado = (s) => norm(s).replace(/\s+/g, " ");
export function jogadorDuplicado(jogadores, nome, idAtual = null) {
  const alvo = nomeNormalizado(nome);
  if (!alvo) return null;
  return (jogadores || []).find((p) => p.id !== idAtual
    && nomeNormalizado(p.nome) === alvo) || null;
}
// Mensalista ativo = modalidade mensalista, cadastro ativo e renovando.
// Quem "não renova" fica mensalista_ativo=false: não entra nos próximos
// mensais nem nas confirmações de mensalista, mas pode jogar como avulso.
export const ehMensalistaAtivo = (p) => !!p && p.modalidade === "mensalista"
  && p.situacao_cadastro === "ativo" && p.mensalista_ativo !== false;
export const naoRenovou = (p) => !!p && p.modalidade === "mensalista"
  && p.mensalista_ativo === false;
// Quem entra por padrão ao criar um novo mensal: só mensalistas ativos.
export const mensalistasParaNovoPeriodo = (jogadores) =>
  (jogadores || []).filter(ehMensalistaAtivo);
// Filtros combináveis da aba Jogadores. statusDe(p) devolve o status
// exibido (punido/inadimplente/pendente/ativo/inativo...).
export function filtrarJogadores(jogadores, { busca = "", status = "todos", tipo = "todos" } = {}, statusDe = () => "ativo") {
  const q = nomeNormalizado(busca);
  return (jogadores || []).filter((p) => {
    if (q && !nomeNormalizado(`${p.nome} ${p.apelido || ""}`).includes(q)) return false;
    if (tipo !== "todos" && p.modalidade !== tipo) return false;
    if (status === "todos") return true;
    if (status === "nao_renovou") return naoRenovou(p);
    if (status === "inativo") return p.situacao_cadastro === "inativo";
    const st = statusDe(p);
    if (status === "ativo")
      return p.situacao_cadastro === "ativo" && st !== "punido" && st !== "inadimplente";
    return st === status;
  });
}

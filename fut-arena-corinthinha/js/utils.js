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

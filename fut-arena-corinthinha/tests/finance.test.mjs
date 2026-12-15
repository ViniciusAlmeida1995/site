// Testes das regras financeiras. Rode com: node tests/finance.test.mjs
import assert from "node:assert";
import { coverage, cashBalance, obligationSummary, parseMoneyToCents, wednesdaysBetween, nextPeriodSuggestion } from "../js/utils.js";

// Campo do aluguel MENSAL: coberto = saldo disponível do caixa (mensalidades
// e avulsos recebidos já estão dentro dele). Exemplos em centavos.
let c = coverage(0, 20000);
assert.equal(c.pctVerde, 0); assert.equal(c.falta, 20000);
c = coverage(10000, 20000); // ex.: caixa 50 + recebidos 50 já no saldo
assert.equal(c.pctVerde, 50); assert.equal(c.coberto, 10000); assert.equal(c.falta, 10000);
c = coverage(18000, 20000);
assert.equal(c.pctVerde, 90); assert.equal(c.falta, 2000);
c = coverage(20000, 20000);
assert.equal(c.pctVerde, 100); assert.equal(c.falta, 0); assert.equal(c.sobra, 0);
c = coverage(23000, 20000);
assert.equal(c.pctVerde, 100); assert.equal(c.sobra, 3000);
// Caixa negativo não inventa dinheiro; verde nunca passa de 100%.
c = coverage(-1500, 20000);
assert.equal(c.pctVerde, 0); assert.equal(c.falta, 21500);
c = coverage(999999, 20000);
assert.equal(c.pctVerde, 100);

// Caixa: pendente/avisado não entra; aluguel MENSAL baixado sai uma vez por
// período (nunca por jogo). 18 mensalistas x R$ 30 = R$ 540 no caixa.
const pagamentos = [
  { valor_centavos: 3000, forma: "pix", confirmado: true },
  { valor_centavos: 1200, forma: "dinheiro", confirmado: false },
  { valor_centavos: 1200, forma: "dinheiro", confirmado: true },
];
const mensais = [{ aluguel_centavos: 20000, quadra_paga_em: "2026-12-15T00:00:00Z" },
                 { aluguel_centavos: 20000, quadra_paga_em: null }];
assert.equal(cashBalance({ saldo_inicial_centavos: 5000 }, pagamentos,
  [{ valor_centavos: -1000 }], mensais), 5000 + 4200 - 1000 - 20000);
// Sem baixa, o saldo cobre o aluguel mensal sem contar nada duas vezes:
// saldo 54000 (18 mensalidades) cobre aluguel de 20000 e sobram 34000.
const saldo18 = cashBalance({ saldo_inicial_centavos: 0 },
  Array.from({ length: 18 }, () => ({ valor_centavos: 3000, forma: "pix", confirmado: true })),
  [], [{ aluguel_centavos: 20000, quadra_paga_em: null }]);
assert.equal(saldo18, 54000);
assert.equal(coverage(saldo18, 20000).sobra, 34000);
// Depois da baixa, saldo cai 20000 e a cobertura soma o aluguel de volta.
const saldoBaixado = cashBalance({ saldo_inicial_centavos: 0 },
  Array.from({ length: 18 }, () => ({ valor_centavos: 3000, forma: "pix", confirmado: true })),
  [], [{ aluguel_centavos: 20000, quadra_paga_em: "2026-12-20T00:00:00Z" }]);
assert.equal(saldoBaixado, 34000);
assert.equal(coverage(saldoBaixado + 20000, 20000).pctVerde, 100);

// Obrigação: parcial, avisado e inadimplência com dias de atraso.
let o = obligationSummary(3000, [{ valor_centavos: 1000, forma: "pix", confirmado: true }], "2026-12-05", "2026-12-03");
assert.equal(o.situacao, "parcial"); assert.equal(o.restante, 2000);
o = obligationSummary(1200, [{ valor_centavos: 1200, forma: "dinheiro", confirmado: false }], "2026-12-15", "2026-12-15");
assert.equal(o.situacao, "avisou"); assert.equal(o.pago, 0);
o = obligationSummary(3000, [], "2026-12-05", "2026-12-15");
assert.equal(o.situacao, "inadimplente"); assert.equal(o.diasAtraso, 10);
o = obligationSummary(3000, [{ valor_centavos: 3000, forma: "pix", confirmado: true }], "2026-12-05", "2026-12-15");
assert.equal(o.situacao, "pago");

// Leitura de valores digitados.
assert.equal(parseMoneyToCents("15"), 1500);
assert.equal(parseMoneyToCents("15,5"), 1550);
assert.equal(parseMoneyToCents("15.50"), 1550);
assert.equal(parseMoneyToCents("1.200"), 120000);
assert.equal(parseMoneyToCents("1.200,50"), 120050);
assert.equal(parseMoneyToCents("abc"), null);

// Quartas-feiras do período: dezembro/2026 tem 02, 09, 16, 23 e 30.
assert.deepEqual(wednesdaysBetween("2026-12-01", "2026-12-31"),
  ["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
assert.deepEqual(wednesdaysBetween("2026-12-03", "2026-12-08"), []);
assert.deepEqual(wednesdaysBetween("2026-12-31", "2026-12-01"), []);

// Sugestão do próximo mensal: mês seguinte ao último período.
assert.deepEqual(nextPeriodSuggestion("2026-12-31", "2026-12-15"),
  { nome: "Mensal de janeiro", inicio: "2027-01-01",
    encerramento: "2027-01-31", vencimento: "2027-01-05" });
assert.deepEqual(nextPeriodSuggestion(null, "2026-12-15"),
  { nome: "Mensal de dezembro", inicio: "2026-12-01",
    encerramento: "2026-12-31", vencimento: "2026-12-05" });
assert.equal(nextPeriodSuggestion("2027-01-31").encerramento, "2027-02-28");

console.log("Todos os testes financeiros passaram.");

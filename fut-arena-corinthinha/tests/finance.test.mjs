// Testes das regras financeiras. Rode com: node tests/finance.test.mjs
import assert from "node:assert";
import { coverage, cashBalance, obligationSummary, parseMoneyToCents } from "../js/utils.js";

// Campo financeiro (exemplos da especificação, valores em centavos)
let c = coverage(0, 0, 20000);
assert.equal(c.pctVerde, 0); assert.equal(c.falta, 20000);
c = coverage(5000, 5000, 20000);
assert.equal(c.pctVerde, 50); assert.equal(c.coberto, 10000); assert.equal(c.falta, 10000);
c = coverage(5000, 13000, 20000);
assert.equal(c.pctVerde, 90); assert.equal(c.falta, 2000);
c = coverage(5000, 15000, 20000);
assert.equal(c.pctVerde, 100); assert.equal(c.falta, 0); assert.equal(c.sobra, 0);
c = coverage(5000, 18000, 20000);
assert.equal(c.pctVerde, 100); assert.equal(c.sobra, 3000);
// Caixa negativo não inventa dinheiro; verde nunca passa de 100%.
c = coverage(-1500, 0, 20000);
assert.equal(c.pctVerde, 0); assert.equal(c.falta, 21500);
c = coverage(999999, 999999, 20000);
assert.equal(c.pctVerde, 100);

// Caixa: pendente/avisado não entra; aluguel baixado sai uma vez.
const pagamentos = [
  { valor_centavos: 3000, forma: "pix", confirmado: true },
  { valor_centavos: 1200, forma: "dinheiro", confirmado: false },
  { valor_centavos: 1200, forma: "dinheiro", confirmado: true },
];
const jogos = [{ aluguel_centavos: 20000, quadra_paga_em: "2026-12-15T00:00:00Z" },
               { aluguel_centavos: 20000, quadra_paga_em: null }];
assert.equal(cashBalance({ saldo_inicial_centavos: 5000 }, pagamentos,
  [{ valor_centavos: -1000 }], jogos), 5000 + 4200 - 1000 - 20000);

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

console.log("Todos os testes financeiros passaram.");

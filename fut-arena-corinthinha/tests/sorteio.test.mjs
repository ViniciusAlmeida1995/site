// Testes do sorteio de times. Rode com: node tests/sorteio.test.mjs
import assert from "node:assert";
import { sortearTimes } from "../js/utils.js";

const nomes = (n) => Array.from({ length: n }, (_, i) => `Jogador ${i + 1}`);
// randomInt determinístico (sempre o último) para conferir a divisão.
const semEmbaralhar = (n) => n - 1;

// 12 confirmados = Time 1 e Time 2, 6 em cada.
let times = sortearTimes(nomes(12), 6, semEmbaralhar);
assert.deepEqual(times.map((t) => t.length), [6, 6]);
// 18 confirmados = 3 times completos.
times = sortearTimes(nomes(18), 6, semEmbaralhar);
assert.deepEqual(times.map((t) => t.length), [6, 6, 6]);
// 14 confirmados = 6 + 6 + 2 (ninguém fica fora).
times = sortearTimes(nomes(14), 6, semEmbaralhar);
assert.deepEqual(times.map((t) => t.length), [6, 6, 2]);
// 6 confirmados = 1 time. 7 = 6 + 1 aguardando completar.
assert.deepEqual(sortearTimes(nomes(6), 6, semEmbaralhar).map((t) => t.length), [6]);
assert.deepEqual(sortearTimes(nomes(7), 6, semEmbaralhar).map((t) => t.length), [6, 1]);
// Menos de 2 não sorteia.
assert.equal(sortearTimes([], 6, semEmbaralhar), null);
assert.equal(sortearTimes(nomes(1), 6, semEmbaralhar), null);

// Com embaralhamento de verdade, todos entram uma única vez.
for (let vez = 0; vez < 50; vez++) {
  const sorteados = sortearTimes(nomes(14), 6).flat();
  assert.equal(sorteados.length, 14);
  assert.equal(new Set(sorteados).size, 14);
}
// A lista original não é alterada.
const original = nomes(12);
sortearTimes(original, 6);
assert.deepEqual(original, nomes(12));

console.log("Todos os testes do sorteio de times passaram.");

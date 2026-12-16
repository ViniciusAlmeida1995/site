// Punição manual (nome sem cadastro) e exibição pública do punido:
// valores zerados, motivo visível; manual nunca casa com jogador.
import assert from "node:assert";
import { punicaoVigente, punicaoAtivaDoJogador, nomeDaPunicao, valoresPublicos }
  from "../js/utils.js";

const hoje = "2026-12-15";
const manual = { id: "1", jogador_id: null, nome_manual: "Fulano",
  motivo: "Não é mais bem-vindo", inicio: "2026-12-01", encerramento: "2027-12-31" };
const cadastrado = { id: "2", jogador_id: "abc", nome_manual: null,
  motivo: "Falta grave", inicio: "2026-12-10", encerramento: "2026-12-31" };
const vencida = { ...cadastrado, id: "3", encerramento: "2026-12-14" };

// Nome: manual usa o digitado; cadastrado usa o nome do jogador.
assert.equal(nomeDaPunicao(manual, null), "Fulano");
assert.equal(nomeDaPunicao(cadastrado, "Beltrano"), "Beltrano");

// Vigência e casamento: manual (jogador_id null) não pune ninguém cadastrado.
assert.equal(punicaoVigente(manual, hoje), true);
assert.equal(punicaoVigente(vencida, hoje), false);
assert.equal(punicaoAtivaDoJogador([manual], null, hoje), null);
assert.equal(punicaoAtivaDoJogador([manual], "abc", hoje), null);
assert.equal(punicaoAtivaDoJogador([manual, cadastrado], "abc", hoje).id, "2");
assert.equal(punicaoAtivaDoJogador([vencida], "abc", hoje), null);

// Valores públicos: punido zera devido/pago/restante; sem punição, reais.
const o = { devido: 3000, pago: 1000, restante: 2000 };
assert.deepEqual(valoresPublicos(o, cadastrado), { devido: 0, pago: 0, restante: 0 });
assert.deepEqual(valoresPublicos(o, null), { devido: 3000, pago: 1000, restante: 2000 });

console.log("Todos os testes de punições passaram.");

// Testes da cobrança semiautomática no WhatsApp (normalização + mensagem).
import assert from "node:assert/strict";
import { normalizePhoneBR, mensagemCobranca, linkCobrancaWhatsApp } from "../js/utils.js";

// Normalização de telefone
assert.equal(normalizePhoneBR("(11) 94269-5098"), "5511942695098");
assert.equal(normalizePhoneBR("11942695098"), "5511942695098");
assert.equal(normalizePhoneBR("+55 11 94269-5098"), "5511942695098");
assert.equal(normalizePhoneBR("5511942695098"), "5511942695098");
assert.equal(normalizePhoneBR("11 3265-4321"), "551132654321");
assert.equal(normalizePhoneBR(""), null);
assert.equal(normalizePhoneBR(null), null);
assert.equal(normalizePhoneBR("123"), null);

// Mensagem mensal atrasada
const msg = mensagemCobranca({
  nome: "Carlinhos", tipo: "mensal", rotulo: "Mensal de dezembro",
  restanteCentavos: 3000, vencimento: "2026-12-05", diasAtraso: 10,
  pixChave: "40801062896", pixBeneficiario: "Leonardo Wesley",
  telefoneComprovante: "11 94269-50988", nomeGrupo: "FUT ARENA CORINTHINHA - 21h",
});
assert.match(msg, /Olá, Carlinhos!/);
assert.match(msg, /R\$\s?30,00/);
assert.match(msg, /venceu em 05\/12\/2026/);
assert.match(msg, /há 10 dias/);
assert.match(msg, /Chave Pix: 40801062896 \(Leonardo Wesley\)/);
assert.match(msg, /comprovante para o número 11 94269-50988/);

// Mensagem de avulso
const msgAvulso = mensagemCobranca({
  nome: "Pedrinho", tipo: "avulso", rotulo: "Jogo de 16/12/2026",
  restanteCentavos: 1200, vencimento: "2026-12-16", diasAtraso: 0,
  pixChave: "40801062896", pixBeneficiario: "Leonardo Wesley",
  telefoneComprovante: "11 94269-50988",
});
assert.match(msgAvulso, /jogo de 16\/12\/2026/);
assert.match(msgAvulso, /R\$\s?12,00/);

// Link wa.me
const link = linkCobrancaWhatsApp({
  telefone: "(11) 98765-4321", nome: "Rafa", tipo: "mensal",
  rotulo: "Mensal de dezembro", restanteCentavos: 1500,
  vencimento: "2026-12-05", diasAtraso: 1,
  pixChave: "40801062896", pixBeneficiario: "Leonardo Wesley",
  telefoneComprovante: "11 94269-50988",
});
assert.ok(link.startsWith("https://wa.me/5511987654321?text="));
assert.match(decodeURIComponent(link.split("?text=")[1]), /há 1 dia\./);
assert.equal(linkCobrancaWhatsApp({ telefone: "", nome: "X" }), null);

console.log("Todos os testes da cobrança no WhatsApp passaram.");

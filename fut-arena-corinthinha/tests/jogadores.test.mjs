// Filtros de jogadores, duplicidade de nome e mensalista que não renova.
import assert from "node:assert";
import { nomeNormalizado, jogadorDuplicado, ehMensalistaAtivo, naoRenovou,
  mensalistasParaNovoPeriodo, filtrarJogadores } from "../js/utils.js";

const jose = { id: "1", nome: "José Silva", apelido: "Zé", modalidade: "mensalista",
  situacao_cadastro: "ativo", mensalista_ativo: true };
const maria = { id: "2", nome: "Maria Souza", apelido: "", modalidade: "mensalista",
  situacao_cadastro: "ativo", mensalista_ativo: false }; // não renovou
const pedro = { id: "3", nome: "Pedro Avulso", apelido: "", modalidade: "avulso",
  situacao_cadastro: "ativo", mensalista_ativo: true };
const ana = { id: "4", nome: "Ana Inativa", apelido: "", modalidade: "avulso",
  situacao_cadastro: "inativo", mensalista_ativo: true };
const todos = [jose, maria, pedro, ana];

// Duplicado: ignora acento, caixa e espaços extras; editar o próprio não acusa.
assert.equal(nomeNormalizado("  José   SILVA "), "jose silva");
assert.equal(jogadorDuplicado(todos, "jose silva")?.id, "1");
assert.equal(jogadorDuplicado(todos, "MARIA  souza")?.id, "2");
assert.equal(jogadorDuplicado(todos, "José Silva", "1"), null);
assert.equal(jogadorDuplicado(todos, "Novo Jogador"), null);

// Não renovou: fora do próximo mensal, mas o cadastro segue ativo (avulso ok).
assert.equal(ehMensalistaAtivo(jose), true);
assert.equal(ehMensalistaAtivo(maria), false);
assert.equal(naoRenovou(maria), true);
assert.deepEqual(mensalistasParaNovoPeriodo(todos).map((p) => p.id), ["1"]);
assert.equal(maria.situacao_cadastro, "ativo"); // pode ser adicionada como avulso

// Filtros combináveis (statusDe simulando punido/inadimplente/ativo/inativo).
const statusDe = (p) => p.id === "3" ? "punido" : p.id === "1" ? "inadimplente"
  : p.situacao_cadastro === "ativo" ? "ativo" : "inativo";
const ids = (f) => filtrarJogadores(todos, f, statusDe).map((p) => p.id);
assert.deepEqual(ids({}), ["1", "2", "3", "4"]);
assert.deepEqual(ids({ busca: "ze" }), ["1"]);            // apelido sem acento
assert.deepEqual(ids({ busca: "souza", tipo: "mensalista" }), ["2"]);
assert.deepEqual(ids({ tipo: "avulso" }), ["3", "4"]);
assert.deepEqual(ids({ status: "nao_renovou" }), ["2"]);
assert.deepEqual(ids({ status: "inativo" }), ["4"]);
assert.deepEqual(ids({ status: "punido" }), ["3"]);
assert.deepEqual(ids({ status: "inadimplente" }), ["1"]);
assert.deepEqual(ids({ status: "ativo" }), ["2"]);        // ativo sem punido/inadimplente
assert.deepEqual(ids({ status: "ativo", tipo: "avulso" }), []);
console.log("Todos os testes de jogadores (filtros/renovação) passaram.");

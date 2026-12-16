// Testes dos perfis de usuário. Rode com: node tests/perfis.test.mjs
import assert from "node:assert";
import { emailDoUsuario, papelValido, podeSortear, podeConfirmar, PAPEL_LABEL }
  from "../js/utils.js";

// Login por nome curto traduz para o e-mail interno do Supabase Auth.
assert.equal(emailDoUsuario("administrador"), "administrador@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("sorteio"), "sorteio@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("confirmacao"), "confirmacao@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("confirmação"), "confirmacao@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("  SORTEIO "), "sorteio@fut-arena-corinthinha.local");
// E-mail completo digitado passa direto.
assert.equal(emailDoUsuario("sorteio@fut-arena-corinthinha.local"),
  "sorteio@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("alguem@exemplo.com"), "alguem@exemplo.com");

// Papéis válidos e permissões de cada um.
assert.equal(papelValido("admin"), true);
assert.equal(papelValido("sorteio"), true);
assert.equal(papelValido("confirmacao"), true);
assert.equal(papelValido("jogador"), false);
assert.equal(papelValido(null), false);
assert.equal(papelValido(undefined), false);

assert.equal(podeSortear("admin"), true);
assert.equal(podeSortear("sorteio"), true);
assert.equal(podeSortear("confirmacao"), false);
assert.equal(podeSortear(null), false);

assert.equal(podeConfirmar("admin"), true);
assert.equal(podeConfirmar("confirmacao"), true);
assert.equal(podeConfirmar("sorteio"), false);
assert.equal(podeConfirmar(null), false);

assert.deepEqual(Object.keys(PAPEL_LABEL).sort(),
  ["admin", "confirmacao", "sorteio"]);

console.log("Todos os testes de perfis de usuário passaram.");

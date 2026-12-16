// Testes dos perfis de usuário. Rode com: node tests/perfis.test.mjs
import assert from "node:assert";
import { emailDoUsuario, validarUsuarioLogin, papelValido, podeSortear, podeConfirmar, PAPEL_LABEL }
  from "../js/utils.js";

// Login por nome curto traduz para o e-mail interno do Supabase Auth.
assert.equal(emailDoUsuario("administrador"), "administrador@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("sorteio"), "sorteio@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("confirmacao"), "confirmacao@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("confirmação"), "confirmacao@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("  SORTEIO "), "sorteio@fut-arena-corinthinha.local");
// Outro administrador entra com o login curto próprio.
assert.equal(emailDoUsuario("leonardo"), "leonardo@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("  LEONARDO "), "leonardo@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("joão.silva"), "joao.silva@fut-arena-corinthinha.local");
// E-mail completo digitado passa direto.
assert.equal(emailDoUsuario("sorteio@fut-arena-corinthinha.local"),
  "sorteio@fut-arena-corinthinha.local");
assert.equal(emailDoUsuario("alguem@exemplo.com"), "alguem@exemplo.com");

// Validação do nome de login de administrador.
assert.equal(validarUsuarioLogin("leonardo"), "leonardo");
assert.equal(validarUsuarioLogin("Leo.Wesley-2"), "leo.wesley-2");
assert.equal(validarUsuarioLogin("joão"), "joao");
assert.equal(validarUsuarioLogin("ab"), null);
assert.equal(validarUsuarioLogin("a".repeat(31)), null);
assert.equal(validarUsuarioLogin("leo wesley"), null);
assert.equal(validarUsuarioLogin("-leonardo"), null);
assert.equal(validarUsuarioLogin("leonardo."), null);
assert.equal(validarUsuarioLogin("leo..wesley"), null);
assert.equal(validarUsuarioLogin(""), null);
assert.equal(validarUsuarioLogin(null), null);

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

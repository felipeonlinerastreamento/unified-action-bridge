import { test } from "node:test";
import assert from "node:assert/strict";
import { avancar, bucketIgnorado, caminhoNaUrl, cursorInicial, ehPasta, juntarCaminho } from "./copia-storage";

test("cursorInicial começa na raiz do primeiro bucket", () => {
  assert.deepEqual(cursorInicial(["a", "b"]), { buckets: ["a", "b"], pastas: [""], offset: 0 });
  assert.equal(cursorInicial([]), null);
});

test("juntarCaminho e ehPasta", () => {
  assert.equal(juntarCaminho("", "x.pdf"), "x.pdf");
  assert.equal(juntarCaminho("p/q/", "x.pdf"), "p/q/x.pdf");
  assert.equal(ehPasta({ name: "p", id: null }), true);
  assert.equal(ehPasta({ name: "x.pdf", id: "1" }), false);
});

test("avancar continua na mesma pasta quando a página não terminou ou veio cheia", () => {
  const c = { buckets: ["a"], pastas: ["", "p"], offset: 0 };
  assert.deepEqual(avancar(c, 20, false, false, ["q"]), { buckets: ["a"], pastas: ["", "p", "q"], offset: 20 });
  assert.deepEqual(avancar({ ...c, offset: 20 }, 1000, true, true, []), { buckets: ["a"], pastas: ["", "p"], offset: 1020 });
});

test("avancar passa para a próxima pasta, depois para o próximo bucket, e termina", () => {
  const c1 = avancar({ buckets: ["a", "b"], pastas: [""], offset: 0 }, 3, true, false, ["p"]);
  assert.deepEqual(c1, { buckets: ["a", "b"], pastas: ["p"], offset: 0 });
  const c2 = avancar(c1!, 2, true, false, []);
  assert.deepEqual(c2, { buckets: ["b"], pastas: [""], offset: 0 });
  assert.equal(avancar(c2!, 0, true, false, []), null);
});

test("caminhoNaUrl codifica cada parte e mantém as barras", () => {
  assert.equal(caminhoNaUrl("anexos/ação 1/nota fiscal.pdf"), "anexos/a%C3%A7%C3%A3o%201/nota%20fiscal.pdf");
});

test("exports de banco do Lovable ficam fora da cópia", () => {
  assert.equal(bucketIgnorado("database_export_01_12_26"), true);
  assert.equal(bucketIgnorado("fin-comprovantes"), false);
  assert.deepEqual(cursorInicial(["chat-media", "database_export_26_10_26", "user-signatures"])?.buckets, ["chat-media", "user-signatures"]);
});

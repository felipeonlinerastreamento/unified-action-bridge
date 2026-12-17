import { describe, it as test } from "node:test";
import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { assinarPasseOnline360, montarPasseOnline360, ONLINE360_SSO_VALIDADE_SEG, urlEntradaOnline360 } from "./online360-sso";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";

describe("Passe de entrada no Online 360", () => {
  test("monta o passe com e-mail normalizado, destinatário e validade curta", () => {
    const p = montarPasseOnline360({ userId: "u1", email: " Felipe@OnlineRastreamento.com.br ", nome: "" }, Date.UTC(2026, 11, 4, 13));
    assert.equal(p.email, "felipe@onlinerastreamento.com.br");
    assert.equal(p.nome, "felipe@onlinerastreamento.com.br");
    assert.equal(p.aud, "online360");
    assert.equal(p.exp - p.iat, ONLINE360_SSO_VALIDADE_SEG);
    assert.ok(p.jti.length >= 16);
    assert.notEqual(p.jti, montarPasseOnline360({ userId: "u1", email: "a@b.com" }).jti);
  });

  test("assina no formato que o Online 360 confere (base64url(JSON).HMAC-SHA256)", () => {
    const p = montarPasseOnline360({ userId: "u1", email: "a@b.com", nome: "Ana" });
    const [corpo, ass] = assinarPasseOnline360(p, SEGREDO).split(".");
    assert.deepEqual(JSON.parse(Buffer.from(corpo!, "base64url").toString("utf8")), p);
    assert.equal(ass, createHmac("sha256", SEGREDO).update(corpo!).digest("base64url"));
  });

  test("recusa segredo ausente ou curto", () => {
    const p = montarPasseOnline360({ userId: "u1", email: "a@b.com" });
    assert.throws(() => assinarPasseOnline360(p, ""));
    assert.throws(() => assinarPasseOnline360(p, "curto"));
  });

  test("monta a URL de entrada", () => {
    assert.equal(urlEntradaOnline360("https://x.fly.dev/", "a.b-_"), "https://x.fly.dev/sso/gestao?t=a.b-_");
    assert.equal(urlEntradaOnline360("https://x.fly.dev", "t", "eventos"), "https://x.fly.dev/sso/gestao?t=t&ir=eventos");
    assert.equal(urlEntradaOnline360("https://x.fly.dev", "t", "//mal.com"), "https://x.fly.dev/sso/gestao?t=t");
  });
});

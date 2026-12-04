import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { credenciaisGsystem, explicarErroAuth, hashDaSenha, limparSegredo, mascararLogin } from "./gsystem-credenciais";

describe("credenciais do G-System", () => {
  test("limpa o que vem colado", () => {
    expect(limparSegredo(' "felipe@x.com"\n')).toBe("felipe@x.com");
    expect(limparSegredo("<felipe@x.com>")).toBe("felipe@x.com");
  });
  test("hash: senha vira SHA-256 minúsculo; hash maiúsculo vira minúsculo", () => {
    const h = createHash("sha256").update("minhaSenha").digest("hex");
    expect(hashDaSenha("minhaSenha")).toBe(h);
    expect(hashDaSenha(h.toUpperCase() + "\n")).toBe(h);
  });
  test("chave de API tem preferência", () => {
    expect(credenciaisGsystem({ GSYSTEM_API_KEY: " abc ", GSYSTEM_LOGIN: "x" })).toEqual({ tipo: "chave", apiKey: "abc" });
  });
  test("aponta o que falta", () => {
    expect(credenciaisGsystem({ GSYSTEM_CNPJ: "1" })).toEqual({ tipo: "faltando", falta: ["GSYSTEM_LOGIN", "GSYSTEM_PASSWORD_HASH"] });
  });
  test("mensagem de login não encontrado ajuda a corrigir", () => {
    expect(mascararLogin("felipe@online.com")).toBe("fe****@online.com");
    const m = explicarErroAuth(400, "Não conseguimos localizar o login informado!", { cnpj: "12.345.678/0001-95", login: "felipe@online.com" });
    expect(m).toContain("GSYSTEM_LOGIN");
    expect(m).toContain("0195");
    expect(m).not.toContain("felipe@");
  });
});

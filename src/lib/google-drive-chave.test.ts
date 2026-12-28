import { describe, expect, test } from "bun:test";
import { lerContaServico, limparJsonColado } from "@/lib/google-drive-leitura.server";

describe("chave da conta de serviço colada", () => {
  const json = JSON.stringify({ type: "service_account", client_email: "x@y.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n" });
  test("aceita com BOM, espaços e aspas tipográficas", () => {
    expect(lerContaServico(`\uFEFF  ${json}  `)?.client_email).toBe("x@y.iam.gserviceaccount.com");
    expect(limparJsonColado("\u201Ca\u201D")).toBe('"a"');
  });
  test("recusa o que não é a chave", () => {
    expect(lerContaServico('{"type":"service_account"}')).toBeNull();
    expect(lerContaServico("https://drive.google.com/x")).toBeNull();
  });
});

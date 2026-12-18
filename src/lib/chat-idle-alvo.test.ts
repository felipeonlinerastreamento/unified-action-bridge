import { describe, expect, test } from "bun:test";
import { regraDeOciosidadeVale } from "./chat-idle-alvo";

describe("regraDeOciosidadeVale", () => {
  test("lembrete ao cliente só quando a última mensagem foi nossa", () => {
    expect(regraDeOciosidadeVale("customer", true)).toBe(true);
    expect(regraDeOciosidadeVale("customer", false)).toBe(false);
  });
  test("aviso de que a equipe já volta só quando o cliente escreveu por último", () => {
    expect(regraDeOciosidadeVale("operator", false)).toBe(true);
    expect(regraDeOciosidadeVale("operator", true)).toBe(false);
  });
});

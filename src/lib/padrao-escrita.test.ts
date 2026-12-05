import { describe, expect, test } from "bun:test";
import { PADRAO_ESCRITA_PADRAO, lerReescrita, padraoOuPadrao, promptAprendizado, promptReescrita } from "./bot-aprendizado";

describe("padrão de escrita do robô", () => {
  test("usa o padrão da equipe quando não há personalizado", () => {
    expect(padraoOuPadrao("  ")).toBe(PADRAO_ESCRITA_PADRAO);
    expect(padraoOuPadrao("Meu padrão")).toBe("Meu padrão");
    expect(PADRAO_ESCRITA_PADRAO).toContain("Me confirme por favor, placa e período que precisa.");
  });
  test("prompts levam o padrão", () => {
    expect(promptReescrita("REGRA X")).toContain("REGRA X");
    expect(promptReescrita(null)).toContain("{{contactName}}");
    expect(promptAprendizado([], "REGRA Y")).toContain("REGRA Y");
  });
  test("lê a reescrita, ignora igual e texto que perdeu variável", () => {
    const orig = [
      { id: "a", campo: "reply_text" as const, assunto: "Relatório", texto: "Claro! Para gerar o relatório, me informe a placa e o período desejado." },
      { id: "b", campo: "reply_text" as const, assunto: "Oi", texto: "Olá {{contactName}}! Como posso ajudar?" },
      { id: "c", campo: "fallback_text" as const, assunto: "Padrão", texto: "Um momento." },
    ];
    const r = lerReescrita('```json\n{"itens":[{"n":1,"texto":"Claro,\\nMe confirme por favor, placa e período que precisa."},{"n":2,"texto":"Oi! Em que posso ajudar?"},{"n":3,"texto":"Um momento."}]}\n```', orig);
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe("a");
    expect(r[0].novo).toBe("Claro,\nMe confirme por favor, placa e período que precisa.");
    expect(lerReescrita("sem json", orig)).toEqual([]);
  });
});

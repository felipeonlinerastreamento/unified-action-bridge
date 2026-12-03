import { describe, expect, test } from "bun:test";
import { chavesDoModo, contagemDoAssunto, ehRuido, modoDoRobo, separarRuido } from "./bot-sugestoes";

describe("modo do robô", () => {
  test("observação tem precedência", () => {
    expect(modoDoRobo({ is_enabled: true, observe_only: true })).toBe("observando");
    expect(modoDoRobo({ is_enabled: false, observe_only: true })).toBe("observando");
    expect(modoDoRobo({ is_enabled: true, observe_only: false })).toBe("respondendo");
    expect(modoDoRobo({ is_enabled: false, observe_only: false })).toBe("desligado");
    expect(modoDoRobo(null)).toBe("desligado");
  });
  test("ida e volta", () => {
    for (const m of ["desligado", "observando", "respondendo"] as const) {
      expect(modoDoRobo(chavesDoModo(m))).toBe(m);
    }
  });
});

describe("ruído", () => {
  test.each([
    "Obrigada", "Não", "?", "obrigado", "Muito obrigado", "Ta bom", "Ok, obrigado!", "Feito", "Pronto",
    "Obg", "Correto", "*Jessica Chaves*: por nada", "[contato] Renan Fernandes", "TDI 6G41", "2014",
    "CMF-2014", "Seria somente isso", "👍",
  ])("%s é ruído", (t) => expect(ehRuido(t)).toBe(true));

  test.each([
    "Então a atualização online não deu certo não né",
    "Pá carregadeira não tem placa",
    "vou te enviar a planilha dos carros daqui",
    "Precisamos dessa caminhonete",
    "quero cancelar o rastreador",
  ])("%s é útil", (t) => expect(ehRuido(t)).toBe(false));

  test("separa mantendo a ordem", () => {
    const r = separarRuido([{ text: "ok" }, { text: "quero cancelar" }, { text: "obrigado" }, { text: "sem sinal desde ontem" }]);
    expect(r.uteis.map((x) => x.text)).toEqual(["quero cancelar", "sem sinal desde ontem"]);
    expect(r.ruido).toHaveLength(2);
  });
});

test("contagem por assunto", () => {
  expect(contagemDoAssunto("A", [{ name: "A", count: 3 }])).toBe(3);
  expect(contagemDoAssunto("B", [{ name: "A", count: 3 }])).toBe(0);
  expect(contagemDoAssunto("B", undefined)).toBe(0);
});

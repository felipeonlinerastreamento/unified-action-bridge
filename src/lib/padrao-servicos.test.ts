import { expect, test } from "bun:test";
import { textoDoPadrao, textoDosPadroes } from "./padrao-servicos";

test("texto do padrão de serviços", () => {
  expect(textoDoPadrao({ name: "JC450", description: "gravar 1 h a mais", liberacao_item_id: "x" })).toBe("JC450 — gravar 1 h a mais");
  expect(textoDoPadrao({ name: "Simples", description: "", liberacao_item_id: "x" })).toBe("Simples");
  expect(textoDoPadrao({ name: "Padrão", description: "texto antigo" })).toBe("texto antigo");
  expect(textoDosPadroes([{ name: "Padrão", description: "antigo" }, { name: "JC181", description: "lacre", liberacao_item_id: "a" }])).toBe("• JC181 — lacre\nantigo");
});

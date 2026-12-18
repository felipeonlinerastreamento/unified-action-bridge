import { expect, test } from "bun:test";
import { caminhoLeitura, encurtarResposta, RECURSOS_GSYSTEM } from "./gsystem-leitura";

test("caminhoLeitura monta só caminhos GET conhecidos", () => {
  expect(caminhoLeitura({ recurso: "veiculos", filtros: { Placa: "TCG9J15" } })).toEqual({ caminho: "/veiculos?Placa=TCG9J15&Limit=50" });
  expect(caminhoLeitura({ recurso: "veiculos", chave: "9" })).toEqual({ caminho: "/veiculos/9" });
  expect(caminhoLeitura({ recurso: "faturas", chave: "26.710.419/0001-20" })).toEqual({ caminho: "/faturas/26710419000120" });
  expect(caminhoLeitura({ recurso: "cliente_contatos", chave: "717" })).toEqual({ caminho: "/clientes/contatos/717" });
  expect(caminhoLeitura({ recurso: "anexos", cursor: "abc", limite: 500 })).toEqual({ caminho: "/anexos?Limit=100&Cursor=abc" });
  expect(caminhoLeitura({ recurso: "planos" })).toEqual({ caminho: "/planos" });
  expect(caminhoLeitura({ recurso: "pendencias", filtros: { "Data[Inicial]": "2026-12-01", Cliente: "717" } }))
    .toEqual({ caminho: "/pendencias?Data[Inicial]=2026-12-01&Cliente=717&Limit=50" });
});

test("caminhoLeitura recusa recurso, chave e filtro fora do catálogo", () => {
  expect("erro" in caminhoLeitura({ recurso: "usuarios" })).toBe(true);
  expect("erro" in caminhoLeitura({ recurso: "faturas" })).toBe(true);
  expect("erro" in caminhoLeitura({ recurso: "veiculo_tipos", chave: "1" })).toBe(true);
  expect("erro" in caminhoLeitura({ recurso: "veiculos", filtros: { Senha: "x" } })).toBe(true);
  expect(caminhoLeitura({ recurso: "clientes", chave: "../auth" })).toEqual({ caminho: "/clientes/..%2Fauth" });
});

test("o catálogo não tem rota de gravação", () => {
  for (const r of Object.values(RECURSOS_GSYSTEM)) expect(r.caminho.startsWith("/")).toBe(true);
  expect(Object.keys(RECURSOS_GSYSTEM)).not.toContain("auth");
});

test("encurtarResposta corta textos e listas longas", () => {
  const r = encurtarResposta({ Arquivo: "a".repeat(5000), Itens: Array.from({ length: 105 }, (_, i) => i) });
  expect(r.Arquivo).toContain("[texto cortado: 5000 caracteres]");
  expect(r.Itens.length).toBe(101);
  expect(r.Itens[100]).toBe("… mais 5 itens");
});

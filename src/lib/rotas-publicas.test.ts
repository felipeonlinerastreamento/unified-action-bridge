import { expect, test } from "bun:test";
import { destinoSeguro, rotaPublica } from "./rotas-publicas";
test("rotas públicas e destino depois do login", () => {
  expect(rotaPublica("/")).toBe(true);
  expect(rotaPublica("/termo-servico/abc")).toBe(true);
  expect(rotaPublica("/empresas")).toBe(false);
  expect(destinoSeguro("/empresas?x=1")).toBe("/empresas?x=1");
  expect(destinoSeguro("//evil.com")).toBeNull();
  expect(destinoSeguro("https://evil.com")).toBeNull();
  expect(destinoSeguro("/")).toBeNull();
});

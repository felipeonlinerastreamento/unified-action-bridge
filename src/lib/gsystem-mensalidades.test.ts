import { expect, test } from "bun:test";
import { chaveNome, linhaMensalidade, resumoMensalidades, valorMensalidade, veiculoDoCliente } from "./gsystem-mensalidades";

test("valorMensalidade aceita número e texto brasileiro", () => {
  expect(valorMensalidade(79.9)).toBe(79.9);
  expect(valorMensalidade("79,90")).toBe(79.9);
  expect(valorMensalidade("R$ 1.079,90")).toBe(1079.9);
  expect(valorMensalidade("")).toBeNull();
  expect(valorMensalidade(null)).toBeNull();
  expect(valorMensalidade("abc")).toBeNull();
});

test("linhaMensalidade lê o cadastro do veículo do GSystem", () => {
  const l = linhaMensalidade({
    Codigo: 9, Placa: "hga-0102", Cliente: { Codigo: 717, DisplayName: "Tema Ambiental Ltda" },
    Plano: { Codigo: 3, DisplayName: "Frota" }, Periodicidade: "Mensal", Mensalidade: "120,50", DiaVencimento: 10, Status: "Ativo",
  });
  expect(l).toEqual({
    placa: "HGA0102", mensalidade: 120.5, periodicidade: "Mensal", plano: "Frota", dia_vencimento: 10,
    status: "Ativo", cliente: "Tema Ambiental Ltda", veiculo_codigo: "9",
  });
});

test("veiculoDoCliente usa o código quando há, senão o nome", () => {
  expect(veiculoDoCliente({ Cliente: { Codigo: 717 } }, { key: "717" })).toBe(true);
  expect(veiculoDoCliente({ Cliente: { Codigo: 718 } }, { key: "717", nome: "X" })).toBe(false);
  expect(veiculoDoCliente({ Cliente: "TEMA AMBIENTAL LTDA." }, { nome: "Tema Ambiental Ltda" })).toBe(true);
  expect(veiculoDoCliente({ Cliente: "Tema Ambiental Norte" }, { nome: "Tema Ambiental" })).toBe(false);
  expect(chaveNome("Açaí & Cia ME")).toBe("acai cia");
});

test("resumoMensalidades deixa uma linha por placa e soma só as ativas", () => {
  const r = resumoMensalidades([
    { placa: "AAA0A00", mensalidade: 90, periodicidade: null, plano: null, dia_vencimento: null, status: "Desativado", cliente: null, veiculo_codigo: "0" },
    { placa: "AAA1A11", mensalidade: 100, periodicidade: null, plano: null, dia_vencimento: null, status: "Inativo", cliente: null, veiculo_codigo: "1" },
    { placa: "AAA1A11", mensalidade: 120, periodicidade: null, plano: null, dia_vencimento: null, status: "Ativo", cliente: null, veiculo_codigo: "2" },
    { placa: "BBB2B22", mensalidade: null, periodicidade: null, plano: null, dia_vencimento: null, status: "Ativo", cliente: null, veiculo_codigo: "3" },
    { placa: "CCC3C33", mensalidade: 50, periodicidade: null, plano: null, dia_vencimento: null, status: "Cancelado", cliente: null, veiculo_codigo: "4" },
  ]);
  expect(r.placas.map((l) => l.veiculo_codigo)).toEqual(["2", "3", "0", "4"]);
  expect(r.total_mensal_ativas).toBe(120);
  expect(r.qtd_ativas).toBe(2);
  expect(r.sem_valor).toEqual(["BBB2B22"]);
});

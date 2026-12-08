import { expect, test } from "bun:test";
import { corpoAtualizacaoVeiculo } from "./estoque-vinculos.server";

test("PUT do veículo no GSystem: só os campos do VeiculoAtualizacao, Plano e Periodicidade null", () => {
  const v = {
    Codigo: 9, Placa: "HGA0102", Tipo: { DisplayName: "Caminhão" }, Marca: "Mercedes", Modelo: "1113", Cor: "branco",
    AnoFabricacao: "2022", AnoModelo: 2022, Renavam: null, Chassi: null, Cliente: { Codigo: 1, DisplayName: "X" },
    Plano: { Codigo: 3 }, Periodicidade: "Mensal", Mensalidade: 79.9, DiaVencimento: 10, Equipamento: null,
  };
  const b = corpoAtualizacaoVeiculo(v, { Equipamento: "124720" });
  expect(b).toEqual({
    Tipo: "Caminhão", Placa: "HGA0102", Marca: "Mercedes", Modelo: "1113", Cor: "branco", AnoFabricacao: 2022, AnoModelo: 2022,
    Renavam: null, Chassi: null, Plano: null, Periodicidade: null, Equipamento: "124720",
  });
  expect("Cliente" in b || "Mensalidade" in b || "DiaVencimento" in b).toBe(false);
});

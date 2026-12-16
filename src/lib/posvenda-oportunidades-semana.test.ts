import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { intervaloSemanas, rotuloSemana, seriePorSemana, valoresDaOportunidade } from "./posvenda-oportunidades-semana";

describe("valoresDaOportunidade", () => {
  it("usa os itens do contrato (quantidade × valor por item)", () => {
    const v = valoresDaOportunidade({
      expected_value: 999,
      contract_items: [
        { name: "Rastreador", quantity: 10, monthlyValue: 49.9, activationValue: 100 },
        { name: "Câmera", quantity: 2, monthlyValue: 80, activationValue: 0 },
      ],
    });
    assert.deepEqual(v, { mensal: 659, ativacao: 1000 });
  });
  it("sem itens, o valor esperado conta como mensal", () => {
    assert.deepEqual(valoresDaOportunidade({ expected_value: "350.5", contract_items: null }), { mensal: 350.5, ativacao: 0 });
    assert.deepEqual(valoresDaOportunidade({ expected_value: null, contract_items: [] }), { mensal: 0, ativacao: 0 });
  });
});

describe("seriePorSemana", () => {
  const opps = [
    // segunda 07/12 às 09:00 em SP
    { created_at: "2026-12-07T12:00:00Z", expected_value: 0, contract_items: [{ quantity: 2, monthlyValue: 50, activationValue: 120 }] },
    // domingo 13/12 às 22:00 em SP (já é segunda em UTC): ainda é a semana de 07/12
    { created_at: "2026-12-14T01:00:00Z", expected_value: 300, contract_items: null, status: "won" },
    // semana de 14/12
    { created_at: "2026-12-16T15:00:00Z", expected_value: 0, contract_items: [{ quantity: 1, monthlyValue: 80, activationValue: 0 }] },
    // modo teste fica de fora
    { created_at: "2026-12-16T15:00:00Z", expected_value: 5000, contract_items: null, is_teste: true },
    // fora do período
    { created_at: "2026-11-01T15:00:00Z", expected_value: 5000, contract_items: null },
  ];
  it("agrupa por semana de São Paulo e mostra semanas vazias", () => {
    const s = seriePorSemana(opps, "2026-11-30", "2026-12-16");
    assert.deepEqual(s, [
      { semana: "2026-11-30", quantidade: 0, mensal: 0, ativacao: 0, ganhas: 0 },
      { semana: "2026-12-07", quantidade: 2, mensal: 400, ativacao: 240, ganhas: 1 },
      { semana: "2026-12-14", quantidade: 1, mensal: 80, ativacao: 0, ganhas: 0 },
    ]);
  });
});

describe("intervaloSemanas", () => {
  it("vai da segunda de N-1 semanas atrás até hoje", () => {
    assert.deepEqual(intervaloSemanas(3, new Date("2026-12-16T15:00:00Z")), { de: "2026-11-30", ate: "2026-12-16" });
    assert.deepEqual(intervaloSemanas(1, new Date("2026-12-14T02:00:00Z")), { de: "2026-12-07", ate: "2026-12-13" });
  });
  it("rótulo dd/mm", () => assert.equal(rotuloSemana("2026-12-07"), "07/12"));
});

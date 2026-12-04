import { describe, expect, test } from "bun:test";
import { calcularTaxa, distanciaEstimadaKm, haversineKm, hojeBrasilia, lerFicha, pendenciasDaFicha, resumoFicha } from "./robo-agendamento";

const cfg = { raioKm: 30, valorKm: 2.5, idaVolta: false };

describe("taxa de deslocamento", () => {
  test("até 30 km de ida não cobra", () => {
    expect(calcularTaxa(30, cfg)).toEqual({ distanciaIdaKm: 30, cobra: false, kmCobrados: 0, valor: 0 });
  });
  test("acima de 30 km cobra todos os km da ida", () => {
    expect(calcularTaxa(42.34, cfg)).toEqual({ distanciaIdaKm: 42.3, cobra: true, kmCobrados: 42.3, valor: 105.75 });
  });
  test("ida e volta dobra os km", () => {
    expect(calcularTaxa(40, { ...cfg, idaVolta: true })).toEqual({ distanciaIdaKm: 40, cobra: true, kmCobrados: 80, valor: 200 });
  });
  test("sem valor por km configurado: cobra, mas sem valor", () => {
    expect(calcularTaxa(50, { ...cfg, valorKm: null }).valor).toBeNull();
  });
});

test("distância: linha reta e estimativa por estrada", () => {
  // São José da Lapa → Praça Sete (BH): ~24 km em linha reta.
  const km = haversineKm({ lat: -19.697, lng: -43.959 }, { lat: -19.9191, lng: -43.9386 });
  expect(km).toBeGreaterThan(23);
  expect(km).toBeLessThan(26);
  expect(distanciaEstimadaKm(10)).toBe(13);
});

describe("ficha", () => {
  const agora = new Date("2026-12-04T15:00:00Z");
  const ok = {
    servico: "manutencao",
    endereco: "Rua das Flores, 100, Centro, Contagem - MG",
    opcoes: [
      { data: "2026-12-07", horario: "8h às 12h" },
      { data: "2026-12-08", horario: "14h às 17h" },
      { data: "2026-12-09", horario: "o dia todo" },
    ],
    placas: ["abc1d23"],
    contato_nome: "João",
    contato_telefone: "(31) 99999-0000",
  };
  const semTaxa = calcularTaxa(20, cfg);
  const comTaxa = calcularTaxa(45, cfg);

  test("completa sem taxa", () => {
    expect(hojeBrasilia(agora)).toBe("2026-12-04");
    expect(pendenciasDaFicha(ok, semTaxa, agora)).toEqual([]);
  });
  test("com taxa exige o aceite", () => {
    expect(pendenciasDaFicha(ok, comTaxa, agora)).toEqual(["aceite do cliente para a taxa de deslocamento"]);
    expect(pendenciasDaFicha({ ...ok, aceite_taxa: true }, comTaxa, agora)).toEqual([]);
  });
  test("aponta o que falta: datas passadas, sem placa, sem cálculo", () => {
    const p = pendenciasDaFicha({ ...ok, opcoes: [{ data: "2026-12-01", horario: "8h" }], placas: [], contato_telefone: "123" }, null, agora);
    expect(p).toEqual([
      "3 opções de dia e horário a partir de hoje (há 0)",
      "placa do veículo (ou modelo, se ainda não tiver placa)",
      "telefone de quem vai receber o técnico",
      "cálculo do deslocamento (use calcular_deslocamento com o endereço)",
    ]);
  });
  test("resumo para o operador", () => {
    const f = lerFicha({ ...ok, aceite_taxa: true });
    expect(resumoFicha(f, comTaxa, "Tratemi")).toBe(
      "Manutenção — Tratemi\nEndereço: Rua das Flores, 100, Centro, Contagem - MG (45 km de BH)\n" +
        "Opções: 07/12/2026 8h às 12h | 08/12/2026 14h às 17h | 09/12/2026 o dia todo\nPlaca(s): ABC1D23\n" +
        "Recebe o técnico: João (31999990000)\nDeslocamento: 45 km = R$ 112,50 (aceito pelo cliente)",
    );
  });
});

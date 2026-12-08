import { describe, expect, test } from "bun:test";
import {
  VEICULO_NOVO_VAZIO, avisosEquipamento, notaDaAcao, pendenciaAcao, placaValida, validarVeiculoNovo,
  type EquipamentoResumo,
} from "./acoes-equipamento";

const equip = (x: Partial<EquipamentoResumo> = {}): EquipamentoResumo => ({
  codigo: 10, serie: "865513072612910", modelo: "GT06", chip: "8955000000000000001", placa: null, situacao: "disponivel", ...x,
});

describe("veículo novo para o GSystem", () => {
  const ok = {
    ...VEICULO_NOVO_VAZIO, clienteDoc: "12.345.678/0001-90", plano: "3", periodicidade: "1", diaVencimento: "10",
    mensalidade: "79,90", tipo: "Carro", placa: "abc-1d23", marca: "Fiat", modelo: "Strada", cor: "Branca",
    anoFabricacao: "2024", anoModelo: "2025", renavam: "0012345678-9", chassi: "9bd 1234567890123",
  };
  test("monta o corpo com os campos obrigatórios", () => {
    const r = validarVeiculoNovo(ok, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc).toBe("12345678000190");
    expect(r.corpo).toMatchObject({ Plano: 3, Periodicidade: 1, DiaVencimento: 10, Mensalidade: 79.9, Placa: "ABC1D23", AnoModelo: 2025, Renavam: "00123456789", Chassi: "9BD1234567890123" });
  });
  test("Renavam e chassi podem ir vazios; vencimento e mensalidade opcionais", () => {
    const r = validarVeiculoNovo({ ...ok, renavam: "", chassi: "", diaVencimento: "", mensalidade: "" }, 2026);
    expect(r.ok && r.corpo.Renavam === null && r.corpo.Chassi === null && r.corpo.DiaVencimento === null).toBe(true);
  });
  test("aponta o que falta ou está errado", () => {
    const r = validarVeiculoNovo({ ...ok, clienteDoc: "123", placa: "AB12", anoFabricacao: "2025", anoModelo: "2024", periodicidade: "5", chassi: "X".repeat(18) }, 2026);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros).toEqual(expect.arrayContaining(["CPF ou CNPJ do cliente", "Periodicidade", "Placa", "Ano do modelo (igual ou maior que o de fabricação)", "Chassi (até 17 letras e números)"]));
  });
  test("placa antiga e Mercosul", () => {
    expect(placaValida("ABC-1234")).toBe(true);
    expect(placaValida("abc1d23")).toBe(true);
    expect(placaValida("AB1234")).toBe(false);
  });
});

describe("pendências antes de gravar", () => {
  const base = { tipo: "instalacao" as const, placa: "ABC1D23", placaExiste: false, veiculoNovo: true, equipamento: equip(), chipEscolhido: "", equipamentoAntigo: null, descricao: "" };
  test("instalação pronta não tem pendência", () => expect(pendenciaAcao(base)).toBeNull());
  test("instalação não consulta o GSystem, só exige marca e modelo", () => {
    expect(pendenciaAcao({ ...base, placaExiste: null })).toBeNull();
    expect(pendenciaAcao({ ...base, veiculoNovo: false })).toMatch(/marca e o modelo/);
  });
  test("troca de equipamento ainda consulta a placa", () => {
    const t = { ...base, tipo: "troca_equipamento" as const, equipamentoAntigo: equip({ codigo: 9, placa: "ABC1D23" }) };
    expect(pendenciaAcao({ ...t, placaExiste: null })).toMatch(/Consulte/);
    expect(pendenciaAcao({ ...t, placaExiste: true })).toBeNull();
  });
  test("equipamento sem chip exige chip; equipamento em outra placa é recusado", () => {
    expect(pendenciaAcao({ ...base, equipamento: equip({ chip: null }) })).toMatch(/sem chip/);
    expect(pendenciaAcao({ ...base, equipamento: equip({ chip: null }), chipEscolhido: "8955" })).toBeNull();
    expect(pendenciaAcao({ ...base, equipamento: equip({ placa: "XYZ9876" }) })).toMatch(/XYZ9876/);
  });
  test("retirada precisa do equipamento que sai; troca não pode ser o mesmo", () => {
    expect(pendenciaAcao({ ...base, tipo: "retirada", placaExiste: true, equipamento: null })).toMatch(/sai da placa/);
    expect(pendenciaAcao({ ...base, tipo: "retirada", placaExiste: true, equipamento: null, equipamentoAntigo: equip({ placa: "ABC1D23" }) })).toBeNull();
    expect(pendenciaAcao({ ...base, tipo: "troca_equipamento", placaExiste: true, equipamentoAntigo: equip({ placa: "ABC1D23" }) })).toMatch(/mesmo/);
  });
  test("troca de chip e reparo", () => {
    expect(pendenciaAcao({ ...base, tipo: "troca_chip", placa: "" })).toMatch(/chip novo/);
    expect(pendenciaAcao({ ...base, tipo: "troca_chip", placa: "", chipEscolhido: "8955" })).toBeNull();
    expect(pendenciaAcao({ ...base, tipo: "reparo", placa: "" })).toMatch(/Descreva/);
  });
});

test("avisos do equipamento", () => {
  expect(avisosEquipamento(equip({ situacao: "em_manutencao" }), "ABC1D23")[0]).toMatch(/Em manutenção/);
  expect(avisosEquipamento(equip({ placa: "XYZ9876" }), "ABC1D23")[0]).toMatch(/XYZ9876/);
  expect(avisosEquipamento(equip(), "ABC1D23")).toEqual([]);
});

test("nota interna da ação", () => {
  const t = notaDaAcao({ tipo: "troca_equipamento", placa: "ABC1D23", cliente: "Transportes X", serie: "222", serieAntiga: "111", chip: "8955", autor: "Ana" });
  expect(t).toContain("Manutenção · troca de equipamento — registrado por Ana");
  expect(t).toContain("Placa: ABC1D23 · Transportes X");
  expect(t).toContain("Saiu: 111");
  expect(t).toContain("Instalado: 222");
  expect(t).toContain("Seu Instalador não atualizado");
});

import { detectarSeries } from "./acoes-equipamento";
test("séries da conversa: IMEI e números do equipamento, sem telefone nem ICCID", () => {
  const msgs = [
    "Equipamento antigo 865513072612910",
    "me liga no 31 99561-5085 ou +55 31 3623-2190",
    "chip 8955 0000 0000 0000 0001",
    "serie nova: 3201.1234",
    "865513072612910 de novo",
  ];
  expect(detectarSeries(msgs)).toEqual(["865513072612910", "32011234"]);
  expect(detectarSeries([null, "", "sem números"])).toEqual([]);
});

import { describe, expect, test } from "bun:test";
import { procedimentosIniciais, textoChecklist, validarSolicitacao, type DadosSolicitacao } from "./solicitacao-servico";

const base: DadosSolicitacao = {
  endereco: "Rua das Flores, 100 - Centro, Belo Horizonte",
  contatoNome: "Carlos",
  contatoTelefone: "(31) 99999-0000",
  placa: "abc-1d23",
};

describe("validarSolicitacao", () => {
  test("instalação completa passa", () => expect(validarSolicitacao("instalacao", base)).toEqual([]));
  test("instalação sem dados lista o que falta", () => {
    const f = validarSolicitacao("instalacao", { endereco: "", contatoNome: "", contatoTelefone: "31", placa: "X" });
    expect(f).toEqual(["endereço completo", "nome do contato responsável", "telefone do contato responsável com DDD", "placa válida"]);
  });
  test("retirada exige equipamento e local de ocultação", () => {
    expect(validarSolicitacao("retirada", base)).toEqual(["ID do equipamento", "local de ocultação"]);
    expect(validarSolicitacao("retirada", { ...base, equipamentoId: "202604-0001", localOcultacao: "atrás do painel" })).toEqual([]);
  });
  test("manutenção exige os procedimentos e motivo quando não foi possível", () => {
    const d = { ...base, equipamentoId: "1", localOcultacao: "painel", procedimentos: procedimentosIniciais() };
    expect(validarSolicitacao("manutencao", d)).toHaveLength(3);
    const procs = d.procedimentos.map((p, i) => ({ ...p, situacao: (i === 1 ? "nao_foi_possivel" : "feito") as any }));
    expect(validarSolicitacao("manutencao", { ...d, procedimentos: procs })).toEqual(['motivo de "Reset do chip"']);
    procs[1].motivo = "chip sem sinal";
    expect(validarSolicitacao("manutencao", { ...d, procedimentos: procs })).toEqual([]);
  });
});

test("textoChecklist da manutenção traz procedimentos e dados", () => {
  const procs = procedimentosIniciais().map((p, i) => ({ ...p, situacao: (i === 0 ? "nao_foi_possivel" : "feito") as any, motivo: i === 0 ? "operadora fora" : "" }));
  const t = textoChecklist("manutencao", { ...base, equipamentoId: "202604-0001", localOcultacao: "painel", procedimentos: procs });
  expect(t).toContain("Checklist de Manutenção");
  expect(t).toContain("• Conferir consumo do chip: não foi possível — operadora fora");
  expect(t).toContain("• Reset do chip: feito");
  expect(t).toContain("• Placa: ABC1D23");
  expect(t).toContain("• ID do equipamento: 202604-0001");
});

test("textoChecklist com dois equipamentos", () => {
  const t = textoChecklist("retirada", { ...base, equipamentoId: "120023, 124720", localOcultacao: "painel" });
  expect(t).toContain("• IDs dos equipamentos: 120023, 124720");
});

import { tipoDoTermo } from "./solicitacao-servico";
test("tipoDoTermo: padrão do termo ou pelo nome", () => {
  expect(tipoDoTermo({ key: "retirada", default_service_type: "retirada" })).toBe("retirada");
  expect(tipoDoTermo({ key: "instalacao_externas", label: "Instalação Externas" })).toBe("instalacao");
  expect(tipoDoTermo({ key: "manutencao_externa", label: "Manutenção Externa" })).toBe("manutencao");
  expect(tipoDoTermo({ key: "termo_teste", label: "Termo teste" })).toBeNull();
});

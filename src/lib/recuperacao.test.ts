import { describe, expect, test } from "bun:test";
import {
  emAndamento, escolherComandoRecuperacao, esperaValida, minutosRestantes, procedimentosComTentativa, selecionarAutomaticos,
  situacaoTentativa, tentativaValeParaManutencao, textoTentativa, type ComandoRecuperacao,
} from "./recuperacao";
import { procedimentosIniciais, textoChecklist, validarSolicitacao } from "./solicitacao-servico";

const cmd = (o: Partial<ComandoRecuperacao>): ComandoRecuperacao => ({
  id: o.nome ?? "x", nome: "x", modelo: null, conteudo: "RESET#", intervalo_segundos: 10, ativo: true, recuperacao: true, ...o,
});

describe("recuperação: comando do modelo", () => {
  const lista = [
    cmd({ nome: "Reinício geral", modelo: null }),
    cmd({ nome: "Reinício JC400", modelo: "JC400D" }),
    cmd({ nome: "APN", modelo: "JC400D", recuperacao: false }),
    cmd({ nome: "Reinício J16 antigo", modelo: "J16", ativo: false }),
  ];
  test("o do modelo ganha do geral, sem diferenciar maiúscula", () => {
    expect(escolherComandoRecuperacao(lista, "jc400d")?.nome).toBe("Reinício JC400");
  });
  test("sem o do modelo (ou desativado), usa o geral", () => {
    expect(escolherComandoRecuperacao(lista, "J16")?.nome).toBe("Reinício geral");
    expect(escolherComandoRecuperacao(lista, null)?.nome).toBe("Reinício geral");
  });
  test("comando não marcado como reinício não conta", () => {
    expect(escolherComandoRecuperacao([cmd({ nome: "APN", recuperacao: false })], "JC400D")).toBeNull();
    expect(escolherComandoRecuperacao([], "JC400D")).toBeNull();
  });
});

describe("recuperação: situação da tentativa", () => {
  const criadaEm = "2026-12-18T01:00:00.000Z";
  const em = (min: number) => new Date(new Date(criadaEm).getTime() + min * 60_000);
  test("SMS saindo, esperando, sem retorno", () => {
    expect(situacaoTentativa({ sms: "na_fila", criadaEm, esperaMin: 15, agora: em(1) })).toBe("enviando");
    expect(situacaoTentativa({ sms: "entregue", criadaEm, esperaMin: 15, agora: em(5) })).toBe("aguardando");
    expect(situacaoTentativa({ sms: "respondido", criadaEm, esperaMin: 15, agora: em(16) })).toBe("sem_retorno");
  });
  test("volta confirmada ganha; SMS que falhou é falha", () => {
    expect(situacaoTentativa({ sms: "falha", criadaEm, esperaMin: 15, voltouEm: em(3).toISOString() })).toBe("voltou");
    expect(situacaoTentativa({ sms: "falha", criadaEm, esperaMin: 15, agora: em(30) })).toBe("falha");
  });
  test("espera fica entre 5 e 240 minutos", () => {
    expect(esperaValida(1)).toBe(5);
    expect(esperaValida(999)).toBe(240);
    expect(esperaValida("x")).toBe(15);
    expect(minutosRestantes(criadaEm, 15, em(10))).toBe(5);
    expect(minutosRestantes(criadaEm, 15, em(20))).toBe(0);
  });
  test("em andamento só enviando ou aguardando", () => {
    expect(emAndamento("aguardando")).toBe(true);
    expect(emAndamento("sem_retorno")).toBe(false);
  });
});

describe("recuperação: manutenção", () => {
  const agora = new Date("2026-12-18T12:00:00.000Z");
  test("vale por 7 dias e não vale quando voltou", () => {
    expect(tentativaValeParaManutencao({ situacao: "sem_retorno", criadaEm: "2026-12-15T12:00:00.000Z" }, agora)).toBe(true);
    expect(tentativaValeParaManutencao({ situacao: "sem_retorno", criadaEm: "2026-12-01T12:00:00.000Z" }, agora)).toBe(false);
    expect(tentativaValeParaManutencao({ situacao: "voltou", criadaEm: "2026-12-18T11:00:00.000Z" }, agora)).toBe(false);
  });
  test("marca Reconfigurar equipamento como feito sem mexer no que o operador já marcou", () => {
    const procs = procedimentosComTentativa(procedimentosIniciais());
    expect(procs.find((p) => p.item === "Reconfigurar equipamento")?.situacao).toBe("feito");
    expect(procs.find((p) => p.item === "Reset do chip")?.situacao).toBe("");
    const jaMarcado = procedimentosIniciais().map((p) => (p.item === "Reconfigurar equipamento" ? { ...p, situacao: "nao_foi_possivel" as const, motivo: "sem sinal" } : p));
    expect(procedimentosComTentativa(jaMarcado).find((p) => p.item === "Reconfigurar equipamento")?.situacao).toBe("nao_foi_possivel");
  });
  test("texto da tentativa vai no checklist da manutenção", () => {
    const t = textoTentativa({ situacao: "sem_retorno", criadaEm: "2026-12-18T01:10:00.000Z", comandoNome: "Reinício JC400", respondeu: true });
    expect(t).toBe("Reinício por SMS (Reinício JC400) em 17/12, 22:10: sem retorno (o rastreador respondeu ao SMS)");
    const d = {
      endereco: "Rua A, 100, Centro", contatoNome: "Ana", contatoTelefone: "31999990000", placa: "ABC1D23",
      equipamentoId: "123", localOcultacao: "painel", procedimentos: procedimentosIniciais(), tentativaRecuperacao: t,
    };
    expect(textoChecklist("manutencao", d)).toContain(`• ${t}`);
    expect(validarSolicitacao("instalacao", { ...d, tentativaRecuperacao: undefined })).toEqual([]);
  });
});

describe("recuperação: envio automático", () => {
  test("pula repetida, tentada há pouco e o que passa do limite do dia", () => {
    const r = selecionarAutomaticos(["abc-1d23", "ABC1D23", "XYZ9A99", "QWE1234", "RTY5678"], { tentadasRecentes: ["XYZ-9A99"], enviadasHoje: 1, maxDia: 3 });
    expect(r.enviar).toEqual(["ABC1D23", "QWE1234"]);
    expect(r.jaTentadas).toBe(1);
    expect(r.foraDoLimite).toBe(1);
  });
  test("limite zerado não manda nada", () => {
    expect(selecionarAutomaticos(["ABC1D23"], { tentadasRecentes: [], enviadasHoje: 0, maxDia: 0 }).enviar).toEqual([]);
  });
});

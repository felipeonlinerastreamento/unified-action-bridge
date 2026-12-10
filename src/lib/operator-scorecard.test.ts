import { test } from "node:test";
import assert from "node:assert/strict";
import { comparacaoMedia, horasLogadas, montarBoletins, motivoQuadrante, notaComposta, notaRelativa, PESOS_PADRAO, semanaDe } from "./operator-scorecard.ts";

test("nota relativa respeita o sentido e empates", () => {
  assert.equal(notaRelativa(10, [10, 20, 30], "menor"), 100);
  assert.equal(notaRelativa(30, [10, 20, 30], "menor"), 0);
  assert.equal(notaRelativa(30, [10, 20, 30], "maior"), 100);
  assert.equal(notaRelativa(20, [20, 20, 20], "maior"), 50);
  assert.equal(notaRelativa(5, [5], "maior"), 50);
});

test("nota composta renormaliza pesos das dimensões presentes", () => {
  assert.equal(notaComposta({ velocidade: 80, qualidade: 40 }, PESOS_PADRAO), Math.round((80 * 25 + 40 * 30) / 55));
  assert.equal(notaComposta({}, PESOS_PADRAO), null);
  assert.equal(notaComposta({ negocio: 90 }, PESOS_PADRAO), null);
});

test("boletins: fortes, a desenvolver e quadrante", () => {
  const b = montarBoletins([
    { operatorId: "a", operatorName: "Ana", valores: { tmpr: 60_000, resolvidos: 50, csat: 4.8, reabertura: 0.02 } },
    { operatorId: "b", operatorName: "Bia", valores: { tmpr: 600_000, resolvidos: 60, csat: 3.5, reabertura: 0.2 } },
    { operatorId: "c", operatorName: "Caio", valores: { tmpr: 300_000, resolvidos: 10, csat: 4.9, reabertura: 0.01 } },
  ]);
  const ana = b.find((x) => x.operatorId === "a")!, bia = b.find((x) => x.operatorId === "b")!, caio = b.find((x) => x.operatorId === "c")!;
  assert.equal(ana.notas.tmpr, 100);
  assert.ok(ana.fortes.includes("tmpr"));
  assert.ok(bia.aDesenvolver.includes("csat"));
  assert.equal(bia.quadrante, "Pressa");
  assert.equal(caio.quadrante, "Cuidadoso");
  assert.equal(ana.quadrante, "Referência");
});

test("comparação com a média usa o sentido da métrica", () => {
  assert.equal(comparacaoMedia(5, 10, "menor"), "melhor");
  assert.equal(comparacaoMedia(15, 10, "menor"), "pior");
  assert.equal(comparacaoMedia(10.2, 10, "maior"), "igual");
  assert.equal(comparacaoMedia(10, 10, "neutra"), null);
});

test("horas logadas e semana", () => {
  const h = horasLogadas([
    { user_id: "a", started_at: "2026-11-24T11:00:00Z", last_ping_at: "2026-11-24T12:30:00Z", ended_at: null },
    { user_id: "a", started_at: "2026-11-24T13:00:00Z", last_ping_at: "2026-11-24T13:10:00Z", ended_at: "2026-11-24T14:00:00Z" },
  ]);
  assert.equal(h.get("a"), 2.5);
  assert.equal(semanaDe("2026-11-26T15:00:00Z"), "2026-11-23");
});

const opQ = (id: string, resolvidos: number, csat: number) => ({ operatorId: id, operatorName: id, valores: { resolvidos, csat } });

test("motivoQuadrante explica cada perfil com o valor e a mediana da equipe", () => {
  const bs = montarBoletins([opQ("a", 50, 4.9), opQ("b", 10, 4.8), opQ("c", 40, 3), opQ("d", 5, 2)]);
  const de = (id: string) => bs.find((x) => x.operatorId === id)!;
  assert.equal(de("a").quadrante, "Referência");
  assert.equal(motivoQuadrante(de("a"), bs), "Muito volume e boa qualidade: finalizou 50 (mediana da equipe 25) e qualidade 100 (mediana 50).");
  assert.match(motivoQuadrante(de("d"), bs)!, /^Volume e qualidade abaixo da equipe: finalizou 5, abaixo da mediana da equipe \(25\)/);
  assert.match(motivoQuadrante(de("c"), bs)!, /^Muito volume, mas qualidade abaixo da equipe/);
  assert.match(motivoQuadrante(de("b"), bs)!, /^Boa qualidade, mas volume abaixo da equipe/);
});

test("motivoQuadrante: sem perfil, sem motivo", () => {
  const um = montarBoletins([opQ("x", 3, 4)]);
  assert.equal(motivoQuadrante(um[0], um), null);
});

import { diaDe, periodoAnterior, tendenciaPeriodo } from "./operator-scorecard.ts";

test("Meu Desempenho: período anterior tem o mesmo tamanho", () => {
  assert.deepEqual(periodoAnterior("2026-12-09", "2026-12-09"), { de: "2026-12-08", ate: "2026-12-08" });
  assert.deepEqual(periodoAnterior("2026-12-03", "2026-12-09"), { de: "2026-11-26", ate: "2026-12-02" });
});

test("Meu Desempenho: tendência respeita o sentido da métrica", () => {
  assert.equal(tendenciaPeriodo(20, 10, "maior").situacao, "melhorando");
  assert.equal(tendenciaPeriodo(20, 10, "menor").situacao, "piorando");
  assert.equal(tendenciaPeriodo(10.2, 10, "maior").situacao, "estavel");
  assert.equal(tendenciaPeriodo(5, null, "maior").situacao, "sem_dados");
  assert.equal(tendenciaPeriodo(5, 10, "neutra").situacao, "estavel");
  assert.ok(Math.abs((tendenciaPeriodo(15, 10, "maior").variacao ?? 0) - 0.5) < 1e-9);
});

test("Meu Desempenho: dia no fuso de São Paulo", () => {
  assert.equal(diaDe("2026-12-10T02:00:00Z"), "2026-12-09");
});

import { sugestoesEvolucao } from "./operator-scorecard.ts";

test("Meu Desempenho: sugestões para evoluir sem comparar com outras pessoas", () => {
  const s = sugestoesEvolucao(
    { resolvidos: 20, tma: 3_600_000, tmpr: 10 * 60_000, csat: 2.9, reabertura: 0.02 },
    { resolvidos: 30, tma: 3_600_000, tmpr: 9_800 * 60, csat: 2.4, reabertura: 0.02 },
  );
  const porId = Object.fromEntries(s.map((x) => [x.id, x.tipo]));
  assert.equal(porId.resolvidos, "foco");   // piorou
  assert.equal(porId.tmpr, "atencao");      // estável, mas acima de 5 min
  assert.equal(porId.csat, "manter");       // melhorou
  assert.equal(porId.tma, undefined);       // estável e dentro do limite
  assert.deepEqual(sugestoesEvolucao(null, null), []);
  assert.equal(sugestoesEvolucao({ csat: 2.0 }, null)[0].tipo, "atencao"); // sem período anterior, só limites (CSAT de 1 a 3)
  assert.equal(sugestoesEvolucao({ ces: 4 }, null)[0].id, "ces");          // CES de 1 a 7 abaixo de 5
});

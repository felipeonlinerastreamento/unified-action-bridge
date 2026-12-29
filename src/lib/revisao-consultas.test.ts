import { describe, expect, test } from "bun:test";
import { recusouFerramentas, cortarResultado, MODELO_CLAUDE_SALA_PADRAO, oportunidadesResumo, situacaoOportunidade, textoFinalClaude } from "./revisao-consultas";

const etapas = [
  { id: "e1", name: "Prospecção", position: 1, is_won: false, is_lost: false },
  { id: "e2", name: "Proposta", position: 2, is_won: false, is_lost: false },
  { id: "eg", name: "Ganho", position: 9, is_won: true, is_lost: false },
];
const op = (o: any) => ({ id: "x", title: "T", company_name: "Emp", stage_id: "e1", expected_value: 100, status: "open", owner_id: "u1", created_by: "u1", created_at: "2026-12-01T10:00:00Z", expected_close_date: null, closed_at: null, ...o });

describe("consultas do Claude nas salas", () => {
  test("Opus por enquanto", () => expect(MODELO_CLAUDE_SALA_PADRAO).toBe("claude-opus-5-5"));

  test("situação pela etapa ou pelo status do banco (open/won/lost)", () => {
    expect(situacaoOportunidade({ stage_id: "eg", status: "open" }, etapas)).toBe("ganha");
    expect(situacaoOportunidade({ stage_id: "e1", status: "lost" }, etapas)).toBe("perdida");
    expect(situacaoOportunidade({ stage_id: "e2", status: "open" }, etapas)).toBe("aberta");
  });

  test("resumo do funil: só abertas por padrão, totais por etapa em ordem e responsável pelo nome", () => {
    const r = oportunidadesResumo(
      [op({ id: "1", stage_id: "e2", expected_value: 300 }), op({ id: "2", expected_value: 100.5 }), op({ id: "3", stage_id: "eg", status: "won", expected_value: 999 })],
      etapas, [{ user_id: "u1", name: "Ana" }], { status: "aberta", limite: 1 },
    );
    expect(r.total).toBe(2);
    expect(r.valor_esperado_total).toBe(400.5);
    expect(r.por_etapa.map((e) => e.etapa)).toEqual(["Prospecção", "Proposta"]);
    expect(r.oportunidades).toHaveLength(1);
    expect(r.oportunidades[0].responsavel).toBe("Ana");
    expect(oportunidadesResumo([op({ stage_id: "eg", status: "won" })], etapas, [], { status: "todas", limite: 5 }).por_situacao.ganha.quantidade).toBe(1);
  });

  test("resultado grande é cortado com aviso; texto final ignora pedidos de consulta", () => {
    expect(cortarResultado("a".repeat(50), 10)).toContain("resultado cortado");
    expect(cortarResultado("ok", 10)).toBe("ok");
    expect(textoFinalClaude([{ type: "tool_use", name: "x" }, { type: "text", text: " Resposta " }])).toBe("Resposta");
  });
});

test("modelo sem ferramentas: segue sem consultas só quando o erro fala de tools", () => {
  expect(recusouFerramentas(400, "This model does not support tools")).toBe(true);
  expect(recusouFerramentas(400, "Unsupported parameter: 'tool_choice'")).toBe(true);
  expect(recusouFerramentas(400, "Invalid image")).toBe(false);
  expect(recusouFerramentas(429, "tools quota")).toBe(false);
});

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// O lançamento automático da Gamificação (23h50) é a função SQL gamif_apply_auto_rules.
// Este teste lê a última migração que define a função e confere a trava da falta injustificada do RH.
const DIR = join(import.meta.dir, "../../drizzle/migrations");

function ultimaDefinicao(): string {
  for (const arquivo of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort().reverse()) {
    const sql = readFileSync(join(DIR, arquivo), "utf8");
    const inicio = sql.search(/CREATE OR REPLACE FUNCTION public\.gamif_apply_auto_rules\(/);
    if (inicio >= 0) return sql.slice(inicio).replace(/\s+/g, " ");
  }
  throw new Error("Nenhuma migração define public.gamif_apply_auto_rules()");
}

describe("lançamento automático da Gamificação e faltas do RH", () => {
  const sql = ultimaDefinicao();
  const trava = /AND NOT EXISTS \((.*?)\) ON CONFLICT/.exec(sql)?.[1] ?? "";

  test("não lança para quem tem falta injustificada no dia", () => {
    expect(trava).toContain("rh_ausencias");
    expect(trava).toContain("c.user_id = usa.user_id");
    expect(trava).toContain("a.tipo = 'falta_injustificada'");
    expect(trava).toContain("_day BETWEEN a.data_inicio AND a.data_fim");
  });

  test("falta recusada não trava", () => {
    expect(trava).toContain("a.situacao <> 'recusada'");
  });

  test("não lança duas vezes no mesmo dia nem apaga lançamentos", () => {
    expect(sql).toContain("ON CONFLICT (auto_rule_id, user_id, entry_date)");
    expect(sql).not.toMatch(/DELETE FROM|UPDATE public/i);
  });
});

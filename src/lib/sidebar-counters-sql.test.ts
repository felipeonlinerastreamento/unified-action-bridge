import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// O número vermelho do menu Atendimentos vem da função SQL sidebar_counters (open_tickets).
// Este teste lê a última migração que define a função e confere a regra combinada:
// todo chamado não finalizado em que o usuário é operador ou agente vinculado, sem filtro de setor.
const DIR = join(import.meta.dir, "../../drizzle/migrations");

function ultimaDefinicao(): { arquivo: string; sql: string } {
  const arquivos = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const arquivo of arquivos.reverse()) {
    const sql = readFileSync(join(DIR, arquivo), "utf8");
    if (/CREATE OR REPLACE FUNCTION public\.sidebar_counters\(\)/.test(sql)) return { arquivo, sql };
  }
  throw new Error("Nenhuma migração define public.sidebar_counters()");
}

function bloco(sql: string, chave: string): string {
  const inicio = sql.indexOf(`'${chave}', (`);
  expect(inicio).toBeGreaterThan(-1);
  let nivel = 0;
  for (let i = sql.indexOf("(", inicio); i < sql.length; i++) {
    if (sql[i] === "(") nivel++;
    if (sql[i] === ")" && --nivel === 0) return sql.slice(inicio, i + 1);
  }
  throw new Error(`Bloco ${chave} sem fechamento`);
}

describe("contador do menu Atendimentos (sidebar_counters.open_tickets)", () => {
  const { arquivo, sql } = ultimaDefinicao();
  const openTickets = bloco(sql, "open_tickets");

  test("a definição vigente é a 0146 ou posterior", () => {
    expect(Number(arquivo.slice(0, 4))).toBeGreaterThanOrEqual(146);
  });

  test("não filtra por setor do usuário", () => {
    expect(openTickets).not.toMatch(/sector/i);
    expect(sql).not.toMatch(/my_sectors/);
  });

  test("conta todo chamado não finalizado", () => {
    expect(openTickets).toMatch(/t\.status <> 'finalizado'/);
  });

  test("conta quando é operador ou agente vinculado, sem exigir outro operador", () => {
    expect(openTickets).toMatch(/t\.assigned_to = \(SELECT uid FROM me\)/);
    expect(openTickets).toMatch(/OR t\.id IN \(SELECT ta\.ticket_id FROM public\.ticket_agents ta WHERE ta\.user_id = \(SELECT uid FROM me\)\)/);
    expect(openTickets).not.toMatch(/assigned_to <>/);
  });

  test("mantém permissão só para usuários logados", () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.sidebar_counters\(\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.sidebar_counters\(\) TO authenticated;/);
  });
});

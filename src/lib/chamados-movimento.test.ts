import { describe, expect, test } from "bun:test";
import { comDias, diasDesde, limiteSemAtualizacao, ordemDe } from "./chamados-movimento";

const agora = new Date("2026-12-11T12:00:00Z");

describe("última atualização dos chamados no conector", () => {
  test("ordenação", () => {
    expect(ordemDe(undefined)).toEqual({ coluna: "created_at", ascendente: false });
    expect(ordemDe("mais_parados")).toEqual({ coluna: "ultima_atualizacao", ascendente: true });
    expect(ordemDe("atualizados_recentemente")).toEqual({ coluna: "ultima_atualizacao", ascendente: false });
  });

  test("limite de N dias", () => {
    expect(limiteSemAtualizacao(7, agora)).toBe("2026-12-04T12:00:00.000Z");
    expect(limiteSemAtualizacao(0, agora)).toBe(agora.toISOString());
  });

  test("dias desde", () => {
    expect(diasDesde("2026-12-04T12:00:00Z", agora)).toBe(7);
    expect(diasDesde("2026-12-04T12:00:01Z", agora)).toBe(6);
    expect(diasDesde("2026-12-12T00:00:00Z", agora)).toBe(0);
    expect(diasDesde(null, agora)).toBeNull();
    expect(diasDesde("lixo", agora)).toBeNull();
  });

  test("cliente respondeu depois da última atualização", () => {
    const base = { id: "1", ultima_atualizacao: "2026-12-01T10:00:00Z" };
    expect(comDias({ ...base, conversa_ultima_mensagem_em: "2026-12-05T10:00:00Z", conversa_ultima_mensagem_nossa: false }, agora))
      .toMatchObject({ dias_sem_atualizacao: 10, cliente_respondeu_depois: true });
    expect(comDias({ ...base, conversa_ultima_mensagem_em: "2026-12-05T10:00:00Z", conversa_ultima_mensagem_nossa: true }, agora).cliente_respondeu_depois).toBe(false);
    expect(comDias({ ...base, conversa_ultima_mensagem_em: "2026-11-30T10:00:00Z", conversa_ultima_mensagem_nossa: false }, agora).cliente_respondeu_depois).toBe(false);
    expect(comDias({ ...base }, agora).cliente_respondeu_depois).toBe(false);
  });
});

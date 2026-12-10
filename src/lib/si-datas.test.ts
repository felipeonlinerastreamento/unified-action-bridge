import { describe, expect, test } from "bun:test";
import { comentarioDataServico, dataDaOS, diaSP, osDaSolicitacao } from "./si-datas";

describe("data do serviço no Seu Instalador", () => {
  test("solicitação aprovada aponta a OS", () => {
    expect(osDaSolicitacao({ success: true, data: { request: { status: "aprovada", orderId: "abc" } } })).toBe("abc");
    expect(osDaSolicitacao({ request: { status: "pendente", orderId: null } })).toBeNull();
  });
  test("data e técnico da OS", () => {
    expect(dataDaOS({ data: { order: { scheduledAt: "2026-12-10T12:00:00Z", technician: { name: "João" } } } }))
      .toEqual({ scheduledAt: "2026-12-10T12:00:00Z", tecnico: "João" });
  });
  test("comenta só quando define ou muda", () => {
    expect(comentarioDataServico(null, "2026-12-10T12:00:00Z", "João")).toContain("definiu a data do serviço: 10/12/2026 09:00");
    expect(comentarioDataServico("2026-12-10T12:00:00Z", "2026-12-10T12:00:00.000Z", null)).toBeNull();
    expect(comentarioDataServico("2026-12-10T12:00:00Z", "2026-12-11T12:00:00Z", null)).toContain("alterou");
    expect(diaSP("2026-12-11T01:00:00Z")).toBe("2026-12-10");
  });
});

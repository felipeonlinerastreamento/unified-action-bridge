import { describe, expect, test } from "bun:test";
import { dataSugerida, formatosDocumento, lembrarEmISO, somarDias } from "./posvenda-lembretes";

describe("lembretes do pós-venda", () => {
  test("datas sugeridas", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(dataSugerida("vencimento", "2026-12-07", "2027-01-10")).toBe("2027-01-03");
    expect(dataSugerida("vencimento", "2026-12-07", "2026-12-09")).toBe("2026-12-07");
    expect(dataSugerida("agendamento", "2026-12-07")).toBe("2026-12-07");
    expect(dataSugerida("lembrete", "2026-12-07")).toBe("2026-12-08");
  });
  test("hora de Brasília", () => {
    expect(lembrarEmISO("2026-12-08", "09:30")).toBe("2026-12-08T09:30:00-03:00");
  });
  test("documento", () => {
    expect(formatosDocumento("54955224000429")).toContain("54.955.224/0004-29");
    expect(formatosDocumento("86332917547")).toContain("863.329.175-47");
  });
});

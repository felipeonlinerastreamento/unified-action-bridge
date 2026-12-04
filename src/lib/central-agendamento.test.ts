import { describe, expect, test } from "bun:test";
import { conversasDaCentralAgendamento, empresaDoCanal } from "./central-agendamento";

describe("Central de Agendamento", () => {
  const canais = [{ id: "online", empresa: null }, { id: "si", empresa: "Seu Instalador" }];
  test("empresa do canal", () => {
    expect(empresaDoCanal(canais[0])).toBe("Online");
    expect(empresaDoCanal(canais[1])).toBe("Seu Instalador");
  });
  test("junta setor Agendamento da Online e o canal da outra empresa; esperando primeiro", () => {
    const r = conversasDaCentralAgendamento([
      { id: "1", channel_id: "online", sector_name: "Atendimento", status: "aguardando", created_at: "2026-12-04T10:00:00Z" },
      { id: "2", channel_id: "online", sector_name: "Agendamento", status: "em_atendimento", unread_count: 0, last_message_at: "2026-12-04T12:00:00Z", created_at: "2026-12-04T10:00:00Z" },
      { id: "3", channel_id: "si", sector_name: "Atendimento", status: "aguardando", last_message_at: "2026-12-04T11:00:00Z", created_at: "2026-12-04T10:00:00Z" },
      { id: "4", channel_id: "online", sector_name: "Agendamento", status: "em_atendimento", unread_count: 1, last_message_at: "2026-12-04T09:00:00Z", created_at: "2026-12-04T08:00:00Z" },
    ], canais);
    expect(r.map((c) => [c.id, c.empresa])).toEqual([["4", "Online"], ["3", "Seu Instalador"], ["2", "Online"]]);
  });
});

import { describe, expect, test } from "bun:test";
import { chaveDoGrupo, conversasDaCentralAgendamento, empresaDoCanal, unificarGruposEntreEmpresas } from "./central-agendamento";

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

describe("Grupo com os dois números", () => {
  const empresa = (id: string) => (id === "si" ? "Seu Instalador" : "");
  const chat = (id: string, canal: string, numero: string, quando = "2026-12-07T10:00:00Z") => ({
    attendanceId: id,
    _channelId: canal,
    contact: { number: numero },
    lastMessage: { utcDhMessage: quando },
  });
  test("chave do grupo só para grupos", () => {
    expect(chaveDoGrupo("120363423104410468-group")).toBe("120363423104410468");
    expect(chaveDoGrupo("120363423104410468@g.us")).toBe("120363423104410468");
    expect(chaveDoGrupo("5531999998888")).toBeNull();
  });
  test("mesmo grupo nos dois números aparece uma vez, pelo Seu Instalador, marcado com a Online", () => {
    const r = unificarGruposEntreEmpresas(
      [
        chat("on", "online", "120363423104410468-group", "2026-12-07T11:00:00Z"),
        chat("si", "si", "120363423104410468@g.us", "2026-12-07T10:00:00Z"),
        chat("ind1", "online", "5531999998888"),
        chat("ind2", "si", "5531999998888"),
      ],
      empresa,
    );
    expect(r.map((c) => c.attendanceId)).toEqual(["si", "ind1", "ind2"]);
    expect(r[0]._tambemEm).toEqual(["Online"]);
  });
  test("grupo só num número não muda", () => {
    const r = unificarGruposEntreEmpresas([chat("a", "online", "120363423104410468-group")], empresa);
    expect(r.map((c) => c.attendanceId)).toEqual(["a"]);
    expect(r[0]._tambemEm).toBeUndefined();
  });
});

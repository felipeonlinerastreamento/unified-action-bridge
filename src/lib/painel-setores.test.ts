import { describe, expect, test } from "bun:test";
import { metricasPorSetor, setorDoChamado, setorDoChat } from "./painel-setores";

describe("painel TV por setor", () => {
  test("setor do chat e do chamado", () => {
    expect(setorDoChat(null)).toBe("atendimento");
    expect(setorDoChat("Agendamento")).toBe("agendamento");
    expect(setorDoChat("Financeiro")).toBeNull();
    expect(setorDoChamado({ sector: null, category: "Agendamento" })).toBe("agendamento");
    expect(setorDoChamado({ sector: "Atendimento", category: "Pane" })).toBe("atendimento");
    expect(setorDoChamado({ sector: "Administrativo", category: "Teste" })).toBeNull();
  });
  test("separa as métricas", () => {
    const agora = Date.parse("2026-12-04T15:00:00Z");
    const m = metricasPorSetor({
      agora,
      chatsAbertos: [
        { id: "1", status: "aguardando", sector_name: "Atendimento", contact_name: "Ana", created_at: "2026-12-04T14:50:00Z" },
        { id: "2", status: "em_atendimento", sector_name: "Agendamento", created_at: "2026-12-04T14:00:00Z", unread_count: 2, last_message_at: "2026-12-04T14:30:00Z", contact_name: "Beto" },
        { id: "3", status: "em_atendimento", sector_name: "Financeiro", created_at: "2026-12-04T14:00:00Z" },
      ],
      fechadosHoje: [
        { sector: null, category: "Agendamento", created_at: "2026-12-04T10:00:00Z", closed_at: "2026-12-04T10:30:00Z" },
        { sector: "Atendimento", category: "x", created_at: "2026-12-04T10:00:00Z", closed_at: "2026-12-04T10:10:00Z" },
      ],
      chatsHoje: [{ id: "1", created_at: "2026-12-04T14:00:00Z", sector_name: "Atendimento" }],
      primeiraRespostaPorChat: new Map([["1", Date.parse("2026-12-04T14:04:00Z")]]),
      onlinePorSetor: { atendimento: 3, agendamento: 1 },
    });
    expect(m.atendimento).toMatchObject({ aguardando: 1, maisAntigoMin: 10, emAtendimento: 0, finalizadosHoje: 1, tmaMin: 10, tmrMin: 4, operadoresOnline: 3 });
    expect(m.agendamento).toMatchObject({ aguardando: 1, maisAntigoMin: 30, emAtendimento: 1, finalizadosHoje: 1, tmaMin: 30, operadoresOnline: 1 });
    expect(m.agendamento.proximos).toEqual([{ nome: "Beto", minutos: 30 }]);
  });
});

import { expect, test } from "bun:test";
import { classificarChamadosPlaca, variantesBuscaPlaca } from "./chamados-placa";

test("variantes da placa", () => {
  expect(variantesBuscaPlaca("syx-4e66")).toEqual(["SYX4E66", "SYX-4E66", "SYX4466", "SYX-4466"]);
  expect(variantesBuscaPlaca("")).toEqual([]);
});

test("abertos e recentes, sem o chamado atual", () => {
  const agora = new Date("2026-12-09T12:00:00Z");
  const base = { protocol_number: 1, plate: "ABC1D23", category: null, sector: null };
  const r = classificarChamadosPlaca([
    { ...base, id: "a", status: "aberto", created_at: "2026-12-01T00:00:00Z", closed_at: null },
    { ...base, id: "b", status: "finalizado", created_at: "2026-11-20T00:00:00Z", closed_at: "2026-11-25T00:00:00Z" },
    { ...base, id: "c", status: "finalizado", created_at: "2026-09-01T00:00:00Z", closed_at: "2026-09-02T00:00:00Z" },
    { ...base, id: "atual", status: "em_andamento", created_at: "2026-12-09T00:00:00Z", closed_at: null },
  ], { agora, excluirIds: ["atual"] });
  expect(r.abertos.map((x) => x.id)).toEqual(["a"]);
  expect(r.recentes.map((x) => x.id)).toEqual(["b"]);
});

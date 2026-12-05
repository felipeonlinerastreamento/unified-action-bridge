import { describe, expect, test } from "bun:test";
import {
  eParaUsuario,
  nomeArquivoSeguro,
  pendentesDoUsuario,
  prazoVencido,
  resumoCiencia,
  situacaoDoUsuario,
  type Comunicado,
  type Leitura,
} from "./comunicados";

const base: Comunicado = {
  id: "c1", titulo: "Plantão", corpo: "", anexos: [], destino: "todos", destino_setores: [], destino_usuarios: [],
  prazo: null, exige_ao_entrar: false, versao: 1, arquivado: false, criado_por: "g", created_at: "", atualizado_em: "",
};
const leitura = (p: Partial<Leitura>): Leitura => ({ comunicado_id: "c1", user_id: "u1", versao: 1, aberto_em: "2026-12-03T10:00:00Z", ciente_em: null, ...p });

describe("destinatários", () => {
  test("todos, setores e pessoas", () => {
    expect(eParaUsuario(base, "u1", [])).toBe(true);
    expect(eParaUsuario({ ...base, destino: "setores", destino_setores: ["s1"] }, "u1", ["s2", "s1"])).toBe(true);
    expect(eParaUsuario({ ...base, destino: "setores", destino_setores: ["s1"] }, "u1", ["s2"])).toBe(false);
    expect(eParaUsuario({ ...base, destino: "usuarios", destino_usuarios: ["u1"] }, "u1", [])).toBe(true);
    expect(eParaUsuario({ ...base, destino: "usuarios", destino_usuarios: ["u2"] }, "u1", [])).toBe(false);
  });
});

describe("situação e pendências", () => {
  test("ciente só vale na versão atual", () => {
    expect(situacaoDoUsuario(base, "u1", [])).toBe("nao_leu");
    expect(situacaoDoUsuario(base, "u1", [leitura({})])).toBe("abriu");
    expect(situacaoDoUsuario(base, "u1", [leitura({ ciente_em: "x" })])).toBe("ciente");
    expect(situacaoDoUsuario({ ...base, versao: 2 }, "u1", [leitura({ ciente_em: "x" })])).toBe("nao_leu");
  });
  test("pendentes ignoram arquivados, outros setores e os já cientes", () => {
    const lista = [
      base,
      { ...base, id: "c2", arquivado: true },
      { ...base, id: "c3", destino: "setores" as const, destino_setores: ["outro"] },
      { ...base, id: "c4" },
    ];
    const r = pendentesDoUsuario(lista, "u1", ["s1"], [leitura({ comunicado_id: "c4", ciente_em: "x" })]);
    expect(r.map((c) => c.id)).toEqual(["c1"]);
  });
});

test("prazo vencido", () => {
  const hoje = new Date("2026-12-03T12:00:00Z");
  expect(prazoVencido(null, hoje)).toBe(false);
  expect(prazoVencido("2026-12-02", hoje)).toBe(true);
  expect(prazoVencido("2026-12-03", hoje)).toBe(false);
});

test("resumo para o gestor: pendentes primeiro", () => {
  const pessoas = [
    { userId: "u1", nome: "Ana", setores: ["s1"] },
    { userId: "u2", nome: "Bruno", setores: ["s1"] },
    { userId: "u3", nome: "Carla", setores: ["s2"] },
    { userId: "u4", nome: "Davi", setores: ["s1"] },
  ];
  const c = { ...base, destino: "setores" as const, destino_setores: ["s1"] };
  const r = resumoCiencia(c, pessoas, [leitura({ user_id: "u1", ciente_em: "2026-12-03T11:00:00Z" }), leitura({ user_id: "u2" })]);
  expect(r.total).toBe(3);
  expect([r.cientes, r.abriram, r.naoLeram]).toEqual([1, 1, 1]);
  expect(r.pessoas.map((p) => p.nome)).toEqual(["Davi", "Bruno", "Ana"]);
});

test("nome de arquivo seguro", () => {
  expect(nomeArquivoSeguro("Escala de Plantão (dez).pdf")).toBe("Escala-de-Plantao-dez-.pdf");
  expect(nomeArquivoSeguro("")).toBe("arquivo");
});

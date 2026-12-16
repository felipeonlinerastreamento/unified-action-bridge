import { describe, expect, test } from "bun:test";
import {
  acharPessoa,
  conferirMensagem,
  conversaDiretaEntre,
  distancia,
  LIMITE_MENSAGEM,
  outroLado,
  participa,
  planoTrava,
  avisoTrava,
  resumirConversas,
} from "./chat-interno";

const pessoas = [
  { user_id: "u-derick", name: "Derick" },
  { user_id: "u-davi", name: "Davi" },
  { user_id: "u-ana1", name: "Ana Paula Souza" },
  { user_id: "u-ana2", name: "Ana Clara" },
  { user_id: "u-joao", name: "João Pedro" },
];

describe("chat interno pelo Claude", () => {
  test("nome exato ou começo das palavras escolhe a pessoa", () => {
    expect(acharPessoa("derick", pessoas).pessoa?.user_id).toBe("u-derick");
    expect(acharPessoa("Joao", pessoas).pessoa?.user_id).toBe("u-joao");
    expect(acharPessoa("ana p", pessoas).pessoa?.user_id).toBe("u-ana1");
  });

  test("nome que serve para duas pessoas devolve as duas, sem escolher", () => {
    const r = acharPessoa("Ana", pessoas);
    expect(r.pessoa).toBeNull();
    expect(r.candidatos.map((p) => p.user_id).sort()).toEqual(["u-ana1", "u-ana2"]);
  });

  test("nome parecido (áudio) vira candidato marcado, nunca escolha direta", () => {
    const r = acharPessoa("Derek", pessoas);
    expect(r.pessoa).toBeNull();
    expect(r.parecido).toBe(true);
    expect(r.candidatos.map((p) => p.user_id)).toEqual(["u-derick"]);
    expect(acharPessoa("Zé", pessoas).candidatos).toEqual([]);
    expect(acharPessoa("", pessoas).pessoa).toBeNull();
  });

  test("distância de edição", () => {
    expect(distancia("derek", "derick")).toBe(2);
    expect(distancia("davi", "davi")).toBe(0);
  });

  test("mensagem vazia ou longa demais não é gravada", () => {
    expect(conferirMensagem("  oi  ")).toEqual({ texto: "oi" });
    expect("erro" in conferirMensagem("   ")).toBe(true);
    expect("erro" in conferirMensagem("x".repeat(LIMITE_MENSAGEM + 1))).toBe(true);
  });

  test("participação e outro lado", () => {
    const direta = { id: "c1", created_by: "a", recipient_user_id: "b" };
    const grupo = { id: "g1", created_by: "a", recipient_user_id: "a", is_group: true };
    expect(participa(direta, [], "b")).toBe(true);
    expect(participa(direta, [], "x")).toBe(false);
    expect(participa(grupo, ["a", "x"], "x")).toBe(true);
    expect(outroLado(direta, "a")).toBe("b");
    expect(outroLado(direta, "b")).toBe("a");
    expect(outroLado(grupo, "a")).toBeNull();
  });

  test("conversa direta do par é a mais recente, nos dois sentidos, sem grupos", () => {
    const cs = [
      { id: "velha", created_by: "a", recipient_user_id: "b", last_message_at: "2026-01-01" },
      { id: "nova", created_by: "b", recipient_user_id: "a", last_message_at: "2026-02-01" },
      { id: "grupo", created_by: "a", recipient_user_id: "b", is_group: true, last_message_at: "2026-03-01" },
      { id: "outra", created_by: "a", recipient_user_id: "c", last_message_at: "2026-04-01" },
    ];
    expect(conversaDiretaEntre(cs, "a", "b")?.id).toBe("nova");
    expect(conversaDiretaEntre(cs, "a", "z")).toBeNull();
  });

  test("resumo das conversas: última mensagem e não lidas por mim", () => {
    const cs = [
      { id: "c1", created_by: "eu", recipient_user_id: "d", last_message_at: "2026-12-01T10:00:00Z" },
      { id: "g1", created_by: "x", recipient_user_id: "x", is_group: true, subject: "Turno", last_message_at: "2026-12-02T10:00:00Z" },
    ];
    const ms = [
      { chat_id: "c1", sender_user_id: "eu", body: "oi", created_at: "2026-12-01T09:00:00Z", read_at: null },
      { chat_id: "c1", sender_user_id: "d", sender_name: "Derick", body: "bom dia", created_at: "2026-12-01T10:00:00Z", read_at: null },
      { chat_id: "g1", sender_user_id: "x", sender_name: "Xis", body: "reunião", created_at: "2026-12-02T10:00:00Z", read_at: "2026-12-02T11:00:00Z" },
    ];
    const r = resumirConversas(cs, ms, "eu", { d: "Derick", x: "Xis" }, { g1: ["x", "eu", "d"] });
    expect(r.map((c) => c.chat_id)).toEqual(["g1", "c1"]);
    expect(r[0].com).toBe("Xis, Derick");
    expect(r[0].nao_lidas_por_mim).toBe(0);
    expect(r[1].com).toBe("Derick");
    expect(r[1].ultima_mensagem).toBe("bom dia");
    expect(r[1].ultima_mensagem_de).toBe("Derick");
    expect(r[1].nao_lidas_por_mim).toBe(1);
  });

  test("travar tela em conversa direta: quem manda vira criador e o outro fica travado", () => {
    const c = { id: "c1", created_by: "d", recipient_user_id: "eu" };
    const p = planoTrava(c, "eu", "Felipe", []);
    expect(p).toEqual({
      tipo: "direta",
      atualizar: { created_by: "eu", created_by_name: "Felipe", recipient_user_id: "d", lock_until_reply: true, is_locked: true },
    });
    const p2 = planoTrava({ id: "c2", created_by: "eu", recipient_user_id: "d" }, "eu", "Felipe", []);
    expect("tipo" in p2 && p2.tipo === "direta" && p2.atualizar.recipient_user_id).toBe("d");
  });

  test("travar tela em grupo: trava todos os outros participantes, nunca quem manda", () => {
    const g = { id: "g1", created_by: "x", recipient_user_id: "x", is_group: true };
    expect(planoTrava(g, "eu", "Felipe", ["x", "eu", "d", "d"])).toEqual({ tipo: "grupo", travarUsuarios: ["x", "d"] });
    expect("erro" in planoTrava(g, "eu", "Felipe", ["eu"])).toBe(true);
  });

  test("aviso de trava da conferência cita o destinatário", () => {
    expect(avisoTrava("Derick", false)).toContain("Derick");
    expect(avisoTrava('grupo "Turno"', true)).toContain("cada participante");
  });
});

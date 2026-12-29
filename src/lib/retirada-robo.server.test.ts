import { beforeEach, describe, expect, mock, test } from "bun:test";

// Banco em memória com só o que o fluxo usa; nada sai daqui (envio e banco são simulados).
type Linha = Record<string, any>;
let t: Record<string, Linha[]> = {};
let enviados: string[] = [];
let falharEnvio = false;
let seq = 100;

function consulta(tabela: string) {
  const filtros: ((l: Linha) => boolean)[] = [];
  let op: "select" | "insert" | "update" = "select";
  let dados: any = null;
  let ordem: { c: string; asc: boolean } | null = null;
  let max = Infinity;
  const like = (v: any, p: string) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, "[\\s\\S]*")}$`, "i").test(String(v ?? ""));
  const roda = () => {
    const base = (t[tabela] ??= []);
    if (op === "insert") {
      const l = { id: `id-${++seq}`, created_at: new Date().toISOString(), ...(tabela === "service_tickets" ? { protocol_number: seq, is_teste: false } : {}), ...dados };
      base.push(l);
      return [l];
    }
    let r = base.filter((l) => filtros.every((f) => f(l)));
    if (op === "update") r.forEach((l) => Object.assign(l, dados));
    if (ordem) r = [...r].sort((a, b) => (a[ordem!.c] < b[ordem!.c] ? -1 : 1) * (ordem!.asc ? 1 : -1));
    return r.slice(0, max);
  };
  const q: any = {
    select: () => q, insert: (d: any) => { op = "insert"; dados = d; return q; }, update: (d: any) => { op = "update"; dados = d; return q; },
    eq: (c: string, v: any) => { filtros.push((l) => l[c] === v); return q; }, neq: (c: string, v: any) => { filtros.push((l) => l[c] !== v); return q; },
    not: (c: string) => { filtros.push((l) => l[c] != null); return q; }, in: (c: string, v: any[]) => { filtros.push((l) => v.includes(l[c])); return q; },
    gte: (c: string, v: any) => { filtros.push((l) => l[c] >= v); return q; }, ilike: (c: string, p: string) => { filtros.push((l) => like(l[c], p)); return q; },
    or: (s: string) => { const ps = s.split(",").map((x) => x.split(".like.")); filtros.push((l) => ps.some(([c, p]) => like(l[c], p))); return q; },
    order: (c: string, o: any) => { ordem = { c, asc: o?.ascending !== false }; return q; }, limit: (n: number) => { max = n; return q; },
    maybeSingle: async () => ({ data: roda()[0] ?? null, error: null }), single: async () => ({ data: roda()[0] ?? null, error: null }),
    then: (ok: any, erro: any) => Promise.resolve({ data: roda(), error: null }).then(ok, erro),
  };
  return q;
}
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: consulta } }));
mock.module("@/lib/zapi.server", () => ({
  loadZapiChannel: async () => ({}),
  zapiSendText: async (_c: any, _f: string, texto: string) => { if (falharEnvio) throw new Error("fora do ar"); enviados.push(texto); return { messageId: "m" }; },
  zapiSendMedia: async () => ({}), // o robô de conversa importa os dois; a simulação vale para o processo inteiro
}));
const { ESPERA_ANTES_DE_PERGUNTAR, processarRetirada } = await import("./retirada-robo.server");
ESPERA_ANTES_DE_PERGUNTAR.ms = 5;

const chat = () => t.zapi_chats[0] as any;
const chega = (texto: string) => { t.zapi_messages.push({ chat_id: "c1", from_me: false, text: texto, created_at: new Date().toISOString() }); return processarRetirada({ ...chat() }, { texto, messageId: "x" }); };
const testes = () => t.service_tickets.filter((x) => x.category === "Teste de Equipamento");
const notas = () => t.zapi_messages.filter((m) => m.is_whisper).map((m) => m.text);
const protocolo = (o: Linha) => ({ id: "p1", protocol_number: 50, status: "aberto", tech_stage: "aguardando_agendamento", category: "Agendamento", is_teste: false, company_id: "emp1", created_at: "2026-12-20", notes: "", ...o });

beforeEach(() => {
  enviados = []; falharEnvio = false;
  t = {
    zapi_chats: [{ id: "c1", phone: "120363-", channel_id: "ch", contact_name: "Fulano / Seu Instalador", status: "em_atendimento", assigned_to: "u1", bot_state: { outro: 1 } }],
    zapi_messages: [], service_tickets: [], technical_service_terms: [], ticket_comments: [], ticket_assignments: [],
    teste_equipamento_settings: [{ is_enabled: true, target_sector_name: "Administrativo", target_status: "em_andamento", trigger_category_label: "Teste de Equipamento" }],
    gsystem_equipamentos: [{ equipamento: "865209072922000", serie: "865209072922000", raw: { Cliente: "Empresa Exemplo Ltda" } }],
    companies: [{ id: "emp9", name: "Empresa Exemplo LTDA" }, { id: "emp8", name: "Empresa Exemplo Dois" }],
  };
});

const AVISO = "Retirada simples \nPlaca: ABC1D23\nID: 922000";

describe("processarRetirada", () => {
  test("protocolo aberto: liga o teste, finaliza o protocolo e a conversa", async () => {
    t.service_tickets.push(protocolo({ plate: "ABC1D23" }));
    expect(await chega(AVISO)).toBe(true);
    expect(testes()).toHaveLength(1);
    expect(testes()[0]).toMatchObject({ plate: "ABC1D23", status: "em_andamento", sector: "Administrativo", tech_protocol_id: "p1", test_result: "concluido", company_id: "emp1", assigned_to: null });
    expect(t.service_tickets[0]).toMatchObject({ status: "finalizado", tech_stage: "concluido" });
    expect(chat()).toMatchObject({ status: "finalizado", assigned_to: null, bot_state: { outro: 1 } });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toContain("Protocolo: #50");
  });
  test("sem protocolo: abre um, com a empresa do equipamento, e finaliza", async () => {
    await chega(AVISO);
    const [novo, teste] = t.service_tickets;
    expect(novo).toMatchObject({ category: "Agendamento", status: "finalizado", tech_stage: "concluido", company_id: "emp9" });
    expect(teste.tech_protocol_id).toBe(novo.id);
    expect(teste.notes).toContain("o robô abriu este");
    expect(chat().status).toBe("finalizado");
  });
  test("falta o ID: pergunta, não registra, e completa com a resposta", async () => {
    await chega("Retirada simples\nPlaca ABC1D23");
    expect(enviados[0]).toContain("Qual é o ID");
    expect(t.service_tickets).toHaveLength(0);
    expect(chat().status).toBe("em_atendimento");
    expect(await chega("Beleza")).toBe(false);
    expect(await chega("922000")).toBe(true);
    expect(testes()).toHaveLength(1);
    expect(testes()[0].notes).toContain("922000");
    expect(chat()).toMatchObject({ status: "finalizado", bot_state: { outro: 1 } });
  });
  test("placa e ID em mensagens seguidas: não pergunta", async () => {
    ESPERA_ANTES_DE_PERGUNTAR.ms = 40;
    const p = chega("Retirada simples\nPlaca ABC1D23");
    t.zapi_messages.push({ chat_id: "c1", from_me: false, text: "ID 922000", created_at: new Date(Date.now() + 1).toISOString() });
    await p;
    ESPERA_ANTES_DE_PERGUNTAR.ms = 5;
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toContain("Retirada registrada");
  });
  test("segundo equipamento sem ID: registra e deixa escrito", async () => {
    await chega("Retirada telemetria e fadiga\nPlaca ABC1D23\nID T 121000");
    expect(enviados[0]).toContain("Qual é o ID da fadiga?");
    await chega("sem ID");
    expect(testes()[0].notes).toContain("segundo equipamento está sem ID");
  });
  test("nenhum ID legível: fica com a equipe, conversa aberta", async () => {
    await chega("Retirada simples\nPlaca ABC1D23");
    await chega("não tem número");
    expect(t.service_tickets).toHaveLength(0);
    expect(notas()[0]).toContain("sem ID");
    expect(chat().status).toBe("em_atendimento");
  });
  test("mensagem repetida não duplica o chamado", async () => {
    await Promise.all([chega(AVISO), chega(AVISO)]);
    expect(testes()).toHaveLength(1);
    expect(enviados).toHaveLength(1);
  });
  test("protocolo com outras placas: teste parcial, protocolo continua aberto", async () => {
    t.service_tickets.push(protocolo({ plate: "ABC1D23" }));
    t.technical_service_terms.push({ ticket_id: "p1", service_type: "retirada", plate: "ABC1D23, XYZ9A88", status: "aceito", created_at: "2026-12-20" });
    await chega(AVISO);
    expect(testes()[0].test_result).toBe("parcial");
    expect(t.service_tickets[0].status).toBe("aberto");
  });
  test("dois protocolos da placa ou dois serviços na mensagem: só avisa a equipe", async () => {
    t.service_tickets.push(protocolo({ plate: "ABC1D23" }), protocolo({ id: "p2", protocol_number: 51, plate: "ABC1D23" }));
    await chega(AVISO);
    await chega("Retirada de telemetria\nABC1D23\nID 521400\n\nManutenção telemetria\nXYZ9A88\nID 034400");
    expect(testes()).toHaveLength(0);
    expect(enviados).toHaveLength(0);
    expect(notas()).toHaveLength(2);
    expect(chat().status).toBe("em_atendimento");
  });
  test("técnico esperando resposta: registra e deixa a conversa aberta", async () => {
    t.zapi_messages.push({ chat_id: "c1", from_me: false, text: "Conseguem mudar essa OS?", created_at: new Date(Date.now() - 60_000).toISOString() });
    await chega(AVISO);
    expect(testes()).toHaveLength(1);
    expect(chat().status).toBe("em_atendimento");
    expect(notas()[0]).toContain("Conseguem mudar");
  });
  test("confirmação não saiu: não finaliza a conversa", async () => {
    falharEnvio = true;
    await chega(AVISO);
    expect(chat().status).toBe("em_atendimento");
    expect(notas()[0]).toContain("não saiu");
  });
  test("troca de equipamento não é tratada aqui", async () => {
    expect(await chega("Manutenção simples\nPlaca ABC1D23\nID retirado 003900\nID novo 036800")).toBe(false);
    expect(t.service_tickets).toHaveLength(0);
  });
});

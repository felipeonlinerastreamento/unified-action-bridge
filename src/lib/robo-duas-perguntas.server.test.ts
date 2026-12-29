import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

// Uma rodada inteira do robô com banco, WhatsApp, IA e GSystem simulados: nada sai daqui.
type Linha = Record<string, any>;
let t: Record<string, Linha[]> = {};
let textos: string[] = [];
let arquivos: string[] = [];
let falharEnvio = false;
let respostasIa: Linha[] = [];

function consulta(tabela: string) {
  const filtros: ((l: Linha) => boolean)[] = [];
  let gravar: ((base: Linha[]) => void) | null = null;
  let ordem: { c: string; asc: boolean } | null = null;
  let max = Infinity;
  const roda = () => {
    const base = (t[tabela] ??= []);
    if (gravar) { gravar(base); return []; }
    let r = base.filter((l) => filtros.every((f) => f(l)));
    if (ordem) r = [...r].sort((a, b) => (a[ordem!.c] < b[ordem!.c] ? -1 : 1) * (ordem!.asc ? 1 : -1));
    return r.slice(0, max);
  };
  const q: any = {
    insert: (d: any) => { gravar = (base) => { base.push(...[d].flat().map((x: Linha) => ({ created_at: new Date().toISOString(), ...x }))); }; return q; },
    update: (d: any) => { gravar = (base) => base.filter((l) => filtros.every((f) => f(l))).forEach((l) => Object.assign(l, d)); return q; },
    eq: (c: string, v: any) => { filtros.push((l) => l[c] === v); return q; },
    in: (c: string, v: any[]) => { filtros.push((l) => v.includes(l[c])); return q; },
    order: (c: string, o: any) => { ordem = { c, asc: o?.ascending !== false }; return q; },
    limit: (n: number) => { max = n; return q; },
    maybeSingle: async () => ({ data: roda()[0] ?? null, error: null }),
    then: (ok: any, erro: any) => Promise.resolve({ data: roda(), error: null }).then(ok, erro),
  };
  for (const m of ["select", "neq", "not", "is", "gte", "lte", "gt", "lt", "or", "ilike"]) q[m] = () => q;
  return q;
}
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: consulta, rpc: async () => ({ data: null, error: null }) } }));
mock.module("@/lib/zapi.server", () => ({
  loadZapiChannel: async () => ({}),
  zapiSendText: async (_c: any, _f: string, texto: string) => { if (falharEnvio) throw new Error("fora do ar"); textos.push(texto); return { messageId: "m" }; },
  zapiSendMedia: async (_c: any, _f: string, _t: string, _d: string, o: any) => { arquivos.push(o.fileName); return { messageId: "d" }; },
}));

const fetchReal = globalThis.fetch;
const envReal = { ...process.env };
process.env.ANTHROPIC_API_KEY = "teste";
process.env.GSYSTEM_API_KEY = "teste";
globalThis.fetch = (async (url: any) => {
  const u = String(url);
  if (u.includes("api.anthropic.com")) {
    const uso = respostasIa.shift();
    if (!uso) throw new Error("IA chamada além do previsto");
    return Response.json({ content: [{ type: "tool_use", id: "x", name: uso.nome, input: uso.input ?? {} }], usage: {} });
  }
  if (u.includes("api.gsystem.com.br")) return Response.json([{ Vencimento: "2027-01-10", Valor: 150, BarCode: "123", NFs: [{ Numero: "77", PdfUrl: "https://notas.example/77.pdf" }] }]);
  if (u.startsWith("https://notas.example/")) return new Response("%PDF-1.4 teste");
  throw new Error(`rede inesperada: ${u}`);
}) as any;
afterAll(() => { globalThis.fetch = fetchReal; process.env = envReal; });

const { processarAgente } = await import("./robo-agente.server");

const agente = () => t.zapi_chats[0].bot_state.agente;
const PASSAGEM = {
  motivo: "Preço de câmera", resumo: "Maria, da Empresa Exemplo, pediu o boleto e o valor de mais uma câmera.", setor: "Comercial",
  resposta_parcial: "Claro, Maria.\nO boleto vence em 10/01/2027, R$ 150,00.\nLinha digitável: 123", aviso_do_resto: "Sobre o valor da câmera, já estou verificando e te retorno por aqui.",
  ja_respondido: "boleto de 10/01/2027", falta_responder: "valor de mais uma câmera",
};
async function rodada(ia: Linha[], o: { escuta?: boolean; texto?: string; estado?: Linha } = {}) {
  respostasIa = ia;
  t.zapi_messages.push({ chat_id: "c1", from_me: false, text: o.texto ?? "me manda o boleto e quanto custa mais uma câmera?", created_at: new Date(Date.now() - 9000).toISOString() });
  Object.assign(t.zapi_chats[0], { robo_ativo: !o.escuta, bot_state: { agente: { pendente_ate: 1, ...o.estado } } });
  await processarAgente("c1");
  expect(respostasIa).toHaveLength(0);
}

beforeEach(() => {
  textos = []; arquivos = []; falharEnvio = false;
  t = {
    bot_auto_reply_settings: [{ created_at: "1", is_enabled: false, observe_only: true, modo_agente: true, permite_teste_manual: true }],
    zapi_chats: [{ id: "c1", channel_id: "ch", phone: "5531900000000", contact_name: "Maria", assigned_to: "u1", closed_at: null }],
    channels: [{ id: "ch", empresa: null }],
    company_phones: [{ company_id: "e1", contact_name: "Maria", phone_number: "31900000000" }],
    companies: [{ id: "e1", name: "Empresa Exemplo", cnpj: "00000000000191" }],
    zapi_messages: [], notifications: [], bot_auto_reply_log: [],
  };
});

describe("rodada com dois pedidos", () => {
  test("manda a parte que sabe, avisa do resto e chama a equipe só para o que falta", async () => {
    await rodada([{ nome: "faturas_em_aberto" }, { nome: "chamar_operador", input: PASSAGEM }]);
    expect(textos).toHaveLength(1);
    expect(textos[0]).toContain("10/01/2027");
    expect(textos[0]).toEndWith("Sobre o valor da câmera, já estou verificando e te retorno por aqui.");
    expect(agente()).toMatchObject({ pausado: true, chamou_operador: true });
    expect(agente().resumo).toStartWith("Falta responder: valor de mais uma câmera\nJá respondido ao cliente: boleto de 10/01/2027");
    expect(t.notifications).toHaveLength(1);
    expect(t.notifications[0].message).toContain("Falta responder: valor de mais uma câmera");
    expect(t.notifications[0].message).not.toContain("Linha digitável");
    expect(t.bot_auto_reply_log.at(-1)).toMatchObject({ outcome: "handoff" });
  });
  test("o aviso de espera já dado neste atendimento não segura a resposta parcial", async () => {
    await rodada([{ nome: "chamar_operador", input: PASSAGEM }], { estado: { aviso_espera_em: new Date(Date.now() - 1000).toISOString() } });
    expect(textos).toHaveLength(1);
    expect(textos[0]).toContain("Linha digitável: 123");
  });
  test("envio falhou: o operador lê que nada foi respondido", async () => {
    falharEnvio = true;
    await rodada([{ nome: "chamar_operador", input: PASSAGEM }]);
    expect(textos).toHaveLength(0);
    expect(agente().resumo).toStartWith("Atenção: nada foi respondido ainda.");
    expect(t.notifications[0].message).toContain("não recebeu mensagem agora");
  });
  test("roubo junto com outro pedido: a equipe recebe tudo, sem resposta parcial", async () => {
    await rodada([{ nome: "chamar_operador", input: PASSAGEM }], { texto: "roubaram minha moto, e me manda o boleto" });
    expect(textos).toHaveLength(1);
    expect(textos[0]).toContain("Só um minutinho");
    expect(agente().resumo).toStartWith("Atenção: nada foi respondido ainda.");
  });
  test("passagem comum, com um pedido só, fica como antes", async () => {
    await rodada([{ nome: "chamar_operador", input: { motivo: "Preço", resumo: "Quer o preço.", setor: "Comercial" } }], { texto: "quanto custa mais uma câmera?" });
    expect(textos[0]).toContain("Só um minutinho");
    expect(agente().resumo).toBe("Quer o preço.");
    expect(t.notifications[0].message).toContain('O cliente recebeu: "Só um minutinho');
  });
  test("na escuta nada é enviado, nem o PDF da nota; a simulação mostra a resposta e o que falta", async () => {
    await rodada([{ nome: "enviar_nota_fiscal" }, { nome: "chamar_operador", input: PASSAGEM }], { escuta: true });
    expect(textos).toHaveLength(0);
    expect(arquivos).toHaveLength(0);
    expect(t.notifications).toHaveLength(0);
    expect(t.zapi_messages.filter((m) => m.from_me)).toHaveLength(0);
    const log = t.bot_auto_reply_log.at(-1)!;
    expect(log.outcome).toBe("simulated");
    expect(log.reply_text).toStartWith("Responderia ao cliente: Claro, Maria.");
    expect(log.reply_text).toContain("Falta responder: valor de mais uma câmera");
  });
  test("com o robô ligado na conversa, a nota continua sendo enviada", async () => {
    await rodada([{ nome: "enviar_nota_fiscal" }, { nome: "responder", input: { texto: "Enviei a nota." } }], { texto: "me manda a nota fiscal" });
    expect(arquivos).toHaveLength(1);
    expect(textos).toHaveLength(1);
  });
});

describe("primeiro contato: cliente só cumprimentou, com o robô desligado na conversa", () => {
  const dia = { start_hour: "00:00", end_hour: "23:59", robo_simples_assuntos: ["cumprimento"] };
  const RealDate = Date;
  beforeEach(() => { Object.assign(t.bot_auto_reply_settings[0], dia); });
  /** Horário útil (terça, 29/12/2026, 15h em Brasília), para não depender do relógio de quem testa. */
  async function noExpediente(f: () => Promise<void>) {
    const base = RealDate.parse("2026-12-29T18:00:00Z") - RealDate.now();
    class D extends RealDate { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(RealDate.now() + base); } static now() { return RealDate.now() + base; } }
    (globalThis as any).Date = D;
    try { await f(); } finally { globalThis.Date = RealDate; }
  }
  const passo = async (texto: string | null, estado: Linha = {}) => {
    if (texto) t.zapi_messages.push({ chat_id: "c1", from_me: false, text: texto, created_at: new Date(Date.now() - 9000).toISOString() });
    const e = { ...(t.zapi_chats[0].bot_state?.agente ?? {}), pendente_ate: 1, ...estado };
    Object.assign(t.zapi_chats[0], { robo_ativo: false, bot_state: { agente: e } });
    await processarAgente("c1");
  };
  test("espera, cumprimenta, pergunta e passa para a pessoa responsável", () => noExpediente(async () => {
    respostasIa = [];
    await passo("Oi, boa tarde");
    expect(textos).toHaveLength(0); // primeiro espera o cliente terminar de escrever
    await passo(null);
    expect(textos).toHaveLength(1);
    expect(textos[0]).toMatch(/Boa tarde! .*(ajudar)\?$/);
    expect(agente()).toMatchObject({ pausado: true, chamou_operador: true, simples: ["cumprimento"], notificados: ["u1"] });
    expect(t.zapi_chats[0].robo_ativo).toBe(false);
    expect(t.notifications.map((n) => n.user_id)).toEqual(["u1"]);
    expect(t.notifications[0].message).toContain("Cliente só cumprimentou");
    expect(t.notifications[0].message).toContain(textos[0]);
    expect(t.bot_auto_reply_log.map((l) => l.outcome)).toEqual(["sent", "handoff"]);
  }));
  test("robô ligado sozinho pelo sistema também passa; ligado por uma pessoa, segue conduzindo", () => noExpediente(async () => {
    respostasIa = [];
    const ligado = async (texto: string | null, por: string | null) => {
      if (texto) t.zapi_messages.push({ chat_id: "c1", from_me: false, text: texto, created_at: new Date(Date.now() - 9000).toISOString() });
      Object.assign(t.zapi_chats[0], { robo_ativo: true, robo_ativo_por: por, bot_state: { agente: { ...(t.zapi_chats[0].bot_state?.agente ?? {}), pendente_ate: 1 } } });
      await processarAgente("c1");
    };
    await ligado("Boa tarde", null); await ligado(null, null);
    expect(textos).toHaveLength(1);
    expect(agente()).toMatchObject({ pausado: true, chamou_operador: true, simples: ["cumprimento"] });
    expect(t.notifications).toHaveLength(1);
    t.zapi_messages = []; t.zapi_chats[0].bot_state = {}; t.notifications = []; textos = [];
    await ligado("Boa tarde", "u9"); await ligado(null, "u9");
    expect(textos).toHaveLength(1);
    expect(agente().chamou_operador).toBeFalsy();
    expect(t.notifications).toHaveLength(0);
  }));
  test("quieto se o cliente já disse o que precisa, se é conversa interna ou com a chave desligada", () => noExpediente(async () => {
    const ia = () => { respostasIa = [{ nome: "chamar_operador", input: { motivo: "x", resumo: "", setor: "Atendimento" } }]; };
    ia(); await passo("Oi, quero agendar uma manutenção");
    expect(textos).toHaveLength(0);
    t.zapi_messages = []; t.zapi_chats[0].bot_state = {}; t.zapi_chats[0].interno = true;
    await passo("Oi"); await passo(null);
    expect(textos).toHaveLength(0);
    t.zapi_messages = []; t.zapi_chats[0].bot_state = {}; t.zapi_chats[0].interno = false; t.bot_auto_reply_settings[0].robo_simples_assuntos = [];
    await passo("Oi"); await passo(null);
    expect(textos).toHaveLength(0);
    respostasIa = [];
  }));
});

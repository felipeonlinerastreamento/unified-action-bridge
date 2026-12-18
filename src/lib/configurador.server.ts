/**
 * Configurador: envio de comandos por SMS aos rastreadores pela SMSMarket (API REST
 * https://api.smsmarket.com.br/webservice-rest/, Basic Auth com usuário e senha da conta).
 * Usuário e senha: variáveis SMSMARKET_USUARIO/SMSMARKET_SENHA ou integracoes_segredos (salvos pela tela, só o
 * servidor lê). Status e respostas chegam pelo webhook /api/public/hooks/configurador-sms?t=<token> e, como reserva,
 * pela rotina configurador-sms-status (pg_cron a cada 5 min) que consulta mt_id e mo_new.
 * Modo teste: o envio vira prévia em teste_envios e o SMS fica como falha "não enviado (modo teste)".
 */
import {
  aguardaRetorno, aplicarVariaveis, lerSaldo, dataSmsMarket, lerConsultaStatus, mesmoNumero, numeroParaSms, proximaSituacao,
  situacaoDoStatus, STATUS_SMSMARKET, type Situacao,
} from "./configurador";

const BASE = "https://api.smsmarket.com.br/webservice-rest";
const CHAVES = ["SMSMARKET_USUARIO", "SMSMARKET_SENHA"] as const;

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

let cache: { em: number; usuario: string | null; senha: string | null; origem: "ambiente" | "tela" | null } | null = null;

export async function credenciaisSms() {
  if (cache && Date.now() - cache.em < 60_000) return cache;
  const envU = process.env.SMSMARKET_USUARIO || null;
  const envS = process.env.SMSMARKET_SENHA || null;
  let salvo: Record<string, string> = {};
  try {
    const { data } = await (await adminDb()).from("integracoes_segredos").select("chave, valor").in("chave", CHAVES as unknown as string[]);
    salvo = Object.fromEntries((data ?? []).map((r: any) => [r.chave, r.valor]));
  } catch { /* sem tabela: só ambiente */ }
  const usuario = envU || salvo.SMSMARKET_USUARIO || null;
  const senha = envS || salvo.SMSMARKET_SENHA || null;
  cache = { em: Date.now(), usuario, senha, origem: envU && envS ? "ambiente" : usuario && senha ? "tela" : null };
  return cache;
}

export async function salvarCredenciaisSms(usuario: string, senha: string | null, userId: string) {
  const db = await adminDb();
  const agora = new Date().toISOString();
  const u = usuario.trim();
  if (!u) {
    await db.from("integracoes_segredos").delete().in("chave", CHAVES as unknown as string[]);
  } else {
    const linhas = [{ chave: "SMSMARKET_USUARIO", valor: u, updated_by: userId, updated_at: agora }];
    if (senha && senha.trim()) linhas.push({ chave: "SMSMARKET_SENHA", valor: senha.trim(), updated_by: userId, updated_at: agora });
    const { error } = await db.from("integracoes_segredos").upsert(linhas);
    if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
  }
  cache = null;
}

async function chamar(metodo: "GET" | "POST", caminho: string, params: Record<string, string | number>) {
  const c = await credenciaisSms();
  if (!c.usuario || !c.senha) throw new Error("Conta da SMSMarket não configurada (Configurador › Ajustes).");
  const auth = "Basic " + Buffer.from(`${c.usuario}:${c.senha}`).toString("base64");
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = metodo === "GET" ? `${BASE}/${caminho}?${qs}` : `${BASE}/${caminho}`;
  let r: Response;
  try {
    r = await fetch(url, {
      method: metodo,
      headers: { Authorization: auth, Accept: "application/json", ...(metodo === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: metodo === "POST" ? qs.toString() : undefined,
      signal: AbortSignal.timeout(25_000),
    });
  } catch (e) {
    const tempo = e instanceof Error && /timeout|abort/i.test(e.name + e.message);
    throw new Error(tempo ? "A SMSMarket não respondeu em 25 segundos" : "Sem comunicação com a SMSMarket (rede)");
  }
  const texto = await r.text();
  let json: any = null;
  try { json = JSON.parse(texto); } catch { /* texto */ }
  return { http: r.status, json, texto };
}

const ERROS_RESPOSTA: Record<string, string> = {
  "010": "Usuário ou senha da SMSMarket inválidos",
  "050": "Número vazio ou inválido",
  "070": "Mensagem rejeitada pela SMSMarket",
  "080": "Saldo insuficiente ou expirado na SMSMarket",
  "090": "Conta da SMSMarket bloqueada",
  "091": "A SMSMarket recusou o IP do servidor (marque \"Permitir livre acesso\" em Perfil › Webhook / API)",
  "100": "SMSMarket em manutenção",
};

export async function saldoSms(): Promise<{ sms: number | null; validade: string | null }> {
  const r = await chamar("GET", "balance", {});
  const codigo = r.json?.responseCode != null ? String(r.json.responseCode) : null;
  if (r.http === 401 || codigo === "010") throw new Error(ERROS_RESPOSTA["010"]);
  if (codigo && codigo !== "000" && ERROS_RESPOSTA[codigo]) throw new Error(ERROS_RESPOSTA[codigo]);
  if (r.http >= 400) throw new Error(`A SMSMarket respondeu com erro (HTTP ${r.http})`);
  // Guarda a resposta (só saldo/validade/códigos; nunca credenciais) para conferir o formato.
  try {
    await (await adminDb()).from("cfg_sms_config")
      .update({ saldo_resposta: r.json ?? { texto: r.texto.slice(0, 500), http: r.http }, saldo_resposta_em: new Date().toISOString() }).eq("id", 1);
  } catch { /* não bloqueia */ }
  if (!r.json) throw new Error("Resposta inesperada da SMSMarket ao consultar o saldo");
  if (r.json?.success === false) throw new Error(String(r.json?.responseDescription || "A SMSMarket recusou a consulta do saldo"));
  return lerSaldo(r.json);
}

/** Testa a conexão consultando o saldo e guarda o resultado (cfg_sms_config). Nunca lança. */
export async function testarConexao(): Promise<{ ok: boolean; erro: string | null; saldo: number | null; validade: string | null }> {
  const db = await adminDb();
  const agora = new Date().toISOString();
  try {
    const { sms, validade } = await saldoSms();
    await db.from("cfg_sms_config").update({ conexao_ok_em: agora, conexao_erro: null }).eq("id", 1);
    return { ok: true, erro: null, saldo: sms, validade };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    await db.from("cfg_sms_config").update({ conexao_erro: erro, conexao_erro_em: agora }).eq("id", 1);
    return { ok: false, erro, saldo: null, validade: null };
  }
}

/** Marca que um aviso válido chegou pelo webhook (mostra no painel que o cadastro na SMSMarket está certo). */
export async function marcarWebhookRecebido() {
  try { await (await adminDb()).from("cfg_sms_config").update({ webhook_recebido_em: new Date().toISOString() }).eq("id", 1); } catch { /* não bloqueia */ }
}

/** Datas da conexão guardadas e o último envio aceito. */
export async function historicoConexao() {
  const db = await adminDb();
  const { data } = await db.from("cfg_sms_config").select("conexao_ok_em, conexao_erro, conexao_erro_em, webhook_recebido_em").eq("id", 1).maybeSingle();
  const { data: ult } = await db.from("cfg_envios").select("enviado_em").not("enviado_em", "is", null).order("enviado_em", { ascending: false }).limit(1);
  return {
    okEm: (data as any)?.conexao_ok_em ?? null,
    webhookEm: (data as any)?.webhook_recebido_em ?? null,
    ultimoEnvioEm: (ult as any)?.[0]?.enviado_em ?? null,
  };
}

async function tipoSms(): Promise<number> {
  try {
    const { data } = await (await adminDb()).from("cfg_sms_config").select("tipo_sms").eq("id", 1).maybeSingle();
    const t = Number(data?.tipo_sms);
    return [0, 1, 2].includes(t) ? t : 2;
  } catch { return 2; }
}

async function cancelarSeguintes(db: any, sequenciaId: string, etapa: number, motivo: string) {
  await db.from("cfg_envios").update({ situacao: "falha", erro: motivo, agendado_para: null, updated_at: new Date().toISOString() })
    .eq("sequencia_id", sequenciaId).gt("etapa", etapa).eq("situacao", "pendente");
}

/**
 * Manda as etapas que já estão na hora (agendado_para <= agora), na ordem. Etapa aceita pela SMSMarket agenda a
 * seguinte da mesma sequência para daqui a `intervalo_segundos`; etapa que falha cancela as seguintes.
 * Conta/saldo/IP com problema param tudo (as que estavam na hora ficam como falha com o motivo). Service role.
 */
export async function processarFila(opts: { ids?: string[]; limite?: number } = {}) {
  const db = await adminDb();
  let q = db.from("cfg_envios").select("id, numero, conteudo, equipamento, sequencia_id, etapa, etapas, intervalo_segundos, modo_teste")
    .eq("situacao", "pendente").lte("agendado_para", new Date().toISOString()).order("agendado_para").order("etapa").limit(opts.limite ?? 300);
  if (opts.ids?.length) q = q.in("id", opts.ids);
  const { data: envios } = await q;
  const tipo = await tipoSms();
  let ok = 0, falhas = 0;
  let paraTudo: string | null = null;
  for (const e of (envios ?? []) as any[]) {
    const agora = new Date();
    // Outro processo pode ter pegado o mesmo registro: só segue quem trocar pendente → na_fila.
    const { data: peguei } = await db.from("cfg_envios").update({ situacao: "na_fila", updated_at: agora.toISOString() })
      .eq("id", e.id).eq("situacao", "pendente").select("id");
    if (!peguei?.length) continue;
    const falhar = async (msg: string) => {
      await db.from("cfg_envios").update({ situacao: "falha", erro: msg, agendado_para: null, updated_at: new Date().toISOString() }).eq("id", e.id);
      if (e.etapa < e.etapas) await cancelarSeguintes(db, e.sequencia_id, e.etapa, `Não enviado: a etapa ${e.etapa} falhou`);
      falhas++;
    };
    if (paraTudo) { await falhar(paraTudo); continue; }
    if (e.modo_teste) {
      const { registrarPrevia } = await import("./modo-teste.server");
      await registrarPrevia({ canal: "sms" as any, destino: e.numero, resumo: `SMS ${e.etapa}/${e.etapas} ao equipamento ${e.equipamento}`, conteudo: e.conteudo, bloqueado: true });
      await falhar("Não enviado: modo teste (prévia registrada)");
      continue;
    }
    try {
      const r = await chamar("POST", "send-single", { type: tipo, country_code: 55, number: e.numero, content: e.conteudo, campaign_id: e.id, timezone: "-03:00", concatenation: 1 });
      const codigo = String(r.json?.responseCode ?? "");
      if (r.json?.success === true || ["000", "001", "002"].includes(codigo)) {
        const iso = new Date().toISOString();
        await db.from("cfg_envios").update({
          sms_id: r.json?.id != null ? String(r.json.id) : null, enviado_em: iso, status_em: iso, agendado_para: null,
          status_codigo: -1, status_texto: STATUS_SMSMARKET[-1], erro: null, updated_at: iso,
        }).eq("id", e.id);
        if (e.etapa < e.etapas) {
          const proxima = new Date(Date.now() + (Number(e.intervalo_segundos) || 10) * 1000).toISOString();
          await db.from("cfg_envios").update({ agendado_para: proxima, updated_at: iso })
            .eq("sequencia_id", e.sequencia_id).eq("etapa", e.etapa + 1).eq("situacao", "pendente");
        }
        ok++;
      } else {
        const msg = ERROS_RESPOSTA[codigo] ?? (r.json?.responseDescription ? String(r.json.responseDescription) : `A SMSMarket respondeu ${r.http}`);
        if (["010", "080", "090", "091"].includes(codigo)) paraTudo = msg; // conta/IP/saldo: não adianta seguir
        await falhar(msg);
      }
    } catch (err) {
      await falhar(`Sem resposta da SMSMarket (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return { enviados: ok, falhas, erroGeral: paraTudo };
}

let filaRodando = false;

/**
 * Roda a fila em segundo plano enquanto houver etapa marcada para os próximos minutos (o servidor fica sempre no
 * ar). Se o servidor reiniciar, a rotina configurador-sms-fila (pg_cron, a cada minuto) retoma.
 */
export function rodarFilaEmSegundoPlano() {
  if (filaRodando) return;
  filaRodando = true;
  void (async () => {
    try {
      for (let volta = 0; volta < 2000; volta++) {
        await processarFila();
        const db = await adminDb();
        const { data } = await db.from("cfg_envios").select("agendado_para").eq("situacao", "pendente").not("agendado_para", "is", null)
          .order("agendado_para").limit(1).maybeSingle();
        if (!data?.agendado_para) break;
        const espera = new Date(data.agendado_para).getTime() - Date.now();
        if (espera > 5 * 60_000) break; // longe demais: a rotina do pg_cron pega
        await new Promise((r) => setTimeout(r, Math.max(500, Math.min(espera + 200, 30_000))));
      }
    } catch (e) {
      console.warn("[configurador] fila parou", e instanceof Error ? e.message : e);
    } finally {
      filaRodando = false;
    }
  })();
}

/** Aplica um aviso de status (webhook ou consulta) ao envio. Procura pelo campaign_id (= id do envio) ou pelo id da SMSMarket. */
export async function aplicarStatus(a: { campanha: string | null; smsId: string | null; status: number; data: string | null }) {
  const db = await adminDb();
  let q = db.from("cfg_envios").select("id, situacao, entregue_em").limit(1);
  const ehUuid = (s: string | null) => !!s && /^[0-9a-f-]{36}$/i.test(s);
  if (ehUuid(a.campanha)) q = q.eq("id", a.campanha);
  else if (a.smsId) q = q.eq("sms_id", a.smsId);
  else return false;
  const { data } = await q.maybeSingle();
  if (!data) return false;
  const nova = situacaoDoStatus(a.status);
  const situacao = proximaSituacao(data.situacao as Situacao, nova);
  const em = dataSmsMarket(a.data) ?? new Date().toISOString();
  const upd: Record<string, unknown> = { situacao, status_codigo: a.status, status_texto: STATUS_SMSMARKET[a.status] ?? `Status ${a.status}`, status_em: em, updated_at: new Date().toISOString() };
  if ((a.status === 1 || a.status === 2) && !data.entregue_em) upd.entregue_em = em;
  if (nova === "falha" && situacao === "falha") upd.erro = STATUS_SMSMARKET[a.status] ?? `Status ${a.status}`;
  await db.from("cfg_envios").update(upd).eq("id", data.id);
  return true;
}

/** Resposta do equipamento: liga ao envio pelo campaign_id ou, sem ele, ao último envio para o número (3 dias). */
export async function aplicarResposta(a: { campanha: string | null; numero: string | null; conteudo: string; data: string | null }) {
  const db = await adminDb();
  const em = dataSmsMarket(a.data) ?? new Date().toISOString();
  let alvo: any = null;
  if (a.campanha && /^[0-9a-f-]{36}$/i.test(a.campanha)) {
    alvo = (await db.from("cfg_envios").select("id, numero").eq("id", a.campanha).maybeSingle()).data;
  }
  if (!alvo && a.numero) {
    const num = numeroParaSms(a.numero);
    if (num) {
      const desde = new Date(Date.now() - 3 * 86400_000).toISOString();
      const { data } = await db.from("cfg_envios").select("id, numero").gte("created_at", desde).like("numero", `%${num.slice(-8)}`).order("created_at", { ascending: false }).limit(10);
      alvo = (data ?? []).find((x: any) => mesmoNumero(x.numero, num)) ?? null;
    }
  }
  if (!alvo) return false;
  await db.from("cfg_envios").update({
    situacao: "respondido", resposta: a.conteudo.slice(0, 2000), resposta_em: em, status_codigo: 4,
    status_texto: STATUS_SMSMARKET[4], status_em: em, updated_at: new Date().toISOString(),
  }).eq("id", alvo.id);
  return true;
}

/** Token do webhook (cfg_sms_config). */
export async function tokenWebhook(): Promise<string | null> {
  const { data } = await (await adminDb()).from("cfg_sms_config").select("webhook_token").eq("id", 1).maybeSingle();
  return data?.webhook_token ?? null;
}

/** Reserva para quando o webhook não chega: consulta o status dos envios abertos (até 3 dias) e as respostas novas. */
export async function conferirStatus() {
  const db = await adminDb();
  const desde = new Date(Date.now() - 3 * 86400_000).toISOString();
  const { data } = await db.from("cfg_envios").select("id, situacao").in("situacao", ["na_fila", "enviado"]).gte("created_at", desde).limit(500);
  const abertos = ((data ?? []) as any[]).filter((x) => aguardaRetorno(x.situacao));
  let atualizados = 0, respostas = 0;
  for (let i = 0; i < abertos.length; i += 100) {
    const lote = abertos.slice(i, i + 100).map((x) => x.id);
    const r = await chamar("GET", "mt_id", { campaign_id: lote.join(","), timezone: "-03:00" });
    for (const s of lerConsultaStatus(r.json)) {
      if (await aplicarStatus({ campanha: s.campanha, smsId: s.id, status: s.status, data: s.data })) atualizados++;
    }
  }
  try {
    const r = await chamar("GET", "mo_new", { type: 0, timezone: "-03:00" });
    const lista: any[] = Array.isArray(r.json) ? r.json : (["messages", "data", "result"].map((k) => r.json?.[k]).find(Array.isArray) ?? []);
    for (const m of lista) {
      const conteudo = String(m?.content ?? m?.message ?? "").trim();
      if (!conteudo) continue;
      if (await aplicarResposta({ campanha: m?.campaign_id != null ? String(m.campaign_id) : null, numero: m?.number ?? m?.phone ?? null, conteudo, data: m?.date ?? null })) respostas++;
    }
  } catch { /* respostas: segue no próximo */ }
  return { abertos: abertos.length, atualizados, respostas };
}

export { aplicarVariaveis };

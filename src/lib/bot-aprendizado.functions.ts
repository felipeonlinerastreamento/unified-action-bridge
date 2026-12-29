import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { montarTranscricao, temConteudoParaAuditar } from "./auditoria-qualidade";
import { PACOTES, SEPARADOR_VARIACOES, chaveIntencao, conversaInterna, juntarSugestao, nomeDaEmpresa, lerPares, lerReescrita, promptAprendizado, promptReescrita, type TextoParaReescrever } from "./bot-aprendizado";

const db = supabaseAdmin as any;

async function exigirGestao(context: any) {
  const { data } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).in("role", ["admin", "gestor"]).limit(1);
  if (!data?.length) throw new Error("Acesso restrito a administradores e gestores.");
}

/** Técnicos, fornecedores e equipe (pelo final do telefone): conversas internas, que não ensinam o robô (23/12). */
async function contatosInternos(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const por = (fone: unknown, motivo: string) => {
    const d = String(fone ?? "").replace(/\D/g, "");
    if (d.length >= 8 && !mapa.has(d.slice(-8))) mapa.set(d.slice(-8), motivo);
  };
  const [tec, forn, equipe] = await Promise.all([
    db.from("chat_technicians").select("phone, contact_phone").limit(2000),
    db.from("purchase_supplier_contacts").select("phone").limit(2000),
    db.from("rh_colaboradores").select("telefone").not("telefone", "is", null).is("data_desligamento", null).limit(2000),
  ]);
  for (const t of (tec.data ?? []) as any[]) { por(t.phone, "técnico cadastrado"); por(t.contact_phone, "técnico cadastrado"); }
  for (const f of (forn.data ?? []) as any[]) por(f.phone, "fornecedor");
  for (const u of (equipe.data ?? []) as any[]) por(u.telefone, "equipe interna");
  return mapa;
}

/** Lê conversas finalizadas ainda não analisadas e transforma em sugestões de resposta para aprovação. */
export async function aprenderComConversas(dias: number, limite: number) {
  const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
  if (!iaConfigurada()) throw new Error("IA não configurada no servidor (ANTHROPIC_API_KEY).");
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  const { data: chats, error } = await db.from("zapi_chats").select("id, closed_at, channel_id, phone, teste_instalacao_ativo")
    .eq("status", "finalizado").gte("closed_at", desde).order("closed_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const ids = (chats ?? []).map((c: any) => c.id);
  const { data: feitas } = ids.length ? await db.from("bot_aprendizado_conversas").select("chat_id, encerrada_em").in("chat_id", ids) : { data: [] };
  const ja = new Set((feitas ?? []).map((f: any) => `${f.chat_id}:${new Date(f.encerrada_em).toISOString()}`));
  const fila = (chats ?? []).filter((c: any) => c.closed_at && !ja.has(`${c.id}:${new Date(c.closed_at).toISOString()}`));

  const { data: cfgEscrita } = await db.from("bot_auto_reply_settings").select("padrao_escrita").order("created_at", { ascending: true }).limit(1).maybeSingle();
  const padraoEscrita = (cfgEscrita as any)?.padrao_escrita ?? null;
  const r = { analisadas: 0, pares: 0, novas: 0, internas: 0, restantes: 0, erros: 0, ultimoErro: null as string | null };
  const { data: canais } = await db.from("channels").select("id, empresa");
  const empresaDoCanal = new Map<string, string>(((canais ?? []) as any[]).map((c) => [c.id, nomeDaEmpresa(c.empresa)]));
  const internos = await contatosInternos();
  const inicio = Date.now();
  for (const c of fila) {
    if (r.analisadas >= limite || Date.now() - inicio > 50_000) { r.restantes++; continue; }
    const empresa = empresaDoCanal.get(c.channel_id) ?? nomeDaEmpresa(null);
    // Conversa com técnico, fornecedor ou equipe não ensina o robô (23/12).
    if (conversaInterna(c, internos)) {
      await db.from("bot_aprendizado_conversas").upsert({ chat_id: c.id, encerrada_em: c.closed_at, pares: 0 }, { onConflict: "chat_id,encerrada_em" });
      r.analisadas++; r.internas++;
      continue;
    }
    const de = new Date(Date.parse(c.closed_at) - 48 * 3_600_000).toISOString();
    const { data: msgs } = await db.from("zapi_messages")
      .select("from_me, text, transcricao, created_at, media_type, is_whisper, is_bot_message")
      .eq("chat_id", c.id).gte("created_at", de).lte("created_at", c.closed_at).order("created_at", { ascending: true }).limit(300);
    const lista = (msgs ?? []).map((m: any) => ({ ...m, text: m.text || (m.transcricao ? `(áudio) ${m.transcricao}` : null) }));
    let pares = 0;
    if (temConteudoParaAuditar(lista)) {
      const { data: existentes } = await db.from("bot_aprendizado_sugestoes").select("pacote, intencao").eq("empresa", empresa).order("ocorrencias", { ascending: false }).limit(150);
      const ia = await iaChat({
        recurso: "robo_aprendizado",
        nivel: "rapido", json: true, maxTokens: 2500,
        mensagens: [{ role: "system", content: promptAprendizado(existentes ?? [], padraoEscrita) }, { role: "user", content: montarTranscricao(lista) }],
      });
      if (!ia.ok) { r.erros++; r.ultimoErro = ia.erro ?? "Falha na IA."; continue; }
      for (const p of lerPares(ia.texto)) {
        const chave = chaveIntencao(p.intencao);
        const { data: atual } = await db.from("bot_aprendizado_sugestoes").select("*").eq("empresa", empresa).eq("pacote", p.pacote).eq("chave", chave).maybeSingle();
        if (atual) {
          const j = juntarSugestao({ ...atual, exemplos_cliente: atual.exemplos_cliente ?? [], palavras_chave: atual.palavras_chave ?? [], respostas: atual.respostas ?? [] }, p);
          await db.from("bot_aprendizado_sugestoes").update({ ...j, ultima_conversa: c.id, produto_relacionado: atual.produto_relacionado || p.produto_relacionado, atualizado_em: new Date().toISOString() }).eq("id", atual.id);
        } else {
          await db.from("bot_aprendizado_sugestoes").insert({
            empresa, pacote: p.pacote, intencao: p.intencao, chave, exemplos_cliente: [p.pergunta_cliente], resposta_operador: p.resposta_operador,
            respostas: p.respostas_sugeridas, palavras_chave: p.palavras_chave, produto_relacionado: p.produto_relacionado,
            setor: PACOTES.find((x) => x.id === p.pacote)?.setor ?? null, ultima_conversa: c.id,
          });
          r.novas++;
        }
        pares++;
      }
    }
    await db.from("bot_aprendizado_conversas").upsert({ chat_id: c.id, encerrada_em: c.closed_at, pares }, { onConflict: "chat_id,encerrada_em" });
    r.analisadas++; r.pares += pares;
  }
  return r;
}

export const aprenderComConversasFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ dias: z.number().int().min(1).max(60).default(7), limite: z.number().int().min(1).max(20).default(10) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await exigirGestao(context);
    return aprenderComConversas(data.dias, data.limite);
  });

/** Aprovar (vira assunto do robô, com as versões de resposta) ou descartar uma sugestão. */
export const decidirSugestaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    acao: z.enum(["aprovar", "descartar", "reabrir"]),
    intencao: z.string().min(2).max(80).optional(),
    respostas: z.array(z.string().min(2).max(1000)).min(1).max(5).optional(),
    palavras_chave: z.array(z.string().min(1).max(60)).max(30).optional(),
    setor: z.string().max(80).nullable().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await exigirGestao(context);
    const { data: s } = await db.from("bot_aprendizado_sugestoes").select("*").eq("id", data.id).maybeSingle();
    if (!s) throw new Error("Sugestão não encontrada.");
    const agora = new Date().toISOString();
    if (data.acao !== "aprovar") {
      await db.from("bot_aprendizado_sugestoes").update({ status: data.acao === "descartar" ? "descartada" : "pendente", decidido_por: context.userId, decidido_em: agora }).eq("id", s.id);
      return { ok: true };
    }
    const intencao = data.intencao ?? s.intencao;
    const respostas = data.respostas ?? s.respostas ?? [];
    const palavras = data.palavras_chave ?? s.palavras_chave ?? [];
    if (!respostas.length) throw new Error("Escreva pelo menos uma resposta.");
    if (!palavras.length) throw new Error("Informe pelo menos uma palavra-chave.");
    const regra = {
      name: intencao, keywords: palavras, reply_text: respostas.join(SEPARADOR_VARIACOES),
      target_sector: data.setor !== undefined ? data.setor : s.setor, pacote: s.pacote, empresa: nomeDaEmpresa(s.empresa), is_enabled: true, priority: 100, updated_by: context.userId,
    };
    let regraId = s.regra_id as string | null;
    if (regraId) {
      const { error } = await db.from("bot_auto_reply_rules").update(regra).eq("id", regraId);
      if (error) throw new Error(error.message);
    } else {
      const { data: nova, error } = await db.from("bot_auto_reply_rules").insert({ ...regra, created_by: context.userId }).select("id").single();
      if (error) throw new Error(error.message);
      regraId = nova.id;
    }
    await db.from("bot_aprendizado_sugestoes").update({
      status: "aprovada", regra_id: regraId, intencao, respostas, palavras_chave: palavras, setor: regra.target_sector,
      decidido_por: context.userId, decidido_em: agora, atualizado_em: agora,
    }).eq("id", s.id);
    return { ok: true, regraId };
  });


/** Reescreve as respostas atuais (assuntos ligados e resposta padrão) no padrão de escrita. Não grava: devolve antes/depois. */
export const reescreverNoPadraoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirGestao(context);
    const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
    if (!iaConfigurada()) throw new Error("IA não configurada no servidor (ANTHROPIC_API_KEY).");
    const [{ data: cfg }, { data: regras }] = await Promise.all([
      db.from("bot_auto_reply_settings").select("id, padrao_escrita, fallback_text").order("created_at", { ascending: true }).limit(1).maybeSingle(),
      db.from("bot_auto_reply_rules").select("id, name, reply_text, reply_text_complete").eq("is_enabled", true).order("priority", { ascending: false }),
    ]);
    const textos: TextoParaReescrever[] = [];
    for (const r of regras ?? []) {
      if (r.reply_text?.trim()) textos.push({ id: r.id, campo: "reply_text", assunto: r.name, texto: r.reply_text });
      if (r.reply_text_complete?.trim()) textos.push({ id: r.id, campo: "reply_text_complete", assunto: `${r.name} (dado já veio)`, texto: r.reply_text_complete });
    }
    if (cfg?.fallback_text?.trim()) textos.push({ id: cfg.id, campo: "fallback_text", assunto: "Resposta quando não ficar claro", texto: cfg.fallback_text });
    const propostas: (TextoParaReescrever & { novo: string })[] = [];
    // Em blocos de 15 para a resposta da IA não ficar grande demais.
    for (let i = 0; i < textos.length; i += 15) {
      const bloco = textos.slice(i, i + 15);
      const ia = await iaChat({
        recurso: "robo_aprendizado",
        nivel: "rapido", json: true, maxTokens: 4000,
        mensagens: [
          { role: "system", content: promptReescrita(cfg?.padrao_escrita) },
          { role: "user", content: JSON.stringify({ itens: bloco.map((t, n) => ({ n: n + 1, assunto: t.assunto, texto: t.texto })) }) },
        ],
      });
      if (!ia.ok) throw new Error(ia.erro ?? "Falha na IA.");
      propostas.push(...lerReescrita(ia.texto, bloco));
    }
    return { total: textos.length, propostas };
  });

/** Grava as reescritas aprovadas. */
export const aplicarReescritaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    itens: z.array(z.object({
      id: z.string().uuid(),
      campo: z.enum(["reply_text", "reply_text_complete", "fallback_text"]),
      texto: z.string().trim().min(1).max(1500),
    })).min(1).max(200),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await exigirGestao(context);
    let gravados = 0;
    for (const it of data.itens) {
      const tabela = it.campo === "fallback_text" ? "bot_auto_reply_settings" : "bot_auto_reply_rules";
      const { error } = await db.from(tabela).update({ [it.campo]: it.texto }).eq("id", it.id);
      if (error) throw new Error(error.message);
      gravados++;
    }
    return { gravados };
  });

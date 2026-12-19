import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  CRITERIOS_PADRAO, entraNaAmostra, lerResultadoAuditoria, montarTranscricao, promptAuditoria, temConteudoParaAuditar,
  type Criterio,
} from "./auditoria-qualidade";

async function exigirGestao(context: any) {
  const { data } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).in("role", ["admin", "gestor"]).limit(1);
  if (!data?.length) throw new Error("Acesso restrito a administradores e gestores.");
}

const db = supabaseAdmin as any;

/**
 * Audita conversas finalizadas no período (mais recentes primeiro), até `limite`, que ainda não foram auditadas.
 * Respeita setores e percentual da configuração. Nada é enviado ao cliente.
 */
export const auditarConversasFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ dias: z.number().int().min(1).max(30).default(1), limite: z.number().int().min(1).max(30).default(15) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await exigirGestao(context);
    const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
    if (!iaConfigurada()) throw new Error("IA não configurada no servidor (ANTHROPIC_API_KEY).");
    const { data: cfg } = await db.from("auditoria_qualidade_config").select("*").eq("id", 1).maybeSingle();
    const criterios: Criterio[] = Array.isArray(cfg?.criterios) && cfg.criterios.length ? cfg.criterios : CRITERIOS_PADRAO;
    const setores: string[] = cfg?.setores ?? [];
    const percentual: number = cfg?.percentual ?? 100;
    const desde = new Date(Date.now() - data.dias * 86_400_000).toISOString();

    let q = db.from("zapi_chats")
      .select("id, closed_at, closed_by_user_id, assigned_to, sector_name, contact_name")
      .eq("status", "finalizado").gte("closed_at", desde).order("closed_at", { ascending: false }).limit(400);
    if (setores.length) q = q.in("sector_name", setores);
    const { data: chats, error } = await q;
    if (error) throw new Error(error.message);

    const candidatos = (chats ?? []).filter((c: any) => c.closed_at && entraNaAmostra(`${c.id}:${c.closed_at}`, percentual));
    const { data: feitas } = candidatos.length
      ? await db.from("auditoria_qualidade").select("chat_id, encerrada_em").in("chat_id", candidatos.map((c: any) => c.id))
      : { data: [] };
    const ja = new Set((feitas ?? []).map((f: any) => `${f.chat_id}:${new Date(f.encerrada_em).toISOString()}`));
    const fila = candidatos.filter((c: any) => !ja.has(`${c.id}:${new Date(c.closed_at).toISOString()}`));

    const resultado = { auditadas: 0, semConteudo: 0, erros: 0, restantes: 0, ultimoErro: null as string | null };
    const inicio = Date.now();
    for (const c of fila) {
      if (resultado.auditadas >= data.limite || Date.now() - inicio > 50_000) { resultado.restantes++; continue; }
      // Mensagens do atendimento: das 48 h antes do encerramento até o encerramento.
      const ate = c.closed_at;
      const de = new Date(Date.parse(ate) - 48 * 3_600_000).toISOString();
      const { data: msgs } = await db.from("zapi_messages")
        .select("from_me, text, created_at, media_type, is_whisper, is_bot_message")
        .eq("chat_id", c.id).gte("created_at", de).lte("created_at", ate)
        .order("created_at", { ascending: true }).limit(300);
      if (!temConteudoParaAuditar(msgs ?? [])) { resultado.semConteudo++; continue; }
      const ia = await iaChat({
        recurso: "auditoria_qualidade",
        nivel: "rapido",
        json: true,
        maxTokens: 900,
        mensagens: [
          { role: "system", content: promptAuditoria(criterios, cfg?.instrucoes) },
          { role: "user", content: montarTranscricao(msgs ?? []) },
        ],
      });
      const r = ia.ok ? lerResultadoAuditoria(ia.texto, criterios) : null;
      if (!r) { resultado.erros++; resultado.ultimoErro = ia.erro ?? "Resposta da IA ilegível."; continue; }
      const { error: e2 } = await db.from("auditoria_qualidade").insert({
        chat_id: c.id, encerrada_em: c.closed_at, operador_id: c.closed_by_user_id ?? c.assigned_to ?? null,
        setor: c.sector_name ?? null, contato: c.contact_name ?? null,
        nota: r.nota, notas: r.notas, resumo: r.resumo, pontos: r.pontos, mensagens: (msgs ?? []).length,
        modelo: ia.modelo, tokens_entrada: ia.entrada, tokens_saida: ia.saida,
      });
      if (e2 && !/duplicate key/.test(e2.message)) { resultado.erros++; resultado.ultimoErro = e2.message; continue; }
      resultado.auditadas++;
    }
    return resultado;
  });

/** Trecho da conversa auditada (para o gestor conferir a avaliação). */
export const conversaAuditadaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid(), encerradaEm: z.string() }).parse(d))
  .handler(async ({ data, context }) => {
    await exigirGestao(context);
    const de = new Date(Date.parse(data.encerradaEm) - 48 * 3_600_000).toISOString();
    const { data: msgs } = await db.from("zapi_messages")
      .select("from_me, text, created_at, media_type, is_whisper, is_bot_message")
      .eq("chat_id", data.chatId).gte("created_at", de).lte("created_at", data.encerradaEm)
      .order("created_at", { ascending: true }).limit(300);
    return { texto: montarTranscricao(msgs ?? [], 30_000) };
  });

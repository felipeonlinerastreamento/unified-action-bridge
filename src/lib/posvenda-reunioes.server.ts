/**
 * Importa as reuniões do tl;dv salvas na pasta do Google Drive (rotina diária às 07:10 ou botão).
 * Cada arquivo novo vira uma linha de crm_posvenda_reunioes; a IA tira resumo/pendências e a
 * reunião é ligada ao cliente da carteira quando dá para reconhecer (regras em posvenda-reunioes.ts).
 * Ligada ao cliente, também entra como contato (canal "Reunião online") no histórico do pós-venda.
 */
import { hojeSP } from "@/lib/finance";
import {
  INSTRUCOES_IA_REUNIAO, extrairEmails, lerAnaliseIa, resumoDoContato, tituloDoArquivo, vincularReuniao,
  type ClienteParaVinculo, type Pendencia,
} from "@/lib/posvenda-reunioes";

const POR_RODADA = 25;
const TEMPO_MAX_MS = 240_000;

async function adminDb(): Promise<any> {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** Clientes ativos da carteira com os e-mails cadastrados na empresa (Empresas › e-mails e contatos). */
export async function clientesParaVinculo(db: any): Promise<ClienteParaVinculo[]> {
  const carteira: any[] = [];
  for (let i = 0; i < 20_000; i += 1000) {
    const { data, error } = await db.from("crm_posvenda_carteira").select("id, nome, documento").eq("ativo", true).range(i, i + 999);
    if (error) throw new Error(error.message);
    carteira.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const empresas: any[] = [];
  for (let i = 0; i < 20_000; i += 1000) {
    const { data, error } = await db.from("companies").select("cnpj, emails, contacts").range(i, i + 999);
    if (error) throw new Error(error.message);
    empresas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const emailsPorDoc = new Map<string, string[]>();
  for (const e of empresas) {
    const doc = soDigitos(e.cnpj);
    if (!doc) continue;
    const lista = [...(Array.isArray(e.emails) ? e.emails : [])];
    for (const c of Array.isArray(e.contacts) ? e.contacts : []) if (c?.email) lista.push(String(c.email));
    emailsPorDoc.set(doc, [...(emailsPorDoc.get(doc) ?? []), ...lista.map(String)]);
  }
  return carteira.map((c) => ({ carteiraId: c.id, nome: c.nome, emails: emailsPorDoc.get(soDigitos(c.documento)) ?? [] }));
}

/** Registra a reunião como contato do pós-venda (atualiza último/próximo contato pelo gatilho da tabela). */
export async function registrarContatoDaReuniao(db: any, r: { id: string; carteira_id: string; titulo: string; resumo: string | null; pendencias: Pendencia[]; realizada_em: string | null }, userId: string | null) {
  const data = r.realizada_em ? hojeSP(new Date(r.realizada_em)) : hojeSP();
  const { data: contato, error } = await db.from("crm_posvenda_contatos").insert({
    carteira_id: r.carteira_id,
    data,
    canal: "reuniao",
    roteiro: "revisao",
    resultado: "realizado",
    resumo: resumoDoContato(r.titulo, r.resumo ?? "", r.pendencias),
    proximo_passo: r.pendencias.find((p) => !p.feita)?.texto ?? null,
    user_id: userId,
  }).select("id").single();
  if (error) throw new Error(`Contato do pós-venda: ${error.message}`);
  await db.from("crm_posvenda_reunioes").update({ contato_id: contato.id }).eq("id", r.id);
  return contato.id as string;
}

async function analisar(texto: string): Promise<{ resumo: string; pendencias: Pendencia[]; emails: string[]; erro: string | null }> {
  const { iaConfigurada, iaTexto } = await import("@/lib/ia.server");
  if (!iaConfigurada()) return { resumo: texto.slice(0, 1500), pendencias: [], emails: [], erro: "IA não configurada: resumo é o início do documento." };
  try {
    const resposta = await iaTexto({
      recurso: "posvenda_reunioes",
      nivel: "rapido",
      modeloLovable: "google/gemini-2.5-flash",
      instrucoes: INSTRUCOES_IA_REUNIAO,
      entrada: texto.slice(0, 60_000),
      maxTokens: 2000,
    });
    return { ...lerAnaliseIa(resposta), erro: null };
  } catch (e: any) {
    return { resumo: texto.slice(0, 1500), pendencias: [], emails: [], erro: `IA falhou: ${String(e?.message ?? e).slice(0, 200)}` };
  }
}

export type ResultadoImportacao = { ok: boolean; erro?: string; novas: number; vinculadas: number; aVincular: number; restantes: number };

export async function importarReunioesTldv(): Promise<ResultadoImportacao> {
  const inicio = Date.now();
  const db = await adminDb();
  const { data: cfg } = await db.from("crm_posvenda_reunioes_config").select("*").eq("id", 1).maybeSingle();
  const salvar = async (res: ResultadoImportacao) => {
    await db.from("crm_posvenda_reunioes_config").update({
      ultima_leitura_em: new Date().toISOString(),
      ultimo_resultado: res,
      ultimo_erro: res.ok ? null : res.erro ?? null,
    }).eq("id", 1);
    return res;
  };
  if (!cfg?.drive_pasta_id) return { ok: false, erro: "Pasta do Drive não configurada.", novas: 0, vinculadas: 0, aVincular: 0, restantes: 0 };

  try {
    const { listarArquivosPasta, textoDoArquivo } = await import("@/lib/google-drive-leitura.server");
    const arquivos = await listarArquivosPasta(cfg.drive_pasta_id);
    const jaTem = new Set<string>();
    for (let i = 0; i < arquivos.length; i += 100) {
      const ids = arquivos.slice(i, i + 100).map((a) => a.id);
      const { data } = await db.from("crm_posvenda_reunioes").select("drive_file_id").in("drive_file_id", ids);
      for (const r of data ?? []) jaTem.add(r.drive_file_id);
    }
    const novos = arquivos.filter((a) => !jaTem.has(a.id));
    const res: ResultadoImportacao = { ok: true, novas: 0, vinculadas: 0, aVincular: 0, restantes: novos.length };
    if (!novos.length) return salvar(res);

    const clientes = await clientesParaVinculo(db);
    for (const arq of novos.slice(0, POR_RODADA)) {
      if (Date.now() - inicio > TEMPO_MAX_MS) break;
      const titulo = tituloDoArquivo(arq.name);
      const realizada = arq.createdTime || arq.modifiedTime || null;
      let texto: string | null = null;
      let erro: string | null = null;
      try { texto = await textoDoArquivo(arq); } catch (e: any) { erro = String(e?.message ?? e).slice(0, 300); }
      if (texto === null && !erro) erro = `Formato não lido automaticamente (${arq.mimeType}).`;

      const analise = texto ? await analisar(texto) : { resumo: "", pendencias: [] as Pendencia[], emails: [] as string[], erro: null };
      const emails = Array.from(new Set([...extrairEmails(texto ?? ""), ...analise.emails]));
      const v = vincularReuniao({ titulo, emails }, clientes);

      const { data: linha, error } = await db.from("crm_posvenda_reunioes").insert({
        drive_file_id: arq.id,
        drive_url: arq.webViewLink || `https://drive.google.com/file/d/${arq.id}/view`,
        titulo,
        realizada_em: realizada,
        participantes: emails,
        resumo: analise.resumo || null,
        transcricao: texto,
        pendencias: analise.pendencias,
        carteira_id: v.carteiraId,
        status: v.carteiraId ? "vinculada" : "a_vincular",
        vinculo: v.como,
        vinculo_detalhe: v.detalhe,
        vinculada_em: v.carteiraId ? new Date().toISOString() : null,
        analise_erro: erro || analise.erro,
      }).select("id").single();
      if (error) {
        if (String(error.code) === "23505") continue; // outra rodada já gravou
        throw new Error(error.message);
      }
      res.novas += 1;
      res.restantes -= 1;
      if (v.carteiraId) {
        res.vinculadas += 1;
        try {
          await registrarContatoDaReuniao(db, { id: linha.id, carteira_id: v.carteiraId, titulo, resumo: analise.resumo, pendencias: analise.pendencias, realizada_em: realizada }, null);
        } catch (e) { console.error("[reunioes] contato", e); }
      } else {
        res.aVincular += 1;
      }
    }
    return salvar(res);
  } catch (e: any) {
    return salvar({ ok: false, erro: String(e?.message ?? e).slice(0, 500), novas: 0, vinculadas: 0, aVincular: 0, restantes: 0 });
  }
}

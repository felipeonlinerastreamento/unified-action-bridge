/**
 * Frota nas plataformas de rastreamento para o Reconnect e Relatórios › Rastreamento (só servidor, só leitura).
 * As chamadas e as credenciais são as do teste de instalação (teste-instalacao.server.ts: SYSTEMSAT_*,
 * YUV_TOKEN em Configurações › Integrações); aqui ficam o cache da lista, a foto diária para a
 * evolução e o registro dos testes feitos na finalização da Central.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { achatar } from "@/lib/systemsat";
import { fotoDoDia, lerData, normalizarPosicao, normalizarPonto, veredito, PLATAFORMAS, type Plataforma, type PosicaoRastreio, type PontoHistorico } from "./rastreio";
import { todaySP } from "./reconnect";

const db: any = supabaseAdmin;

const cacheLista = new Map<Plataforma, { em: number; posicoes: PosicaoRastreio[] }>();
const VALIDADE_CACHE_MS = 90_000;

/** YUV: a data da última comunicação vem em campos com nomes variados (mesma busca do teste de instalação). */
function posicaoYuv(raw: Record<string, unknown>): PosicaoRastreio {
  const p = normalizarPosicao("yuv", raw);
  const placa = `${String(raw.assetIdentifier ?? "")} ${String(raw.assetPrefix ?? "")}`.trim();
  if (placa && !p.identificador) p.identificador = placa;
  if (!p.ultimaComunicacao) {
    for (const [k, v] of achatar(raw)) {
      if (/last|ultim/i.test(k) && /heart|comm|posit|signal|update|gps/i.test(k)) {
        const d = lerData(v, "Z"); // YUV: UTC sem "Z"
        if (d) { p.ultimaComunicacao = d; break; }
      }
    }
  }
  return p;
}

/** Unidades de uma plataforma, padronizadas (cache curto: Reconnect e relatórios reusam). */
export async function posicoesDaPlataforma(p: Plataforma, forcar = false): Promise<PosicaoRastreio[]> {
  const c = cacheLista.get(p);
  if (!forcar && c && Date.now() - c.em < VALIDADE_CACHE_MS) return c.posicoes;
  const { unidadesSystemsat, dispositivosYuvTodos } = await import("@/lib/teste-instalacao.server");
  const posicoes = p === "systemsat"
    ? (await unidadesSystemsat()).map((r) => normalizarPosicao("systemsat", r))
    : (await dispositivosYuvTodos()).map(posicaoYuv);
  cacheLista.set(p, { em: Date.now(), posicoes });
  void gravarFoto(p, posicoes);
  return posicoes;
}

/** Plataformas configuradas no teste de instalação (Systemsat, YUV). */
export async function plataformasConfiguradas(): Promise<Plataforma[]> {
  const { configTesteInstalacao } = await import("@/lib/teste-instalacao.server");
  const cfg = await configTesteInstalacao();
  return PLATAFORMAS.filter((p) => (p === "systemsat" ? !!cfg.systemsat : !!cfg.yuvToken));
}

/** Posições das plataformas configuradas; uma falha não derruba a outra. */
export async function todasPosicoes(opcoes: { forcar?: boolean } = {}) {
  const alvo = await plataformasConfiguradas();
  const resultados = await Promise.allSettled(alvo.map((p) => posicoesDaPlataforma(p, opcoes.forcar)));
  const posicoes: PosicaoRastreio[] = [];
  const erros: { plataforma: Plataforma; erro: string }[] = [];
  resultados.forEach((r, i) => {
    if (r.status === "fulfilled") posicoes.push(...r.value);
    else erros.push({ plataforma: alvo[i], erro: r.reason instanceof Error ? r.reason.message : String(r.reason) });
  });
  return { posicoes, erros, configuradas: alvo };
}

/** Uma linha por dia e plataforma com as faixas de comunicação (evolução). Nunca derruba a consulta. */
async function gravarFoto(p: Plataforma, posicoes: PosicaoRastreio[]) {
  try {
    if (!posicoes.length) return;
    await db.from("rastreio_fotos").upsert({ dia: todaySP(), ...fotoDoDia(posicoes, p), atualizado_em: new Date().toISOString() }, { onConflict: "dia,plataforma" });
  } catch (e) {
    console.error("[rastreio] foto do dia", e instanceof Error ? e.message : e);
  }
}

/** Registra um teste do técnico (finalização da Central ou robô) para o relatório Testes do técnico. */
export async function registrarTeste(t: {
  origem?: "finalizacao" | "robo";
  consulta: string; plataforma: string | null; placa: string | null; equipamento: string | null; veredito: string;
  ultimaComunicacao: string | null; minutos: number | null; ignicao: boolean | null; texto: string;
  tecnico?: string | null; ticketId?: string | null; chatId?: string | null; criadoPor?: string | null;
}) {
  try {
    await db.from("rastreio_testes").insert({
      consulta: t.consulta.slice(0, 80), plataforma: t.plataforma, placa: t.placa, equipamento: t.equipamento, veredito: t.veredito,
      ultima_comunicacao: t.ultimaComunicacao, minutos_atraso: t.minutos, ignicao: t.ignicao, texto: t.texto.slice(0, 4000),
      origem: t.origem ?? "finalizacao", tecnico: t.tecnico ?? null, ticket_id: t.ticketId ?? null, chat_id: t.chatId ?? null, criado_por: t.criadoPor ?? null,
    });
  } catch (e) {
    console.error("[rastreio] registrar teste", e instanceof Error ? e.message : e);
  }
}

/** Teste feito pelo robô (teste de instalação): grava com o mesmo formato da finalização. */
export async function registrarTesteDoRobo(r: import("@/lib/teste-instalacao").ResultadoTeste, texto: string, tecnico: string | null, chatId: string) {
  const ras = r.rastreador;
  const min = ras?.ultimaEm ? Math.max(0, Math.floor((Date.now() - Date.parse(ras.ultimaEm)) / 60_000)) : null;
  const vered = ras ? veredito({ ultimaComunicacao: ras.ultimaEm } as PosicaoRastreio).veredito : r.semPosicao ? "sem_comunicacao" : r.erroRastreador ? "erro" : "nao_encontrado";
  await registrarTeste({
    origem: "robo", consulta: [r.placa, r.equipamento].filter(Boolean).join(" / ") || "?",
    plataforma: ras?.plataforma === "YUV" ? "yuv" : ras?.plataforma === "Systemsat" ? "systemsat" : null,
    placa: r.placa, equipamento: r.equipamento, veredito: vered, ultimaComunicacao: ras?.ultimaEm ?? null, minutos: min,
    ignicao: ras?.ignicao ?? null, texto, tecnico, chatId,
  });
}

/** Histórico de posições da placa na Systemsat. A YUV não tem histórico de posições na API usada hoje. */
export async function historicoDaPlaca(placa: string, inicio: Date, fim: Date): Promise<{ pontos: PontoHistorico[]; brutos: number }> {
  const { historicoSystemsat } = await import("@/lib/teste-instalacao.server");
  const brutos = await historicoSystemsat(placa, inicio, fim);
  return { pontos: brutos.map(normalizarPonto).filter((x): x is PontoHistorico => !!x), brutos: brutos.length };
}

import type { ToolContext } from "@lovable.dev/mcp-js";
import { chaveSerie } from "../../disponibilidade";
import { mesmaSerie } from "../../estoque-conector";
import { clienteComMenu } from "./permissao";

/** Cliente do usuário conectado, só com o menu Estoque liberado. */
export const clienteEstoque = (ctx: ToolContext) => clienteComMenu(ctx, "estoque");

/** Texto seguro para filtros ilike/or do PostgREST (sem vírgula, parênteses, curingas). */
export function textoFiltro(s: unknown): string {
  return String(s ?? "").replace(/[,()*%\\:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Nome do usuário conectado (vai para o Seu Instalador e para o "liberado por"). */
export async function nomeDoUsuario(supabase: any, userId: string | null | undefined): Promise<string> {
  if (!userId) return "Claude";
  const { data } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
  return String(data?.name ?? "").trim() || "Claude";
}

/** Linha da Disponibilidade Física pela série falada/digitada (aceita pontuação e zeros à esquerda). */
export async function itemDaDisponibilidade(supabase: any, serie: string): Promise<any | null> {
  const { data: exato } = await supabase.from("estoque_disponibilidade").select("*").eq("serie", serie.trim()).maybeSingle();
  if (exato) return exato;
  const k = chaveSerie(serie);
  if (k.length < 3) return null;
  const { data } = await supabase.from("estoque_disponibilidade").select("*").ilike("serie", `%${k}%`).limit(10);
  const achados = ((data ?? []) as any[]).filter((r) => mesmaSerie(r.serie, serie));
  return achados.length === 1 ? achados[0] : null;
}

/** Equipamento no espelho do GSystem pela série/IMEI. */
export async function equipamentoNoGsystem(supabase: any, serie: string): Promise<any | null> {
  const k = chaveSerie(serie);
  if (k.length < 3) return null;
  const { data } = await supabase
    .from("gsystem_equipamentos")
    .select("codigo, equipamento, serie, raw")
    .or(`equipamento.ilike.%${k}%,serie.ilike.%${k}%`)
    .limit(10);
  const achados = ((data ?? []) as any[]).filter((r) => mesmaSerie(r.equipamento, serie) || mesmaSerie(r.serie, serie));
  return achados.length === 1 ? achados[0] : null;
}

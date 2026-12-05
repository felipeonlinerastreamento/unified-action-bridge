import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { pendentesDoUsuario, type Comunicado, type Leitura } from "@/lib/comunicados";

// As tabelas novas ainda não estão nos tipos gerados do Supabase.
const db = supabase as any;

export const CHAVE_COMUNICADOS = ["comunicados"] as const;

export function useComunicados() {
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: [...CHAVE_COMUNICADOS, "lista"],
    enabled: isAuthenticated,
    staleTime: 60_000,
    // O selo do menu e a janela obrigatória aparecem sem precisar recarregar a página.
    refetchInterval: 60_000,
    queryFn: async (): Promise<Comunicado[]> => {
      const { data, error } = await db.from("comunicados").select("*").order("created_at", { ascending: false }).limit(300);
      if (error) {
        // Migração 0097 ainda não aplicada: a tela mostra vazio em vez de quebrar.
        if (/comunicados/.test(error.message || "") && /does not exist|schema cache/i.test(error.message || "")) return [];
        throw error;
      }
      return (data || []) as Comunicado[];
    },
  });
}

/** Leituras: as minhas (operador) ou todas (gestor/admin, pela política do banco). */
export function useLeituras() {
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: [...CHAVE_COMUNICADOS, "leituras"],
    enabled: isAuthenticated,
    staleTime: 30_000,
    queryFn: async (): Promise<Leitura[]> => {
      const { data, error } = await db.from("comunicado_leituras").select("comunicado_id, user_id, versao, aberto_em, ciente_em").limit(20000);
      if (error) return [];
      return (data || []) as Leitura[];
    },
  });
}

export function useMeusSetores() {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...CHAVE_COMUNICADOS, "meus-setores", user?.id],
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string[]> => {
      const { data } = await supabase.from("user_sector_assignments").select("sector_id").eq("user_id", user!.id);
      return ((data as any[]) || []).map((r) => r.sector_id);
    },
  });
}

/** Comunicados que o usuário logado ainda precisa confirmar. */
export function useComunicadosPendentes() {
  const { user } = useAuth();
  const { data: lista = [] } = useComunicados();
  const { data: leituras = [] } = useLeituras();
  const { data: setores = [] } = useMeusSetores();
  if (!user?.id) return [] as Comunicado[];
  return pendentesDoUsuario(lista, user.id, setores, leituras);
}

export function useAcoesLeitura() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const invalidar = () => qc.invalidateQueries({ queryKey: CHAVE_COMUNICADOS });

  /** Marca que abriu (uma vez por versão). */
  const abrir = async (c: Comunicado, leituras: Leitura[]) => {
    if (!user?.id) return;
    const ja = leituras.some((l) => l.comunicado_id === c.id && l.user_id === user.id && l.versao === c.versao);
    if (ja) return;
    await db.from("comunicado_leituras").insert({ comunicado_id: c.id, user_id: user.id, versao: c.versao });
    invalidar();
  };

  /** "Li e estou ciente" — definitivo. */
  const ciente = async (c: Comunicado) => {
    if (!user?.id) return;
    const agora = new Date().toISOString();
    const { data: existente } = await db
      .from("comunicado_leituras")
      .select("id")
      .eq("comunicado_id", c.id)
      .eq("user_id", user.id)
      .eq("versao", c.versao)
      .maybeSingle();
    const { error } = existente
      ? await db.from("comunicado_leituras").update({ ciente_em: agora }).eq("id", existente.id)
      : await db.from("comunicado_leituras").insert({ comunicado_id: c.id, user_id: user.id, versao: c.versao, ciente_em: agora });
    if (error) throw error;
    invalidar();
  };

  return { abrir, ciente, invalidar };
}

/** Link temporário (10 min) para baixar um anexo do bucket privado. */
export async function linkAnexo(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from("comunicados").createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

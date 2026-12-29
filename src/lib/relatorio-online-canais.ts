import { supabase } from "@/integrations/supabase/client";
import { canaisForaDaOnline } from "@/lib/relatorio-online";

const VALIDADE_MS = 5 * 60_000;
let guardado: { em: number; ids: Promise<string[]> } | null = null;

/**
 * Ids dos canais de outra empresa, para os relatórios (tela). Fica guardado por 5 minutos porque alguns
 * relatórios se atualizam a cada 10 s. Se a leitura falhar, dá erro: melhor o relatório tentar de novo do
 * que mostrar as duas empresas somadas.
 */
export function buscarCanaisForaDaOnline(): Promise<string[]> {
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.ids;
  const ids = (async () => {
    const { data, error } = await (supabase as any).rpc("list_channel_empresas");
    if (error) throw error;
    // Sempre há canal cadastrado: lista vazia é sessão ainda não pronta, não "nenhuma outra empresa".
    if (!data?.length) throw new Error("Não foi possível ler a empresa dos canais.");
    return canaisForaDaOnline(data);
  })();
  const atual = { em: Date.now(), ids };
  guardado = atual;
  ids.catch(() => { if (guardado === atual) guardado = null; });
  return ids;
}

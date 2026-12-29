import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";

/**
 * Ids das conversas que não entram nos números: internas e de fornecedor (migração 0202) e as de outra
 * empresa (ex.: número do Seu Instalador). Para relatórios que leem `zapi_messages` ou `audit_logs` direto,
 * sem passar por `zapi_chats`: a mensagem não sabe de quem é a conversa.
 */
export function useConversasForaDosRelatorios() {
  return useQuery({
    queryKey: ["ids-conversas-fora-dos-relatorios"],
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const canais = await buscarCanaisForaDaOnline();
      const condicao = ["interno.eq.true", ...(canais.length ? [`channel_id.in.(${canais.join(",")})`] : [])].join(",");
      const ids: string[] = [];
      for (let de = 0; de < 20_000; de += 1000) {
        const { data, error } = await (supabase as any)
          .from("zapi_chats").select("id").or(condicao).order("id").range(de, de + 999);
        if (error) throw error;
        ids.push(...((data ?? []) as { id: string }[]).map((c) => c.id));
        if ((data ?? []).length < 1000) break;
      }
      return ids;
    },
  });
}

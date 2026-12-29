import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Ids das conversas internas (migração 0202). Para relatórios que leem `zapi_messages` ou `audit_logs`
 * direto, sem passar por `zapi_chats`: a mensagem não sabe se a conversa é interna.
 */
export function useConversasInternas() {
  return useQuery({
    queryKey: ["ids-conversas-internas"],
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const ids: string[] = [];
      for (let de = 0; de < 20_000; de += 1000) {
        const { data, error } = await (supabase as any)
          .from("zapi_chats").select("id").eq("interno", true).order("id").range(de, de + 999);
        if (error) throw error;
        ids.push(...((data ?? []) as { id: string }[]).map((c) => c.id));
        if ((data ?? []).length < 1000) break;
      }
      return ids;
    },
  });
}

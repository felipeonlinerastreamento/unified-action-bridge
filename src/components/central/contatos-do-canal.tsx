// Nova conversa num número de outra empresa (ex.: Seu Instalador): contatos que já falaram com esse
// número (nome salvo na finalização, "Nome | Referência"), com busca por nome ou telefone.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Loader2, Search } from "lucide-react";
import type { PickedContact } from "@/components/central/contact-picker";
import { ehGrupo } from "@/lib/contato-referencia";

export function ContatosDoCanal({ channelId, selectedId, onSelect }: { channelId: string; selectedId?: string; onSelect: (c: PickedContact) => void }) {
  const [busca, setBusca] = useState("");
  const { data: contatos = [], isLoading } = useQuery({
    queryKey: ["contatos-do-canal", channelId],
    enabled: !!channelId,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("zapi_chats")
        .select("id, phone, contact_name, contato_referencia, last_message_at")
        .eq("channel_id", channelId)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(2000);
      const vistos = new Set<string>();
      const lista: PickedContact[] = [];
      for (const c of (data || []) as any[]) {
        const phone = String(c.phone || "").replace(/\D/g, "");
        if (!phone || ehGrupo(c.phone) || phone.length > 13 || vistos.has(phone)) continue;
        vistos.add(phone);
        lista.push({ id: c.id, name: c.contact_name || phone, phone, company: c.contato_referencia || undefined, source: "chat" });
      }
      return lista;
    },
  });
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const dig = q.replace(/\D/g, "");
    if (!q) return contatos.slice(0, 200);
    return contatos.filter((c) => c.name.toLowerCase().includes(q) || (dig && c.phone.includes(dig))).slice(0, 200);
  }, [contatos, busca]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
        <Input className="pl-8" placeholder="Buscar por nome ou telefone..." value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      <div className="max-h-[300px] overflow-y-auto rounded-md border divide-y">
        {isLoading && (
          <div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contatos...
          </div>
        )}
        {!isLoading && filtrados.length === 0 && (
          <div className="p-4 text-center text-xs text-muted-foreground">Nenhum contato. Use a aba Telefone.</div>
        )}
        {filtrados.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelect(c)}
            className={`w-full text-left p-2 hover:bg-accent transition-colors ${selectedId === c.id ? "bg-accent" : ""}`}
          >
            <p className="text-sm font-medium truncate">{c.name}</p>
            <p className="text-[11px] font-mono text-muted-foreground">{c.phone}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

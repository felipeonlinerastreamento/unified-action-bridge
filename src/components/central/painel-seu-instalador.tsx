// Painel da direita (aba Empresa) para conversas do WhatsApp de outra empresa (ex.: Seu Instalador):
// contato e referência gravados, com edição, e atalho para agendar uma OS no sistema do Seu Instalador.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CalendarPlus, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { ehGrupo, nomeComReferencia, nomeSugerido } from "@/lib/contato-referencia";

export function PainelSeuInstalador({ chatId, channelId, empresa, aoAgendar }: { chatId: string; channelId: string; empresa: string; aoAgendar?: () => void }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState("");
  const [referencia, setReferencia] = useState("");
  const [salvando, setSalvando] = useState(false);
  const { data: chat, isLoading } = useQuery({
    queryKey: ["painel-seu-instalador", chatId],
    enabled: !!chatId,
    queryFn: async () => {
      const { data } = await (supabase as any).from("zapi_chats").select("id, phone, contact_name, contato_referencia").eq("id", chatId).maybeSingle();
      return data as { id: string; phone: string; contact_name: string | null; contato_referencia: string | null } | null;
    },
  });
  useEffect(() => {
    setEditando(false);
  }, [chatId]);
  useEffect(() => {
    if (!chat) return;
    setNome(nomeSugerido(chat.contact_name, chat.phone));
    setReferencia(chat.contato_referencia || "");
  }, [chat]);

  const salvar = async () => {
    if (!chat) return;
    if (!nome.trim()) return toast.error("Informe o nome.");
    setSalvando(true);
    try {
      const { error } = await (supabase as any)
        .from("zapi_chats")
        .update({ contact_name: nomeComReferencia(nome, referencia), contato_referencia: referencia.trim() || null })
        .eq("channel_id", channelId)
        .eq("phone", chat.phone);
      if (error) throw new Error(error.message);
      toast.success("Contato salvo.");
      setEditando(false);
      await qc.invalidateQueries({ queryKey: ["painel-seu-instalador", chatId] });
      await qc.invalidateQueries({ queryKey: ["all-open-chats"] });
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  if (isLoading) return <div className="py-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin" /></div>;
  const grupo = ehGrupo(chat?.phone);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Badge variant="outline" className="text-[11px]">{empresa}</Badge>
        <span className="text-xs text-muted-foreground">Conversa do WhatsApp {empresa}</span>
      </div>
      {!grupo && (
        <div className="rounded-md border border-border/60 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-sm">Contato</span>
            {!editando && (
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditando(true)}>
                <Pencil className="h-3 w-3 mr-1" /> Editar
              </Button>
            )}
          </div>
          {editando ? (
            <div className="space-y-2">
              <div className="space-y-1">
                <Label className="text-xs">Nome</Label>
                <Input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Referência</Label>
                <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Ex.: Técnico Betim, Cliente VMI" maxLength={80} />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditando(false)} disabled={salvando}>Cancelar</Button>
                <Button size="sm" onClick={salvar} disabled={salvando}>
                  {salvando && <Loader2 className="h-3 w-3 animate-spin mr-1" />} Salvar
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Nome</span><span className="font-medium truncate">{nomeSugerido(chat?.contact_name, chat?.phone) || "—"}</span></div>
              <div className="flex justify-between gap-2"><span className="text-muted-foreground">Referência</span><span className="font-medium truncate">{chat?.contato_referencia || "Não salva"}</span></div>
            </>
          )}
        </div>
      )}
      {aoAgendar && (
        <Button className="w-full" onClick={aoAgendar}>
          <CalendarPlus className="h-4 w-4 mr-2" /> Agendar no {empresa}
        </Button>
      )}
    </div>
  );
}

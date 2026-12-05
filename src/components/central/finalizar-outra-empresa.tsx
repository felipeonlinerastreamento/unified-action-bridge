// Finalizar conversa de outra empresa (ex.: Seu Instalador): sem categoria, protocolo nem pesquisa da
// Online. Se o contato ainda não tem referência gravada, pede nome e referência antes de finalizar.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { contatoSalvo, nomeComReferencia, nomeSugerido } from "@/lib/contato-referencia";

export function FinalizarOutraEmpresa({
  aberto,
  aoFechar,
  chatId,
  channelId,
  empresa,
  finalizar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  chatId: string;
  channelId: string;
  empresa: string;
  finalizar: () => Promise<void>;
}) {
  const [nome, setNome] = useState("");
  const [referencia, setReferencia] = useState("");
  const [salvando, setSalvando] = useState(false);

  const { data: chat, isLoading } = useQuery({
    queryKey: ["finalizar-outra-empresa", chatId],
    enabled: aberto && !!chatId,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("zapi_chats")
        .select("id, phone, contact_name, contato_referencia")
        .eq("id", chatId)
        .maybeSingle();
      return data as { id: string; phone: string; contact_name: string | null; contato_referencia: string | null } | null;
    },
  });
  const precisaDados = !!chat && !contatoSalvo(chat);

  useEffect(() => {
    if (!aberto || !chat) return;
    setNome(nomeSugerido(chat.contact_name, chat.phone));
    setReferencia(String(chat.contato_referencia || ""));
  }, [aberto, chat]);

  const confirmar = async () => {
    if (precisaDados && (!nome.trim() || !referencia.trim())) {
      toast.error("Informe o nome e a referência do contato.");
      return;
    }
    setSalvando(true);
    try {
      if (precisaDados && chat) {
        const { error } = await (supabase as any)
          .from("zapi_chats")
          .update({ contact_name: nomeComReferencia(nome, referencia), contato_referencia: referencia.trim() })
          .eq("channel_id", channelId)
          .eq("phone", chat.phone);
        if (error) throw new Error(error.message);
      }
      await finalizar();
      toast.success("Conversa finalizada.");
      aoFechar();
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível finalizar.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && !salvando && aoFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Finalizar conversa · {empresa}</DialogTitle>
          <DialogDescription>
            Conversa de {empresa}: finaliza direto, sem categoria, protocolo nem pesquisa de satisfação.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : precisaDados ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Contato ainda não salvo. Grave os dados para a próxima conversa.</p>
            <div className="space-y-1">
              <Label>Nome</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Caique Junio" maxLength={80} autoFocus />
            </div>
            <div className="space-y-1">
              <Label>Referência</Label>
              <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Ex.: Técnico Betim, Cliente VMI" maxLength={80} />
            </div>
          </div>
        ) : (
          <p className="text-sm">Contato: <strong>{chat?.contact_name || chat?.phone}</strong></p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={aoFechar} disabled={salvando}>Cancelar</Button>
          <Button onClick={confirmar} disabled={salvando || isLoading}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
            {precisaDados ? "Salvar e finalizar" : "Finalizar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

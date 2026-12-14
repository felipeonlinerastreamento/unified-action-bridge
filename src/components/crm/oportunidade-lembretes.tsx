import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatarSP, localSPParaIso, ROTULO_SITUACAO, situacaoLembrete } from "@/lib/crm-lembretes";

/** Lembrete preenchido numa oportunidade ainda não salva: gravado logo depois de salvar. */
export type LembretePendente = { nota: string; quando: string; userId: string };

const db = supabase as any;
const COR: Record<string, string> = { atrasado: "destructive", hoje: "default", futuro: "secondary", concluido: "outline" };

export async function gravarLembrete(opportunityId: string, l: LembretePendente) {
  const iso = localSPParaIso(l.quando);
  if (!iso) throw new Error("Data/hora do lembrete inválida.");
  const { error } = await db.from("crm_oportunidade_lembretes").insert({
    opportunity_id: opportunityId, nota: l.nota.trim(), lembrar_em: iso, user_id: l.userId,
  });
  if (error) throw new Error(error.message.includes("does not exist") ? "Lembretes ainda não disponíveis (migração 0147 pendente)." : error.message);
}

/**
 * Nota com lembrete na oportunidade. Na hora marcada o destinatário recebe a notificação no sino
 * (com pop-up) e o lembrete fica disponível para o Claude pelo conector do Gestão (crm_lembretes).
 * Sem `opportunityId` (oportunidade nova) o lembrete fica pendente e é gravado ao salvar.
 */
export function LembretesOportunidade({ opportunityId, pessoas, padraoUserId, pendente, onPendente }: {
  opportunityId?: string | null;
  pessoas: { user_id: string; name: string | null }[];
  padraoUserId: string;
  pendente?: LembretePendente | null;
  onPendente?: (l: LembretePendente | null) => void;
}) {
  const qc = useQueryClient();
  const [nota, setNota] = useState("");
  const [quando, setQuando] = useState("");
  const [para, setPara] = useState("");
  const destino = para || padraoUserId;

  const { data: lista = [] } = useQuery({
    queryKey: ["crm-oport-lembretes", opportunityId],
    enabled: !!opportunityId,
    queryFn: async () => {
      const { data, error } = await db.from("crm_oportunidade_lembretes")
        .select("id, nota, lembrar_em, notificado_em, concluido_em, user_id")
        .eq("opportunity_id", opportunityId).order("lembrar_em", { ascending: false });
      if (error) return [];
      return data as any[];
    },
  });
  const nomeDe = (id: string) => pessoas.find((p) => p.user_id === id)?.name || "—";
  const atualizar = () => qc.invalidateQueries({ queryKey: ["crm-oport-lembretes", opportunityId] });

  const adicionar = useMutation({
    mutationFn: async () => {
      const l = { nota, quando, userId: destino };
      if (!l.nota.trim()) throw new Error("Escreva a nota do lembrete.");
      const iso = localSPParaIso(l.quando);
      if (!iso) throw new Error("Escolha data e hora do lembrete.");
      if (new Date(iso) <= new Date()) throw new Error("A data do lembrete precisa ser no futuro.");
      if (!opportunityId) { onPendente?.(l); return "pendente"; }
      await gravarLembrete(opportunityId, l);
      return "gravado";
    },
    onSuccess: (r) => {
      setNota(""); setQuando(""); setPara("");
      if (r === "gravado") { toast.success("Lembrete criado"); atualizar(); }
      else toast.success("Lembrete será criado ao salvar a oportunidade");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const concluir = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("crm_oportunidade_lembretes").update({ concluido_em: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: atualizar,
    onError: (e: any) => toast.error(e.message),
  });
  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("crm_oportunidade_lembretes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: atualizar,
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
      <Label className="flex items-center gap-1 text-xs uppercase tracking-wide text-muted-foreground"><Bell className="h-3.5 w-3.5" /> Nota com lembrete</Label>
      <Textarea rows={2} maxLength={2000} placeholder="Ex.: ligar para o cliente para fechar a proposta" value={nota} onChange={(e) => setNota(e.target.value)} />
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <Label className="text-xs">Lembrar em</Label>
          <Input type="datetime-local" className="h-8 w-[200px]" value={quando} onChange={(e) => setQuando(e.target.value)} />
        </div>
        <div>
          <Label className="text-xs">Avisar</Label>
          <Select value={destino} onValueChange={setPara}>
            <SelectTrigger className="h-8 w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {pessoas.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.name || p.user_id.slice(0, 8)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" size="sm" className="h-8" disabled={adicionar.isPending} onClick={() => adicionar.mutate()}>
          <Bell className="h-3.5 w-3.5 mr-1" />Adicionar lembrete
        </Button>
      </div>
      <p className="text-[10px] text-muted-foreground">Na hora marcada chega a notificação no sistema (sino e pop-up) e o lembrete aparece para o Claude pelo conector do Gestão.</p>

      {pendente && !opportunityId && (
        <div className="flex items-center gap-2 rounded border bg-background px-2 py-1 text-xs">
          <Badge variant="secondary">Ao salvar</Badge>
          <span className="flex-1">{pendente.nota} — {pendente.quando.replace("T", " ").split(" ").map((x, i) => (i === 0 ? x.split("-").reverse().join("/") : x)).join(" ")} · {nomeDe(pendente.userId)}</span>
          <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => onPendente?.(null)}><Trash2 className="h-3.5 w-3.5" /></Button>
        </div>
      )}
      {lista.length > 0 && (
        <div className="divide-y rounded border bg-background">
          {lista.map((l) => {
            const s = situacaoLembrete(l);
            return (
              <div key={l.id} className={`flex items-start gap-2 px-2 py-1.5 text-xs ${s === "concluido" ? "opacity-60" : ""}`}>
                <Badge variant={COR[s] as any} className="shrink-0">{ROTULO_SITUACAO[s]}</Badge>
                <div className="flex-1">
                  <div className="whitespace-pre-wrap">{l.nota}</div>
                  <div className="text-muted-foreground">{formatarSP(l.lembrar_em)} · {nomeDe(l.user_id)}{l.notificado_em ? " · avisado" : ""}</div>
                </div>
                {s !== "concluido" && <Button type="button" variant="ghost" size="icon" className="h-6 w-6" title="Concluir" onClick={() => concluir.mutate(l.id)}><Check className="h-3.5 w-3.5" /></Button>}
                <Button type="button" variant="ghost" size="icon" className="h-6 w-6" title="Excluir" onClick={() => excluir.mutate(l.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

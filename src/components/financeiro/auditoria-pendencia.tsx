import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fin } from "./use-fin";

export type PendenciaManual = { id: string; fornecedor_id: string; titulo: string; detalhe: string | null; quem: "Financeiro" | "Fornecedor"; criado_por_nome: string | null; criado_em: string; observacao: string | null };

/** Tarefa escrita à mão. Autor e datas são gravados pelo banco (gatilho fin_pendencia_autor). */
export function NovaPendencia({ fornecedores, onClose, onSalvo }: { fornecedores: { id: string; nome: string }[]; onClose: () => void; onSalvo: () => void }) {
  const [v, setV] = useState({ fornecedor_id: "", titulo: "", detalhe: "", quem: "Financeiro" });
  const [busy, setBusy] = useState(false);
  const salvar = async () => {
    setBusy(true);
    const { error } = await fin.from("fin_fornecedor_pendencias").insert({ ...v, titulo: v.titulo.trim(), detalhe: v.detalhe.trim() || null });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success("Pendência criada."); onSalvo(); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nova pendência</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <div><Label>Fornecedor</Label><Select value={v.fornecedor_id} onValueChange={(x) => setV({ ...v, fornecedor_id: x })}><SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger><SelectContent>{fornecedores.map((f) => <SelectItem key={f.id} value={f.id}>{f.nome}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Quem resolve</Label><Select value={v.quem} onValueChange={(x) => setV({ ...v, quem: x })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Financeiro">Financeiro</SelectItem><SelectItem value="Fornecedor">Fornecedor</SelectItem></SelectContent></Select></div>
          </div>
          <div><Label>O que falta</Label><Input maxLength={200} value={v.titulo} onChange={(e) => setV({ ...v, titulo: e.target.value })} /></div>
          <div><Label>Para que serve (opcional)</Label><Textarea rows={3} maxLength={1000} value={v.detalhe} onChange={(e) => setV({ ...v, detalhe: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={salvar} disabled={busy || !v.fornecedor_id || !v.titulo.trim()}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Criar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConcluirPendencia({ p, fornecedor, onClose, onSalvo }: { p: PendenciaManual; fornecedor: string; onClose: () => void; onSalvo: () => void }) {
  const [obs, setObs] = useState("");
  const [busy, setBusy] = useState(false);
  const salvar = async () => {
    setBusy(true);
    const { error } = await fin.from("fin_fornecedor_pendencias").update({ observacao: obs.trim() }).eq("id", p.id);
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success("Pendência concluída."); onSalvo(); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{fornecedor}: {p.titulo}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          {p.detalhe && <p className="whitespace-pre-wrap rounded bg-muted p-2">{p.detalhe}</p>}
          <p className="text-xs text-muted-foreground">Criada por {p.criado_por_nome || "usuário sem nome"} em {new Date(p.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.</p>
          <div><Label>Observação (obrigatória)</Label><Textarea rows={4} maxLength={1000} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Como foi resolvida" /></div>
          <p className="text-xs text-muted-foreground">Seu nome e a data ficam registrados nas evidências do fornecedor.</p>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Fechar</Button><Button onClick={salvar} disabled={busy || !obs.trim()}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Marcar como concluída</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

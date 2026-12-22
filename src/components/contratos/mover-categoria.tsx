import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { categorizarContratos } from "@/lib/contratos.functions";

/** Move contratos entre as abas Contratos (clientes) e Fornecedores, com observação opcional. */
export function MoverCategoriaDialog({ ids, para, observacaoInicial = "", onClose, onFeito }: {
  ids: string[]; para: "cliente" | "fornecedor"; observacaoInicial?: string; onClose: () => void; onFeito?: () => void;
}) {
  const qc = useQueryClient();
  const fn = useServerFn(categorizarContratos);
  const [obs, setObs] = useState(observacaoInicial);
  const [salvando, setSalvando] = useState(false);
  const aba = para === "fornecedor" ? "Fornecedores" : "Contratos";
  const aplicar = async () => {
    setSalvando(true);
    try {
      const r: any = await fn({ data: { ids, categoria: para, observacao: obs.trim() || null } });
      toast.success(`${r.alterados} documento(s) movido(s) para a aba ${aba}.`);
      qc.invalidateQueries({ queryKey: ["contratos"] });
      for (const id of ids) { qc.invalidateQueries({ queryKey: ["contrato", id] }); qc.invalidateQueries({ queryKey: ["contrato-eventos", id] }); }
      onFeito?.();
      onClose();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao mover."); }
    finally { setSalvando(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mover para {aba}</DialogTitle>
          <DialogDescription>{ids.length} documento(s). {para === "fornecedor" ? "Passam a ser contratos com fornecedor e saem da aba Contratos." : "Voltam a ser contratos com cliente."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label>Observação (opcional)</Label>
          <Textarea rows={3} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: fornecedor de chips, renovação anual" />
          <p className="text-xs text-muted-foreground">Fica no contrato e no registro de eventos. Em branco: mantém a observação que já existe.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Fechar</Button>
          <Button onClick={() => void aplicar()} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Mover</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

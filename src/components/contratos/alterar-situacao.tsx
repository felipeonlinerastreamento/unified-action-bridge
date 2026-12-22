import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { alterarSituacaoContratoFn } from "@/lib/contratos.functions";
import { destinosPermitidos, SITUACAO_MANUAL_LABEL, type SituacaoManual } from "@/lib/contratos-situacao";
import { hojeSP } from "@/lib/finance";

type C = { id: string; numero: number; status: string; provedor?: string | null; enviado_em?: string | null; token?: string | null; provedor_documento_id?: string | null; tipo_documento?: string | null; vigencia_inicio?: string | null; dados?: any };
const ORDEM: SituacaoManual[] = ["assinado", "enviado", "nao_assinado", "cancelado"];

/** Muda a situação de um ou vários contratos (só gestor/admin no servidor). "Assinado" segue o fluxo de assinado. */
export function AlterarSituacaoDialog({ contratos, onClose, onFeito }: { contratos: C[]; onClose: () => void; onFeito?: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(alterarSituacaoContratoFn);
  const opcoes = useMemo(() => ORDEM.map((s) => ({ s, n: contratos.filter((c) => destinosPermitidos(c).includes(s)).length })).filter((o) => o.n > 0), [contratos]);
  const [para, setPara] = useState<SituacaoManual | "">(opcoes[0]?.s ?? "");
  const [data, setData] = useState("");
  const [obs, setObs] = useState("");
  const [rodando, setRodando] = useState<string | null>(null);
  const alvo = para ? contratos.filter((c) => destinosPermitidos(c).includes(para)) : [];
  const temGsystem = alvo.some((c) => c.provedor === "gsystem");

  const aplicar = async () => {
    if (!para || !alvo.length) return;
    if (para === "cancelado" && obs.trim().length < 3) { toast.error("Informe o motivo do cancelamento."); return; }
    let ok = 0;
    const falhas: string[] = [];
    try {
      for (let i = 0; i < alvo.length; i++) {
        setRodando(`${i + 1}/${alvo.length}`);
        try { await fn({ data: { id: alvo[i].id, para, data: data || null, observacao: obs.trim() || null } }); ok++; }
        catch (e: any) { falhas.push(`nº ${alvo[i].numero}: ${e?.message ?? e}`); }
      }
      if (ok) toast.success(`${ok} documento(s) agora como "${SITUACAO_MANUAL_LABEL[para]}".`);
      if (falhas.length) toast.error(falhas.slice(0, 3).join(" · "));
      qc.invalidateQueries({ queryKey: ["contratos"] });
      for (const c of alvo) { qc.invalidateQueries({ queryKey: ["contrato", c.id] }); qc.invalidateQueries({ queryKey: ["contrato-eventos", c.id] }); }
      if (ok) { onFeito?.(); onClose(); }
    } finally { setRodando(null); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !rodando && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Alterar situação</DialogTitle>
          <DialogDescription>{contratos.length === 1 ? `Contrato nº ${contratos[0].numero}` : `${contratos.length} documentos marcados`}. A mudança fica no registro do contrato com seu nome.</DialogDescription>
        </DialogHeader>
        {opcoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum dos documentos pode mudar de situação (rascunhos precisam ser enviados antes; cancelados não voltam).</p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Nova situação</Label>
              <Select value={para} onValueChange={(v) => setPara(v as SituacaoManual)}>
                <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>
                  {opcoes.map((o) => <SelectItem key={o.s} value={o.s}>{SITUACAO_MANUAL_LABEL[o.s]}{contratos.length > 1 ? ` (${o.n})` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {para === "assinado" && (
              <div className="space-y-1">
                <Label>Data da assinatura</Label>
                <Input type="date" max={hojeSP()} value={data} onChange={(e) => setData(e.target.value)} />
                <p className="text-xs text-muted-foreground">
                  {data ? "" : temGsystem ? "Em branco: usa a data do anexo no GSystem (ou hoje). " : "Em branco: hoje. "}
                  Segue o fluxo de assinado: contrato sem início de vigência começa nesta data e passa a ter avisos de vencimento e reajuste.
                </p>
              </div>
            )}
            <div className="space-y-1">
              <Label>{para === "cancelado" ? "Motivo do cancelamento" : "Observação (opcional)"}</Label>
              <Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} placeholder={para === "assinado" ? "Ex.: assinado em papel na visita" : ""} />
            </div>
            {contratos.length > 1 && alvo.length < contratos.length && <p className="text-xs text-muted-foreground">{contratos.length - alvo.length} dos marcados não podem ir para essa situação e ficam como estão.</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!rodando}>Fechar</Button>
          {opcoes.length > 0 && <Button onClick={() => void aplicar()} disabled={!!rodando || !alvo.length}>{rodando ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" />{rodando}</> : `Aplicar${alvo.length > 1 ? ` em ${alvo.length}` : ""}`}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reissueRefusedTerm, resendTechnicalTerm, closeProtocolByRefusal } from "@/lib/technical-terms.functions";
import { termActions } from "@/lib/technical-service-cycle";
import { EncaminharSeuInstalador } from "./encaminhar-seu-instalador";

interface Props {
  ticket: { id: string; status: string; tech_stage?: string | null; protocol_number?: number | string | null };
  term: {
    id: string; status: string; responsible_phone?: string | null; responsible_email?: string | null; superseded_by?: string | null;
    responsible_name?: string | null; client_name?: string | null; plate?: string | null; address?: string | null;
    service_label?: string | null; service_type?: string | null;
  };
  onNewTerm: () => void;
  onDialogChange?: (open: boolean) => void;
}

/** Ações do termo mais recente: reenviar, recusa (reenviar/novo/encerrar), encaminhar ao Seu Instalador. */
export function TechProtocolActions({ ticket, term, onNewTerm, onDialogChange }: Props) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const a = termActions(term.superseded_by ? "" : term.status, ticket.status !== "finalizado");
  const channels = { sendWhatsapp: !!term.responsible_phone, sendEmail: !!term.responsible_email };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: ["technical-terms"] }); }
    catch (e: any) { toast.error(e?.message || "Falha."); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {a.resend && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => resendTechnicalTerm({ data: { id: term.id, ...channels } }), "Termo reenviado")}>Reenviar termo</Button>
      )}
      {a.reissue && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => reissueRefusedTerm({ data: { id: term.id, ...channels } }), "Termo reenviado")}>Reenviar mesmo termo</Button>
      )}
      {a.newTerm && <Button size="sm" variant="outline" disabled={busy} onClick={onNewTerm}>Gerar outro termo</Button>}
      {a.closeByRefusal && !closing && (
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => setClosing(true)}>Encerrar protocolo</Button>
      )}
      {closing && (
        <div className="w-full space-y-2">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo da recusa (obrigatório)" rows={2} />
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={busy || reason.trim().length < 5}
              onClick={() => run(() => closeProtocolByRefusal({ data: { ticketId: ticket.id, reason } }), "Protocolo encerrado")}>Confirmar encerramento</Button>
            <Button size="sm" variant="ghost" onClick={() => setClosing(false)}>Cancelar</Button>
          </div>
        </div>
      )}
      {a.sendRequest && (
        <EncaminharSeuInstalador term={term} ticketId={ticket.id} protocolNumber={ticket.protocol_number} onDialogChange={onDialogChange} />
      )}
    </div>
  );
}

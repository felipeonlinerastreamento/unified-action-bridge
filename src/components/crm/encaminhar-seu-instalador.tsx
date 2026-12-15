// Encaminhar ao Seu Instalador direto da conversa/chamado, depois do aceite do termo
// (substitui o antigo CRM › Serviços Técnicos). Usa a mesma solicitação da Agenda.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { listarTecnicos } from "@/lib/seu-instalador.functions";
import { situacaoServicoDaConversa } from "@/lib/solicitacao-servico.functions";
import { protocolPrefix } from "@/lib/technical-service-cycle";
import { textoItens } from "@/lib/laboratorio-itens";
import { SolicitarServicoDialog } from "@/components/agenda/solicitar-servico-dialog";
import { asList, todayISO } from "@/components/agenda/shared";
import type { TermPrefill } from "@/components/agenda/solicitacoes-registrar";

type Term = {
  id: string;
  client_name?: string | null;
  plate?: string | null;
  address?: string | null;
  responsible_name?: string | null;
  responsible_phone?: string | null;
  responsible_email?: string | null;
  service_label?: string | null;
  service_type?: string | null;
};

export function EncaminharSeuInstalador({ term, ticketId, protocolNumber, onDialogChange }: {
  term: Term;
  ticketId: string;
  protocolNumber?: number | string | null;
  /** Avisa quem está em volta (ex.: popover da conversa) para não fechar enquanto a solicitação está aberta. */
  onDialogChange?: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpenState] = useState(false);
  const setOpen = (v: boolean) => { setOpenState(v); onDialogChange?.(v); };
  const fetchTecnicos = useServerFn(listarTecnicos);
  const tecnicos = useQuery({
    queryKey: ["si-technicians"],
    queryFn: () => fetchTecnicos({ data: {} }),
    enabled: open,
    staleTime: 10 * 60_000,
  });
  // Solicitação feita pela conversa (menu Ações): o envio vem com tudo o que o atendente preencheu.
  const situacao = useServerFn(situacaoServicoDaConversa);
  const daSolicitacao = useQuery({
    queryKey: ["situacao-servico-termo", term.id],
    enabled: open,
    queryFn: async () => ((await situacao({ data: { termId: term.id } })) as any)?.prefill ?? null,
  });
  // Itens pedidos ao Laboratório vão junto na descrição para o técnico.
  const itens = useQuery({
    queryKey: ["ticket-liberacao-items", ticketId, "encaminhar"],
    enabled: open,
    queryFn: async () => {
      const { data } = await supabase.from("ticket_liberacao_items" as any).select("item_name, quantity").eq("ticket_id", ticketId);
      return (data || []) as any[];
    },
  });

  const protocolo = protocolNumber != null && String(protocolNumber) !== "" ? String(protocolNumber).padStart(5, "0") : null;
  const prefill: TermPrefill = {
    id: term.id,
    clientName: term.client_name,
    plate: term.plate,
    address: term.address,
    contactName: term.responsible_name,
    contactPhone: term.responsible_phone,
    contactEmail: term.responsible_email,
    servico: term.service_label || term.service_type,
    description: [
      protocolPrefix({ protocol: protocolo, clientName: term.client_name }),
      itens.data?.length ? `Itens do laboratório: ${textoItens(itens.data)}` : "",
    ].filter(Boolean).join("\n"),
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <CalendarPlus className="h-4 w-4 mr-1" /> Encaminhar ao Seu Instalador
      </Button>
      {open && !itens.isLoading && !daSolicitacao.isLoading && (
        <SolicitarServicoDialog
          key={term.id}
          open
          onOpenChange={(o) => !o && setOpen(false)}
          technicians={asList(tecnicos.data)}
          defaultDate={todayISO()}
          term={(daSolicitacao.data as TermPrefill | null) ?? prefill}
          onCreated={() => {
            toast.success("Solicitação encaminhada ao Seu Instalador — o chamado continua em aberto até o teste de instalação");
            setOpen(false);
            qc.invalidateQueries({ queryKey: ["technical-terms"] });
          }}
          onOpenOs={() => {}}
        />
      )}
    </>
  );
}

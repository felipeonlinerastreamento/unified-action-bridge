import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { camposDaMarcacao, NOME_SITUACAO, situacaoDaConversa, type ModoMarcacao } from "@/lib/situacao-conversa";

const db = supabase as any;

type Situacao = { interno: boolean; interno_motivo: string | null; interno_manual: boolean | null };

/**
 * Conversa interna × cliente (migração 0202). O sistema marca sozinho equipe, técnicos, parceiros e grupos internos;
 * aqui a equipe corrige à mão (Cliente / Interno / Fornecedor) ou devolve ao automático. Interno e fornecedor ficam
 * fora dos números do atendimento.
 */
export function BotaoInterno({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["chat-interno", chatId],
    enabled: !!chatId,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const r = await db.from("zapi_chats").select("interno, interno_motivo, interno_manual").eq("id", chatId).maybeSingle();
      return (r.error ? null : r.data) as Situacao | null;
    },
  });
  if (!data) return null;
  const situacao = situacaoDaConversa(data.interno, data.interno_motivo);
  const marcar = async (modo: ModoMarcacao) => {
    const r = await db.from("zapi_chats").update(camposDaMarcacao(modo)).eq("id", chatId);
    if (r.error) { toast.error(r.error.message); return; }
    toast.success(modo === "interno" ? "Marcada como conversa interna: fica fora dos números do atendimento."
      : modo === "fornecedor" ? "Marcada como conversa de fornecedor: fica fora dos números do atendimento."
      : modo === "cliente" ? "Marcada como conversa de cliente."
        : "Volta a ser decidida pelo sistema (em até 15 minutos).");
    qc.invalidateQueries({ queryKey: ["chat-interno", chatId] });
    qc.invalidateQueries({ queryKey: ["all-open-chats"] });
    qc.invalidateQueries({ queryKey: ["conversas-internas"] });
  };
  const item = (modo: ModoMarcacao, texto: string, ativo: boolean) => (
    <DropdownMenuItem onClick={() => marcar(modo)} className="gap-2">
      <Check className={`h-3.5 w-3.5 ${ativo ? "" : "opacity-0"}`} /> {texto}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant={data.interno ? "secondary" : "outline"} className="gap-1 h-8"
          title={situacao === "fornecedor" ? "Conversa de fornecedor" : data.interno ? `Conversa interna${data.interno_motivo ? ` (${data.interno_motivo})` : ""}` : "Conversa de cliente"}>
          <Building2 className="h-4 w-4" />
          {/* O nome fica sempre à vista: só com o ícone a equipe não achava o botão (29/12/2026). */}
          <span>{NOME_SITUACAO[situacao]}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {data.interno_manual == null ? "Decidido pelo sistema" : "Marcado pela equipe"}
          {data.interno && data.interno_motivo ? ` · ${data.interno_motivo}` : ""}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {item("cliente", "Cliente", data.interno_manual === false)}
        {item("interno", "Interno (equipe, técnico, parceiro)", data.interno_manual === true && situacao === "interno")}
        {item("fornecedor", "Fornecedor", data.interno_manual === true && situacao === "fornecedor")}
        {item("auto", "Automático", data.interno_manual == null)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

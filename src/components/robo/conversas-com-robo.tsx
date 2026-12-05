import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { conversasComRoboFn, definirRoboDaConversaFn } from "@/lib/robo-conversa.functions";

/** Lista das conversas com o robô ligado manualmente, com opção de desligar. */
export function ConversasComRobo() {
  const qc = useQueryClient();
  const listar = useServerFn(conversasComRoboFn);
  const definir = useServerFn(definirRoboDaConversaFn);
  const { data = [] } = useQuery({ queryKey: ["robo-conversas-ativas"], queryFn: () => listar(), retry: false });
  if (!data.length) return <p className="text-xs text-muted-foreground">Nenhuma conversa com o robô ligado agora.</p>;
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">Conversas com o robô ligado ({data.length})</p>
      {data.map((c: any) => (
        <div key={c.id} className="flex items-center justify-between gap-2 rounded border bg-background px-2 py-1 text-xs">
          <Link to="/central" search={{ chat: c.id } as any} className="truncate text-primary hover:underline">{c.contact_name || c.phone}</Link>
          <span className="text-muted-foreground">{c.robo_ativo_em ? new Date(c.robo_ativo_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : ""}</span>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={async () => {
            try { await definir({ data: { chatId: c.id, ativo: false } }); qc.invalidateQueries({ queryKey: ["robo-conversas-ativas"] }); toast.success("Robô desligado na conversa."); }
            catch (e: any) { toast.error(e?.message ?? "Falha."); }
          }}>Desligar</Button>
        </div>
      ))}
    </div>
  );
}

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bot, CheckCircle2, MessageSquare, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NOME_SERVICO, formatarReais, type ServicoAgendamento } from "@/lib/robo-agendamento";

const dataBr = (iso: string) => String(iso ?? "").split("-").reverse().join("/");

/**
 * Fichas de agendamento entregues pelo robô (bot_agendamentos). O setor Agendamento cria a solicitação
 * com o técnico e marca aqui como agendado (ou cancela). Só aparece quando há pedidos pendentes.
 */
export function PedidosDoRobo() {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(true);
  const { data: pedidos = [] } = useQuery({
    queryKey: ["bot-agendamentos-pendentes"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await (supabase as any).from("bot_agendamentos").select("*").eq("status", "pendente").order("criado_em", { ascending: true }).limit(100);
      return (data ?? []) as any[];
    },
  });
  if (!pedidos.length) return null;

  const tratar = async (id: string, status: "agendado" | "cancelado") => {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await (supabase as any).from("bot_agendamentos")
      .update({ status, tratado_por: u.user?.id ?? null, tratado_em: new Date().toISOString() }).eq("id", id);
    if (error) toast.error(error.message);
    else toast.success(status === "agendado" ? "Marcado como agendado." : "Pedido cancelado.");
    qc.invalidateQueries({ queryKey: ["bot-agendamentos-pendentes"] });
  };

  return (
    <Card className="border-sky-300">
      <CardContent className="space-y-3 p-4">
        <button className="flex w-full items-center justify-between text-left" onClick={() => setAberto(!aberto)}>
          <span className="flex items-center gap-2 font-semibold"><Bot className="h-4 w-4" /> Pedidos do robô <Badge>{pedidos.length}</Badge></span>
          <span className="text-xs text-muted-foreground">{aberto ? "Esconder" : "Mostrar"}</span>
        </button>
        {aberto && (
          <ul className="divide-y rounded-md border text-sm">
            {pedidos.map((p) => (
              <li key={p.id} className="grid gap-2 p-3 md:grid-cols-[1fr_auto]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{NOME_SERVICO[p.servico as ServicoAgendamento] ?? p.servico}</Badge>
                    <span className="font-medium">{p.cliente_nome ?? "Cliente"}</span>
                    {p.empresa && <Badge variant="secondary">{p.empresa}</Badge>}
                    <span className="text-xs text-muted-foreground">{new Date(p.criado_em).toLocaleString("pt-BR")}</span>
                  </div>
                  <p>
                    {p.endereco} <span className="text-muted-foreground">· {Number(p.distancia_km ?? 0).toLocaleString("pt-BR")} km de BH{p.distancia_estimada ? " (estimado)" : ""}</span>
                    {p.lat != null && p.lng != null && (
                      <a className="ml-2 text-xs text-primary underline" target="_blank" rel="noreferrer"
                        href={`https://www.google.com/maps?q=${p.lat},${p.lng}`}>ver no mapa</a>
                    )}
                  </p>
                  <p>
                    Deslocamento: {p.km_cobrados > 0
                      ? `${Number(p.km_cobrados).toLocaleString("pt-BR")} km${p.taxa_valor != null ? ` = ${formatarReais(Number(p.taxa_valor))}` : ""}${p.aceite_taxa ? " (aceito)" : ""}`
                      : "sem taxa"}
                  </p>
                  <p>Opções: {(p.opcoes ?? []).map((o: any) => `${dataBr(o.data)} ${o.horario}`).join(" | ")}</p>
                  <p>Placa(s): {(p.placas ?? []).join(", ")} · Recebe: {p.contato_nome} ({p.contato_telefone})</p>
                  {p.observacoes && <p className="text-muted-foreground">Obs.: {p.observacoes}</p>}
                </div>
                <div className="flex flex-wrap items-start gap-2 md:flex-col">
                  {p.chat_id && (
                    <Button asChild size="sm" variant="outline" className="gap-1">
                      <Link to="/central" search={{ chat: p.chat_id, channel: p.channel_id ?? undefined } as any}><MessageSquare className="h-4 w-4" /> Conversa</Link>
                    </Button>
                  )}
                  <Button size="sm" className="gap-1" onClick={() => tratar(p.id, "agendado")}><CheckCircle2 className="h-4 w-4" /> Agendado</Button>
                  <Button size="sm" variant="ghost" className="gap-1" onClick={() => tratar(p.id, "cancelado")}><XCircle className="h-4 w-4" /> Cancelar</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

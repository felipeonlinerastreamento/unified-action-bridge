// Central de Agendamento: numa lista só, as conversas do setor Agendamento da Online e as do WhatsApp
// de outras empresas (canal com "Empresa" preenchida, ex.: Seu Instalador). Clicar abre a conversa na
// Central, já no número certo (a resposta sai pelo WhatsApp de onde a conversa veio).
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarClock, Search } from "lucide-react";
import { conversasDaCentralAgendamento, type CanalCA } from "@/lib/central-agendamento";

export const Route = createFileRoute("/central-agendamento")({
  component: CentralAgendamentoPage,
});

const STATUS: Record<string, string> = { aguardando: "Aguardando", em_atendimento: "Em atendimento", bot: "No menu" };

function espera(iso?: string | null) {
  if (!iso) return "—";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "agora";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h${String(m % 60).padStart(2, "0")}` : `${Math.floor(h / 24)}d`;
}

function CentralAgendamentoPage() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [filtro, setFiltro] = useState<string>("todas");
  const [busca, setBusca] = useState("");

  const { data: canais = [] } = useQuery<CanalCA[]>({
    queryKey: ["central-agendamento-canais"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data } = await supabase.from("channels").select("id, name, empresa, setor_padrao, is_active");
      return (data || []) as CanalCA[];
    },
  });

  const { data: chats = [], isLoading } = useQuery<any[]>({
    queryKey: ["central-agendamento-chats", canais.map((c) => c.id).join(",")],
    enabled: isAuthenticated && canais.length > 0,
    refetchInterval: 10000,
    queryFn: async () => {
      const outros = canais.filter((c) => (c.empresa || "").trim()).map((c) => c.id);
      const filtroOr = [`sector_name.ilike.agend*`, ...(outros.length ? [`channel_id.in.(${outros.join(",")})`] : [])].join(",");
      const { data } = await supabase
        .from("zapi_chats")
        .select("id, channel_id, phone, contact_name, status, sector_name, assigned_to, unread_count, last_message_at, last_message_preview, created_at")
        .in("status", ["aguardando", "em_atendimento", "bot"])
        .or(filtroOr)
        .order("last_message_at", { ascending: false })
        .limit(500);
      return data || [];
    },
  });

  const { data: operadores = {} } = useQuery<Record<string, string>>({
    queryKey: ["central-agendamento-operadores"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("user_id, name").eq("is_active", true);
      return Object.fromEntries((data || []).map((p: any) => [p.user_id, p.name]));
    },
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    const ch = supabase
      .channel("central-agendamento")
      .on("postgres_changes", { event: "*", schema: "public", table: "zapi_chats" }, () =>
        qc.invalidateQueries({ queryKey: ["central-agendamento-chats"] }),
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [isAuthenticated, qc]);

  const lista = useMemo(() => conversasDaCentralAgendamento(chats, canais), [chats, canais]);
  const empresas = useMemo(() => Array.from(new Set(lista.map((c) => c.empresa))).sort(), [lista]);
  const visiveis = lista.filter((c) => {
    if (filtro !== "todas" && c.empresa !== filtro) return false;
    const q = busca.trim().toLowerCase();
    if (!q) return true;
    return `${c.contact_name || ""} ${c.phone || ""}`.toLowerCase().includes(q);
  });
  const aguardando = visiveis.filter((c) => c.status === "aguardando" || Number(c.unread_count || 0) > 0).length;
  const semCanalOutro = !canais.some((c) => (c.empresa || "").trim());

  return (
    <AppLayout>
      <div className="p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><CalendarClock className="h-6 w-6" /> Central de Agendamento</h1>
            <p className="text-sm text-muted-foreground">
              Conversas do setor Agendamento da Online e dos WhatsApp de outras empresas, numa lista só. Clique para responder.
            </p>
          </div>
          <div className="flex gap-2 text-sm">
            <Badge variant="outline">{visiveis.length} conversa(s)</Badge>
            <Badge variant={aguardando ? "destructive" : "outline"}>{aguardando} esperando resposta</Badge>
          </div>
        </div>

        {semCanalOutro && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            O WhatsApp do Seu Instalador ainda não está ligado ao Gestão. Em Configurações › Integrações › Z-API, crie um canal novo,
            preencha a instância e o token, a <b>Empresa</b> (Seu Instalador), o setor <b>Agendamento</b> e o endereço de cópia
            para o sistema atual. Até lá, aqui aparecem só as conversas do setor Agendamento da Online.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {["todas", ...empresas].map((e) => (
            <Button key={e} size="sm" variant={filtro === e ? "default" : "outline"} onClick={() => setFiltro(e)}>
              {e === "todas" ? "Todas" : e}
            </Button>
          ))}
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Buscar nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
        </div>

        <Card>
          <CardHeader className="py-3"><CardTitle className="text-base">Conversas abertas</CardTitle></CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <p className="p-4 text-sm text-muted-foreground">Carregando…</p>
            ) : visiveis.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nenhuma conversa aberta de agendamento agora.</p>
            ) : (
              <div className="divide-y">
                {visiveis.map((c) => {
                  const esperando = c.status === "aguardando" || Number(c.unread_count || 0) > 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="w-full text-left px-4 py-3 hover:bg-muted/50 flex items-center gap-3"
                      onClick={() => navigate({ to: "/central", search: { chat: c.id, channel: c.channel_id } as any })}
                    >
                      <Badge variant="outline" className={c.empresa === "Online" ? "" : "border-primary text-primary"}>{c.empresa}</Badge>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium truncate">{c.contact_name || c.phone}</span>
                          {esperando && <span className="h-2 w-2 rounded-full bg-red-500 shrink-0" aria-label="Esperando resposta" />}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">{c.last_message_preview || "—"}</div>
                      </div>
                      <div className="hidden md:block text-xs text-muted-foreground w-32 truncate">{c.assigned_to ? operadores[c.assigned_to] || "—" : "Sem operador"}</div>
                      <div className="hidden sm:block text-xs w-28">{STATUS[c.status] || c.status}</div>
                      <div className={`text-xs tabular-nums w-16 text-right ${esperando ? "text-red-600 font-semibold" : "text-muted-foreground"}`}>{espera(c.last_message_at || c.created_at)}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}

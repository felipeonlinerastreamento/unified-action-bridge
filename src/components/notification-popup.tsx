import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Bot, CheckCircle2, Megaphone, MessageSquare } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

export function NotificationPopup() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id ?? null;

  const { data: popups = [] } = useQuery({
    queryKey: ["notification-popups", userId],
    queryFn: async () => {
      if (!userId) return [];
      const { data } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .eq("show_as_popup", true)
        .is("popup_dismissed_at", null)
        .order("created_at", { ascending: true });
      return data || [];
    },
    enabled: !!userId,
    refetchInterval: 30000,
  });

  // Realtime: open new popups instantly
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`popup-notifications-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["notification-popups", userId] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, qc]);

  const [ticketAlertOpen, setTicketAlertOpen] = useState(false);
  useEffect(() => {
    setTicketAlertOpen(document.body.hasAttribute("data-ticket-alert-open"));
    const h = (e: Event) => setTicketAlertOpen(!!(e as CustomEvent).detail);
    window.addEventListener("ticket-alert-open-change", h);
    return () => window.removeEventListener("ticket-alert-open-change", h);
  }, []);

  const current = ticketAlertOpen ? undefined : popups[0];

  const handleAck = async () => {
    if (!current) return;
    const now = new Date().toISOString();
    await supabase
      .from("notifications")
      .update({ popup_dismissed_at: now, is_read: true, read_at: now })
      .eq("id", current.id);
    qc.invalidateQueries({ queryKey: ["notification-popups", userId] });
    qc.invalidateQueries({ queryKey: ["notifications", userId] });
  };

  if (!current) return null;
  const meta = (current.metadata ?? {}) as Record<string, any>;
  // Aviso ligado a uma conversa (robô chamou, termo aceito/recusado…) oferece "Abrir conversa".
  const chatDoRobo = typeof meta.chat_id === "string" ? meta.chat_id : null;
  const abrirConversa = async () => {
    await handleAck();
    navigate({ to: "/central", search: { chat: chatDoRobo ?? undefined, channel: meta.channel_id ?? undefined } as any });
  };

  return (
    <Dialog open={true}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {current.type === "robo_chama_operador" ? <Bot className="h-5 w-5 text-primary" /> : <Megaphone className="h-5 w-5 text-primary" />}
            {current.title}
          </DialogTitle>
          <DialogDescription className="whitespace-pre-wrap pt-2 text-foreground">
            {current.message}
          </DialogDescription>
        </DialogHeader>
        <p className="text-[11px] text-muted-foreground">
          {new Date(current.created_at).toLocaleString("pt-BR")}
        </p>
        <DialogFooter>
          {chatDoRobo && (
            <Button onClick={abrirConversa} className="gap-1">
              <MessageSquare className="h-4 w-4" /> Abrir conversa
            </Button>
          )}
          <Button onClick={handleAck} variant={chatDoRobo ? "outline" : "default"} className="gap-1">
            <CheckCircle2 className="h-4 w-4" /> Marcar como visto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

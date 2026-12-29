import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

const db = supabase as any;

/** Avaliações do robô na conversa (uma consulta por conversa, compartilhada entre as mensagens). */
export function useAvaliacoesDaConversa(chatId: string | null | undefined) {
  return useQuery({
    queryKey: ["bot-avaliacoes", chatId],
    enabled: !!chatId,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const r = await db.from("bot_avaliacoes").select("id, message_id, user_id, voto, validacao").eq("chat_id", chatId);
      return r.error ? [] : (r.data as any[]);
    },
  });
}

/** 👍/👎 do operador numa resposta automática do robô. */
export function AvaliacaoRobo({ chatId, messageId, texto, grande }: { chatId: string; messageId?: string; texto?: string; grande?: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: lista = [] } = useAvaliacoesDaConversa(chatId);
  const [busy, setBusy] = useState(false);
  if (!messageId || !user?.id) return null;
  const minha = lista.find((a) => a.message_id === messageId && a.user_id === user.id);
  const votar = async (voto: 1 | -1) => {
    if (minha?.validacao) { toast.info("Esta avaliação já foi validada pela gestão."); return; }
    setBusy(true);
    let comentario: string | null = null;
    if (voto < 0 && minha?.voto !== -1) comentario = window.prompt("O que estava errado na resposta do robô? (opcional)")?.trim() || null;
    const r = minha?.voto === voto
      ? await db.from("bot_avaliacoes").delete().eq("id", minha.id)
      : minha
        ? await db.from("bot_avaliacoes").update({ voto, comentario }).eq("id", minha.id)
        : await db.from("bot_avaliacoes").insert({ message_id: messageId, chat_id: chatId, voto, comentario, texto_robo: (texto ?? "").slice(0, 2000) });
    setBusy(false);
    if (r.error) toast.error(/bot_avaliacoes/.test(r.error.message) ? "Avaliação ainda não disponível (atualização do banco pendente)." : r.error.message);
    else qc.invalidateQueries({ queryKey: ["bot-avaliacoes", chatId] });
  };
  const base = grande
    ? "inline-flex h-8 items-center justify-center gap-1 rounded-md border px-2 text-xs hover:bg-muted disabled:opacity-50"
    : "inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50";
  const icone = grande ? "h-4 w-4" : "h-3 w-3";
  return (
    <span className="ml-1 inline-flex items-center gap-0.5 align-middle" title="Avalie a resposta do robô">
      <button type="button" disabled={busy} onClick={() => votar(1)} className={base} aria-label="Resposta boa">
        <ThumbsUp className={`${icone} ${minha?.voto === 1 ? "fill-current text-emerald-500" : "opacity-60"}`} />{grande && "Boa"}
      </button>
      <button type="button" disabled={busy} onClick={() => votar(-1)} className={base} aria-label="Resposta ruim">
        <ThumbsDown className={`${icone} ${minha?.voto === -1 ? "fill-current text-red-500" : "opacity-60"}`} />{grande && "Ruim"}
      </button>
    </span>
  );
}

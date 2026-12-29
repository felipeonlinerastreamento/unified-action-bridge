import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Loader2 } from "lucide-react";
import { NOME_SITUACAO, situacaoDaConversa, type SituacaoConversa } from "@/lib/situacao-conversa";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AvaliacaoRobo } from "@/components/robo/avaliacao-robo";

const db = supabase as any;

type Resposta = { id: string; chat_id: string; text: string; created_at: string; cliente?: string | null; contato?: string | null; situacao?: SituacaoConversa };

/**
 * "Avaliar respostas do robô": as mensagens automáticas dos últimos dias numa lista só, com a pergunta do cliente
 * antes, para a equipe dar 👍/👎 sem precisar abrir conversa por conversa (mesma tabela bot_avaliacoes do chat).
 */
export function AvaliarRespostasRobo() {
  const { user } = useAuth();
  const [dias, setDias] = useState("2");
  const [mostrar, setMostrar] = useState<"pendentes" | "todas">("pendentes");
  const { data: respostas = [], isLoading } = useQuery({
    queryKey: ["robo-respostas-avaliar", dias],
    staleTime: 60_000,
    queryFn: async (): Promise<Resposta[]> => {
      const desde = new Date(Date.now() - Number(dias) * 86_400_000).toISOString();
      const { data: msgs } = await db.from("zapi_messages").select("id, chat_id, text, created_at")
        .eq("is_bot_message", true).eq("is_whisper", false).not("text", "is", null).gte("created_at", desde)
        .order("created_at", { ascending: false }).limit(150);
      const lista = ((msgs ?? []) as any[]).filter((m) => String(m.text ?? "").trim());
      const chats = [...new Set(lista.map((m) => m.chat_id))];
      if (!chats.length) return [];
      const [{ data: infos }, { data: dosClientes }] = await Promise.all([
        db.from("zapi_chats").select("id, contact_name, phone, interno, interno_motivo").in("id", chats),
        db.from("zapi_messages").select("chat_id, text, created_at").in("chat_id", chats).eq("from_me", false)
          .gte("created_at", new Date(new Date(desde).getTime() - 86_400_000).toISOString()).order("created_at").limit(3000),
      ]);
      const info = new Map(((infos ?? []) as any[]).map((c) => [c.id, c]));
      const porChat = new Map<string, any[]>();
      for (const m of (dosClientes ?? []) as any[]) {
        if (!porChat.has(m.chat_id)) porChat.set(m.chat_id, []);
        porChat.get(m.chat_id)!.push(m);
      }
      return lista.map((m) => {
        const antes = (porChat.get(m.chat_id) ?? []).filter((c) => c.created_at < m.created_at);
        const c = info.get(m.chat_id);
        return { ...m, cliente: antes.length ? antes[antes.length - 1].text : null, contato: c?.contact_name || c?.phone || null, situacao: situacaoDaConversa(c?.interno, c?.interno_motivo) };
      });
    },
  });
  const ids = useMemo(() => respostas.map((r) => r.id), [respostas]);
  const { data: minhas = new Set<string>() } = useQuery({
    queryKey: ["robo-respostas-minhas", user?.id, ids.length, ids[0]],
    enabled: !!user?.id && ids.length > 0,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data } = await db.from("bot_avaliacoes").select("message_id").eq("user_id", user!.id).in("message_id", ids);
      return new Set<string>(((data ?? []) as any[]).map((a) => a.message_id));
    },
  });
  const visiveis = mostrar === "pendentes" ? respostas.filter((r) => !minhas.has(r.id)) : respostas;
  const avaliadas = respostas.filter((r) => minhas.has(r.id)).length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">Avaliar respostas do robô</CardTitle>
          <CardDescription>
            Cada 👍 ou 👎 ensina o robô. No 👎, conte o que estava errado. Você já avaliou {avaliadas} de {respostas.length}.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Select value={dias} onValueChange={setDias}>
            <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Últimas 24 horas</SelectItem>
              <SelectItem value="2">Últimos 2 dias</SelectItem>
              <SelectItem value="7">Últimos 7 dias</SelectItem>
            </SelectContent>
          </Select>
          <Select value={mostrar} onValueChange={(v) => setMostrar(v as any)}>
            <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="pendentes">Só as que faltam</SelectItem>
              <SelectItem value="todas">Todas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</p>
        ) : visiveis.length === 0 ? (
          <p className="text-sm text-muted-foreground">{respostas.length ? "Você já avaliou todas as respostas do período." : "O robô não respondeu ninguém no período."}</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {visiveis.map((r) => (
              <li key={r.id} className="space-y-1.5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    <span className="font-medium text-foreground">{r.contato ?? "Contato"}</span>
                    {r.situacao && r.situacao !== "cliente" && ` · ${NOME_SITUACAO[r.situacao].toLowerCase()}`} · {new Date(r.created_at).toLocaleString("pt-BR")}
                  </span>
                  <Link to="/central" search={{ chat: r.chat_id } as any} className="inline-flex items-center gap-1 text-primary underline">
                    <ExternalLink className="h-3 w-3" /> Abrir conversa
                  </Link>
                </div>
                {r.cliente && <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">Cliente: {r.cliente}</p>}
                <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2">Robô: {r.text}</p>
                <AvaliacaoRobo chatId={r.chat_id} messageId={r.id} texto={r.text} grande />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

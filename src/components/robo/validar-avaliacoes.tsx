import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const db = supabase as any;

/** Aba "Avaliações": gestão confirma ou descarta o 👍/👎 dos operadores nas respostas do robô. */
export function ValidarAvaliacoes() {
  const qc = useQueryClient();
  const { user, hasRole } = useAuth();
  const gestao = hasRole("admin") || hasRole("gestor");
  const [filtro, setFiltro] = useState<"pendentes" | "negativas" | "todas">("pendentes");
  const [obs, setObs] = useState<Record<string, string>>({});
  const { data: nomes = new Map() } = useQuery({
    queryKey: ["bot-aval-nomes"],
    queryFn: async () => new Map<string, string>((((await supabase.from("profiles").select("user_id, name")).data ?? []) as any[]).map((p) => [p.user_id, p.name || "—"])),
  });
  const { data: lista = [], isLoading, error } = useQuery({
    queryKey: ["bot-avaliacoes-validar", filtro],
    retry: false,
    queryFn: async () => {
      let q = db.from("bot_avaliacoes").select("*").order("criado_em", { ascending: false }).limit(300);
      if (filtro === "pendentes") q = q.is("validacao", null);
      if (filtro === "negativas") q = q.eq("voto", -1);
      const r = await q;
      if (r.error) throw r.error;
      return r.data as any[];
    },
  });
  const validar = async (a: any, validacao: "confirmada" | "descartada") => {
    const { error: e } = await db.from("bot_avaliacoes").update({ validacao, validado_por: user?.id, validado_em: new Date().toISOString(), observacao_gestao: obs[a.id]?.trim() || null }).eq("id", a.id);
    if (e) toast.error(e.message); else { toast.success(validacao === "confirmada" ? "Avaliação confirmada." : "Avaliação descartada."); qc.invalidateQueries({ queryKey: ["bot-avaliacoes-validar"] }); qc.invalidateQueries({ queryKey: ["bot-meta-avaliacoes"] }); }
  };

  if (error) return <Card><CardContent className="p-4 text-sm text-destructive">Avaliações indisponíveis: {(error as Error).message}. Confira se a migração 0103 foi aplicada (script 9).</CardContent></Card>;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Avaliações dos operadores</CardTitle>
        <CardDescription>Os operadores marcam 👍/👎 nas respostas automáticas dentro do chat. Aqui a gestão valida: confirmar conta na evolução da meta; descartar tira da conta (ex.: operador avaliou errado). As negativas confirmadas mostram onde corrigir o robô.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Select value={filtro} onValueChange={(v: any) => setFiltro(v)}>
          <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="pendentes">A validar</SelectItem><SelectItem value="negativas">Só negativas</SelectItem><SelectItem value="todas">Todas</SelectItem></SelectContent>
        </Select>
        {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : !lista.length ? <p className="text-sm text-muted-foreground">Nenhuma avaliação {filtro === "pendentes" ? "pendente" : "no filtro"}.</p> : (
          <div className="divide-y rounded-md border">
            {lista.map((a) => (
              <div key={a.id} className="space-y-2 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  {a.voto > 0 ? <ThumbsUp className="h-4 w-4 text-emerald-600" /> : <ThumbsDown className="h-4 w-4 text-red-600" />}
                  <span className="font-medium">{nomes.get(a.user_id) ?? "—"}</span>
                  <span className="text-xs text-muted-foreground">{new Date(a.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
                  {a.validacao && <Badge variant={a.validacao === "confirmada" ? "default" : "outline"}>{a.validacao}</Badge>}
                  <Link to="/central" search={{ chat: a.chat_id } as any} className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="h-3 w-3" />Abrir conversa</Link>
                </div>
                <div className="rounded bg-muted/50 p-2 text-xs"><span className="text-muted-foreground">Robô: </span>{a.texto_robo || "—"}</div>
                {a.comentario && <div className="text-xs"><span className="text-muted-foreground">Operador: </span>{a.comentario}</div>}
                {a.observacao_gestao && <div className="text-xs"><span className="text-muted-foreground">Gestão: </span>{a.observacao_gestao}</div>}
                {gestao && !a.validacao && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input className="h-8 max-w-md text-xs" placeholder="Observação da gestão (opcional)" value={obs[a.id] ?? ""} onChange={(e) => setObs({ ...obs, [a.id]: e.target.value })} />
                    <Button size="sm" className="gap-1" onClick={() => validar(a, "confirmada")}><Check className="h-3.5 w-3.5" />Confirmar</Button>
                    <Button size="sm" variant="outline" className="gap-1" onClick={() => validar(a, "descartada")}><X className="h-3.5 w-3.5" />Descartar</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

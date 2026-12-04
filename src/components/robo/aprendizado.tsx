import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, GraduationCap, Loader2, Play, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PACOTES, nomePacote } from "@/lib/bot-aprendizado";
import { aprenderComConversasFn, decidirSugestaoFn } from "@/lib/bot-aprendizado.functions";

const db = supabase as any;

/** Aba "Aprendizado": sugestões tiradas das conversas reais, por pacote, para a gestão aprovar. */
export function Aprendizado() {
  const qc = useQueryClient();
  const aprender = useServerFn(aprenderComConversasFn);
  const [pacote, setPacote] = useState<string>("primeiras");
  const [status, setStatus] = useState<"pendente" | "aprovada" | "descartada">("pendente");
  const [busy, setBusy] = useState(false);
  const { data: todas = [], isLoading, error } = useQuery({
    queryKey: ["bot-aprendizado"],
    retry: false,
    queryFn: async () => {
      const r = await db.from("bot_aprendizado_sugestoes").select("*").order("ocorrencias", { ascending: false }).limit(2000);
      if (r.error) throw r.error;
      return r.data as any[];
    },
  });
  const { data: analisadas = 0 } = useQuery({
    queryKey: ["bot-aprendizado-conversas"],
    retry: false,
    queryFn: async () => (await db.from("bot_aprendizado_conversas").select("chat_id", { count: "exact", head: true })).count ?? 0,
  });
  const porPacote = useMemo(() => {
    const m = new Map<string, { pend: number; aprov: number; ocorr: number; ocorrAprov: number }>();
    for (const s of todas) {
      const r = m.get(s.pacote) ?? { pend: 0, aprov: 0, ocorr: 0, ocorrAprov: 0 };
      if (s.status === "pendente") r.pend++;
      if (s.status === "aprovada") { r.aprov++; r.ocorrAprov += s.ocorrencias; }
      r.ocorr += s.ocorrencias;
      m.set(s.pacote, r);
    }
    return m;
  }, [todas]);
  const lista = todas.filter((s) => s.pacote === pacote && s.status === status);

  const rodar = async () => {
    setBusy(true);
    try {
      const r: any = await aprender({ data: { dias: 14, limite: 10 } });
      toast.success(`${r.analisadas} conversa(s) analisada(s), ${r.pares} resposta(s) aproveitada(s), ${r.novas} assunto(s) novo(s)${r.erros ? `, ${r.erros} erro(s): ${r.ultimoErro}` : ""}${r.restantes ? `. Faltam ${r.restantes}: clique de novo (ou espere a rotina).` : "."}`);
      qc.invalidateQueries({ queryKey: ["bot-aprendizado"] });
      qc.invalidateQueries({ queryKey: ["bot-aprendizado-conversas"] });
    } catch (e: any) { toast.error(e?.message ?? "Falha."); }
    finally { setBusy(false); }
  };

  if (error) return <Card><CardContent className="p-4 text-sm text-destructive">Aprendizado indisponível: {(error as Error).message}. A atualização do banco (0104) ainda não foi aplicada.</CardContent></Card>;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm"><GraduationCap className="h-4 w-4" />Aprendizado com as conversas</CardTitle>
          <CardDescription>A IA lê as conversas finalizadas, separa as boas respostas dos operadores e escreve versões humanizadas e diretas para o robô. Nada vai para o robô sem aprovação. Assunto aprovado entra no robô (em modo escuta ele só simula) e conta na evolução da meta.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button onClick={rodar} disabled={busy} className="gap-1.5">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}Analisar conversas agora (até 10)</Button>
          <span className="text-xs text-muted-foreground">{analisadas} conversa(s) já analisada(s) · {todas.length} assunto(s) encontrado(s). A rotina automática analisa as novas a cada 30 minutos.</span>
        </CardContent>
      </Card>

      <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {PACOTES.map((p) => {
          const r = porPacote.get(p.id);
          return (
            <button key={p.id} type="button" onClick={() => setPacote(p.id)}
              className={`rounded-lg border p-2 text-left text-xs ${pacote === p.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}>
              <div className="font-medium">{p.nome}</div>
              <div className="text-muted-foreground">{r?.pend ?? 0} a aprovar · {r?.aprov ?? 0} aprovado(s)</div>
              <div className="text-muted-foreground">{r?.ocorr ? `${Math.round(((r.ocorrAprov) / r.ocorr) * 100)}% do volume coberto` : "sem conversas ainda"}</div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <Select value={status} onValueChange={(v: any) => setStatus(v)}>
          <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="pendente">A aprovar</SelectItem><SelectItem value="aprovada">Aprovadas</SelectItem><SelectItem value="descartada">Descartadas</SelectItem></SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{nomePacote(pacote)} — {PACOTES.find((p) => p.id === pacote)?.descricao}</span>
      </div>

      {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : !lista.length ? (
        <p className="text-sm text-muted-foreground">Nada {status === "pendente" ? "a aprovar" : status === "aprovada" ? "aprovado" : "descartado"} neste pacote ainda.</p>
      ) : lista.map((s) => <CartaoSugestao key={s.id} s={s} />)}
    </div>
  );
}

function CartaoSugestao({ s }: { s: any }) {
  const qc = useQueryClient();
  const decidir = useServerFn(decidirSugestaoFn);
  const [intencao, setIntencao] = useState(s.intencao);
  const [respostas, setRespostas] = useState<string[]>(s.respostas?.length ? s.respostas : [""]);
  const [palavras, setPalavras] = useState((s.palavras_chave ?? []).join(", "));
  const [setor, setSetor] = useState<string>(s.setor ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setIntencao(s.intencao); setRespostas(s.respostas?.length ? s.respostas : [""]); setPalavras((s.palavras_chave ?? []).join(", ")); setSetor(s.setor ?? ""); }, [s.id, s.atualizado_em]);
  const acao = async (a: "aprovar" | "descartar" | "reabrir") => {
    setBusy(true);
    try {
      await decidir({ data: {
        id: s.id, acao: a, intencao: intencao.trim(),
        respostas: respostas.map((r) => r.trim()).filter(Boolean),
        palavras_chave: palavras.split(",").map((p: string) => p.trim().toLowerCase()).filter(Boolean),
        setor: setor.trim() || null,
      } });
      toast.success(a === "aprovar" ? "Aprovado: o robô passa a usar este assunto." : a === "descartar" ? "Sugestão descartada." : "Sugestão voltou para aprovação.");
      qc.invalidateQueries({ queryKey: ["bot-aprendizado"] });
    } catch (e: any) { toast.error(e?.message ?? "Falha."); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <CardContent className="space-y-3 pt-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="h-8 max-w-sm font-medium" value={intencao} onChange={(e) => setIntencao(e.target.value)} />
          <Badge variant="secondary">{s.ocorrencias} conversa(s)</Badge>
          {s.produto_relacionado && <Badge variant="outline">Oportunidade: {s.produto_relacionado}</Badge>}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Como os clientes perguntam</Label>
            <ul className="space-y-0.5 text-xs">{(s.exemplos_cliente ?? []).slice(-5).map((e: string, i: number) => <li key={i} className="rounded bg-muted/50 px-2 py-1">"{e}"</li>)}</ul>
            {s.resposta_operador && <><Label className="text-xs text-muted-foreground">Como o operador respondeu</Label><p className="rounded bg-muted/30 px-2 py-1 text-xs">{s.resposta_operador}</p></>}
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Respostas do robô (ele sorteia uma; use {"{{contactName}}"} para o nome)</Label>
            {respostas.map((r, i) => (
              <div key={i} className="flex gap-1">
                <Textarea rows={2} className="text-xs" value={r} onChange={(e) => setRespostas(respostas.map((x, j) => j === i ? e.target.value : x))} />
                {respostas.length > 1 && <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => setRespostas(respostas.filter((_, j) => j !== i))} aria-label="Remover versão"><Trash2 className="h-3.5 w-3.5" /></Button>}
              </div>
            ))}
            {respostas.length < 5 && <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setRespostas([...respostas, ""])}><Plus className="h-3 w-3" />Outra versão</Button>}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_200px]">
          <div className="space-y-1"><Label className="text-xs text-muted-foreground">Palavras-chave (separadas por vírgula)</Label><Input className="h-8 text-xs" value={palavras} onChange={(e) => setPalavras(e.target.value)} /></div>
          <div className="space-y-1"><Label className="text-xs text-muted-foreground">Encaminhar para o setor</Label><Input className="h-8 text-xs" value={setor} onChange={(e) => setSetor(e.target.value)} placeholder="ex.: Atendimento" /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status !== "aprovada" && <Button size="sm" className="gap-1" disabled={busy} onClick={() => acao("aprovar")}><Check className="h-3.5 w-3.5" />Aprovar</Button>}
          {s.status === "aprovada" && <Button size="sm" className="gap-1" disabled={busy} onClick={() => acao("aprovar")}><Check className="h-3.5 w-3.5" />Salvar alterações no robô</Button>}
          {s.status === "pendente" && <Button size="sm" variant="outline" className="gap-1" disabled={busy} onClick={() => acao("descartar")}><X className="h-3.5 w-3.5" />Descartar</Button>}
          {s.status === "descartada" && <Button size="sm" variant="outline" className="gap-1" disabled={busy} onClick={() => acao("reabrir")}><RotateCcw className="h-3.5 w-3.5" />Voltar para aprovação</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

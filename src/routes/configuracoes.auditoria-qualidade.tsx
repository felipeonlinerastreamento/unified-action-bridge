import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ClipboardCheck, Loader2, Play, Save, ThumbsDown, ThumbsUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CRITERIOS_PADRAO, type Criterio } from "@/lib/auditoria-qualidade";
import { auditarConversasFn, conversaAuditadaFn } from "@/lib/auditoria-qualidade.functions";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

import { DescricaoTela } from "@/components/descricao-tela";
export const Route = createFileRoute("/configuracoes/auditoria-qualidade")({
  head: () => ({ meta: [{ title: "Auditoria de qualidade | Gestão Online" }] }),
  component: AuditoriaQualidadePage,
});

const db = supabase as any;
const corNota = (n: number | null | undefined) => n == null ? "text-muted-foreground" : n >= 8 ? "text-emerald-600" : n >= 6 ? "text-amber-600" : "text-destructive";
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const notaFinal = (a: any) => (a.nota_revisada ?? a.nota) as number | null;

function AuditoriaQualidadePage() {
  const { hasRole } = useAuth();
  const gestao = hasRole("admin") || hasRole("gestor");
  if (!gestao) return <AppLayout><div className="p-6 text-sm text-muted-foreground">Acesso restrito a administradores e gestores.</div></AppLayout>;
  return (
    <AppLayout>
      <div className="space-y-4 p-4 md:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><ClipboardCheck className="h-6 w-6" />Auditoria de qualidade<DescricaoTela chave="config.auditoria-qualidade" padrao="A IA lê as conversas de WhatsApp finalizadas e dá nota ao atendimento do operador. Só a gestão vê." /></h1>
          <p className="text-sm text-muted-foreground">A IA lê as conversas de WhatsApp finalizadas e dá nota ao atendimento do operador. Por enquanto só a gestão vê. Nada é enviado ao cliente.</p>
        </div>
        <Resultados />
        <Configuracao />
      </div>
    </AppLayout>
  );
}

function useNomes() {
  return useQuery({
    queryKey: ["auditoria-nomes"],
    queryFn: async () => new Map<string, string>((((await supabase.from("profiles").select("user_id, name")).data ?? []) as any[]).map((p) => [p.user_id, p.name || "Sem nome"])),
  });
}

function useConfig() {
  return useQuery({
    queryKey: ["auditoria-config"],
    queryFn: async () => {
      const r = await db.from("auditoria_qualidade_config").select("*").eq("id", 1).maybeSingle();
      if (r.error) throw r.error;
      return r.data;
    },
    retry: false,
  });
}

function Resultados() {
  const qc = useQueryClient();
  const auditar = useServerFn(auditarConversasFn);
  const { data: nomes = new Map() } = useNomes();
  const { data: cfg } = useConfig();
  const criterios: Criterio[] = Array.isArray(cfg?.criterios) && cfg.criterios.length ? cfg.criterios : CRITERIOS_PADRAO;
  const [dias, setDias] = useState(7);
  const [operador, setOperador] = useState("__todos__");
  const [busy, setBusy] = useState(false);
  const [aberta, setAberta] = useState<any>(null);

  const { data: lista = [], isLoading, error } = useQuery({
    queryKey: ["auditorias", dias],
    queryFn: async () => {
      const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
      const r = await db.from("auditoria_qualidade").select("*").gte("encerrada_em", desde).order("encerrada_em", { ascending: false }).limit(1000);
      if (r.error) throw r.error;
      return r.data as any[];
    },
    retry: false,
  });

  const filtrada = operador === "__todos__" ? lista : lista.filter((a) => a.operador_id === operador);
  const porOperador = useMemo(() => {
    const m = new Map<string, { id: string; n: number; soma: number; baixas: number; crit: Record<string, { s: number; n: number }> }>();
    for (const a of lista) {
      const nf = notaFinal(a);
      if (nf == null) continue;
      const k = a.operador_id ?? "—";
      const r = m.get(k) ?? { id: k, n: 0, soma: 0, baixas: 0, crit: {} as Record<string, { s: number; n: number }> };
      r.n++; r.soma += Number(nf); if (nf < 6) r.baixas++;
      for (const c of criterios) { const v = a.notas?.[c.id]; if (typeof v === "number") { r.crit[c.id] = r.crit[c.id] ?? { s: 0, n: 0 }; r.crit[c.id].s += v; r.crit[c.id].n++; } }
      m.set(k, r);
    }
    return [...m.values()].sort((a, b) => b.soma / b.n - a.soma / a.n);
  }, [lista, criterios]);
  const media = lista.length ? lista.reduce((s, a) => s + Number(notaFinal(a) ?? 0), 0) / lista.filter((a) => notaFinal(a) != null).length : null;

  type LinhaOp = (typeof porOperador)[number];
  const colunasOp = useMemo<TableColumn<LinhaOp>[]>(() => [
    { id: "operador", label: "Operador", value: (o) => nomes.get(o.id) ?? "Sem operador" },
    { id: "conversas", label: "Conversas", value: (o) => o.n, kind: "number" },
    { id: "nota", label: "Nota", value: (o) => Number((o.soma / o.n).toFixed(1)), kind: "number" },
    ...criterios.map((c): TableColumn<LinhaOp> => ({ id: `crit_${c.id}`, label: c.nome, value: (o) => { const x = o.crit[c.id]; return x ? Number((x.s / x.n).toFixed(1)) : null; }, kind: "number" })),
    { id: "baixas", label: "Abaixo de 6", value: (o) => o.baixas, kind: "number" },
  ], [nomes, criterios]);
  const tabelaOp = useTableColumns("auditoria-por-operador", colunasOp, porOperador);
  const paginacaoOp = usePagination(tabelaOp.filteredRows, { storageKey: "auditoria-por-operador", resetKeys: [tabelaOp.filters, dias] });
  const thOp = (id: string) => <ColumnFilterHeader column={colunasOp.find((c) => c.id === id)!} state={tabelaOp} />;

  const ordenada = useMemo(() => [...filtrada].sort((a, b) => Number(notaFinal(a) ?? 99) - Number(notaFinal(b) ?? 99)), [filtrada]);
  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "encerrada", label: "Encerrada", value: (a) => dataHora(a.encerrada_em), kind: "date", range: (a) => (a.encerrada_em ? new Date(a.encerrada_em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : null) },
    { id: "operador", label: "Operador", value: (a) => nomes.get(a.operador_id) ?? "" },
    { id: "contato", label: "Contato", value: (a) => a.contato },
    { id: "setor", label: "Setor", value: (a) => a.setor },
    { id: "nota", label: "Nota", value: (a) => notaFinal(a), kind: "number" },
    { id: "resumo", label: "Resumo", value: (a) => a.resumo },
  ], [nomes]);
  const tabela = useTableColumns("auditoria-conversas", colunas, ordenada);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "auditoria-conversas", resetKeys: [tabela.filters, dias, operador] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  const rodar = async () => {
    setBusy(true);
    try {
      const r: any = await auditar({ data: { dias: Math.min(dias, 30), limite: 15 } });
      toast.success(`${r.auditadas} conversa(s) auditada(s)${r.semConteudo ? `, ${r.semConteudo} sem conversa com operador` : ""}${r.erros ? `, ${r.erros} com erro (${r.ultimoErro})` : ""}${r.restantes ? `. Faltam ${r.restantes}: clique de novo.` : "."}`);
      qc.invalidateQueries({ queryKey: ["auditorias"] });
    } catch (e: any) { toast.error(e?.message ?? "Falha ao auditar."); }
    finally { setBusy(false); }
  };

  if (error) return <Card><CardContent className="p-4 text-sm text-destructive">Auditoria indisponível: {(error as Error).message}. Confira se a migração 0101 foi aplicada (script 9).</CardContent></Card>;

  return (
    <>
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="space-y-1"><Label className="text-xs">Período</Label>
            <Select value={String(dias)} onValueChange={(v) => setDias(Number(v))}><SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="1">Hoje / 24 h</SelectItem><SelectItem value="7">Últimos 7 dias</SelectItem><SelectItem value="30">Últimos 30 dias</SelectItem></SelectContent></Select></div>
          <div className="min-w-[220px] space-y-1"><Label className="text-xs">Operador</Label>
            <Select value={operador} onValueChange={setOperador}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="__todos__">Todos</SelectItem>{porOperador.map((o) => <SelectItem key={o.id} value={o.id}>{nomes.get(o.id) ?? "Sem operador"}</SelectItem>)}</SelectContent></Select></div>
          <Button onClick={rodar} disabled={busy} className="gap-1.5">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}Auditar conversas do período (até 15)</Button>
          <div className="ml-auto text-right"><div className={`text-2xl font-bold ${corNota(media)}`}>{media != null && Number.isFinite(media) ? media.toFixed(1) : "—"}</div><div className="text-[11px] text-muted-foreground">nota média · {lista.length} auditada(s)</div></div>
        </CardContent>
      </Card>

      {porOperador.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Por operador</CardTitle><CardDescription>Média de 0 a 10 por critério. Clique para ver só as conversas do operador.</CardDescription></CardHeader>
          <CardContent className="overflow-x-auto space-y-2">
            <TableToolbar state={tabelaOp} fileName="auditoria-por-operador" count={tabelaOp.filteredRows.length} semColunas />
            <Table>
              <TableHeader><TableRow><TableHead>{thOp("operador")}</TableHead><TableHead className="text-right">{thOp("conversas")}</TableHead><TableHead className="text-right">{thOp("nota")}</TableHead>
                {criterios.map((c) => <TableHead key={c.id} className="text-right text-xs">{thOp(`crit_${c.id}`)}</TableHead>)}<TableHead className="text-right">{thOp("baixas")}</TableHead></TableRow></TableHeader>
              <TableBody>{tabelaOp.filteredRows.length === 0 && <TableRow><TableCell colSpan={criterios.length + 4} className="text-center text-sm text-muted-foreground py-6">Nenhum operador com esses filtros.</TableCell></TableRow>}{paginacaoOp.linhas.map((o) => (
                <TableRow key={o.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOperador(o.id)}>
                  <TableCell className="font-medium">{nomes.get(o.id) ?? "Sem operador"}</TableCell>
                  <TableCell className="text-right">{o.n}</TableCell>
                  <TableCell className={`text-right font-semibold ${corNota(o.soma / o.n)}`}>{(o.soma / o.n).toFixed(1)}</TableCell>
                  {criterios.map((c) => { const x = o.crit[c.id]; const v = x ? x.s / x.n : null; return <TableCell key={c.id} className={`text-right text-xs ${corNota(v)}`}>{v != null ? v.toFixed(1) : "—"}</TableCell>; })}
                  <TableCell className="text-right">{o.baixas}</TableCell>
                </TableRow>))}</TableBody>
            </Table>
            <TablePagination state={paginacaoOp} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Conversas auditadas</CardTitle><CardDescription>As mais baixas pedem revisão. Abra para ver as notas, os trechos e corrigir a nota se a IA errou.</CardDescription></CardHeader>
        <CardContent>
          {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : !filtrada.length ? <p className="text-sm text-muted-foreground">Nenhuma conversa auditada no período. Clique em "Auditar conversas do período".</p> : (
            <div className="space-y-2">
            <TableToolbar state={tabela} fileName="auditoria-conversas" count={tabela.filteredRows.length} semColunas />
            <Table>
              <TableHeader><TableRow><TableHead>{th("encerrada")}</TableHead><TableHead>{th("operador")}</TableHead><TableHead>{th("contato")}</TableHead><TableHead>{th("setor")}</TableHead><TableHead className="text-right">{th("nota")}</TableHead><TableHead>{th("resumo")}</TableHead></TableRow></TableHeader>
              <TableBody>{tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-6">Nenhuma conversa com esses filtros.</TableCell></TableRow>}{paginacao.linhas.map((a) => (
                <TableRow key={a.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setAberta(a)}>
                  <TableCell className="whitespace-nowrap text-xs">{dataHora(a.encerrada_em)}</TableCell>
                  <TableCell className="text-xs">{nomes.get(a.operador_id) ?? "—"}</TableCell>
                  <TableCell className="text-xs">{a.contato ?? "—"}</TableCell>
                  <TableCell className="text-xs">{a.setor ?? "—"}</TableCell>
                  <TableCell className={`text-right font-semibold ${corNota(notaFinal(a))}`}>{notaFinal(a) ?? "—"}{a.nota_revisada != null && <Badge variant="outline" className="ml-1 text-[9px]">revisada</Badge>}</TableCell>
                  <TableCell className="max-w-[420px] truncate text-xs text-muted-foreground">{a.resumo}</TableCell>
                </TableRow>))}</TableBody>
            </Table>
            <TablePagination state={paginacao} />
            </div>
          )}
        </CardContent>
      </Card>
      {aberta && <DetalheAuditoria a={aberta} criterios={criterios} nome={nomes.get(aberta.operador_id) ?? "—"} onFechar={() => setAberta(null)} />}
    </>
  );
}

function DetalheAuditoria({ a, criterios, nome, onFechar }: { a: any; criterios: Criterio[]; nome: string; onFechar: () => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const conversa = useServerFn(conversaAuditadaFn);
  const [texto, setTexto] = useState<string | null>(null);
  const [nova, setNova] = useState(a.nota_revisada != null ? String(a.nota_revisada) : "");
  const [coment, setComent] = useState(a.comentario_revisao ?? "");
  useEffect(() => { conversa({ data: { chatId: a.chat_id, encerradaEm: a.encerrada_em } }).then((r: any) => setTexto(r.texto)).catch((e: any) => setTexto(`Não foi possível carregar: ${e?.message ?? e}`)); }, [a.id]);
  const salvar = async () => {
    const n = nova.trim() === "" ? null : Number(nova.replace(",", "."));
    if (n != null && !(n >= 0 && n <= 10)) { toast.error("Nota de 0 a 10."); return; }
    const { error } = await db.from("auditoria_qualidade").update({ nota_revisada: n, comentario_revisao: coment.trim() || null, revisado_por: user?.id, revisado_em: new Date().toISOString() }).eq("id", a.id);
    if (error) toast.error(error.message); else { toast.success("Revisão salva."); qc.invalidateQueries({ queryKey: ["auditorias"] }); onFechar(); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>{nome} · {a.contato ?? "contato"} · nota <span className={corNota(notaFinal(a))}>{notaFinal(a) ?? "—"}</span></DialogTitle>
          <DialogDescription>Encerrada em {dataHora(a.encerrada_em)}{a.setor ? ` · ${a.setor}` : ""} · {a.mensagens} mensagem(ns) · nota da IA {a.nota ?? "—"}</DialogDescription></DialogHeader>
        <div className="grid gap-2 sm:grid-cols-3">
          {criterios.map((c) => <div key={c.id} className="rounded-md border p-2 text-center"><div className={`text-lg font-semibold ${corNota(a.notas?.[c.id])}`}>{a.notas?.[c.id] ?? "n/a"}</div><div className="text-[11px] text-muted-foreground">{c.nome}</div></div>)}
        </div>
        {a.resumo && <p className="rounded-md bg-muted p-2 text-sm"><b>Resumo:</b> {a.resumo}</p>}
        {(a.pontos ?? []).map((p: any, i: number) => (
          <div key={i} className="flex gap-2 text-sm">{p.positivo ? <ThumbsUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <ThumbsDown className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
            <div>{p.trecho && <div className="italic text-muted-foreground">"{p.trecho}"</div>}<div>{p.comentario}</div></div></div>
        ))}
        <div className="space-y-1"><Label className="text-xs">Conversa (sem notas internas)</Label>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-2 text-xs">{texto ?? "Carregando…"}</pre></div>
        <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-[120px_1fr_auto] sm:items-end">
          <div className="space-y-1"><Label className="text-xs">Corrigir nota (0–10)</Label><Input value={nova} onChange={(e) => setNova(e.target.value)} placeholder={String(a.nota ?? "")} /></div>
          <div className="space-y-1"><Label className="text-xs">Comentário da revisão</Label><Input value={coment} onChange={(e) => setComent(e.target.value)} placeholder="Ex.: a IA não considerou que o cliente pediu para encerrar" /></div>
          <Button onClick={salvar} className="gap-1.5"><Save className="h-4 w-4" />Salvar revisão</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Configuracao() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: cfg, error } = useConfig();
  const { data: setores = [] } = useQuery({ queryKey: ["auditoria-setores"], queryFn: async () => ((await supabase.from("sectors").select("name").eq("is_active", true).order("name")).data ?? []) as any[] });
  const [x, setX] = useState<any>(null);
  useEffect(() => { if (cfg) setX({ ...cfg, criterios: Array.isArray(cfg.criterios) && cfg.criterios.length ? cfg.criterios : CRITERIOS_PADRAO }); }, [cfg]);
  if (error || !x) return null;
  const setCrit = (i: number, k: keyof Criterio, v: any) => setX((p: any) => ({ ...p, criterios: p.criterios.map((c: Criterio, j: number) => j === i ? { ...c, [k]: v } : c) }));
  const salvar = async () => {
    const { error: e } = await db.from("auditoria_qualidade_config").update({
      ativo: x.ativo, setores: x.setores ?? [], percentual: Math.max(0, Math.min(100, Number(x.percentual) || 0)),
      criterios: x.criterios.map((c: Criterio) => ({ ...c, peso: Math.max(0, Number(c.peso) || 0) })), instrucoes: x.instrucoes || null,
      atualizado_em: new Date().toISOString(), atualizado_por: user?.id,
    }).eq("id", 1);
    if (e) toast.error(e.message); else { toast.success("Configuração salva."); qc.invalidateQueries({ queryKey: ["auditoria-config"] }); }
  };
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Configuração</CardTitle><CardDescription>Quais conversas auditar e o que conta na nota. A auditoria roda quando você clica em "Auditar"; a rotina automática fica para quando o resultado for aprovado.</CardDescription></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <div className="space-y-1"><Label className="text-xs">Setores auditados (nenhum marcado = todos)</Label>
            <div className="flex flex-wrap gap-3">{setores.map((s) => (
              <label key={s.name} className="flex items-center gap-1.5 text-xs"><Checkbox checked={(x.setores ?? []).includes(s.name)} onCheckedChange={(v) => setX((p: any) => ({ ...p, setores: v ? [...(p.setores ?? []), s.name] : (p.setores ?? []).filter((n: string) => n !== s.name) }))} />{s.name}</label>))}</div></div>
          <div className="space-y-1"><Label className="text-xs">% das conversas (amostra)</Label><Input type="number" min={0} max={100} value={x.percentual} onChange={(e) => setX({ ...x, percentual: e.target.value })} /></div>
        </div>
        <div className="space-y-1"><Label className="text-xs">Critérios (peso maior conta mais na nota)</Label>
          {x.criterios.map((c: Criterio, i: number) => (
            <div key={c.id} className="grid gap-2 sm:grid-cols-[180px_1fr_70px]">
              <Input value={c.nome} onChange={(e) => setCrit(i, "nome", e.target.value)} />
              <Input value={c.descricao} onChange={(e) => setCrit(i, "descricao", e.target.value)} />
              <Input type="number" min={0} max={5} value={c.peso} onChange={(e) => setCrit(i, "peso", e.target.value)} title="Peso" />
            </div>))}
        </div>
        <div className="space-y-1"><Label className="text-xs">Regras da empresa que a IA deve considerar</Label>
          <Textarea rows={3} value={x.instrucoes ?? ""} onChange={(e) => setX({ ...x, instrucoes: e.target.value })} placeholder="Ex.: sempre confirmar nome e placa; nunca prometer prazo de técnico sem consultar a agenda; encerrar perguntando se pode ajudar em algo mais." /></div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs"><Switch checked={!!x.ativo} onCheckedChange={(v) => setX({ ...x, ativo: v })} />Auditoria ativa</label>
          <Button size="sm" onClick={salvar} className="ml-auto gap-1.5"><Save className="h-4 w-4" />Salvar configuração</Button>
        </div>
      </CardContent>
    </Card>
  );
}

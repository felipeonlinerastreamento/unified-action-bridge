// Relatórios › Custos do sistema (só quem tem acesso ao Financeiro).
// Mostra quanto cada integração custa por mês, o consumo de IA separado (por recurso e por modelo,
// com projeção e tendência) e o limite mensal de IA (avisar ou pausar). Regras em src/lib/custos-sistema.ts.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2, AlertTriangle, PauseCircle, TrendingUp, TrendingDown } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { relatorioCustosFn, salvarConfigCustosFn, type RelatorioCustos } from "@/lib/custos-sistema.functions";
import { formatarBrl, formatarUsd, type OrigemItem } from "@/lib/custos-sistema";
import type { TableColumn } from "@/lib/table-columns";

const db = supabase as any;
const NOME_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (m: string) => `${NOME_MES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const ROTULO_ORIGEM: Record<string, string> = { medido: "Medido", financeiro: "Financeiro", informado: "Informado", sem_valor: "A informar" };

type Item = RelatorioCustos["itens"][number];

export function CustosSistemaTab() {
  const carregar = useServerFn(relatorioCustosFn);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["relatorio-custos"], queryFn: () => carregar(), staleTime: 60_000 });
  const recarregar = () => qc.invalidateQueries({ queryKey: ["relatorio-custos"] });

  if (q.isLoading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (q.error || !q.data) return <p className="text-sm text-destructive py-6">{(q.error as Error)?.message || "Não consegui carregar os custos."}</p>;
  const r = q.data;
  return (
    <div className="space-y-4">
      <ResumoIa r={r} />
      <GraficoMeses r={r} />
      <div className="grid gap-4 lg:grid-cols-2">
        <RecursosIa r={r} />
        <LimiteIa r={r} onSalvo={recarregar} />
      </div>
      <Integracoes r={r} onMudou={recarregar} />
    </div>
  );
}

function ResumoIa({ r }: { r: RelatorioCustos }) {
  const { ia, config, cotacao } = r;
  const pct = ia.situacao.pct;
  const cor = ia.situacao.nivel === "limite" ? "text-destructive" : ia.situacao.nivel === "aviso" ? "text-amber-600" : "";
  return (
    <div className="grid gap-3 md:grid-cols-4">
      <Card><CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">IA no mês até agora</p>
        <p className="text-2xl font-semibold">{formatarUsd(ia.gastoMesUsd)}</p>
        <p className="text-xs text-muted-foreground">{formatarBrl(ia.gastoMesUsd * cotacao)} · {ia.chamadasPorMes[r.mesAtual]?.toLocaleString("pt-BR") ?? 0} chamadas</p>
      </CardContent></Card>
      <Card><CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">Projeção para o mês</p>
        <p className="text-2xl font-semibold">{formatarUsd(ia.projecaoUsd)}</p>
        <p className="text-xs text-muted-foreground">{formatarBrl(ia.projecaoUsd * cotacao)} no ritmo atual</p>
      </CardContent></Card>
      <Card><CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">Tendência (contra a média dos 3 meses anteriores)</p>
        {ia.variacaoPct == null ? (
          <p className="text-sm text-muted-foreground mt-2">Sem meses anteriores para comparar.</p>
        ) : (
          <p className={`text-2xl font-semibold flex items-center gap-1 ${ia.variacaoPct > 10 ? "text-amber-600" : ""}`}>
            {ia.variacaoPct >= 0 ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
            {ia.variacaoPct >= 0 ? "+" : ""}{Math.round(ia.variacaoPct)}%
          </p>
        )}
        {ia.mediaAnteriorUsd != null && <p className="text-xs text-muted-foreground">média {formatarUsd(ia.mediaAnteriorUsd)}</p>}
      </CardContent></Card>
      <Card><CardContent className="pt-4 space-y-1">
        <p className="text-xs text-muted-foreground">Limite mensal de IA</p>
        {config.limiteUsd == null ? (
          <p className="text-sm text-muted-foreground mt-2">Sem limite definido.</p>
        ) : (
          <>
            <p className={`text-2xl font-semibold ${cor}`}>{Math.round(pct ?? 0)}% <span className="text-sm font-normal text-muted-foreground">de {formatarUsd(config.limiteUsd)}</span></p>
            <Progress value={Math.min(pct ?? 0, 100)} />
            {ia.situacao.bloqueia && <p className="text-xs text-destructive flex items-center gap-1"><PauseCircle className="h-3.5 w-3.5" /> IA pausada até o mês virar ou o limite subir.</p>}
          </>
        )}
      </CardContent></Card>
      {ia.semPreco.length > 0 && (
        <p className="md:col-span-4 text-xs text-amber-700 flex items-center gap-1">
          <AlertTriangle className="h-3.5 w-3.5" /> Sem preço cadastrado (fora da soma): {ia.semPreco.join(", ")}.
        </p>
      )}
    </div>
  );
}

function GraficoMeses({ r }: { r: RelatorioCustos }) {
  const dados = r.meses.map((m) => {
    const ia = ((r.ia.porMesUsd[m] ?? 0) + (r.ia.transcricaoPorMesUsd[m] ?? 0)) * r.cotacao;
    return { mes: rotuloMes(m), IA: Math.round(ia * 100) / 100, Outras: Math.round(((r.totalPorMes[m] ?? 0) - ia) * 100) / 100 };
  });
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Custo por mês (R$, cotação {r.cotacao.toLocaleString("pt-BR")})</CardTitle></CardHeader>
      <CardContent className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dados}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="mes" fontSize={12} />
            <YAxis fontSize={12} />
            <Tooltip formatter={(v: any) => formatarBrl(Number(v))} />
            <Legend />
            <Bar dataKey="IA" stackId="a" fill="hsl(var(--primary))" />
            <Bar dataKey="Outras" name="Outras integrações" stackId="a" fill="hsl(var(--muted-foreground))" />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

type LinhaRecurso = RelatorioCustos["ia"]["recursos"][number];
const COLUNAS_RECURSO: TableColumn<LinhaRecurso>[] = [
  { id: "rotulo", label: "Recurso", value: (l) => l.rotulo },
  { id: "chamadas", label: "Chamadas no mês", value: (l) => l.chamadas, kind: "number" },
  { id: "usd", label: "US$ no mês", value: (l) => Math.round(l.usdMes * 100) / 100, kind: "number" },
  { id: "anterior", label: "US$ mês anterior", value: (l) => Math.round(l.usdMesAnterior * 100) / 100, kind: "number" },
];

function RecursosIa({ r }: { r: RelatorioCustos }) {
  const tabela = useTableColumns("custos-ia-recursos", COLUNAS_RECURSO, r.ia.recursos);
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">IA por recurso</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <TableToolbar state={tabela} fileName="custos-ia-por-recurso" count={tabela.filteredRows.length} />
        <div className="overflow-x-auto rounded border">
          <Table>
            <TableHeader><TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {tabela.filteredRows.map((l) => (
                <TableRow key={l.feature}>
                  {tabela.visibleColumns.map((c) => (
                    <TableCell key={c.id} className="text-xs p-1.5">
                      {c.id === "rotulo" ? l.rotulo
                        : c.id === "chamadas" ? l.chamadas.toLocaleString("pt-BR")
                        : c.id === "usd" ? formatarUsd(l.usdMes)
                        : formatarUsd(l.usdMesAnterior)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-xs text-center text-muted-foreground py-4">Nenhum uso de IA registrado.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Até esta versão só a IA supervisor gravava o consumo; o robô de atendimento e as demais funções passam a aparecer a partir de agora.
        </p>
      </CardContent>
    </Card>
  );
}

function LimiteIa({ r, onSalvo }: { r: RelatorioCustos; onSalvo: () => void }) {
  const salvar = useServerFn(salvarConfigCustosFn);
  const [limite, setLimite] = useState(r.config.limiteUsd == null ? "" : String(r.config.limiteUsd));
  const [aviso, setAviso] = useState(String(r.config.avisoPct));
  const [acao, setAcao] = useState<"avisar" | "pausar">(r.config.acao);
  const [cotacao, setCotacao] = useState(String(r.cotacao));
  const [transcricao, setTranscricao] = useState(r.config.transcricaoUsdHora == null ? "" : String(r.config.transcricaoUsdHora));
  const [precos, setPrecos] = useState(r.config.precos);
  const [salvando, setSalvando] = useState(false);
  const num = (s: string) => Number(String(s).replace(",", "."));

  async function gravar() {
    const lim = limite.trim() ? num(limite) : null;
    if (lim != null && !(lim > 0)) { toast.error("Limite inválido."); return; }
    setSalvando(true);
    try {
      await salvar({ data: {
        limiteUsd: lim, avisoPct: Math.round(num(aviso)) || 80, acao, cotacao: num(cotacao) || 5.5,
        transcricaoUsdHora: transcricao.trim() ? num(transcricao) : null, precos,
      } });
      toast.success("Limite e preços salvos.");
      onSalvo();
    } catch (e: any) {
      toast.error(e?.message || "Não consegui salvar.");
    } finally { setSalvando(false); }
  }

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Limite de uso de IA</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <div><Label className="text-xs">Limite por mês (US$, vazio = sem limite)</Label><Input value={limite} onChange={(e) => setLimite(e.target.value)} placeholder="ex.: 50" /></div>
          <div><Label className="text-xs">Avisar ao chegar em (%)</Label><Input value={aviso} onChange={(e) => setAviso(e.target.value)} /></div>
          <div className="col-span-2">
            <Label className="text-xs">Ao chegar no limite</Label>
            <Select value={acao} onValueChange={(v) => setAcao(v as "avisar" | "pausar")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="avisar">Só avisar (a IA continua)</SelectItem>
                <SelectItem value="pausar">Pausar a IA até o mês virar</SelectItem>
              </SelectContent>
            </Select>
            {acao === "pausar" && <p className="text-[11px] text-muted-foreground mt-1">Pausada, a IA para em todo o sistema: o robô passa as conversas para a equipe, e resumo, transcrição e leitura de notas ficam sem IA.</p>}
          </div>
          <div><Label className="text-xs">Cotação do dólar (R$)</Label><Input value={cotacao} onChange={(e) => setCotacao(e.target.value)} /></div>
          <div><Label className="text-xs">Transcrição (US$ por hora de áudio)</Label><Input value={transcricao} onChange={(e) => setTranscricao(e.target.value)} placeholder="preço do serviço" /></div>
        </div>
        <div>
          <p className="text-xs font-medium mb-1">Preço por modelo (US$ por milhão de tokens)</p>
          <div className="space-y-1">
            {Object.entries(precos).map(([m, p]) => (
              <div key={m} className="grid grid-cols-[1fr_80px_80px] gap-2 items-center">
                <span className="text-xs truncate" title={m}>{m}</span>
                <Input className="h-7 text-xs" value={String(p.entrada)} title="Entrada" onChange={(e) => setPrecos({ ...precos, [m]: { ...p, entrada: num(e.target.value) || 0 } })} />
                <Input className="h-7 text-xs" value={String(p.saida)} title="Saída" onChange={(e) => setPrecos({ ...precos, [m]: { ...p, saida: num(e.target.value) || 0 } })} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Preços da tabela da Anthropic; mudar aqui recalcula também os meses passados.</p>
        </div>
        <p className="text-[11px] text-muted-foreground">Os avisos vão por notificação no sistema para quem tem acesso ao Financeiro, uma vez por mês cada.</p>
        <Button size="sm" onClick={gravar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
      </CardContent>
    </Card>
  );
}

const ORIGENS: { v: OrigemItem; l: string }[] = [
  { v: "manual", l: "Valor informado" },
  { v: "financeiro", l: "Lançamentos do Financeiro" },
  { v: "ia", l: "Medido: IA" },
  { v: "transcricao", l: "Medido: transcrição" },
];

function Integracoes({ r, onMudou }: { r: RelatorioCustos; onMudou: () => void }) {
  const [editando, setEditando] = useState<Partial<Item> | null>(null);
  const colunas = useMemo<TableColumn<Item>[]>(() => [
    { id: "nome", label: "Integração", value: (i) => i.nome },
    { id: "categoria", label: "Categoria", value: (i) => i.categoria },
    ...r.meses.map((m): TableColumn<Item> => ({
      id: `m_${m}`, label: rotuloMes(m), kind: "number",
      value: (i) => { const v = i.valores[m]?.valor; return v == null ? null : Math.round(v * 100) / 100; },
    })),
    { id: "origem", label: "Origem do valor", value: (i) => ROTULO_ORIGEM[i.valores[r.mesAtual]?.origem ?? "sem_valor"] },
    { id: "ativo", label: "Ativo", value: (i) => (i.ativo ? "Sim" : "Não") },
    { id: "acoes", label: "", value: () => null, data: false },
  ], [r.meses, r.mesAtual]);
  const tabela = useTableColumns("custos-integracoes", colunas, r.itens);

  async function excluir(i: Item) {
    if (!window.confirm(`Apagar "${i.nome}" do relatório?`)) return;
    const { error } = await db.from("custos_sistema_itens").delete().eq("id", i.id);
    if (error) toast.error(error.message); else { toast.success("Apagado."); onMudou(); }
  }

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Integrações e sistemas pagos (R$)</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <TableToolbar state={tabela} fileName="custos-integracoes" count={tabela.filteredRows.length}>
          <Button size="sm" variant="outline" onClick={() => setEditando({ origem: "manual", moeda: "BRL", ativo: true, categoria: "Sistemas" })}>
            <Plus className="h-4 w-4 mr-1" /> Nova integração
          </Button>
        </TableToolbar>
        <div className="overflow-x-auto rounded border">
          <Table>
            <TableHeader><TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs whitespace-nowrap">{c.data === false ? null : <ColumnFilterHeader column={c} state={tabela} />}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {tabela.filteredRows.map((i) => (
                <TableRow key={i.id} className={i.ativo ? "" : "opacity-50"}>
                  {tabela.visibleColumns.map((c) => {
                    if (c.id.startsWith("m_")) {
                      const v = i.valores[c.id.slice(2)];
                      return <TableCell key={c.id} className="text-xs p-1.5 whitespace-nowrap text-right" title={ROTULO_ORIGEM[v?.origem ?? "sem_valor"]}>
                        {v?.valor == null ? <span className="text-muted-foreground">—</span> : formatarBrl(v.valor)}
                      </TableCell>;
                    }
                    if (c.id === "origem") {
                      const o = i.valores[r.mesAtual]?.origem ?? "sem_valor";
                      return <TableCell key={c.id} className="p-1.5"><Badge variant={o === "sem_valor" ? "outline" : "secondary"} className="text-[10px]">{ROTULO_ORIGEM[o]}</Badge></TableCell>;
                    }
                    if (c.id === "acoes") {
                      return <TableCell key={c.id} className="p-1 whitespace-nowrap">
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditando(i)}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => excluir(i)}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </TableCell>;
                    }
                    return <TableCell key={c.id} className="text-xs p-1.5">{String(c.value(i) ?? "")}</TableCell>;
                  })}
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                {tabela.visibleColumns.map((c, idx) => (
                  <TableCell key={c.id} className="text-xs p-1.5 text-right whitespace-nowrap">
                    {c.id.startsWith("m_")
                      ? formatarBrl(tabela.filteredRows.filter((i) => i.ativo).reduce((s, i) => s + (i.valores[c.id.slice(2)]?.valor ?? 0), 0))
                      : idx === 0 ? <span className="block text-left">Total (ativos)</span> : null}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Financeiro: soma das contas a pagar do fornecedor no mês de competência; sem lançamento no mês, vale o valor informado. Medido: IA pelos tokens de cada chamada, convertida pela cotação.
        </p>
      </CardContent>
      {editando && <EditarItem item={editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); onMudou(); }} />}
    </Card>
  );
}

function EditarItem({ item, onFechar, onSalvo }: { item: Partial<Item>; onFechar: () => void; onSalvo: () => void }) {
  const [f, setF] = useState({
    nome: item.nome ?? "", categoria: item.categoria ?? "Sistemas", origem: (item.origem ?? "manual") as OrigemItem,
    valor: item.valor_mensal == null ? "" : String(item.valor_mensal), moeda: item.moeda ?? "BRL",
    busca: item.busca_financeiro ?? "", observacao: item.observacao ?? "", ativo: item.ativo ?? true,
  });
  const [salvando, setSalvando] = useState(false);

  async function gravar() {
    if (!f.nome.trim()) { toast.error("Dê um nome."); return; }
    const valor = f.valor.trim() ? Number(f.valor.replace(/\./g, "").replace(",", ".")) : null;
    if (valor != null && !Number.isFinite(valor)) { toast.error("Valor inválido."); return; }
    setSalvando(true);
    const linha = {
      nome: f.nome.trim(), categoria: f.categoria.trim() || "Outros", origem: f.origem, valor_mensal: valor,
      moeda: f.moeda, busca_financeiro: f.busca.trim() || null, observacao: f.observacao.trim() || null,
      ativo: f.ativo, updated_at: new Date().toISOString(),
    };
    const { error } = item.id
      ? await db.from("custos_sistema_itens").update(linha).eq("id", item.id)
      : await db.from("custos_sistema_itens").insert(linha);
    setSalvando(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Salvo.");
    onSalvo();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{item.id ? "Editar integração" : "Nova integração"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div><Label className="text-xs">Nome</Label><Input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></div>
          <div><Label className="text-xs">Categoria</Label><Input value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} /></div>
          <div>
            <Label className="text-xs">De onde vem o valor</Label>
            <Select value={f.origem} onValueChange={(v) => setF({ ...f, origem: v as OrigemItem })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ORIGENS.map((o) => <SelectItem key={o.v} value={o.v}>{o.l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {f.origem === "financeiro" && (
            <div><Label className="text-xs">Nome do fornecedor no Financeiro (termos separados por ;)</Label><Input value={f.busca} onChange={(e) => setF({ ...f, busca: e.target.value })} placeholder="ex.: 1nce" /></div>
          )}
          {(f.origem === "manual" || f.origem === "financeiro") && (
            <div className="grid grid-cols-[1fr_100px] gap-2">
              <div><Label className="text-xs">Valor mensal {f.origem === "financeiro" ? "(quando o mês não tem lançamento)" : ""}</Label><Input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></div>
              <div>
                <Label className="text-xs">Moeda</Label>
                <Select value={f.moeda} onValueChange={(v) => setF({ ...f, moeda: v as "BRL" | "USD" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="BRL">R$</SelectItem><SelectItem value="USD">US$</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
          )}
          <div><Label className="text-xs">Observação</Label><Input value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></div>
          <div className="flex items-center gap-2"><Switch checked={f.ativo} onCheckedChange={(v) => setF({ ...f, ativo: v })} /><span className="text-xs">Ativo (entra no total)</span></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={gravar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

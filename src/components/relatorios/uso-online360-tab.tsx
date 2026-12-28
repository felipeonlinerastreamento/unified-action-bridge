// Relatórios › Uso do Online 360 (só quem tem acesso ao Financeiro).
// Quanto cada cliente usou o robô no mês, quanto isso custou e quanto pagaria pela regra do pacote (simulação).
// O cliente não vê esta tela e nada é cobrado por aqui. Regras em src/lib/uso-robo.ts.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Info, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { usePagination } from "@/components/data-table/use-pagination";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TablePagination } from "@/components/data-table/table-pagination";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { formatarBrl } from "@/lib/custos-sistema";
import type { TableColumn } from "@/lib/table-columns";
import { relatorioUsoRoboFn, salvarAjusteUsoRoboFn, salvarConfigUsoRoboFn, type RelatorioUsoRobo } from "@/lib/uso-robo.functions";
import { erroFaixas, lerNumero, montarUso, type ConfigUso, type LinhaUsoCliente } from "@/lib/uso-robo";

const NOME_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (m: string) => `${NOME_MES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const dia = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

export function UsoOnline360Tab() {
  const carregar = useServerFn(relatorioUsoRoboFn);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["relatorio-uso-robo"], queryFn: () => carregar(), staleTime: 60_000 });
  const recarregar = () => qc.invalidateQueries({ queryKey: ["relatorio-uso-robo"] });

  if (q.isLoading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (q.error || !q.data) return <p className="text-sm text-destructive py-6">{(q.error as Error)?.message || "Não consegui carregar o uso."}</p>;
  if (!q.data.disponivel) {
    return (
      <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">
        O Online 360 ainda não está registrando o uso por cliente. Os números aparecem aqui até uma hora depois que a atualização dele for publicada.
      </CardContent></Card>
    );
  }
  return <Conteudo r={q.data} onMudou={recarregar} />;
}

function Conteudo({ r, onMudou }: { r: RelatorioUsoRobo; onMudou: () => void }) {
  const [mes, setMes] = useState(r.mesAtual);
  // Regra em edição: a tabela acompanha o formulário, e só o botão Salvar grava.
  const [simulada, setSimulada] = useState<ConfigUso | null>(null);
  const cfg = simulada ?? r.config;
  const { linhas, semPreco } = useMemo(() => montarUso(mes, r.mensal, r.ia, cfg, r.ajustes, r.precos), [mes, r, cfg]);

  const mesesComUso = r.meses.filter((m) => m === r.mesAtual || r.mensal.some((l) => l.mes === m));
  const atualizado = r.mensal.map((l) => l.atualizado_em).filter(Boolean).sort().pop();
  const primeiroDia = r.mensal.find((l) => l.primeiro_dia)?.primeiro_dia ?? null;
  const iaDesde = r.ia.map((l) => l.medido_desde).filter(Boolean).sort()[0] ?? null;
  const soma = (f: (l: LinhaUsoCliente) => number | null) => linhas.reduce((s, l) => s + (f(l) ?? 0), 0);
  const temCobranca = linhas.some((l) => l.cobranca != null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={mes} onValueChange={setMes}>
          <SelectTrigger className="w-[150px]" aria-label="Mês"><SelectValue /></SelectTrigger>
          <SelectContent>{[...mesesComUso].reverse().map((m) => <SelectItem key={m} value={m}>{rotuloMes(m)}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {atualizado ? `Atualizado em ${dataHora(atualizado)}, de hora em hora.` : "Ainda sem uso registrado."}
          {mes === r.mesAtual && " Mês em andamento."}
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <Cartao titulo="Usos no mês" valor={num(soma((l) => l.usos))} nota={`${num(soma((l) => l.conversas))} conversas e ${num(soma((l) => l.checklistsCurtos + l.checklistsLongos))} checklists`} />
        <Cartao titulo="Mensagens entregues" valor={num(soma((l) => l.mensagens))} nota={`WhatsApp: ${formatarBrl(soma((l) => l.custoWhatsapp))} (estimado)`} />
        <Cartao titulo="Custo de IA e WhatsApp" valor={formatarBrl(soma((l) => l.custo))} nota={linhas.some((l) => l.custoIa != null) ? `IA: ${formatarBrl(soma((l) => l.custoIa))}` : "IA sem medição neste mês"} />
        <Cartao titulo="Cobrança simulada" valor={temCobranca ? formatarBrl(soma((l) => l.cobranca)) : "—"} nota={temCobranca ? "Todos os clientes com placas, antes de impostos" : "Defina o preço e o pacote abaixo"} />
      </div>

      <div className="space-y-1 text-xs text-muted-foreground">
        {iaDesde && mes <= iaDesde.slice(0, 7) && (
          <p className="flex items-center gap-1"><Info className="h-3.5 w-3.5 shrink-0" /> O gasto de IA só é medido desde {dataHora(iaDesde)}; antes disso ele não entra no custo.</p>
        )}
        {primeiroDia && mes === primeiroDia.slice(0, 7) && !primeiroDia.endsWith("-01") && (
          <p className="flex items-center gap-1"><Info className="h-3.5 w-3.5 shrink-0" /> Este mês está incompleto: o registro começa em {dia(primeiroDia)}.</p>
        )}
        {semPreco.length > 0 && (
          <p className="flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Sem preço em Custos do sistema (fora do custo): {semPreco.join(", ")}.</p>
        )}
        {simulada && <p className="flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> A tabela está usando a regra do formulário, que ainda não foi salva.</p>}
      </div>

      <TabelaClientes linhas={linhas} mes={mes} r={r} onMudou={onMudou} />
      <Regras key={JSON.stringify(r.config)} r={r} onSimular={setSimulada} onSalvo={() => { setSimulada(null); onMudou(); }} />
    </div>
  );
}

function Cartao({ titulo, valor, nota }: { titulo: string; valor: string; nota: string }) {
  return (
    <Card><CardContent className="pt-4">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className="text-2xl font-semibold">{valor}</p>
      <p className="text-xs text-muted-foreground">{nota}</p>
    </CardContent></Card>
  );
}

const REAIS = new Set(["custoIa", "custoWhatsapp", "custo", "mensalidade", "valorExcedente", "cobranca", "margem"]);
const COLUNAS: TableColumn<LinhaUsoCliente>[] = [
  { id: "cliente", label: "Cliente", value: (l) => l.cliente },
  { id: "placas", label: "Placas", value: (l) => l.placas, kind: "number" },
  { id: "conversas", label: "Conversas", value: (l) => l.conversas, kind: "number" },
  { id: "semResposta", label: "Sem resposta (não conta)", value: (l) => l.semResposta, kind: "number", defaultHidden: true },
  { id: "checklistsCurtos", label: "Checklists curtos", value: (l) => l.checklistsCurtos, kind: "number" },
  { id: "checklistsLongos", label: "Checklists longos", value: (l) => l.checklistsLongos, kind: "number" },
  { id: "usos", label: "Usos", value: (l) => l.usos, kind: "number" },
  { id: "incluidos", label: "Incluídos", value: (l) => l.incluidos, kind: "number" },
  { id: "saldoAnterior", label: "Saldo do mês anterior", value: (l) => l.saldoAnterior, kind: "number" },
  { id: "sobra", label: "Usos que sobram", value: (l) => l.sobra, kind: "number" },
  { id: "excedente", label: "Excedente", value: (l) => l.excedente, kind: "number" },
  { id: "mensagens", label: "Mensagens", value: (l) => l.mensagens, kind: "number" },
  { id: "custoIa", label: "Custo de IA", value: (l) => l.custoIa, kind: "number" },
  { id: "custoWhatsapp", label: "Custo de WhatsApp", value: (l) => l.custoWhatsapp, kind: "number" },
  { id: "custo", label: "Custo total", value: (l) => l.custo, kind: "number" },
  { id: "mensalidade", label: "Mensalidade simulada", value: (l) => l.mensalidade, kind: "number", defaultHidden: true },
  { id: "valorExcedente", label: "Excedente (R$)", value: (l) => l.valorExcedente, kind: "number" },
  { id: "cobranca", label: "Cobrança simulada", value: (l) => l.cobranca, kind: "number" },
  { id: "margem", label: "Sobra para a empresa", value: (l) => l.margem, kind: "number" },
  { id: "ativo", label: "Cliente ativo", value: (l) => (l.clienteId ? (l.ativo ? "Sim" : "Não") : ""), defaultHidden: true },
  { id: "acoes", label: "", value: () => null, data: false },
];

function TabelaClientes({ linhas, mes, r, onMudou }: { linhas: LinhaUsoCliente[]; mes: string; r: RelatorioUsoRobo; onMudou: () => void }) {
  const [editando, setEditando] = useState<LinhaUsoCliente | null>(null);
  const tabela = useTableColumns("uso-online360", COLUNAS, linhas);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "uso-online360", resetKeys: [tabela.filters, mes] });

  const celula = (l: LinhaUsoCliente, id: string) => {
    const v = (l as unknown as Record<string, unknown>)[id];
    if (v == null) return <span className="text-muted-foreground">—</span>;
    if (id === "valorExcedente" && l.tetoAplicado) return <span title="Limitado ao teto deste cliente">{formatarBrl(Number(v))} (teto)</span>;
    return REAIS.has(id) ? formatarBrl(Number(v)) : num(Number(v));
  };

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Uso por cliente em {rotuloMes(mes)}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <TableToolbar state={tabela} fileName={`uso-online360-${mes}`} count={tabela.filteredRows.length} />
        <div className="rounded border">
          <Table>
            <TableHeader><TableRow>
              {tabela.visibleColumns.map((c) => (
                <TableHead key={c.id} className="text-xs whitespace-nowrap">{c.data === false ? null : <ColumnFilterHeader column={c} state={tabela} />}</TableHead>
              ))}
            </TableRow></TableHeader>
            <TableBody>
              {paginacao.linhas.map((l) => (
                <TableRow key={l.clienteId ?? "sem"} className={l.clienteId && l.ativo ? "" : "text-muted-foreground"}>
                  {tabela.visibleColumns.map((c) => {
                    if (c.id === "acoes") {
                      return <TableCell key={c.id} className="p-1">
                        {l.clienteId && <Button size="icon" variant="ghost" className="h-7 w-7" title="Placas contratadas e teto" aria-label={`Ajustar ${l.cliente}`} onClick={() => setEditando(l)}><Pencil className="h-3.5 w-3.5" /></Button>}
                      </TableCell>;
                    }
                    if (c.id === "cliente" || c.id === "ativo") return <TableCell key={c.id} className="text-xs p-1.5 whitespace-nowrap">{String(c.value(l) ?? "")}</TableCell>;
                    return <TableCell key={c.id} className="text-xs p-1.5 text-right whitespace-nowrap">{celula(l, c.id)}</TableCell>;
                  })}
                </TableRow>
              ))}
              {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-xs text-center text-muted-foreground py-4">Nenhum uso neste mês.</TableCell></TableRow>}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
        </div>
        <p className="text-[11px] text-muted-foreground">
          Conversa: um gestor falando com o robô num dia. Conversa que o robô não soube responder e aviso automático não contam como uso, mas as mensagens entram no custo.
          Sobra para a empresa: cobrança simulada menos IA e WhatsApp, antes de impostos e suporte.
        </p>
      </CardContent>
      {editando && <AjusteDialog linha={editando} r={r} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); onMudou(); }} />}
    </Card>
  );
}

function AjusteDialog({ linha, r, onFechar, onSalvo }: { linha: LinhaUsoCliente; r: RelatorioUsoRobo; onFechar: () => void; onSalvo: () => void }) {
  const salvar = useServerFn(salvarAjusteUsoRoboFn);
  const a = r.ajustes[linha.clienteId!];
  const [placas, setPlacas] = useState(a?.placas == null ? "" : String(a.placas));
  const [teto, setTeto] = useState(a?.tetoExcedente == null ? "" : String(a.tetoExcedente).replace(".", ","));
  const [salvando, setSalvando] = useState(false);

  async function gravar() {
    const p = lerNumero(placas);
    const t = lerNumero(teto);
    if (p != null && !(Number.isInteger(p) && p >= 0)) { toast.error("Número de placas inválido."); return; }
    if (t != null && !(t >= 0)) { toast.error("Teto inválido."); return; }
    setSalvando(true);
    try {
      await salvar({ data: { clienteId: linha.clienteId!, placas: p, tetoExcedente: t } });
      toast.success("Ajuste salvo.");
      onSalvo();
    } catch (e: any) {
      toast.error(e?.message || "Não consegui salvar.");
    } finally { setSalvando(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{linha.cliente}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div><Label className="text-xs">Placas contratadas (vazio = placas ativas no Online 360)</Label><Input value={placas} inputMode="numeric" onChange={(e) => setPlacas(e.target.value)} /></div>
          <div><Label className="text-xs">Teto do excedente por mês (R$, vazio = sem teto)</Label><Input value={teto} inputMode="decimal" onChange={(e) => setTeto(e.target.value)} /></div>
          <p className="text-[11px] text-muted-foreground">Vale para todos os meses da simulação. O robô não para quando o teto é atingido.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={gravar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Form = { precoPlaca: string; usosPlaca: string; inicioMes: string; itensCurto: string; usosLongo: string; precoMensagem: string; gratis: string; faixas: { ate: string; preco: string }[] };
const br = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));
const paraForm = (c: ConfigUso): Form => ({
  precoPlaca: br(c.precoPlaca), usosPlaca: br(c.usosPlaca), inicioMes: c.inicioMes ?? "", itensCurto: br(c.itensChecklistCurto), usosLongo: br(c.usosChecklistLongo),
  precoMensagem: br(c.precoMensagem), gratis: br(c.mensagensGratis), faixas: c.faixas.map((f) => ({ ate: br(f.ate), preco: br(f.preco) })),
});

/** Formulário → regra; devolve o erro em português quando algo não serve. */
function lerForm(f: Form): { cfg: ConfigUso } | { erro: string } {
  const v = { precoPlaca: lerNumero(f.precoPlaca), usosPlaca: lerNumero(f.usosPlaca), curto: lerNumero(f.itensCurto), longo: lerNumero(f.usosLongo), msg: lerNumero(f.precoMensagem), gratis: lerNumero(f.gratis) };
  if (Object.values(v).some((x) => x != null && !(x >= 0))) return { erro: "Há um número inválido na regra." };
  if (!v.curto || !Number.isInteger(v.curto) || !v.longo || !Number.isInteger(v.longo)) return { erro: "Informe os itens do checklist curto e os usos do longo (números inteiros)." };
  if (v.msg == null || v.gratis == null || !Number.isInteger(v.gratis)) return { erro: "Informe o preço da mensagem e as mensagens grátis." };
  if (f.faixas.some((x) => lerNumero(x.preco) == null)) return { erro: "Informe o preço de cada faixa." };
  const faixas = f.faixas.map((x) => ({ ate: lerNumero(x.ate), preco: lerNumero(x.preco)! }));
  const erro = erroFaixas(faixas);
  if (erro) return { erro };
  return { cfg: { precoPlaca: v.precoPlaca, usosPlaca: v.usosPlaca, faixas, inicioMes: f.inicioMes || null, itensChecklistCurto: v.curto, usosChecklistLongo: v.longo, precoMensagem: v.msg, mensagensGratis: v.gratis } };
}

function Regras({ r, onSimular, onSalvo }: { r: RelatorioUsoRobo; onSimular: (c: ConfigUso | null) => void; onSalvo: () => void }) {
  const salvar = useServerFn(salvarConfigUsoRoboFn);
  const [f, setF] = useState<Form>(() => paraForm(r.config));
  const [mudou, setMudou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const lido = lerForm(f);
  const erro = "erro" in lido ? lido.erro : null;

  const mudar = (novo: Form) => {
    setF(novo);
    setMudou(true);
    const l = lerForm(novo);
    if ("cfg" in l) onSimular(l.cfg);
  };
  const campo = (rotulo: string, k: Exclude<keyof Form, "faixas">, dica?: string) => (
    <div><Label className="text-xs">{rotulo}</Label><Input value={f[k]} inputMode="decimal" placeholder={dica} onChange={(e) => mudar({ ...f, [k]: e.target.value })} /></div>
  );
  const faixa = (i: number, p: Partial<Form["faixas"][number]>) => mudar({ ...f, faixas: f.faixas.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  async function gravar() {
    if (!("cfg" in lido)) { toast.error(lido.erro); return; }
    setSalvando(true);
    try {
      await salvar({ data: lido.cfg });
      toast.success("Regra salva. Nada foi cobrado.");
      onSalvo();
    } catch (e: any) {
      toast.error(e?.message || "Não consegui salvar.");
    } finally { setSalvando(false); }
  }

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Regra do pacote (simulação)</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground">
          Mude os valores para ver a tabela recalculada na hora. Salvar guarda a regra para o relatório; não cobra ninguém nem altera o GSystem.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {campo("Preço por placa por mês (R$)", "precoPlaca", "sem preço")}
          {campo("Usos incluídos por placa", "usosPlaca", "sem pacote")}
          <div><Label className="text-xs">Início do plano (a sobra passa a valer)</Label><Input type="month" value={f.inicioMes} onChange={(e) => mudar({ ...f, inicioMes: e.target.value })} /></div>
          {campo("Checklist curto: até quantos itens", "itensCurto")}
          {campo("Checklist longo conta como (usos)", "usosLongo")}
          {campo("WhatsApp: custo por mensagem (R$, estimado)", "precoMensagem")}
          {campo("WhatsApp: mensagens grátis por mês", "gratis")}
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium">Preço de cada uso excedente, por faixa</p>
          {f.faixas.map((x, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-xs">
              <span>até</span>
              <Input className="h-7 w-24 text-xs" value={x.ate} inputMode="numeric" placeholder="sem limite" aria-label={`Faixa ${i + 1}: até quantos usos`} onChange={(e) => faixa(i, { ate: e.target.value })} />
              <span>usos: R$</span>
              <Input className="h-7 w-24 text-xs" value={x.preco} inputMode="decimal" aria-label={`Faixa ${i + 1}: preço`} onChange={(e) => faixa(i, { preco: e.target.value })} />
              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remover a faixa ${i + 1}`} onClick={() => mudar({ ...f, faixas: f.faixas.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => mudar({ ...f, faixas: [...f.faixas, { ate: "", preco: "" }] })}><Plus className="h-4 w-4 mr-1" /> Faixa</Button>
        </div>
        {mudou && erro && <p className="text-xs text-destructive">{erro} A tabela segue com a última regra válida.</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={gravar} disabled={salvando || !mudou || !!erro}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar regra</Button>
          {mudou && <Button size="sm" variant="ghost" onClick={() => { setF(paraForm(r.config)); setMudou(false); onSimular(null); }}>Desfazer</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

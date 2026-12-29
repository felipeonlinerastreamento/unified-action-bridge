import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Loader2, Paperclip, ShieldAlert, Undo2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TablePagination } from "@/components/data-table/table-pagination";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ordenarPorNome, type TableColumn } from "@/lib/table-columns";
import { formatBRL, formatDataBR } from "@/lib/finance";
import { gruposDuplicados, SEPARADO_LABEL, type GrupoCobranca } from "@/lib/finance-duplicidade";
import { devolverSeparadoFn, juntarCobrancasFn, marcarDistintasFn, separarLancamentosFn } from "@/lib/finance-fornecedores.functions";
import { fin, useFinInvalidate, type Lanc } from "./use-fin";
import { ORIGEM_LABEL, useAbrirAnexo } from "./lancamentos-tab";

const situacao = (l: Lanc) => (l.status === "pago" ? "paga" : l.origem === "bomcontrole" ? "previsão" : l.aprovacao === "aprovado" ? "aprovada" : l.aprovacao === "pendente" ? "pendente" : l.aprovacao ?? "sem aprovação");

function Linha({ l, papel }: { l: Lanc; papel: string }) {
  const abrir = useAbrirAnexo();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs py-1">
      <span className={papel === "Fica" ? "w-12 font-semibold text-emerald-700" : "w-12 text-muted-foreground"}>{papel}</span>
      <span className="font-semibold w-24 text-right whitespace-nowrap">{formatBRL(l.valor)}</span>
      <span className="whitespace-nowrap">vence {formatDataBR(l.vencimento)}</span>
      <Badge variant="outline" className="text-[10px]">{ORIGEM_LABEL[l.origem] ?? l.origem}</Badge>
      <Badge variant="outline" className="text-[10px]">{situacao(l)}</Badge>
      {l.linha_digitavel && <span className="text-muted-foreground">com boleto</span>}
      {l.numero_documento && <span className="text-muted-foreground">doc. {l.numero_documento}</span>}
      {(l.arquivo_path || l.arquivo_url) && <Button size="icon" variant="ghost" className="h-6 w-6" title="Abrir anexo" onClick={() => abrir(l)}><Paperclip className="h-3.5 w-3.5" /></Button>}
    </div>
  );
}

/** Mesma conta lançada mais de uma vez (vários e-mails da mesma nota, previsão do Bom Controle, notas de um boleto só). */
export function RepetidasCard({ lancamentos }: { lancamentos: Lanc[] }) {
  const invalidate = useFinInvalidate();
  const qc = useQueryClient();
  const juntar = useServerFn(juntarCobrancasFn);
  const distintas = useServerFn(marcarDistintasFn);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: pares, isError } = useQuery({
    queryKey: ["fin-pares-distintos"],
    queryFn: async () => {
      const { data, error } = await fin.from("fin_evidencias").select("dados").eq("tipo", "duplicidade").eq("dados->>distintas", "true").limit(1000);
      if (error) throw error;
      return new Set<string>((data || []).flatMap((e: any) => e.dados?.pares ?? []));
    },
  });
  const grupos = useMemo(() => (pares ? ordenarPorNome(gruposDuplicados(lancamentos, pares), (g) => g.principal.contraparte) : []), [lancamentos, pares]);
  const certos = grupos.filter((g) => !g.alerta && g.copias.some((c) => c.certeza === "certa"));

  const executar = async (chave: string, acao: () => Promise<string>) => {
    setBusy(chave);
    try { toast.success(await acao()); } catch (e: any) { toast.error(e?.message ?? "Não foi possível concluir."); }
    finally { setBusy(null); invalidate(); qc.invalidateQueries({ queryKey: ["fin-pares-distintos"] }); qc.invalidateQueries({ queryKey: ["fin-evidencias-todas"] }); }
  };
  const juntarGrupo = (g: GrupoCobranca<Lanc>) => {
    if (g.alerta && !confirm(`${g.alerta}\n\nJá confirmou qual boleto é o verdadeiro? O que fica está marcado como "Fica".`)) return;
    void executar(g.chave, async () => `${(await juntar({ data: { principal: g.principal.id, copias: g.copias.map((c) => c.lanc.id) } })).total} repetida(s) saíram da fila.`);
  };
  const juntarCertas = () => executar("todas", async () => {
    let n = 0;
    for (const g of certos) n += (await juntar({ data: { principal: g.principal.id, copias: g.copias.filter((c) => c.certeza === "certa").map((c) => c.lanc.id) } })).total;
    return `${n} repetida(s) saíram da fila.`;
  });

  if (isError) return <Card><CardContent className="p-3 text-sm text-destructive">Não foi possível conferir as cobranças repetidas. Atualize a tela.</CardContent></Card>;
  if (!grupos.length) return null;
  return (
    <Card className="border-amber-400">
      <CardHeader className="pb-2 flex-row items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="text-sm">Cobranças repetidas ({grupos.length})</CardTitle>
          <p className="text-xs text-muted-foreground">A mesma conta lançada mais de uma vez. Ao juntar, fica um lançamento só; os outros vão para “Separadas da fila” e podem voltar.</p>
        </div>
        {certos.length > 0 && <Button size="sm" disabled={!!busy} onClick={juntarCertas}>{busy === "todas" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Copy className="h-4 w-4 mr-1" />}Juntar as certas ({certos.length})</Button>}
      </CardHeader>
      <CardContent className="space-y-2 max-h-[420px] overflow-y-auto">
        {grupos.map((g) => (
          <div key={g.chave} className="rounded-md border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-sm flex-1">{g.principal.contraparte ?? "—"}</b>
              <Button size="sm" variant="outline" className="h-7" disabled={!!busy} onClick={() => executar(g.chave, async () => { await distintas({ data: { ids: [g.principal.id, ...g.copias.map((c) => c.lanc.id)] } }); return "Certo, o aviso não volta para essas contas."; })}>São contas diferentes</Button>
              <Button size="sm" className="h-7" disabled={!!busy} onClick={() => juntarGrupo(g)}>{busy === g.chave && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}Juntar</Button>
            </div>
            {g.alerta && <p className="text-xs text-red-700 flex items-center gap-1 mt-1"><ShieldAlert className="h-3.5 w-3.5 shrink-0" />{g.alerta}</p>}
            <Linha l={g.principal} papel="Fica" />
            {g.copias.map((c) => <div key={c.lanc.id}><Linha l={c.lanc} papel="Sai" /><p className="text-[11px] text-muted-foreground pl-[60px]">{c.certeza === "certa" ? "Certa" : "Provável, confira"}: {c.motivo}</p></div>)}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Tira da fila o que não é conta da empresa, com motivo obrigatório. */
export function SepararDialog({ ids, onClose, onDone }: { ids: string[] | null; onClose: () => void; onDone: () => void }) {
  const separar = useServerFn(separarLancamentosFn);
  const [tipo, setTipo] = useState<"nao_pertence" | "nao_cobranca" | "suspeito">("nao_pertence");
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const salvar = async () => {
    if (!ids) return;
    setBusy(true);
    try { const r = await separar({ data: { ids, tipo, motivo } }); toast.success(`${r.total} lançamento(s) fora da fila.`); setMotivo(""); onDone(); }
    catch (e: any) { toast.error(e?.message ?? "Não foi possível separar."); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={!!ids} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Tirar {ids?.length} lançamento(s) da fila</DialogTitle></DialogHeader>
        <Label>O que é</Label>
        <Select value={tipo} onValueChange={(v) => setTipo(v as typeof tipo)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="nao_pertence">Não é da Online Rastreamento (outra empresa ou conta a receber)</SelectItem>
            <SelectItem value="nao_cobranca">Não é cobrança (assinatura, comunicado, recibo)</SelectItem>
            <SelectItem value="suspeito">Suspeita de golpe</SelectItem>
          </SelectContent>
        </Select>
        <Label>Motivo</Label>
        <Textarea rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: contabilidade do Seu Instalador." />
        <p className="text-xs text-muted-foreground">Nada é apagado: fica em “Separadas da fila”, com seu nome e o motivo, e pode voltar.</p>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={motivo.trim().length < 3 || busy} onClick={salvar}>Tirar da fila</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Repetidas, de outra empresa e sem cobrança: fora dos totais, com motivo, autor e botão de devolver. */
export function SeparadasCard({ lancamentos }: { lancamentos: Lanc[] }) {
  const invalidate = useFinInvalidate();
  const qc = useQueryClient();
  const abrir = useAbrirAnexo();
  const devolver = useServerFn(devolverSeparadoFn);
  const [busy, setBusy] = useState(false);
  const lista = useMemo(() => lancamentos.filter((l) => l.separado_tipo && l.status === "cancelado").sort((a, b) => String(b.separado_em).localeCompare(String(a.separado_em))), [lancamentos]);
  const autores = useQuery({
    queryKey: ["fin-separadas-autores", [...new Set(lista.map((l) => l.separado_por).filter(Boolean))].join(",")],
    enabled: lista.some((l) => l.separado_por),
    queryFn: async () => {
      const { data } = await fin.from("profiles").select("user_id, name").in("user_id", [...new Set(lista.map((l) => l.separado_por).filter(Boolean))]);
      return Object.fromEntries((data || []).map((p: any) => [p.user_id, p.name])) as Record<string, string>;
    },
  });
  const quem = (l: Lanc) => (l.separado_por ? autores.data?.[l.separado_por] ?? "Usuário" : "Automático");
  const colunas = useMemo<TableColumn<Lanc>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (l) => l.contraparte ?? "" },
    { id: "valor", label: "Valor", value: (l) => Number(l.valor || 0) },
    { id: "vencimento", label: "Vencimento", value: (l) => formatDataBR(l.vencimento), ordem: (l) => l.vencimento },
    { id: "tipo", label: "Situação", value: (l) => SEPARADO_LABEL[l.separado_tipo!] },
    { id: "motivo", label: "Motivo", value: (l) => l.separado_motivo ?? "" },
    { id: "quem", label: "Separada por", value: quem },
    { id: "quando", label: "Quando", value: (l) => (l.separado_em ? new Date(l.separado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : ""), ordem: (l) => l.separado_em },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [autores.data]);
  const tabela = useTableColumns("fin-separadas", colunas, lista, { ordemInicial: { coluna: "fornecedor", direcao: "asc" } });
  const pag = usePagination(tabela.filteredRows, { resetKeys: [tabela.filters, tabela.ordem] });
  if (!lista.length) return null;
  const voltar = async (id: string) => {
    setBusy(true);
    try { await devolver({ data: { id } }); toast.success("Voltou para a fila."); }
    catch (e: any) { toast.error(e?.message ?? "Não foi possível devolver."); }
    finally { setBusy(false); invalidate(); qc.invalidateQueries({ queryKey: ["fin-pares-distintos"] }); }
  };
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Separadas da fila ({lista.length})</CardTitle></CardHeader>
      <div className="px-4 pb-2"><TableToolbar state={tabela} fileName="separadas-da-fila" semColunas /></div>
      <Table>
        <TableHeader><TableRow>{colunas.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}<TableHead /></TableRow></TableHeader>
        <TableBody>
          {!pag.linhas.length && <TableRow><TableCell colSpan={8} className="text-center text-sm text-muted-foreground py-6">Nada com esses filtros.</TableCell></TableRow>}
          {pag.linhas.map((l) => (
            <TableRow key={l.id}>
              {colunas.map((c) => <TableCell key={c.id} className="text-xs">{c.id === "valor" ? formatBRL(l.valor) : c.id === "tipo" ? <Badge variant="outline" className="text-[10px]">{SEPARADO_LABEL[l.separado_tipo!]}</Badge> : String(c.value(l) || "—")}</TableCell>)}
              <TableCell className="whitespace-nowrap">
                {(l.arquivo_path || l.arquivo_url) && <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir anexo" onClick={() => abrir(l)}><Paperclip className="h-4 w-4" /></Button>}
                <Button size="sm" variant="ghost" className="h-7" disabled={busy} onClick={() => voltar(l.id)}><Undo2 className="h-3.5 w-3.5 mr-1" />Devolver</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination state={pag} className="px-4 py-2" />
    </Card>
  );
}

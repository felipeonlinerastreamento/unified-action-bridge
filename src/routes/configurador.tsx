import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Lock, MessageSquareText, RefreshCw, Send, Plus, Pencil, Trash2, Copy } from "lucide-react";
import { toast } from "sonner";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import { placaOf, usePlacaMap } from "@/components/estoque/equip-chips-tab";
import {
  acessoConfigurador, conferirAgoraConfigurador, enviarComandoConfigurador, equipamentosConfigurador,
  reenviarConfigurador, salvarAjustesConfigurador, situacaoConfigurador, type EquipamentoConfigurador,
} from "@/lib/configurador.functions";
import { ajustesRecuperacaoFn, salvarAjustesRecuperacaoFn } from "@/lib/recuperacao.functions";
import {
  comandoServeModelo, INTERVALO_PADRAO_S, intervaloValido, mensagensDoComando, partesSms, progressoDaSequencia, ROTULO_SITUACAO,
  situacaoDaSequencia, totaisPorSituacao, type Situacao, formatarTelefone, lerNumerosAvulsos,
} from "@/lib/configurador";

export const Route = createFileRoute("/configurador")({
  head: () => ({ meta: [{ title: "Configurador | Gestão Online" }] }),
  component: ConfiguradorPage,
});

const db = supabase as any;

const COR: Record<Situacao, string> = {
  pendente: "bg-slate-100 text-slate-700 border-slate-200",
  na_fila: "bg-amber-50 text-amber-800 border-amber-200",
  enviado: "bg-sky-50 text-sky-800 border-sky-200",
  entregue: "bg-emerald-50 text-emerald-800 border-emerald-200",
  respondido: "bg-emerald-100 text-emerald-900 border-emerald-300",
  falha: "bg-red-50 text-red-800 border-red-200",
};

function SeloSituacao({ s }: { s: Situacao }) {
  return <Badge variant="outline" className={COR[s]}>{ROTULO_SITUACAO[s]}</Badge>;
}

/** Data ISO no dia de Brasília (aaaa-mm-dd), para o filtro de/até das colunas de data. */
const diaIso = (v?: string | null) => (v ? new Date(v).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : null);
const diaBr = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);

const dataHora = (v?: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

function ConfiguradorPage() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const acesso = useServerFn(acessoConfigurador);
  const q = useQuery({ queryKey: ["cfg-acesso", user?.id], enabled: !!user?.id, staleTime: 5 * 60_000, queryFn: () => acesso() });
  if (isLoading || !isAuthenticated) return null;
  return (
    <AppLayout>
      {q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : q.data?.ok ? <Tela gestor={!!q.data.gestor} /> : (
        <div className="max-w-md mx-auto mt-16 text-center space-y-2">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
          <h1 className="text-lg font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">{q.data?.erro ?? "O Configurador é liberado para gestores e para os setores com o menu \"Configurador\"."}</p>
        </div>
      )}
    </AppLayout>
  );
}

function Tela({ gestor }: { gestor: boolean }) {
  const situacao = useServerFn(situacaoConfigurador);
  const sit = useQuery({ queryKey: ["cfg-situacao"], queryFn: () => situacao(), refetchInterval: 5 * 60_000 });
  const [aba, setAba] = useState("enviar");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><MessageSquareText className="h-6 w-6" /> Configurador</h1>
          <p className="text-sm text-muted-foreground">Comandos por SMS aos rastreadores do estoque, pela SMSMarket.</p>
        </div>
        <div className="flex flex-wrap gap-3">
        <Conexao sit={sit.data} carregando={sit.isLoading} testando={sit.isFetching} aoTestar={() => sit.refetch()} />
        <div className="rounded-md border px-4 py-2 text-right min-w-[180px]">
          <div className="text-xs text-muted-foreground">Saldo de SMS</div>
          {sit.isLoading ? <Loader2 className="h-4 w-4 animate-spin ml-auto" /> : !sit.data?.configurado ? (
            <div className="text-sm text-amber-700">Conta não configurada</div>
          ) : sit.data.erroSaldo ? (
            <div className="text-xs text-destructive max-w-[260px]">{sit.data.erroSaldo}</div>
          ) : (
            <div className="text-2xl font-semibold tabular-nums">{sit.data.saldo?.toLocaleString("pt-BR") ?? "—"}</div>
          )}
          {sit.data?.validade && <div className="text-xs text-muted-foreground">validade {sit.data.validade}</div>}
          <button type="button" className="text-xs text-primary hover:underline" onClick={() => sit.refetch()} disabled={sit.isFetching}>
            {sit.isFetching ? "Atualizando…" : "Atualizar"}
          </button>
        </div>
        </div>
      </div>
      {sit.data && !sit.data.configurado && (
        <p className="text-sm rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
          {gestor ? "Cadastre o usuário e a senha da SMSMarket na aba Ajustes para enviar." : "A conta da SMSMarket ainda não foi cadastrada. Fale com um gestor."}
        </p>
      )}
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="enviar">Enviar</TabsTrigger>
          <TabsTrigger value="status">Status dos envios</TabsTrigger>
          <TabsTrigger value="comandos">Comandos</TabsTrigger>
          {gestor && <TabsTrigger value="ajustes">Ajustes</TabsTrigger>}
        </TabsList>
        <TabsContent value="enviar" className="mt-4"><EnviarTab aoEnviar={() => { setAba("status"); sit.refetch(); }} /></TabsContent>
        <TabsContent value="status" className="mt-4"><StatusTab aoReenviar={() => sit.refetch()} /></TabsContent>
        <TabsContent value="comandos" className="mt-4"><ComandosTab /></TabsContent>
        {gestor && <TabsContent value="ajustes" className="mt-4"><AjustesTab situacao={sit.data} aoSalvar={() => sit.refetch()} /></TabsContent>}
      </Tabs>
    </div>
  );
}

type SituacaoCfg = Awaited<ReturnType<typeof situacaoConfigurador>>;

function Conexao({ sit, carregando, testando, aoTestar }: { sit?: SituacaoCfg; carregando: boolean; testando: boolean; aoTestar: () => void }) {
  const c = sit?.conexao;
  const estado = carregando || !c ? null : c.estado;
  const visual = estado === "conectado" ? { cor: "bg-emerald-500", texto: "Conectado", classe: "text-emerald-700" }
    : estado === "erro" ? { cor: "bg-red-500", texto: "Falha na conexão", classe: "text-destructive" }
    : estado === "nao_configurado" ? { cor: "bg-amber-500", texto: "Conta não configurada", classe: "text-amber-700" }
    : null;
  const hora = (v?: string | null) => (v ? dataHora(v) : null);
  return (
    <div className="rounded-md border px-4 py-2 min-w-[240px] max-w-[340px] space-y-0.5">
      <div className="text-xs text-muted-foreground">Conexão com a SMSMarket</div>
      {!visual ? <Loader2 className="h-4 w-4 animate-spin" /> : (
        <div className={`flex items-center gap-2 font-semibold ${visual.classe}`}>
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${visual.cor}`} aria-hidden /> {visual.texto}
        </div>
      )}
      {c?.mensagem && <div className="text-xs text-destructive">{c.mensagem}</div>}
      {c && c.estado !== "nao_configurado" && (
        <div className="text-xs text-muted-foreground space-y-0.5">
          <div>Testada às {new Date(c.verificadoEm).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}
            {c.estado === "erro" && c.okEm ? ` · último sucesso ${hora(c.okEm)}` : ""}</div>
          <div>Avisos de entrega (webhook): {c.webhookEm ? `último ${hora(c.webhookEm)}` : c.ultimoEnvioEm ? <span className="text-amber-700">nenhum recebido ainda — confira o cadastro do webhook na SMSMarket</span> : "nenhum ainda (chegam depois do primeiro envio)"}</div>
          {c.ultimoEnvioEm && <div>Último SMS aceito: {hora(c.ultimoEnvioEm)}</div>}
        </div>
      )}
      <button type="button" className="text-xs text-primary hover:underline" onClick={aoTestar} disabled={testando}>
        {testando ? "Testando…" : "Testar conexão"}
      </button>
    </div>
  );
}

interface Comando { id: string; nome: string; modelo: string | null; conteudo: string; intervalo_segundos: number; ativo: boolean; recuperacao?: boolean }

function useComandos() {
  return useQuery({
    queryKey: ["cfg-comandos"],
    queryFn: async () => {
      const { data, error } = await db.from("cfg_comandos").select("*").order("modelo", { nullsFirst: true }).order("nome");
      if (error) throw error;
      return (data ?? []) as Comando[];
    },
  });
}

function Etapas({ mensagens, intervalo }: { mensagens: string[]; intervalo: number }) {
  if (!mensagens.length) return null;
  return (
    <ol className="rounded bg-muted p-2 text-xs space-y-1">
      {mensagens.map((m, i) => (
        <li key={i} className="flex gap-2">
          <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
          <span className="font-mono break-all flex-1">{m}</span>
          {i < mensagens.length - 1 && <span className="text-muted-foreground whitespace-nowrap">+{intervalo} s</span>}
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- Enviar

type Equip = EquipamentoConfigurador & { placa?: string | null };
const COLUNAS_EQUIP: TableColumn<Equip>[] = [
  { id: "equipamento", label: "Equipamento", value: (e) => e.equipamento },
  { id: "placa", label: "Placa", value: (e) => e.placa },
  { id: "serie", label: "Série", value: (e) => e.serie, defaultHidden: true },
  { id: "modelo", label: "Modelo", value: (e) => e.modelo },
  { id: "status", label: "Status no GSystem", value: (e) => e.statusGsystem?.replace(/_/g, " ") },
  { id: "cliente", label: "Cliente", value: (e) => e.cliente },
  { id: "numero", label: "Número do chip", value: (e) => e.numero || "sem número do chip" },
  { id: "operadora", label: "Operadora", value: (e) => e.operadora, defaultHidden: true },
  { id: "ultimo", label: "Último envio", value: (e) => (e.ultimoEnvio ? ROTULO_SITUACAO[e.ultimoEnvio.situacao as Situacao] ?? e.ultimoEnvio.situacao : "") },
  { id: "ultimo_em", label: "Último envio em", value: (e) => diaIso(e.ultimoEnvio?.em), kind: "date", optionLabel: diaBr },
];

function celulaEquip(e: Equip, id: string) {
  switch (id) {
    case "equipamento": return <TableCell key={id} className="font-mono text-xs">{e.equipamento}</TableCell>;
    case "placa": return <TableCell key={id} className="font-mono text-xs font-semibold whitespace-nowrap">{e.placa ?? "—"}</TableCell>;
    case "serie": return <TableCell key={id} className="font-mono text-xs">{e.serie ?? "—"}</TableCell>;
    case "modelo": return <TableCell key={id} className="text-sm">{e.modelo ?? "—"}</TableCell>;
    case "status": return <TableCell key={id} className="text-xs">{e.statusGsystem?.replace(/_/g, " ") ?? "—"}</TableCell>;
    case "cliente": return <TableCell key={id} className="text-sm max-w-[200px] truncate" title={e.cliente ?? ""}>{e.cliente ?? "—"}</TableCell>;
    case "numero": return <TableCell key={id} className="text-sm">{e.numero ? <span className="font-mono text-xs">{e.numero}</span> : <span className="text-xs text-amber-700">sem número do chip</span>}</TableCell>;
    case "operadora": return <TableCell key={id} className="text-xs">{e.operadora ?? "—"}</TableCell>;
    case "ultimo": return <TableCell key={id}>{e.ultimoEnvio ? <SeloSituacao s={e.ultimoEnvio.situacao as Situacao} /> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>;
    case "ultimo_em": return <TableCell key={id} className="text-xs text-muted-foreground whitespace-nowrap">{dataHora(e.ultimoEnvio?.em)}</TableCell>;
    default: return null;
  }
}

function EnviarTab({ aoEnviar }: { aoEnviar: () => void }) {
  const qc = useQueryClient();
  const listar = useServerFn(equipamentosConfigurador);
  const enviar = useServerFn(enviarComandoConfigurador);
  const comandos = useComandos();
  const [busca, setBusca] = useState("");
  const [modelo, setModelo] = useState("todos");
  const [status, setStatus] = useState("todos");
  const [soComNumero, setSoComNumero] = useState(true);
  const [aplicado, setAplicado] = useState({ busca: "", modelo: "todos", status: "todos", soComNumero: true });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [modo, setModo] = useState<"comando" | "texto">("comando");
  const [comandoId, setComandoId] = useState("");
  const [texto, setTexto] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [destino, setDestino] = useState<"estoque" | "avulso">("estoque");
  const [telefones, setTelefones] = useState("");
  const avulsos = lerNumerosAvulsos(telefones);

  const { map: placaMap, isLoading: placasCarregando } = usePlacaMap();
  // A placa vem dos veículos do GSystem (no navegador): os equipamentos das placas buscadas vão junto para o servidor.
  const idsPorPlaca = useMemo(() => {
    const termos = aplicado.busca.toUpperCase().split(/[\s,;]+/).map((t) => t.replace(/[^A-Z0-9]/g, "")).filter((t) => t.length >= 3);
    if (!termos.length) return [];
    const ids: string[] = [];
    for (const [k, info] of placaMap) {
      const p = info.placa.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (termos.some((t) => p.includes(t))) ids.push(k);
    }
    return ids.slice(0, 3000);
  }, [aplicado.busca, placaMap]);
  const lista = useQuery({
    queryKey: ["cfg-equipamentos", aplicado, idsPorPlaca],
    enabled: !aplicado.busca || !placasCarregando,
    queryFn: () => listar({ data: {
      idsPorPlaca: idsPorPlaca.length ? idsPorPlaca : undefined,
      busca: aplicado.busca || undefined,
      modelos: aplicado.modelo === "todos" ? undefined : [aplicado.modelo],
      status: aplicado.status === "todos" ? undefined : [aplicado.status],
      soComNumero: aplicado.soComNumero,
      limite: 1000,
    } }),
  });
  const equips: Equip[] = useMemo(
    () => (lista.data?.equipamentos ?? []).map((e) => ({ ...e, placa: placaOf(placaMap, [e.codigo, e.equipamento, e.serie])?.placa ?? null })),
    [lista.data, placaMap],
  );
  const porId = useMemo(() => new Map(equips.map((e) => [e.equipamento, e])), [equips]);
  const selecionados = [...sel].map((id) => porId.get(id)).filter(Boolean) as EquipamentoConfigurador[];
  const comando = (comandos.data ?? []).find((c) => c.id === comandoId);
  const conteudo = modo === "comando" ? comando?.conteudo ?? "" : texto;
  const foraDoModelo = modo === "comando" && comando ? selecionados.filter((e) => !comandoServeModelo(comando.modelo, e.modelo)).length : 0;
  const etapas = mensagensDoComando(conteudo);
  const intervalo = modo === "comando" ? intervaloValido(comando?.intervalo_segundos) : INTERVALO_PADRAO_S;
  const ps = etapas.reduce((t, m) => t + partesSms(m).partes, 0);
  const especial = etapas.some((m) => partesSms(m).especial);
  const tabela = useTableColumns("configurador-equipamentos", COLUNAS_EQUIP, equips);
  const linhasEquip = tabela.filteredRows;
  const selecionaveis = linhasEquip.filter((e) => e.numero);
  const todosMarcados = selecionaveis.length > 0 && selecionaveis.every((e) => sel.has(e.equipamento));

  const envio = useMutation({
    mutationFn: () => enviar({ data: {
      equipamentos: destino === "estoque" ? [...sel] : [],
      numeros: destino === "avulso" ? avulsos.validos : [],
      comandoId: modo === "comando" ? comandoId : undefined,
      texto: modo === "texto" ? texto : undefined,
    } }),
    onSuccess: (r) => {
      setConfirmar(false);
      const partes = [r.etapas > 1 ? `1º SMS enviado a ${r.enviados} equipamento(s); os outros ${r.etapas - 1} saem a cada ${r.intervalo} s` : `${r.enviados} enviado(s)`];
      if (r.falhas) partes.push(`${r.falhas} com falha`);
      if (r.pulados.length) partes.push(`${r.pulados.length} fora do envio`);
      (r.erroGeral ? toast.error : toast.success)(r.erroGeral ? `${partes.join(", ")}. ${r.erroGeral}` : partes.join(", "));
      setSel(new Set());
      setTelefones("");
      qc.invalidateQueries({ queryKey: ["cfg-envios"] });
      qc.invalidateQueries({ queryKey: ["cfg-equipamentos"] });
      aoEnviar();
    },
    onError: (e: any) => toast.error(e?.message || "Erro ao enviar"),
  });

  const qtdDestinos = destino === "avulso" ? avulsos.validos.length : sel.size;
  const qtdRecebem = destino === "avulso" ? avulsos.validos.length : sel.size - foraDoModelo;
  const alternar = (id: string, v: boolean) => setSel((s) => { const n = new Set(s); v ? n.add(id) : n.delete(id); return n; });

  return (
    <div className="space-y-4">
      <div className="rounded-md border p-3 space-y-3">
        <div className="grid gap-3 md:grid-cols-[1fr_200px_180px_auto]">
          <div className="space-y-1">
            <Label>Buscar</Label>
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Placa, IMEI, série, cliente ou número; cole vários separados por espaço ou vírgula"
              onKeyDown={(e) => { if (e.key === "Enter") setAplicado({ busca, modelo, status, soComNumero }); }} />
          </div>
          <div className="space-y-1">
            <Label>Modelo</Label>
            <Select value={modelo} onValueChange={setModelo}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {(lista.data?.modelos ?? []).map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Status no GSystem</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {(lista.data?.status ?? []).map((m) => <SelectItem key={m} value={m}>{m.replace(/_/g, " ")}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={() => setAplicado({ busca, modelo, status, soComNumero })}>Filtrar</Button>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={soComNumero} onCheckedChange={(v) => { setSoComNumero(v); setAplicado({ busca, modelo, status, soComNumero: v }); }} />
          Só equipamentos com número do chip
        </label>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-2">
          <TableToolbar state={tabela} fileName="configurador-equipamentos" count={linhasEquip.length} />
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {lista.isLoading ? "Carregando…" : `${lista.data?.total ?? 0} equipamento(s)${(lista.data?.total ?? 0) > equips.length ? `, mostrando ${equips.length}` : ""} · ${lista.data?.comNumero ?? 0} com número`}
            </span>
            <span className="font-medium text-foreground">{sel.size} selecionado(s)</span>
          </div>
          <div className="rounded-md border max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-background z-10">
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox checked={todosMarcados} aria-label="Selecionar todos"
                      onCheckedChange={(v) => setSel((s) => { const n = new Set(s); for (const e of selecionaveis) v === true ? n.add(e.equipamento) : n.delete(e.equipamento); return n; })} />
                  </TableHead>
                  {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.isLoading ? (
                  <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
                ) : linhasEquip.length === 0 ? (
                  <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-center text-sm text-muted-foreground py-6">Nenhum equipamento com esses filtros.</TableCell></TableRow>
                ) : linhasEquip.map((e) => (
                  <TableRow key={e.equipamento} className={e.numero ? "" : "opacity-60"}>
                    <TableCell>
                      <Checkbox checked={sel.has(e.equipamento)} disabled={!e.numero} aria-label={`Selecionar ${e.equipamento}`}
                        onCheckedChange={(v) => alternar(e.equipamento, v === true)} />
                    </TableCell>
                    {tabela.visibleColumns.map((c) => celulaEquip(e, c.id))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="rounded-md border p-3 space-y-3 h-fit lg:sticky lg:top-4">
          <h2 className="font-semibold">Enviar para</h2>
          <div className="flex gap-2">
            <Button size="sm" variant={destino === "estoque" ? "default" : "outline"} onClick={() => setDestino("estoque")}>Equipamentos do estoque</Button>
            <Button size="sm" variant={destino === "avulso" ? "default" : "outline"} onClick={() => setDestino("avulso")}>Telefone fora do cadastro</Button>
          </div>
          {destino === "estoque" ? (
            <p className="text-xs text-muted-foreground">{sel.size ? `${sel.size} equipamento(s) marcado(s) na lista.` : "Marque os equipamentos na lista ao lado."}</p>
          ) : (
            <div className="space-y-1">
              <Label>Telefone(s) com DDD</Label>
              <Textarea value={telefones} onChange={(e) => setTelefones(e.target.value)} rows={3} className="font-mono text-sm"
                placeholder={"(31) 99999-9999\nUm por linha, ou separados por vírgula"} />
              {telefones.trim() && (
                <p className="text-xs text-muted-foreground">
                  {avulsos.validos.length} telefone(s) válido(s)
                  {avulsos.invalidos.length > 0 && <span className="text-destructive"> · inválido(s): {avulsos.invalidos.join(", ")}</span>}
                </p>
              )}
            </div>
          )}
          <h2 className="font-semibold">Comando a enviar</h2>
          <div className="flex gap-2">
            <Button size="sm" variant={modo === "comando" ? "default" : "outline"} onClick={() => setModo("comando")}>Comando pronto</Button>
            <Button size="sm" variant={modo === "texto" ? "default" : "outline"} onClick={() => setModo("texto")}>Texto livre</Button>
          </div>
          {modo === "comando" ? (
            <div className="space-y-1">
              <Select value={comandoId} onValueChange={setComandoId}>
                <SelectTrigger><SelectValue placeholder={(comandos.data ?? []).length ? "Escolha o comando" : "Nenhum comando cadastrado"} /></SelectTrigger>
                <SelectContent>
                  {(comandos.data ?? []).filter((c) => c.ativo).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nome}{c.modelo ? ` · ${c.modelo}` : " · todos os modelos"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {comando && <Etapas mensagens={etapas} intervalo={intervalo} />}
            </div>
          ) : (
            <>
              <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} maxLength={4000} placeholder={"Uma linha = um SMS. Ex.:\nAPN,claro.com.br#\nRESET#"} className="font-mono text-sm" />
              {etapas.length > 1 && <Etapas mensagens={etapas} intervalo={intervalo} />}
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Variáveis: {"{imei}"}, {"{serie}"}, {"{modelo}"}, {"{numero}"} viram os dados de cada equipamento.
            {etapas.length > 0 && ` · ${etapas.length} mensagem(ns), ${ps} SMS por equipamento${especial ? " (tem acento ou símbolo: 70 caracteres por SMS)" : ""}.`}
          </p>
          {destino === "estoque" && foraDoModelo > 0 && <p className="text-xs text-amber-700">{foraDoModelo} selecionado(s) são de outro modelo e ficam fora deste comando.</p>}
          <Button className="w-full" disabled={!qtdDestinos || !etapas.length || envio.isPending || (destino === "avulso" && avulsos.invalidos.length > 0)} onClick={() => setConfirmar(true)}>
            <Send className="h-4 w-4 mr-2" /> {qtdDestinos <= 1 ? "Enviar" : destino === "avulso" ? `Enviar para ${qtdDestinos} telefones` : `Enviar para ${qtdDestinos} equipamentos`}
          </Button>
        </div>
      </div>

      <Dialog open={confirmar} onOpenChange={(o) => !envio.isPending && setConfirmar(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar envio de SMS</DialogTitle>
            <DialogDescription>
              {qtdRecebem} {destino === "avulso" ? "telefone(s)" : "equipamento(s)"} recebem este comando{ps > 0 && ` (cerca de ${qtdRecebem * ps} SMS do saldo)`}.
              {etapas.length > 1 && ` São ${etapas.length} mensagens para cada um, uma por vez, com ${intervalo} s entre elas.`}
            </DialogDescription>
          </DialogHeader>
          <Etapas mensagens={etapas} intervalo={intervalo} />
          {destino === "avulso" ? (
            <ul className="text-xs text-muted-foreground space-y-0.5">
              {avulsos.validos.slice(0, 20).map((n) => <li key={n} className="font-mono">{formatarTelefone(n)}</li>)}
              {avulsos.validos.length > 20 && <li>e mais {avulsos.validos.length - 20}</li>}
            </ul>
          ) : selecionados.length <= 10 && (
            <ul className="text-xs text-muted-foreground space-y-0.5">
              {selecionados.map((e) => <li key={e.equipamento}>{e.equipamento} · {e.modelo ?? "—"} · {e.numero}</li>)}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmar(false)} disabled={envio.isPending}>Cancelar</Button>
            <Button onClick={() => envio.mutate()} disabled={envio.isPending}>
              {envio.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />} Enviar agora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- Status

interface Envio {
  id: string; lote_id: string; sequencia_id: string; etapa: number; etapas: number; intervalo_segundos: number; agendado_para: string | null;
  equipamento: string; serie: string | null; modelo: string | null; cliente: string | null; numero: string;
  comando_nome: string | null; conteudo: string; situacao: Situacao; status_texto: string | null; erro: string | null; resposta: string | null;
  resposta_em: string | null; enviado_em: string | null; entregue_em: string | null; status_em: string | null; reenvio_de: string | null;
  created_by_nome: string | null; created_at: string;
}

interface Sequencia { id: string; equipamento: string; etapas: Envio[]; situacao: Situacao; criado: string; primeiro: Envio; placa?: string | null }

const andamento = (q: Sequencia) => {
  const p = progressoDaSequencia(q.etapas);
  return p.total > 1 ? `${p.saiu}/${p.total} enviadas · ${p.chegou}/${p.total} entregues` : ROTULO_SITUACAO[q.situacao];
};
const falhaDa = (q: Sequencia) => {
  const f = q.etapas.find((x) => x.situacao === "falha" && x.erro);
  return f ? `${q.etapas.length > 1 ? `Mensagem ${f.etapa}: ` : ""}${f.erro}` : "";
};
const respostasDa = (q: Sequencia) => q.etapas.filter((x) => x.resposta).map((x) => x.resposta as string);

const COLUNAS_STATUS: TableColumn<Sequencia>[] = [
  { id: "equipamento", label: "Equipamento", value: (q) => q.equipamento },
  { id: "placa", label: "Placa", value: (q) => q.placa },
  { id: "serie", label: "Série", value: (q) => q.primeiro.serie, defaultHidden: true },
  { id: "modelo", label: "Modelo", value: (q) => q.primeiro.modelo },
  { id: "numero", label: "Número", value: (q) => q.primeiro.numero },
  { id: "cliente", label: "Cliente", value: (q) => q.primeiro.cliente },
  { id: "comando", label: "Comando", value: (q) => q.primeiro.comando_nome || "Texto livre" },
  { id: "mensagens", label: "Mensagens", value: (q) => q.etapas.map((x) => x.conteudo).join(" | "), defaultHidden: true },
  { id: "situacao", label: "Situação", value: (q) => ROTULO_SITUACAO[q.situacao] },
  { id: "andamento", label: "Andamento", value: andamento },
  { id: "erro", label: "Falha", value: falhaDa },
  { id: "resposta", label: "Resposta do equipamento", value: (q) => respostasDa(q).join(" | ") },
  { id: "enviado", label: "Enviado em", value: (q) => diaIso(q.criado), kind: "date", optionLabel: diaBr },
  { id: "por", label: "Enviado por", value: (q) => q.primeiro.created_by_nome },
  { id: "reenvio", label: "Reenvio", value: (q) => !!q.primeiro.reenvio_de },
];

function celulaStatus(q: Sequencia, id: string) {
  const e = q.primeiro;
  switch (id) {
    case "equipamento": return <TableCell key={id} className="font-mono text-xs">{q.equipamento}</TableCell>;
    case "placa": return <TableCell key={id} className="font-mono text-xs font-semibold whitespace-nowrap">{q.placa ?? "—"}</TableCell>;
    case "serie": return <TableCell key={id} className="font-mono text-xs">{e.serie ?? "—"}</TableCell>;
    case "modelo": return <TableCell key={id} className="text-sm">{e.modelo ?? "—"}</TableCell>;
    case "numero": return <TableCell key={id} className="font-mono text-xs whitespace-nowrap">{e.numero}</TableCell>;
    case "cliente": return <TableCell key={id} className="text-xs max-w-[200px] truncate" title={e.cliente ?? ""}>{e.cliente ?? "—"}</TableCell>;
    case "comando": return (
      <TableCell key={id} className="max-w-[220px]">
        <div className="text-sm">{e.comando_nome ?? <span className="text-muted-foreground">Texto livre</span>}</div>
        <div className="font-mono text-xs text-muted-foreground break-all line-clamp-1" title={q.etapas.map((x) => x.conteudo).join("\n")}>{e.conteudo}{q.etapas.length > 1 ? " …" : ""}</div>
      </TableCell>
    );
    case "mensagens": return <TableCell key={id} className="font-mono text-xs break-all max-w-[260px]">{q.etapas.map((x) => x.conteudo).join(" | ")}</TableCell>;
    case "situacao": return <TableCell key={id}><SeloSituacao s={q.situacao} /></TableCell>;
    case "andamento": return <TableCell key={id} className="text-xs text-muted-foreground whitespace-nowrap">{q.etapas.length > 1 ? andamento(q) : e.status_texto ?? "—"}</TableCell>;
    case "erro": return <TableCell key={id} className="text-xs text-destructive max-w-[240px]">{falhaDa(q) || <span className="text-muted-foreground">—</span>}</TableCell>;
    case "resposta": {
      const rs = q.etapas.filter((x) => x.resposta);
      return (
        <TableCell key={id} className="max-w-[260px]">
          {rs.length ? rs.slice(-2).map((r) => (
            <div key={r.id}><span className="font-mono text-xs break-all">{r.resposta}</span> <span className="text-xs text-muted-foreground">{dataHora(r.resposta_em)}</span></div>
          )) : <span className="text-xs text-muted-foreground">—</span>}
        </TableCell>
      );
    }
    case "enviado": return <TableCell key={id} className="text-xs text-muted-foreground whitespace-nowrap">{dataHora(q.criado)}</TableCell>;
    case "por": return <TableCell key={id} className="text-xs">{e.created_by_nome ?? "—"}</TableCell>;
    case "reenvio": return <TableCell key={id} className="text-xs">{e.reenvio_de ? "Sim" : "Não"}</TableCell>;
    default: return null;
  }
}

function StatusTab({ aoReenviar }: { aoReenviar: () => void }) {
  const qc = useQueryClient();
  const reenviar = useServerFn(reenviarConfigurador);
  const conferir = useServerFn(conferirAgoraConfigurador);
  const [dias, setDias] = useState("7");
  const [filtro, setFiltro] = useState<"todos" | Situacao>("todos");
  const [soUltimo, setSoUltimo] = useState(false);
  const { map: placaMap } = usePlacaMap();
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [aberta, setAberta] = useState<Sequencia | null>(null);
  const envios = useQuery({
    queryKey: ["cfg-envios", dias],
    refetchInterval: (q) => ((q.state.data as Envio[] | undefined)?.some((e) => e.situacao === "pendente" || e.situacao === "na_fila") ? 5_000 : 30_000),
    queryFn: async () => {
      const desde = new Date(Date.now() - Number(dias) * 86400_000).toISOString();
      const { data, error } = await db.from("cfg_envios").select("*").gte("created_at", desde).order("created_at", { ascending: false }).order("etapa").limit(5000);
      if (error) throw error;
      return (data ?? []) as Envio[];
    },
  });
  // Uma linha por envio (todos os envios ao mesmo número aparecem); opcional: só o mais recente de cada equipamento.
  const atuais = useMemo(() => {
    const seqs = new Map<string, Envio[]>();
    for (const e of envios.data ?? []) seqs.set(e.sequencia_id, [...(seqs.get(e.sequencia_id) ?? []), e]);
    const lista: Sequencia[] = [...seqs.entries()].map(([id, etapas]) => {
      const ord = [...etapas].sort((x, y) => x.etapa - y.etapa);
      const placa = placaOf(placaMap, [ord[0].equipamento, ord[0].serie])?.placa ?? null;
      return { id, equipamento: ord[0].equipamento, etapas: ord, situacao: situacaoDaSequencia(ord), criado: ord[0].created_at, primeiro: ord[0], placa };
    }).sort((x, y) => y.criado.localeCompare(x.criado));
    if (!soUltimo) return lista;
    const vistos = new Set<string>();
    return lista.filter((q) => (vistos.has(q.equipamento) ? false : (vistos.add(q.equipamento), true)));
  }, [envios.data, soUltimo, placaMap]);
  const totais = totaisPorSituacao(atuais);
  const n = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visiveis = atuais.filter((q) => {
    const f = filtro === "todos" || q.situacao === filtro || (filtro === "na_fila" && q.situacao === "pendente");
    const e = q.primeiro;
    return f && (!busca.trim() || n([e.equipamento, q.placa, e.serie, e.cliente, e.numero, e.modelo, e.comando_nome, q.etapas.map((x) => x.conteudo).join(" ")].join(" ")).includes(n(busca.trim())));
  });
  const tabela = useTableColumns("configurador-status", COLUNAS_STATUS, visiveis);
  const linhas = tabela.filteredRows;
  const todosMarcados = linhas.length > 0 && linhas.every((q) => sel.has(q.id));

  const reenvio = useMutation({
    mutationFn: (sequencias: string[]) => reenviar({ data: { sequencias } }),
    onSuccess: (r) => {
      (r.erroGeral ? toast.error : toast.success)(`Reenvio iniciado para ${r.equipamentos} equipamento(s)${r.falhas ? `, ${r.falhas} com falha` : ""}${r.erroGeral ? `. ${r.erroGeral}` : ""}`);
      setSel(new Set());
      setAberta(null);
      qc.invalidateQueries({ queryKey: ["cfg-envios"] });
      aoReenviar();
    },
    onError: (e: any) => toast.error(e?.message || "Erro ao reenviar"),
  });
  const atualizar = useMutation({
    mutationFn: () => conferir(),
    onSuccess: (r) => { toast.success(`${r.atualizados} status e ${r.respostas} resposta(s) atualizados`); qc.invalidateQueries({ queryKey: ["cfg-envios"] }); },
    onError: (e: any) => toast.error(e?.message || "Erro ao consultar a SMSMarket"),
  });

  const CARTOES: { k: "todos" | Situacao; rotulo: string; v: number }[] = [
    { k: "todos", rotulo: soUltimo ? "Equipamentos" : "Envios", v: totais.total },
    { k: "na_fila", rotulo: "Enviando", v: totais.na_fila + totais.pendente },
    { k: "enviado", rotulo: ROTULO_SITUACAO.enviado, v: totais.enviado },
    { k: "entregue", rotulo: ROTULO_SITUACAO.entregue, v: totais.entregue },
    { k: "respondido", rotulo: ROTULO_SITUACAO.respondido, v: totais.respondido },
    { k: "falha", rotulo: ROTULO_SITUACAO.falha, v: totais.falha },
  ];

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 md:grid-cols-6">
        {CARTOES.map((c) => (
          <button key={c.k} type="button" onClick={() => setFiltro(c.k)}
            className={`rounded-md border p-2 text-left transition ${filtro === c.k ? "border-primary ring-1 ring-primary" : "hover:bg-muted"}`}>
            <div className="text-xs text-muted-foreground">{c.rotulo}</div>
            <div className="text-xl font-semibold tabular-nums">{c.v}</div>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={dias} onValueChange={setDias}>
          <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="1">Últimas 24 h</SelectItem>
            <SelectItem value="7">Últimos 7 dias</SelectItem>
            <SelectItem value="30">Últimos 30 dias</SelectItem>
            <SelectItem value="90">Últimos 90 dias</SelectItem>
          </SelectContent>
        </Select>
        <Input className="max-w-xs" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar equipamento, placa, cliente, comando…" />
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={soUltimo} onCheckedChange={setSoUltimo} /> Só o último envio de cada equipamento
        </label>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => atualizar.mutate()} disabled={atualizar.isPending}>
            {atualizar.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <RefreshCw className="h-4 w-4 mr-1" />} Atualizar status
          </Button>
          <Button size="sm" disabled={!sel.size || reenvio.isPending} onClick={() => reenvio.mutate([...sel])}>
            {reenvio.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Send className="h-4 w-4 mr-1" />} Reenviar {sel.size ? `(${sel.size})` : ""}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Uma linha por envio, do mais recente para o mais antigo (vários envios ao mesmo número aparecem todos). Clique na linha para ver cada mensagem. O reenvio recomeça da mensagem que falhou (ou do início, se nenhuma falhou).
        A SMSMarket avisa a entrega e a resposta do rastreador; o painel também confere sozinho a cada 5 minutos.
      </p>
      <TableToolbar state={tabela} fileName="configurador-status-envios" count={linhas.length} />
      <div className="rounded-md border max-h-[65vh] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              <TableHead className="w-10">
                <Checkbox checked={todosMarcados} aria-label="Selecionar todos" onCheckedChange={(v) => setSel(v === true ? new Set(linhas.map((q) => q.id)) : new Set())} />
              </TableHead>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {envios.isLoading ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 2}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
            ) : linhas.length === 0 ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 2} className="text-center text-sm text-muted-foreground py-6">{atuais.length ? "Nenhum envio com esses filtros." : "Nenhum envio no período."}</TableCell></TableRow>
            ) : linhas.map((q) => (
              <TableRow key={q.id} className="cursor-pointer" onClick={(ev) => { if (!(ev.target as HTMLElement).closest("button,[role=checkbox]")) setAberta(q); }}>
                <TableCell><Checkbox checked={sel.has(q.id)} aria-label={`Selecionar ${q.equipamento}`} onCheckedChange={(v) => setSel((s) => { const x = new Set(s); v === true ? x.add(q.id) : x.delete(q.id); return x; })} /></TableCell>
                {tabela.visibleColumns.map((c) => celulaStatus(q, c.id))}
                <TableCell>
                  <Button variant="ghost" size="icon" title="Reenviar" disabled={reenvio.isPending} onClick={() => reenvio.mutate([q.id])}><Send className="h-4 w-4" /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!aberta} onOpenChange={(o) => !o && setAberta(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Equipamento {aberta?.equipamento}</DialogTitle>
            <DialogDescription>{[aberta?.primeiro.modelo, aberta?.primeiro.numero, aberta?.primeiro.cliente].filter(Boolean).join(" · ")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>#</TableHead><TableHead>Mensagem</TableHead><TableHead>Situação</TableHead><TableHead>Resposta</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {aberta?.etapas.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell className="tabular-nums">{x.etapa}</TableCell>
                    <TableCell className="font-mono text-xs break-all max-w-[220px]">{x.conteudo}</TableCell>
                    <TableCell>
                      <SeloSituacao s={x.situacao} />
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {x.situacao === "falha" && x.erro ? <span className="text-destructive">{x.erro}</span>
                          : x.situacao === "pendente" ? (x.agendado_para ? `sai às ${new Date(x.agendado_para).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : "aguardando a mensagem anterior")
                          : <>{x.status_texto}{x.enviado_em && ` · ${dataHora(x.enviado_em)}`}</>}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs break-all max-w-[200px]">{x.resposta ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DialogFooter>
            <Button onClick={() => aberta && reenvio.mutate([aberta.id])} disabled={reenvio.isPending}>
              {reenvio.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Send className="h-4 w-4 mr-1" />} Reenviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- Comandos

const COLUNAS_COMANDOS: TableColumn<Comando>[] = [
  { id: "nome", label: "Nome", value: (c) => c.nome },
  { id: "modelo", label: "Modelo", value: (c) => c.modelo ?? "Todos" },
  { id: "mensagens", label: "Mensagens", value: (c) => mensagensDoComando(c.conteudo).join(" | ") },
  { id: "qtd", label: "Qtde de SMS", value: (c) => mensagensDoComando(c.conteudo).length, kind: "number" },
  { id: "intervalo", label: "Intervalo (s)", value: (c) => c.intervalo_segundos, kind: "number" },
  { id: "recuperacao", label: "Reinício padrão", value: (c) => !!c.recuperacao },
  { id: "ativo", label: "Ativo", value: (c) => c.ativo },
];

function celulaComando(c: Comando, id: string) {
  switch (id) {
    case "nome": return <TableCell key={id} className="font-medium">{c.nome}</TableCell>;
    case "modelo": return <TableCell key={id} className="text-sm">{c.modelo ?? <span className="text-muted-foreground">Todos</span>}</TableCell>;
    case "mensagens": return <TableCell key={id} className="max-w-[360px]"><Etapas mensagens={mensagensDoComando(c.conteudo)} intervalo={c.intervalo_segundos} /></TableCell>;
    case "qtd": return <TableCell key={id} className="text-sm tabular-nums">{mensagensDoComando(c.conteudo).length}</TableCell>;
    case "intervalo": return <TableCell key={id} className="text-sm tabular-nums">{mensagensDoComando(c.conteudo).length > 1 ? `${c.intervalo_segundos} s` : "—"}</TableCell>;
    case "recuperacao": return <TableCell key={id}>{c.recuperacao ? <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200" title="Usado no botão Tentar recuperar">Sim</Badge> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>;
    case "ativo": return <TableCell key={id}>{c.ativo ? <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200">Sim</Badge> : <Badge variant="secondary">Não</Badge>}</TableCell>;
    default: return null;
  }
}

function ComandosTab() {
  const qc = useQueryClient();
  const comandos = useComandos();
  const listar = useServerFn(equipamentosConfigurador);
  const modelosQ = useQuery({ queryKey: ["cfg-modelos"], staleTime: 10 * 60_000, queryFn: async () => (await listar({ data: { limite: 1 } })).modelos });
  const [aberto, setAberto] = useState(false);
  const [edit, setEdit] = useState<{ id?: string; nome: string; modelo: string; conteudo: string; intervalo: number; ativo: boolean; recuperacao: boolean }>({ nome: "", modelo: "todos", conteudo: "", intervalo: INTERVALO_PADRAO_S, ativo: true, recuperacao: false });
  const salvar = useMutation({
    mutationFn: async () => {
      if (!edit.nome.trim() || !edit.conteudo.trim()) throw new Error("Informe o nome e o texto do comando.");
      if (!mensagensDoComando(edit.conteudo).length) throw new Error("Informe ao menos uma mensagem.");
      const linha = { nome: edit.nome.trim(), modelo: edit.modelo === "todos" ? null : edit.modelo, conteudo: mensagensDoComando(edit.conteudo).join("\n"), intervalo_segundos: intervaloValido(edit.intervalo), ativo: edit.ativo, recuperacao: edit.recuperacao, updated_at: new Date().toISOString() };
      const { error } = edit.id ? await db.from("cfg_comandos").update(linha).eq("id", edit.id) : await db.from("cfg_comandos").insert(linha);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Comando salvo"); setAberto(false); qc.invalidateQueries({ queryKey: ["cfg-comandos"] }); },
    onError: (e: any) => toast.error(e?.message || "Erro ao salvar"),
  });
  const excluir = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("cfg_comandos").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { toast.success("Comando excluído"); qc.invalidateQueries({ queryKey: ["cfg-comandos"] }); },
    onError: (e: any) => toast.error(e?.message || "Erro ao excluir"),
  });
  const abrir = (c?: Comando, copiar = false) => {
    setEdit(c ? { id: copiar ? undefined : c.id, nome: copiar ? `${c.nome} (cópia)` : c.nome, modelo: c.modelo ?? "todos", conteudo: c.conteudo, intervalo: c.intervalo_segundos ?? INTERVALO_PADRAO_S, ativo: c.ativo, recuperacao: copiar ? false : !!c.recuperacao }
      : { nome: "", modelo: "todos", conteudo: "", intervalo: INTERVALO_PADRAO_S, ativo: true, recuperacao: false });
    setAberto(true);
  };
  const tabela = useTableColumns("configurador-comandos", COLUNAS_COMANDOS, comandos.data ?? []);
  const msgs = mensagensDoComando(edit.conteudo);
  const totalSms = msgs.reduce((t, m) => t + partesSms(m).partes, 0);
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground">Comandos prontos por modelo (sem modelo, vale para todos). Cada linha é um SMS: saem um por vez, com o intervalo do comando entre eles.</p>
        <Button size="sm" onClick={() => abrir()}><Plus className="h-4 w-4 mr-1" /> Novo comando</Button>
      </div>
      <TableToolbar state={tabela} fileName="configurador-comandos" count={tabela.filteredRows.length} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              <TableHead className="w-[120px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {comandos.isLoading ? <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
              : !tabela.filteredRows.length ? <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-center text-sm text-muted-foreground py-6">{(comandos.data ?? []).length ? "Nenhum comando com esses filtros." : "Nenhum comando cadastrado."}</TableCell></TableRow>
              : tabela.filteredRows.map((c) => (
                <TableRow key={c.id}>
                  {tabela.visibleColumns.map((col) => celulaComando(c, col.id))}
                  <TableCell>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" title="Editar" onClick={() => abrir(c)}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" title="Duplicar" onClick={() => abrir(c, true)}><Copy className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" title="Excluir" onClick={() => { if (confirm(`Excluir o comando "${c.nome}"? O histórico de envios continua.`)) excluir.mutate(c.id); }}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{edit.id ? "Editar comando" : "Novo comando"}</DialogTitle>
            <DialogDescription>Use {"{imei}"}, {"{serie}"}, {"{modelo}"} ou {"{numero}"} para trocar pelos dados de cada equipamento.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Nome *</Label><Input value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} placeholder="Ex.: APN Claro" /></div>
            <div className="space-y-1">
              <Label>Modelo</Label>
              <Select value={edit.modelo} onValueChange={(v) => setEdit({ ...edit, modelo: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os modelos</SelectItem>
                  {(modelosQ.data ?? []).map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  {edit.modelo !== "todos" && !(modelosQ.data ?? []).includes(edit.modelo) && <SelectItem value={edit.modelo}>{edit.modelo}</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Mensagens * <span className="font-normal text-muted-foreground">(uma linha = um SMS, na ordem)</span></Label>
              <Textarea rows={6} maxLength={4000} className="font-mono text-sm" value={edit.conteudo} onChange={(e) => setEdit({ ...edit, conteudo: e.target.value })}
                placeholder={"APN,claro.com.br#\nSERVER,1,servidor.com,5000,0#\nRESET#"} />
              {msgs.length > 0 && <p className="text-xs text-muted-foreground">{msgs.length} mensagem(ns), {totalSms} SMS por equipamento</p>}
            </div>
            <div className="space-y-1">
              <Label>Intervalo entre as mensagens (segundos)</Label>
              <Input type="number" min={5} max={600} className="w-32" value={edit.intervalo} onChange={(e) => setEdit({ ...edit, intervalo: Number(e.target.value) || INTERVALO_PADRAO_S })} />
              <p className="text-xs text-muted-foreground">A próxima mensagem só sai este tempo depois que a anterior foi enviada ao equipamento.</p>
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={edit.ativo} onCheckedChange={(v) => setEdit({ ...edit, ativo: v })} /> Ativo</label>
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm"><Switch checked={edit.recuperacao} onCheckedChange={(v) => setEdit({ ...edit, recuperacao: v })} /> Reinício padrão (botão Tentar recuperar)</label>
              <p className="text-xs text-muted-foreground">É o comando que o "Tentar recuperar" manda à placa sem comunicação. O marcado para o modelo ganha do marcado para todos os modelos.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>{salvar.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- Ajustes (admin/gestor)

function AjustesTab({ situacao, aoSalvar }: { situacao?: Awaited<ReturnType<typeof situacaoConfigurador>>; aoSalvar: () => void }) {
  const salvarFn = useServerFn(salvarAjustesConfigurador);
  const [usuario, setUsuario] = useState(situacao?.usuario ?? "");
  const [senha, setSenha] = useState("");
  const [tipo, setTipo] = useState(String(situacao?.tipoSms ?? 2));
  const salvar = useMutation({
    mutationFn: () => salvarFn({ data: { usuario, senha: senha || undefined, tipoSms: Number(tipo) } }),
    onSuccess: () => { toast.success("Ajustes salvos"); setSenha(""); aoSalvar(); },
    onError: (e: any) => toast.error(e?.message || "Erro ao salvar"),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-md border p-4 space-y-3">
        <h2 className="font-semibold">Conta da SMSMarket</h2>
        {situacao?.origem === "ambiente" && <p className="text-xs text-muted-foreground">Usuário e senha vêm do servidor (variáveis de ambiente) e têm prioridade sobre o que for salvo aqui.</p>}
        <div className="space-y-1"><Label>Usuário</Label><Input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="off" /></div>
        <div className="space-y-1">
          <Label>Senha</Label>
          <Input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" placeholder={situacao?.configurado ? "•••••• (deixe vazio para manter)" : ""} />
        </div>
        <div className="space-y-1">
          <Label>Tipo de SMS</Label>
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="2">Interativo (aceita a resposta do equipamento)</SelectItem>
              <SelectItem value="0">Simples</SelectItem>
              <SelectItem value="1">Flash</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>{salvar.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Salvar</Button>
      </div>
      <AjustesRecuperacao />
      <div className="rounded-md border p-4 space-y-3 text-sm">
        <h2 className="font-semibold">No painel da SMSMarket</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>Em <b>Perfil › Webhook / API › Controle de acesso</b>, marque <b>Permitir livre acesso</b> (o servidor do Gestão não tem IP fixo).</li>
          <li>
            Em <b>Perfil › Webhook / API</b>, cadastre o webhook com método <b>GET</b>, evento <b>all</b> e canal <b>SMS</b>, neste endereço:
            {situacao?.webhook ? (
              <div className="mt-1 flex gap-1">
                <Input readOnly value={situacao.webhook} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Button size="icon" variant="outline" title="Copiar" onClick={() => { navigator.clipboard.writeText(situacao.webhook!); toast.success("Endereço copiado"); }}><Copy className="h-4 w-4" /></Button>
              </div>
            ) : <div className="text-muted-foreground">Endereço indisponível.</div>}
            <div className="text-xs text-muted-foreground mt-1">O endereço tem uma chave própria: não compartilhe.</div>
          </li>
        </ol>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Tentar recuperar (admin/gestor)

function AjustesRecuperacao() {
  const ler = useServerFn(ajustesRecuperacaoFn);
  const salvarFn = useServerFn(salvarAjustesRecuperacaoFn);
  const q = useQuery({ queryKey: ["cfg-recuperacao-ajustes"], queryFn: () => ler() });
  const [form, setForm] = useState<{ automatico: boolean; esperaMin: number; maxDia: number } | null>(null);
  const atual = form ?? (q.data ? { automatico: q.data.automatico, esperaMin: q.data.esperaMin, maxDia: q.data.maxDia } : null);
  const salvar = useMutation({
    mutationFn: () => salvarFn({ data: atual! }),
    onSuccess: () => { toast.success("Ajustes do Tentar recuperar salvos"); setForm(null); q.refetch(); },
    onError: (e: any) => toast.error(e?.message || "Erro ao salvar"),
  });
  const p = q.data?.previa;
  return (
    <div className="rounded-md border p-4 space-y-3 text-sm">
      <h2 className="font-semibold">Tentar recuperar (placa sem comunicação)</h2>
      <p className="text-xs text-muted-foreground">O botão manda o comando marcado como reinício padrão do modelo. O envio automático manda o mesmo comando às placas sem comunicação de cada importação do Reconnect.</p>
      {!atual ? <Loader2 className="h-4 w-4 animate-spin" /> : (
        <>
          <label className="flex items-center gap-2"><Switch checked={atual.automatico} onCheckedChange={(v) => setForm({ ...atual, automatico: v })} /> Envio automático pelo Reconnect</label>
          {p && (
            <p className="text-xs text-muted-foreground">
              Hoje: {p.semComunicacao} placa(s) sem comunicação no Reconnect; {p.candidatas} receberiam o reinício
              {p.jaTentadas ? `, ${p.jaTentadas} já tentada(s) nos últimos 7 dias` : ""}{p.foraDoLimite ? `, ${p.foraDoLimite} acima do limite do dia` : ""}.
              Cada placa gasta um SMS por linha do comando.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <div className="space-y-1"><Label>Esperar o retorno (min)</Label><Input type="number" min={5} max={240} className="w-28" value={atual.esperaMin} onChange={(e) => setForm({ ...atual, esperaMin: Number(e.target.value) || 15 })} /></div>
            <div className="space-y-1"><Label>Máximo automático por dia</Label><Input type="number" min={0} max={5000} className="w-28" value={atual.maxDia} onChange={(e) => setForm({ ...atual, maxDia: Math.max(0, Number(e.target.value) || 0) })} /></div>
          </div>
          <Button onClick={() => salvar.mutate()} disabled={salvar.isPending || !form}>{salvar.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Salvar</Button>
        </>
      )}
    </div>
  );
}

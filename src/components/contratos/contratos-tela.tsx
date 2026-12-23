import { type SignatarioAutentique } from "@/lib/contratos-signatarios";
import { useMemo, useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plus, Search, Loader2, Send, Copy, PenLine, Ban, Printer, Eye, Download, Trash2, FileSignature, RefreshCw, ExternalLink, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDataBR, hojeSP } from "@/lib/finance";
import { formatCpf, isValidCpf } from "@/lib/crm-proposal";
import {
  PLANOS, STATUS_LABEL, EVENTO_LABEL, situacao, fimVigencia, formatarDoc, soDigitos, mascararCpf, rotuloDocumento, tipoDoDocumento,
  ehTermoCiencia, contratoParaReferencia, NOME_TERMO_CIENCIA, PRAZO_CIENCIA_DIAS,
  type DadosContrato, type Veiculo, type SituacaoContrato,
} from "@/lib/contratos";
import { TermoAnexoDialog } from "./novo-termo";
import { GerarEmMassaDialog, NomeComEmpresas } from "./gerar-em-massa";
import { contatosDaEmpresa, contatoPadrao, tipoPessoaDoDocumento, mapaStatusEmpresas, statusClienteDoContrato, type ContatoContrato, type EmpresaContrato } from "@/lib/contratos-empresas";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";
import { EQUIPAMENTOS_PADRAO } from "@/lib/contratos-modelos";
import { AcoesLote } from "./acoes-lote";
import { AlterarSituacaoDialog } from "./alterar-situacao";
import { MoverCategoriaDialog } from "./mover-categoria";
import { ReajustesTab } from "./reajustes-tab";
import { GsystemNaLista, ArquivoGsystem, MesmoQueAutentique, ViaNoGsystem, ClientesSemContratoTabela, ClientesAtivosTabela } from "./gsystem-tab";
import { resumoContratosGsystemFn } from "@/lib/contratos-gsystem.functions";
import { agruparPorCliente, clientesAtivosComSituacao, clientesSemContrato, ehCopiaLigada, ehPendente, sugerirMesmo } from "@/lib/contratos-duplicados";
import { financeiroContratosFn } from "@/lib/contratos-automacao.functions";
import { salvarObservacaoContratoFn, ajustarContratoImportado, assinarInterno, atualizarAutentique, buscarClienteGsystem, cancelarContrato, enviarAutentique, enviarContrato, prepararModelos, previaContrato, statusAutentique } from "@/lib/contratos.functions";
import { CONTRATO_CSS } from "./contrato-css";

const db = supabase as any; // tabelas novas ainda fora dos tipos gerados

type Contrato = {
  id: string; numero: number; status: "rascunho" | "enviado" | "assinado" | "cancelado" | "nao_assinado" | "aceito_tacito"; cliente_nome: string; cliente_documento: string;
  dados: DadosContrato; vigencia_inicio: string | null; vigencia_meses: number; renovacao_automatica: boolean;
  valor_mensal: number | null; valor_implantacao: number | null; signatario_nome: string | null; signatario_cpf: string | null;
  signatario_email: string | null; signatario_telefone: string | null; conteudo_html: string | null; hash_sha256: string | null;
  token: string; enviado_em: string | null; visualizado_em: string | null; assinado_em: string | null; assinatura_nome: string | null;
  assinatura_ip: string | null; assinatura_user_agent: string | null; assinatura_canal: string | null;
  contratada_assinado_nome: string | null; contratada_assinado_em: string | null; contratada_ip: string | null;
  testemunhas: { nome: string; cpf: string; assinado_em: string; ip: string | null }[]; cancelado_motivo: string | null; created_at: string;
  provedor: "proprio" | "autentique" | "gsystem"; provedor_documento_id: string | null; provedor_link: string | null; provedor_verificacao: string | null;
  provedor_sandbox: boolean; arquivo_assinado_url: string | null; assinatura_geo: string | null;
  provedor_signatarios?: SignatarioAutentique[] | null; created_by?: string | null;
  pasta?: string | null;
  categoria?: "cliente" | "fornecedor" | null;
  observacao?: string | null;
  tipo_documento?: "contrato" | "termo" | null; modelo_termo_id?: string | null; modelo_termo_nome?: string | null; origem_contrato_id?: string | null;
};
const COLS = "id, numero, status, cliente_nome, cliente_documento, dados, vigencia_inicio, vigencia_meses, renovacao_automatica, valor_mensal, valor_implantacao, signatario_nome, signatario_cpf, signatario_email, signatario_telefone, conteudo_html, hash_sha256, token, enviado_em, visualizado_em, assinado_em, assinatura_nome, assinatura_ip, assinatura_user_agent, assinatura_canal, contratada_assinado_nome, contratada_assinado_em, contratada_ip, testemunhas, cancelado_motivo, created_at, provedor, provedor_documento_id, provedor_link, provedor_verificacao, provedor_sandbox, arquivo_assinado_url, assinatura_geo, provedor_signatarios, created_by, tipo_documento, modelo_termo_id, modelo_termo_nome, origem_contrato_id";

const dh = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const num = (s?: string) => { const n = Number(String(s ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };

function SituacaoBadge({ s }: { s: SituacaoContrato }) {
  const cls: Record<string, string> = {
    rascunho: "", enviado: "border-amber-500 text-amber-600", assinado: "bg-emerald-600 text-white hover:bg-emerald-600",
    vigente: "bg-emerald-600 text-white hover:bg-emerald-600", vencendo: "bg-amber-500 text-white hover:bg-amber-500", encerrado: "", cancelado: "",
    nao_assinado: "border-red-500/60 text-red-700", aceito_tacito: "bg-sky-600 text-white hover:bg-sky-600",
  };
  return <Badge variant={s === "rascunho" || s === "encerrado" ? "secondary" : s === "cancelado" ? "outline" : s === "enviado" || s === "nao_assinado" ? "outline" : "default"} className={cls[s]}>{STATUS_LABEL[s]}</Badge>;
}

export function ContratosTela() {
  const { hasRole } = useAuth();
  const gestor = hasRole("admin") || hasRole("gestor");
  const preparar = useServerFn(prepararModelos);
  useQuery({ queryKey: ["contratos-modelos-preparados"], queryFn: () => preparar(), staleTime: Infinity });
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><FileSignature className="h-6 w-6" /> Contratos</h1>
        <p className="text-sm text-muted-foreground">Contratos com assinatura eletrônica própria (CPF + código por WhatsApp/e-mail + registro de IP e hash do documento).</p>
      </div>
      <Tabs defaultValue="lista">
        <TabsList>
          <TabsTrigger value="lista">Contratos</TabsTrigger>
          <TabsTrigger value="fornecedores">Fornecedores</TabsTrigger>
          <TabsTrigger value="reajustes">Reajustes</TabsTrigger>
          {gestor && <TabsTrigger value="modelos">Modelos</TabsTrigger>}
        </TabsList>
        <TabsContent value="lista" className="mt-4"><Lista gestor={gestor} categoria="cliente" /></TabsContent>
        <TabsContent value="fornecedores" className="mt-4"><Lista gestor={gestor} categoria="fornecedor" /></TabsContent>
        <TabsContent value="reajustes" className="mt-4"><ReajustesTab gestor={gestor} /></TabsContent>
        {gestor && <TabsContent value="modelos" className="mt-4"><Modelos /></TabsContent>}
      </Tabs>
    </div>
  );
}

/** Situações que contam como assinado no painel, de qualquer origem. */
const ASSINADOS: SituacaoContrato[] = ["assinado", "vigente", "vencendo"];

const brlCurto = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }));
function FinBadge({ f }: { f?: { status: string; contrato: number | null; realizado: number | null; diferenca: number | null; pct: number | null; origem: string } }) {
  if (!f || f.status === "sem_dados") return <span className="text-xs text-muted-foreground" title="Sem valor no contrato ou sem faturas/pagamentos para comparar">—</span>;
  const titulo = `Contrato ${brlCurto(f.contrato)} · ${f.origem === "pagamentos" ? "pago" : "faturado"} (média 3 meses) ${brlCurto(f.realizado)}`;
  if (f.status === "ok") return <Badge variant="outline" className="text-[10px] border-emerald-500/50 text-emerald-700" title={titulo}>ok</Badge>;
  return <Badge variant="outline" className={`text-[10px] ${f.status === "abaixo" ? "border-red-500/50 text-red-700" : "border-amber-500/50 text-amber-700"}`} title={titulo}>
    {f.status === "abaixo" ? "↓" : "↑"} {brlCurto(f.diferenca)} ({f.pct?.toLocaleString("pt-BR")}%)
  </Badge>;
}

// ------------------------------------------------------------------ lista
/** Lista de contratos de uma aba: "Contratos" (clientes) ou "Fornecedores". */
function Lista({ gestor, categoria }: { gestor: boolean; categoria: "cliente" | "fornecedor" }) {
  const hoje = hojeSP();
  const [origem, setOrigem] = useState<"all" | "proprio" | "autentique" | "gsystem">("all");
  const [q, setQ] = useState("");
  // Por padrão só os pendentes (rascunho, aguardando assinatura, sem assinatura); os assinados ficam no filtro.
  const [f, setF] = useState("__pendentes");
  const [editar, setEditar] = useState<Contrato | "novo" | null>(null);
  const [abrir, setAbrir] = useState<Contrato | null>(null);
  const [pasta, setPasta] = useState("all");
  const [tipoDoc, setTipoDoc] = useState<"all" | "contrato" | "termo">("all");
  const [statusCli, setStatusCli] = useState<"all" | "Ativo" | "Inativo" | "Sem cadastro">("all");
  // Status do cliente (ativo/inativo) pelo cadastro de Empresas, que segue a situação no GSystem.
  const { data: mapaCli } = useQuery({
    queryKey: ["contratos-status-clientes"], staleTime: 5 * 60_000,
    queryFn: async () => {
      const out: { cnpj: string | null; is_active: boolean | null }[] = [];
      for (let i = 0; i < 20_000; i += 1000) {
        const { data, error } = await db.from("companies").select("cnpj, is_active").range(i, i + 999);
        if (error) throw new Error(error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return mapaStatusEmpresas(out);
    },
  });
  const statusDe = (c: Contrato) => statusClienteDoContrato(c.cliente_documento, mapaCli ?? new Map());
  const [novoTermo, setNovoTermo] = useState(false);
  const [emMassa, setEmMassa] = useState(false);
  const qcLista = useQueryClient();
  const abrirPorId = async (id: string) => {
    const { data } = await db.from("contratos").select(`${COLS}, pasta, categoria, observacao`).eq("id", id).maybeSingle();
    qcLista.invalidateQueries({ queryKey: ["contratos"] });
    if (data) setAbrir(data as Contrato);
  };
  const [soDivergentes, setSoDivergentes] = useState(false);
  const finFn = useServerFn(financeiroContratosFn);
  const { data: fin } = useQuery({ queryKey: ["contratos-financeiro"], queryFn: () => finFn(), retry: false, staleTime: 5 * 60_000 });
  const finPor = useMemo(() => (fin?.permitido ? fin.porContrato : {}), [fin]) as Record<string, { status: string; contrato: number | null; realizado: number | null; diferenca: number | null; pct: number | null; origem: string }>;
  const [sel, setSel] = useState<string[]>([]);
  const { data: contratos = [], isLoading } = useQuery({
    queryKey: ["contratos"],
    queryFn: async () => {
      // A coluna "pasta" vem da migração 0061; sem ela a lista continua funcionando.
      let r = await db.from("contratos").select(`${COLS}, pasta, categoria, observacao`).order("numero", { ascending: false }).limit(2000);
      if (r.error) r = await db.from("contratos").select(COLS).order("numero", { ascending: false }).limit(2000);
      return (r.data || []) as Contrato[];
    },
  });
  // Documento do GSystem ligado a um contrato do Autentique (o mesmo documento) não aparece de novo.
  const daAba = useMemo(() => contratos.filter((c) => (c.categoria ?? "cliente") === categoria), [contratos, categoria]);
  // Um número por cliente: os documentos do mesmo CPF/CNPJ ficam dentro do principal (ver agruparPorCliente).
  const grupos = useMemo(() => agruparPorCliente(daAba), [daAba]);
  const visiveis = useMemo(() => daAba.filter((c) => !ehCopiaLigada(c) && !grupos.principalDe.has(c.id)), [daAba, grupos]);
  const docsDe = (c: Contrato) => grupos.documentos.get(c.id) ?? [];
  // O cliente tem contrato assinado se qualquer documento dele (o principal ou os de dentro) está assinado.
  const contratoDoCliente = (c: Contrato): "Assinado" | "Pendente" => {
    const docs = docsDe(c);
    return (docs.length ? docs : [c]).some((d) => ASSINADOS.includes(situacao(d, hoje))) ? "Assinado" : "Pendente";
  };
  const doAutentique = useMemo(() => contratos.filter((c) => c.provedor === "autentique" && c.status !== "cancelado"), [contratos]);
  // Pendência também é cliente ativo da carteira sem nenhum contrato (pelo GSystem, conferido contra todas as origens).
  const resumoGsFn = useServerFn(resumoContratosGsystemFn);
  const { data: resumoGs } = useQuery({ queryKey: ["contratos-gsystem"], queryFn: () => resumoGsFn(), staleTime: 60_000, retry: false });
  const semContrato = useMemo(() => (categoria === "cliente" && resumoGs ? clientesSemContrato(resumoGs.linhas, contratos) : []), [categoria, resumoGs, contratos]);
  // Aba "Todos os clientes ativos": os clientes com rastreador vinculado no GSystem, cada um com a situação do contrato.
  const ativos = useMemo(() => (categoria === "cliente" && resumoGs ? clientesAtivosComSituacao(resumoGs.linhas, contratos) : []), [categoria, resumoGs, contratos]);
  const linhas = useMemo(() => visiveis.filter((c) => {
    const s = situacao(c, hoje);
    if (f === "__pendentes" ? !ehPendente(s) : f === "__assinados" ? !ASSINADOS.includes(s) : f !== "all" && s !== f) return false;
    if (tipoDoc !== "all" && tipoDoDocumento(c) !== tipoDoc) return false;
    if (origem !== "all" && (c.provedor ?? "proprio") !== origem) return false;
    if (statusCli !== "all" && statusClienteDoContrato(c.cliente_documento, mapaCli ?? new Map()) !== statusCli) return false;
    if (soDivergentes && !["abaixo", "acima"].includes(finPor[c.id]?.status ?? "")) return false;
    if (pasta === "sem" ? !!c.pasta : pasta !== "all" && c.pasta !== pasta) return false;
    const t = q.trim().toLowerCase();
    // A busca também acha o cliente pelo número ou arquivo de um documento que está dentro dele.
    const outros = docsDe(c).map((x) => `${x.numero} ${(x.dados as any)?.arquivo ?? ""}`).join(" ");
    return !t || `${c.numero} ${c.cliente_nome} ${c.cliente_documento} ${c.modelo_termo_nome ?? ""} ${outros}`.toLowerCase().includes(t);
  }), [visiveis, grupos, q, f, hoje, pasta, tipoDoc, origem, statusCli, mapaCli, soDivergentes, finPor]);
  const ORIGEM: Record<string, string> = { proprio: "Assinatura própria", autentique: "Autentique", gsystem: "GSystem" };
  const colunas = useMemo<TableColumn<Contrato>[]>(() => [
    { id: "numero", label: "Nº", value: (c) => c.numero, kind: "number" },
    { id: "cliente", label: "Cliente", value: (c) => c.cliente_nome },
    { id: "documento", label: "CPF/CNPJ", value: (c) => formatarDoc(c.cliente_documento) },
    { id: "status_cliente", label: "Status do cliente", value: (c) => statusClienteDoContrato(c.cliente_documento, mapaCli ?? new Map()) },
    { id: "situacao", label: "Situação", value: (c) => STATUS_LABEL[situacao(c, hoje)] },
    { id: "contrato_cliente", label: "Contrato do cliente", value: (c) => contratoDoCliente(c) },
    { id: "tipo", label: "Tipo", value: (c) => (tipoDoDocumento(c) === "termo" ? c.modelo_termo_nome || "Termo" : "Contrato") },
    { id: "origem", label: "Origem", value: (c) => ORIGEM[c.provedor ?? "proprio"] ?? c.provedor },
    { id: "categoria", label: "Categoria", value: (c) => (c.categoria === "fornecedor" ? "Fornecedor" : "Cliente"), defaultVisible: false },
    { id: "pasta", label: "Pasta", value: (c) => c.pasta ?? "", defaultVisible: false },
    { id: "observacao", label: "Observação", value: (c) => c.observacao ?? "", defaultVisible: categoria === "fornecedor" },
    { id: "vigencia_inicio", label: "Início da vigência", value: (c) => c.vigencia_inicio ?? "", kind: "date" },
    { id: "vigencia_fim", label: "Fim da vigência", value: (c) => (c.vigencia_inicio ? fimVigencia(c.vigencia_inicio, c.vigencia_meses, c.renovacao_automatica, hoje) : ""), kind: "date" },
    { id: "enviado", label: "Enviado", value: (c) => (c.enviado_em ? c.enviado_em.slice(0, 10) : ""), kind: "date" },
    { id: "assinado", label: "Assinado", value: (c) => (c.assinado_em ? c.assinado_em.slice(0, 10) : ""), kind: "date" },
    ...(fin?.permitido ? [{ id: "financeiro", label: "Financeiro", value: (c: Contrato) => finPor[c.id]?.status ?? "" }] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [mapaCli, hoje, fin?.permitido, finPor]);
  const tabela = useTableColumns(`contratos-lista-${categoria}`, colunas, linhas);
  const filtradas = tabela.filteredRows as Contrato[];
  const pag = usePagination(filtradas, { storageKey: `contratos-lista-${categoria}`, resetKeys: [q, f, pasta, tipoDoc, origem, statusCli, soDivergentes, tabela.filters] });
  const pastas = useMemo(() => [...new Set(contratos.map((c) => c.pasta).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR")), [contratos]);
  const todosMarcados = filtradas.length > 0 && filtradas.every((c) => sel.includes(c.id));
  const contar = (s: SituacaoContrato) => visiveis.filter((c) => situacao(c, hoje) === s).length;
  // Um painel só: todas as origens (assinatura própria, Autentique, GSystem) somam nos mesmos cartões.
  const cartoes: { f: string; rotulo: string; n: number; cor?: string }[] = [
    // "Sem assinatura" (do GSystem) não tem cartão próprio: entra em Pendentes, que é tudo o que ainda precisa ser corrigido.
    { f: "__pendentes", rotulo: "Pendentes (sem assinatura ou sem contrato)", n: visiveis.filter((c) => ehPendente(situacao(c, hoje))).length + semContrato.length },
    ...(categoria === "cliente" ? [{ f: "__clientes", rotulo: "Todos os clientes ativos", n: ativos.length }] : [{ f: "all", rotulo: "Todos", n: visiveis.length }]),
    { f: "__assinados", rotulo: "Assinados", n: visiveis.filter((c) => ASSINADOS.includes(situacao(c, hoje))).length },
    { f: "enviado", rotulo: STATUS_LABEL.enviado, n: contar("enviado") },
    { f: "vencendo", rotulo: STATUS_LABEL.vencendo, n: contar("vencendo"), cor: contar("vencendo") ? "text-amber-600" : "" },
    { f: "rascunho", rotulo: STATUS_LABEL.rascunho, n: contar("rascunho") },
    ...(contratos.some((c) => c.status === "aceito_tacito") ? [{ f: "aceito_tacito", rotulo: STATUS_LABEL.aceito_tacito, n: contar("aceito_tacito") }] : []),
  ];

  const celulaLista = (id: string, c: Contrato) => {
    switch (id) {
      case "cliente": return (<>{c.cliente_nome}<div className="text-xs">{docsDe(c).length > 1 && <Badge variant="outline" className="mr-1 text-[10px] border-primary/50 text-primary" title={`Documentos deste cliente: nº ${docsDe(c).map((x) => x.numero).join(", ")}`}>{docsDe(c).length} documentos</Badge>}{c.provedor === "gsystem" && (() => { const s1 = sugerirMesmo(c, doAutentique)[0]; return s1 ? <Badge variant="outline" className="text-[10px] border-amber-500/60 text-amber-700" title="Abra o contrato para confirmar se é o mesmo documento">pode ser o nº {s1.numero} do Autentique</Badge> : null; })()}{c.provedor === "autentique" && (c.dados as any)?.gsystem && <Badge variant="outline" className="ml-1 text-[10px]">também no GSystem</Badge>}{c.categoria === "fornecedor" && <Badge variant="outline" className="ml-1 text-[10px] border-violet-500/50 text-violet-700">Fornecedor</Badge>}{c.pasta && <Badge variant="secondary" className="ml-1 text-[10px]">{c.pasta}</Badge>}</div></>);
      case "documento": return <span className="text-xs text-muted-foreground">{formatarDoc(c.cliente_documento)}</span>;
      case "status_cliente": { const st = statusDe(c); return <Badge variant="outline" className={st === "Ativo" ? "border-emerald-500/60 text-emerald-700" : st === "Inativo" ? "border-red-500/60 text-red-700" : "text-muted-foreground"}>{st}</Badge>; }
      case "situacao": return <SituacaoBadge s={situacao(c, hoje)} />;
      case "contrato_cliente": { const cc = contratoDoCliente(c); return <Badge variant="outline" className={cc === "Assinado" ? "border-emerald-500/60 text-emerald-700" : "border-amber-500/60 text-amber-700"}>{cc}</Badge>; }
      case "tipo": return tipoDoDocumento(c) === "termo" ? <Badge variant="outline" className="text-[10px] border-sky-500/50 text-sky-700">{c.modelo_termo_nome || "Termo"}</Badge> : "Contrato";
      case "origem": return <span className="text-xs">{ORIGEM[c.provedor ?? "proprio"] ?? c.provedor}</span>;
      case "vigencia_inicio": return c.vigencia_inicio ? formatDataBR(c.vigencia_inicio) : "—";
      case "vigencia_fim": return c.vigencia_inicio ? formatDataBR(fimVigencia(c.vigencia_inicio, c.vigencia_meses, c.renovacao_automatica, hoje)) : "—";
      case "enviado": return dh(c.enviado_em);
      case "assinado": return dh(c.assinado_em);
      case "financeiro": return <FinBadge f={finPor[c.id]} />;
      case "categoria": return c.categoria === "fornecedor" ? "Fornecedor" : "Cliente";
      case "pasta": return c.pasta ?? "—";
      case "observacao": return <span className="text-xs whitespace-normal line-clamp-2 max-w-[280px] inline-block" title={c.observacao ?? ""}>{c.observacao || "—"}</span>;
      default: return String(colunas.find((x) => x.id === id)?.value(c) ?? "");
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        {cartoes.map((k) => (
          <Card key={k.f} className={`cursor-pointer ${f === k.f ? "ring-2 ring-primary" : ""}`} onClick={() => setF(f === k.f ? "__pendentes" : k.f)}>
            <CardContent className="p-3"><div className="text-xs text-muted-foreground">{k.rotulo}</div><div className={`text-2xl font-semibold ${k.cor ?? ""}`}>{k.n}</div></CardContent>
          </Card>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Buscar nº, cliente ou CNPJ" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={f} onValueChange={setF}>
          <SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__pendentes">Pendentes</SelectItem>
            {categoria === "cliente" && <SelectItem value="__clientes">Todos os clientes ativos</SelectItem>}
            <SelectItem value="all">Todas as situações</SelectItem>
            <SelectItem value="__assinados">Assinados (todos)</SelectItem>
            {(Object.keys(STATUS_LABEL) as SituacaoContrato[]).map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={tipoDoc} onValueChange={(v) => setTipoDoc(v as any)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Contratos e termos</SelectItem>
            <SelectItem value="contrato">Contratos ({daAba.filter((c) => tipoDoDocumento(c) === "contrato").length})</SelectItem>
            <SelectItem value="termo">Termos ({daAba.filter((c) => tipoDoDocumento(c) === "termo").length})</SelectItem>
          </SelectContent>
        </Select>
        <Select value={origem} onValueChange={(v) => setOrigem(v as any)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as origens</SelectItem>
            <SelectItem value="proprio">Assinatura própria ({daAba.filter((c) => (c.provedor ?? "proprio") === "proprio").length})</SelectItem>
            <SelectItem value="autentique">Autentique ({daAba.filter((c) => c.provedor === "autentique").length})</SelectItem>
            <SelectItem value="gsystem">GSystem ({daAba.filter((c) => c.provedor === "gsystem").length})</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusCli} onValueChange={(v) => setStatusCli(v as any)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Cliente ativo e inativo</SelectItem>
            <SelectItem value="Ativo">Cliente ativo ({daAba.filter((c) => statusDe(c) === "Ativo").length})</SelectItem>
            <SelectItem value="Inativo">Cliente inativo ({daAba.filter((c) => statusDe(c) === "Inativo").length})</SelectItem>
            <SelectItem value="Sem cadastro">Sem cadastro em Empresas ({daAba.filter((c) => statusDe(c) === "Sem cadastro").length})</SelectItem>
          </SelectContent>
        </Select>
        {pastas.length > 0 && (
          <Select value={pasta} onValueChange={setPasta}>
            <SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as pastas</SelectItem>
              <SelectItem value="sem">Sem pasta</SelectItem>
              {pastas.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {fin?.permitido && (
          <Button variant={soDivergentes ? "default" : "outline"} onClick={() => setSoDivergentes(!soDivergentes)} title={`Valor do contrato diferente do realizado em mais de ${fin.tolerancia}%`}>
            Valor divergente ({Object.values(finPor).filter((x) => x.status === "abaixo" || x.status === "acima").length})
          </Button>
        )}
        <GsystemNaLista gestor={gestor} />
        <Button variant="outline" onClick={() => setNovoTermo(true)}><FileSignature className="h-4 w-4 mr-1" />Anexar termo para assinatura</Button>
        <Button variant="outline" onClick={() => setEmMassa(true)}><Send className="h-4 w-4 mr-1" />Gerar em massa</Button>
        <Button onClick={() => setEditar("novo")}><Plus className="h-4 w-4 mr-1" />Novo contrato</Button>
      </div>
      <AcoesLote selecionados={contratos.filter((c) => sel.includes(c.id))} pastasLocais={pastas} onLimpar={() => setSel([])} />
      {f === "__clientes" ? <ClientesAtivosTabela linhas={ativos} carregando={!resumoGs} onNovo={() => setEditar("novo")} /> : <Card>
        {isLoading ? <Loader2 className="h-5 w-5 animate-spin m-4" /> : (
          <>
          <div className="px-3 pt-2"><TableToolbar state={tabela} fileName="contratos" count={filtradas.length} /></div>
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-8"><Checkbox checked={todosMarcados} onCheckedChange={(v) => setSel(v ? [...new Set([...sel, ...filtradas.map((c) => c.id)])] : sel.filter((id) => !filtradas.some((c) => c.id === id)))} aria-label="Marcar todos" /></TableHead>
              {tabela.visibleColumns.map((col) => <TableHead key={col.id} className="whitespace-nowrap"><ColumnFilterHeader column={col} state={tabela} /></TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {filtradas.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-center text-sm text-muted-foreground py-8">Nenhum contrato.</TableCell></TableRow>}
              {pag.linhas.map((c) => (
                <TableRow key={c.id} className="cursor-pointer" onClick={() => (c.status === "rascunho" && (tipoDoDocumento(c) === "contrato" || ehTermoCiencia(c)) ? setEditar(c) : setAbrir(c))}>
                  <TableCell onClick={(e) => e.stopPropagation()}><Checkbox checked={sel.includes(c.id)} onCheckedChange={(v) => setSel((x) => (v ? [...x, c.id] : x.filter((id) => id !== c.id)))} aria-label={`Marcar contrato ${c.numero}`} /></TableCell>
                  {tabela.visibleColumns.map((col) => <TableCell key={col.id} className={col.id === "cliente" ? "font-medium" : "whitespace-nowrap"}>{celulaLista(col.id, c)}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={pag} />
          </>
        )}
      </Card>}
      {f === "__pendentes" && semContrato.length > 0 && <ClientesSemContratoTabela linhas={semContrato} onNovo={() => setEditar("novo")} />}
      {editar && <Editor categoria={categoria} contrato={editar === "novo" ? null : editar} todos={contratos} onClose={() => setEditar(null)} onAbrir={(c) => { setEditar(null); setAbrir(c); }} />}
      {abrir && <Detalhe key={abrir.id} contrato={abrir} documentos={grupos.documentos.get(abrir.id) ?? []} principal={contratos.find((x) => x.id === grupos.principalDe.get(abrir.id))} onClose={() => setAbrir(null)} onAbrirId={(id) => { setAbrir(null); void abrirPorId(id); }} />}
      {emMassa && <GerarEmMassaDialog onClose={() => setEmMassa(false)} />}
      {novoTermo && <TermoAnexoDialog documentos={contratos.filter((c) => c.status !== "cancelado")} onClose={() => setNovoTermo(false)} onEnviado={(id) => { setNovoTermo(false); void abrirPorId(id); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ editor (rascunho)
const vazio = (): DadosContrato => ({
  tipo_pessoa: "PJ", cliente_nome: "", cliente_documento: "", endereco: "", planos: ["frotas"], instalacao: "credenciado",
  vigencia_meses: 12, vigencia_inicio: hojeSP(), veiculos: [], equipamentos: EQUIPAMENTOS_PADRAO, local: "São José da Lapa, MG",
});

function Editor({ contrato, todos, onClose, onAbrir, categoria = "cliente" }: { contrato: Contrato | null; todos: Contrato[]; onClose: () => void; onAbrir: (c: Contrato) => void; categoria?: "cliente" | "fornecedor" }) {
  const qc = useQueryClient();
  const buscar = useServerFn(buscarClienteGsystem);
  const previa = useServerFn(previaContrato);
  const [d, setD] = useState<DadosContrato>(() => ({ ...vazio(), ...(contrato?.dados ?? {}) }));
  const [sig, setSig] = useState({
    nome: contrato?.signatario_nome ?? "", cpf: contrato?.signatario_cpf ? formatCpf(contrato.signatario_cpf) : "",
    email: contrato?.signatario_email ?? "", telefone: contrato?.signatario_telefone ?? "",
  });
  const [renova, setRenova] = useState(contrato?.renovacao_automatica ?? true);
  const [buscando, setBuscando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [preview, setPreview] = useState<{ html: string; faltando: string[] } | null>(null);
  const set = <K extends keyof DadosContrato>(k: K, v: DadosContrato[K]) => setD((p) => ({ ...p, [k]: v }));
  // Cliente puxado de Contatos › Empresas: nome, CPF/CNPJ e contatos (quem assina); contrato busca o resto no GSystem.
  const [contatosEmpresa, setContatosEmpresa] = useState<ContatoContrato[]>([]);
  const [buscarGsystemApos, setBuscarGsystemApos] = useState(false);
  const usarContato = (c: ContatoContrato | null) => { if (c) setSig((s) => ({ ...s, nome: c.nome, telefone: c.telefone, email: c.email })); };
  useEffect(() => {
    if (!buscarGsystemApos) return;
    setBuscarGsystemApos(false);
    if (d.modelo !== "termo_ciencia") void doBuscar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscarGsystemApos]);
  const escolherEmpresa = (e: EmpresaContrato) => {
    const tipo = tipoPessoaDoDocumento(e.cnpj);
    if (!tipo) { toast.error("Essa empresa não tem CPF/CNPJ válido em Contatos › Empresas."); return; }
    const lista = contatosDaEmpresa(e);
    setContatosEmpresa(lista);
    setD((p) => ({ ...p, cliente_nome: e.name, cliente_documento: soDigitos(e.cnpj), tipo_pessoa: tipo, contrato_referencia: null }));
    usarContato(contatoPadrao(lista));
    setBuscarGsystemApos(true);
  };
  // Termo de ciência (modelo termo_ciencia): só contratante, contrato citado, local e data.
  const ciencia = d.modelo === "termo_ciencia";
  const contratosDoCliente = useMemo(() => todos.filter((x) => soDigitos(x.cliente_documento) === soDigitos(d.cliente_documento) && soDigitos(d.cliente_documento).length >= 11
    && tipoDoDocumento(x) === "contrato" && !["rascunho", "cancelado"].includes(x.status)), [todos, d.cliente_documento]);
  useEffect(() => {
    if (!ciencia || d.contrato_referencia) return;
    const ref = contratoParaReferencia(todos, d.cliente_documento);
    if (ref) setD((p) => ({ ...p, contrato_referencia: { id: ref.id, numero: ref.numero, enviado_em: ref.enviado_em } }));
  }, [ciencia, d.cliente_documento, d.contrato_referencia, todos]);

  const doBuscar = async () => {
    if (soDigitos(d.cliente_documento).length < 11) { toast.error("Informe o CPF/CNPJ do cliente."); return; }
    setBuscando(true);
    try {
      const r = await buscar({ data: { documento: d.cliente_documento } });
      if (!r.encontrado) { toast.error("Cliente não encontrado no GSystem."); return; }
      setD((p) => ({
        ...p, cliente_nome: r.nome || p.cliente_nome, endereco: r.endereco || p.endereco, email_cobranca: p.email_cobranca || r.email,
        tipo_pessoa: soDigitos(p.cliente_documento).length === 11 ? "PF" : "PJ", veiculos: r.veiculos.length ? r.veiculos : p.veiculos,
      }));
      if (r.telefone && !sig.telefone) setSig((s) => ({ ...s, telefone: r.telefone }));
      toast.success(`Dados do GSystem carregados (${r.veiculos.length} veículo(s)).`);
    } catch (e: any) { toast.error(e?.message ?? "Falha na busca."); } finally { setBuscando(false); }
  };

  const salvar = async (fechar = true): Promise<Contrato | null> => {
    if (!d.cliente_nome.trim() || soDigitos(d.cliente_documento).length < 11) { toast.error("Informe nome e CPF/CNPJ do cliente."); return null; }
    if (sig.cpf && !isValidCpf(sig.cpf)) { toast.error("CPF do signatário inválido."); return null; }
    setSalvando(true);
    const extrasCiencia = ciencia ? {
      tipo_documento: "termo", modelo_termo_nome: NOME_TERMO_CIENCIA, origem_contrato_id: d.contrato_referencia?.id ?? null,
      vigencia_inicio: null, renovacao_automatica: false, valor_mensal: null, valor_implantacao: null,
    } : {};
    const row = {
      cliente_nome: d.cliente_nome.trim(), cliente_documento: soDigitos(d.cliente_documento), dados: { ...d, cliente_documento: soDigitos(d.cliente_documento) },
      vigencia_inicio: d.vigencia_inicio || null, vigencia_meses: d.vigencia_meses || 12, renovacao_automatica: renova,
      valor_mensal: num(d.valor_mensalidade), valor_implantacao: num(d.valor_implantacao),
      signatario_nome: sig.nome.trim() || null, signatario_cpf: soDigitos(sig.cpf) || null, signatario_email: sig.email.trim() || null, signatario_telefone: soDigitos(sig.telefone) || null,
      ...extrasCiencia,
    };
    // Criado na aba Fornecedores já nasce como contrato de fornecedor.
    const q = contrato ? db.from("contratos").update(row).eq("id", contrato.id) : db.from("contratos").insert(categoria === "fornecedor" ? { ...row, categoria } : row);
    const { data, error } = await q.select(COLS).single();
    setSalvando(false);
    if (error) { toast.error(error.message); return null; }
    qc.invalidateQueries({ queryKey: ["contratos"] });
    if (fechar) { toast.success("Rascunho salvo."); onClose(); }
    return data as Contrato;
  };

  const verPrevia = async () => {
    try { setPreview(await previa({ data: { dados: d } })); } catch (e: any) { toast.error(e?.message ?? "Falha na prévia."); }
  };
  const excluir = async () => {
    if (!contrato || !confirm("Excluir este rascunho?")) return;
    const { error } = await db.from("contratos").delete().eq("id", contrato.id);
    if (error) toast.error(error.message); else { qc.invalidateQueries({ queryKey: ["contratos"] }); onClose(); }
  };
  const setVeic = (i: number, k: keyof Veiculo, v: string) => set("veiculos", d.veiculos.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const campo = (label: string, k: keyof DadosContrato, props: any = {}) => (
    <div><Label>{label}</Label><Input value={(d[k] as string) ?? ""} onChange={(e) => set(k, e.target.value as any)} {...props} /></div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{contrato ? `${rotuloDocumento(contrato)} (rascunho)` : ciencia ? "Novo termo de ciência" : "Novo contrato"}</DialogTitle></DialogHeader>

        {!contrato && (
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-sm">Documento</Label>
            <Select value={d.modelo ?? "licenciamento"} onValueChange={(v) => setD((p) => ({ ...p, modelo: v as any, data_documento: v === "termo_ciencia" ? p.data_documento || hojeSP() : p.data_documento }))}>
              <SelectTrigger className="w-[340px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="licenciamento">Contrato de licenciamento + Termo de Adesão</SelectItem>
                <SelectItem value="termo_ciencia">{NOME_TERMO_CIENCIA}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        <section className="space-y-3">
          <h3 className="font-semibold text-sm">Contratante</h3>
          {contatosEmpresa.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Label>Quem assina</Label>
              <Select value={contatosEmpresa.find((c) => c.nome === sig.nome && c.telefone === soDigitos(sig.telefone))?.chave ?? ""} onValueChange={(v) => usarContato(contatosEmpresa.find((c) => c.chave === v) ?? null)}>
                <SelectTrigger className="w-[360px]"><SelectValue placeholder="Escolha o contato" /></SelectTrigger>
                <SelectContent>{contatosEmpresa.map((c) => <SelectItem key={c.chave} value={c.chave}>{c.nome}{c.cargo ? ` · ${c.cargo}` : ""}{c.principal ? " · principal" : ""}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2"><Label>CPF/CNPJ</Label>
              <div className="flex gap-2"><Input value={d.cliente_documento} onChange={(e) => set("cliente_documento", e.target.value)} />
                <Button type="button" variant="outline" onClick={doBuscar} disabled={buscando}>{buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}<span className="ml-1 hidden sm:inline">GSystem</span></Button></div>
            </div>
            <div><Label>Tipo</Label>
              <Select value={d.tipo_pessoa} onValueChange={(v) => set("tipo_pessoa", v as "PJ" | "PF")}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="PJ">Pessoa jurídica</SelectItem><SelectItem value="PF">Pessoa física</SelectItem></SelectContent></Select>
            </div>
            <NomeComEmpresas valor={d.cliente_nome} onChange={(v) => set("cliente_nome", v)} onEscolher={escolherEmpresa} />
          </div>
          {!ciencia && campo("Endereço completo (rua, nº, bairro, cidade/UF, CEP)", "endereco")}
          {ciencia ? null : d.tipo_pessoa === "PJ" ? (
            <div className="grid gap-3 sm:grid-cols-3">{campo("Representante legal", "representante_nome")}{campo("RG do representante", "representante_rg")}{campo("CPF do representante", "representante_cpf")}</div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">{campo("Estado civil", "estado_civil")}{campo("Profissão", "profissao")}{campo("RG", "rg")}</div>
          )}
        </section>

        {ciencia && (
          <section className="space-y-3">
            <h3 className="font-semibold text-sm">Termo</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3"><Label>Contrato citado no termo</Label>
                <Select value={d.contrato_referencia?.id ?? "nenhum"} onValueChange={(v) => {
                  const x = contratosDoCliente.find((y) => y.id === v);
                  set("contrato_referencia", x ? { id: x.id, numero: x.numero, enviado_em: x.enviado_em ?? x.created_at } : null);
                }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nenhum">Sem citar contrato (texto genérico)</SelectItem>
                    {contratosDoCliente.map((x) => <SelectItem key={x.id} value={x.id}>Contrato nº {x.numero} · {STATUS_LABEL[x.status as SituacaoContrato]}{x.enviado_em ? ` · enviado em ${formatDataBR(x.enviado_em.slice(0, 10))}` : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground mt-1">{contratosDoCliente.length ? "O último contrato enviado ao cliente já vem escolhido." : "Nenhum contrato deste CPF/CNPJ na lista de Contratos."} O texto cita o número e a data de envio. Sem assinatura em {PRAZO_CIENCIA_DIAS} dias corridos depois do envio, o termo vira "Aceito tacitamente".</p>
              </div>
              <div><Label>Data do termo</Label><Input type="date" value={d.data_documento ?? ""} onChange={(e) => set("data_documento", e.target.value)} /></div>
              {campo("Local", "local")}
            </div>
          </section>
        )}

        {!ciencia && <>
        <section className="space-y-3">
          <h3 className="font-semibold text-sm">Plano, instalação e vigência</h3>
          <div className="flex flex-wrap gap-4">
            {PLANOS.map((p) => (
              <label key={p.key} className="flex items-center gap-1.5 text-sm">
                <Checkbox checked={d.planos.includes(p.key)} onCheckedChange={(v) => set("planos", v ? [...d.planos, p.key] : d.planos.filter((x) => x !== p.key))} />{p.label}
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><Label>Instalação</Label>
              <Select value={d.instalacao} onValueChange={(v) => set("instalacao", v as any)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="credenciado">Técnico credenciado</SelectItem><SelectItem value="cliente">Técnico do cliente</SelectItem></SelectContent></Select>
            </div>
            <div><Label>Início da vigência</Label><Input type="date" value={d.vigencia_inicio} onChange={(e) => set("vigencia_inicio", e.target.value)} /></div>
            <div><Label>Meses</Label><Input inputMode="numeric" value={String(d.vigencia_meses)} onChange={(e) => set("vigencia_meses", Number(e.target.value.replace(/\D/g, "")) || 12)} /></div>
            <label className="flex items-center gap-2 text-sm mt-6"><Switch checked={renova} onCheckedChange={setRenova} />Renovação automática</label>
          </div>
          <div><Label>Remuneração (opcional — em branco usa implantação + mensalidade)</Label><Input value={d.remuneracao ?? ""} onChange={(e) => set("remuneracao", e.target.value)} /></div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="font-semibold text-sm">Veículos ({d.veiculos.length})</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => set("veiculos", [...d.veiculos, { placa: "" }])}><Plus className="h-4 w-4 mr-1" />Veículo</Button></div>
          {d.veiculos.map((v, i) => (
            <div key={i} className="grid gap-2 grid-cols-2 sm:grid-cols-7 items-end">
              {(["placa", "chassi", "renavam", "marca", "modelo", "ano"] as (keyof Veiculo)[]).map((k) => (
                <div key={k}><Label className="text-xs capitalize">{k}</Label><Input value={v[k] ?? ""} onChange={(e) => setVeic(i, k, e.target.value)} /></div>
              ))}
              <Button type="button" size="icon" variant="ghost" onClick={() => set("veiculos", d.veiculos.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </section>

        <section className="space-y-3">
          <h3 className="font-semibold text-sm">Termo de Adesão (Anexo I)</h3>
          <div><Label>Equipamentos e especificações</Label><Textarea rows={3} value={d.equipamentos ?? ""} onChange={(e) => set("equipamentos", e.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            {campo("Kit instalação", "kit_instalacao")}{campo("Implantação (R$)", "valor_implantacao")}{campo("Mensalidade (R$)", "valor_mensalidade")}
            {campo("Visita frustrada (R$)", "valor_visita_frustrada")}{campo("Extravio telemetria (R$)", "valor_telemetria")}{campo("Extravio identificador (R$)", "valor_identificador")}
            {campo("Extravio módulo câmera (R$)", "valor_modulo_camera")}{campo("Extravio câmera motorista (R$)", "valor_camera_motorista")}{campo("Crachá extra (R$)", "valor_cracha")}
            {campo("E-mail de cobrança", "email_cobranca")}{campo("Local", "local")}
          </div>
        </section>
        </>}

        <section className="space-y-3">
          <h3 className="font-semibold text-sm">Quem assina pelo contratante</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><Label>Nome</Label><Input value={sig.nome} onChange={(e) => setSig({ ...sig, nome: e.target.value })} /></div>
            <div><Label>CPF</Label><Input value={sig.cpf} onChange={(e) => setSig({ ...sig, cpf: formatCpf(e.target.value) })} /></div>
            <div><Label>WhatsApp</Label><Input value={sig.telefone} onChange={(e) => setSig({ ...sig, telefone: e.target.value })} /></div>
            <div><Label>E-mail</Label><Input value={sig.email} onChange={(e) => setSig({ ...sig, email: e.target.value })} /></div>
          </div>
        </section>

        <DialogFooter className="gap-2 flex-wrap">
          {contrato && <Button variant="ghost" className="text-destructive mr-auto" onClick={excluir}><Trash2 className="h-4 w-4 mr-1" />Excluir</Button>}
          <Button variant="outline" onClick={verPrevia}><Eye className="h-4 w-4 mr-1" />Prévia</Button>
          <Button variant="outline" onClick={() => salvar(true)} disabled={salvando}>Salvar rascunho</Button>
          <Button onClick={async () => { const c = await salvar(false); if (c) onAbrir(c); }} disabled={salvando}><Send className="h-4 w-4 mr-1" />Salvar e enviar</Button>
        </DialogFooter>
        {preview && (
          <Dialog open onOpenChange={(o) => !o && setPreview(null)}>
            <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
              <DialogHeader><DialogTitle>Prévia</DialogTitle></DialogHeader>
              {preview.faltando.length > 0 && <p className="text-sm text-amber-600">Campos em branco: {preview.faltando.join(", ")}</p>}
              <style>{CONTRATO_CSS}</style>
              <article className="contrato-doc" dangerouslySetInnerHTML={{ __html: preview.html }} />
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ detalhe (enviado / assinado)
function registroHtml(c: Contrato, eventos: any[]) {
  const e = (s: any) => String(s ?? "—").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const linhas = [
    ["CONTRATANTE", c.assinatura_nome ? `${e(c.assinatura_nome)} — CPF ${e(mascararCpf(c.signatario_cpf || ""))}` : "Pendente", dh(c.assinado_em), c.assinado_em ? `IP ${e(c.assinatura_ip)} · código por ${e(c.assinatura_canal)}<br/>${e(c.assinatura_user_agent)}` : ""],
    ["CONTRATADA", c.contratada_assinado_nome ? e(c.contratada_assinado_nome) : "Pendente", dh(c.contratada_assinado_em), c.contratada_ip ? `IP ${e(c.contratada_ip)}` : ""],
    ...(c.testemunhas || []).map((t, i) => [`TESTEMUNHA ${i + 1}`, `${e(t.nome)} — CPF ${e(mascararCpf(t.cpf))}`, dh(t.assinado_em), t.ip ? `IP ${e(t.ip)}` : ""]),
  ];
  return `<div class="registro"><h3>Registro de assinaturas eletrônicas — Contrato nº ${c.numero}</h3>
<p>Documento: SHA-256 <b>${e(c.hash_sha256)}</b><br/>Assinatura eletrônica nos termos do art. 10, §2º, da MP 2.200-2/2001 e da Lei 14.063/2020 (cláusula 8.5).</p>
<table><tr><th>Parte</th><th>Assinante</th><th>Data/hora</th><th>Evidências</th></tr>${linhas.map((l) => `<tr>${l.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</table>
<h3>Trilha de auditoria</h3><table><tr><th>Data/hora</th><th>Evento</th><th>Detalhe</th><th>IP</th></tr>
${eventos.map((ev) => `<tr><td>${dh(ev.created_at)}</td><td>${e(EVENTO_LABEL[ev.tipo] ?? ev.tipo)}</td><td>${e(ev.descricao)}</td><td>${e(ev.ip)}</td></tr>`).join("")}</table></div>`;
}

const TIPO_GSYSTEM: Record<string, string> = { contrato: "Contrato", adesao: "Termo de adesão", aditivo: "Aditivo", termo: "Termo" };

/** Todos os documentos do cliente que a lista mostra num número só (o principal primeiro). */
function DocumentosDoCliente({ docs, atual, hoje, onAbrir }: { docs: Contrato[]; atual: string; hoje: string; onAbrir?: (id: string) => void }) {
  const nomeDoc = (d: Contrato) => {
    const dd = d.dados as any;
    return d.provedor === "gsystem" ? `${TIPO_GSYSTEM[dd?.tipo_gsystem] ?? "Documento"}${dd?.arquivo ? ` · ${dd.arquivo}` : ""}` : rotuloDocumento(d);
  };
  const origemDoc = (d: Contrato) => (d.provedor === "gsystem" ? "GSystem" : d.provedor === "autentique" ? "Autentique" : "Assinatura própria");
  const colunas = useMemo<TableColumn<Contrato>[]>(() => [
    { id: "numero", label: "Nº", value: (d) => d.numero, kind: "number" },
    { id: "documento", label: "Documento", value: nomeDoc },
    { id: "origem", label: "Origem", value: origemDoc },
    { id: "situacao", label: "Situação", value: (d) => STATUS_LABEL[situacao(d, hoje)] },
    { id: "anexado", label: "Anexado / assinado", value: (d) => String((d.dados as any)?.anexado_em ?? d.assinado_em ?? "").slice(0, 10), kind: "date" },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [hoje]);
  const tabela = useTableColumns("contratos-documentos-cliente", colunas, docs);
  const linhas = tabela.filteredRows as Contrato[];
  const pag = usePagination(linhas, { storageKey: "contratos-documentos-cliente", resetKeys: [tabela.filters] });
  const celula = (id: string, d: Contrato) => {
    switch (id) {
      case "numero": return <>{d.numero}{d.id === atual && <span className="ml-1 text-[10px] text-muted-foreground">(principal)</span>}</>;
      case "documento": return <span className="text-xs whitespace-normal">{nomeDoc(d)}</span>;
      case "situacao": return <SituacaoBadge s={situacao(d, hoje)} />;
      case "anexado": { const v = String((d.dados as any)?.anexado_em ?? d.assinado_em ?? ""); return v ? dh(v) : "—"; }
      default: return String(colunas.find((x) => x.id === id)?.value(d) ?? "");
    }
  };
  return (
    <Card><CardContent className="p-3 space-y-2">
      <div className="text-sm font-medium">Documentos deste cliente ({docs.length})</div>
      <TableToolbar state={tabela} fileName="documentos-do-cliente" count={linhas.length} />
      <Table containerClassName="max-h-none">
        <TableHeader><TableRow>
          {tabela.visibleColumns.map((col) => <TableHead key={col.id} className="whitespace-nowrap"><ColumnFilterHeader column={col} state={tabela} /></TableHead>)}
          <TableHead />
        </TableRow></TableHeader>
        <TableBody>
          {linhas.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-center text-sm text-muted-foreground py-4">Nenhum documento.</TableCell></TableRow>}
          {pag.linhas.map((d) => (
            <TableRow key={d.id} className={d.id === atual ? "bg-muted/50" : ""}>
              {tabela.visibleColumns.map((col) => <TableCell key={col.id} className={col.id === "documento" ? "max-w-[340px]" : "whitespace-nowrap"}>{celula(col.id, d)}</TableCell>)}
              <TableCell className="text-right whitespace-nowrap">
                {d.arquivo_assinado_url && <Button size="sm" variant="ghost" asChild><a href={d.arquivo_assinado_url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4 mr-1" />Arquivo</a></Button>}
                {d.id !== atual && onAbrir && <Button size="sm" variant="ghost" onClick={() => onAbrir(d.id)}><Eye className="h-4 w-4 mr-1" />Ver</Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination state={pag} />
    </CardContent></Card>
  );
}

function Detalhe({ contrato, documentos = [], principal, onClose, onAbrirId }: { contrato: Contrato; documentos?: Contrato[]; principal?: Contrato; onClose: () => void; onAbrirId?: (id: string) => void }) {
  const qc = useQueryClient();
  const enviar = useServerFn(enviarContrato);
  const cancelar = useServerFn(cancelarContrato);
  const assinar = useServerFn(assinarInterno);
  const enviarAut = useServerFn(enviarAutentique);
  const atualizarAut = useServerFn(atualizarAutentique);
  const statusAut = useServerFn(statusAutentique);
  const { data: aut } = useQuery({ queryKey: ["autentique-status"], queryFn: () => statusAut(), staleTime: 10 * 60_000 });
  const [autCanal, setAutCanal] = useState<"email" | "whatsapp">(contrato.signatario_email ? "email" : "whatsapp");
  const [autVerif, setAutVerif] = useState<"nenhuma" | "LIVE" | "PF_FACIAL" | "UPLOAD">("nenhuma");
  const hoje = hojeSP();
  const { data: c = contrato, refetch } = useQuery({
    queryKey: ["contrato", contrato.id],
    queryFn: async () => { const r = await db.from("contratos").select(`${COLS}, categoria, observacao`).eq("id", contrato.id).single(); return (r.error ? (await db.from("contratos").select(COLS).eq("id", contrato.id).single()).data : r.data) as Contrato; },
    initialData: contrato,
  });
  const { data: eventos = [], refetch: refEv } = useQuery({
    queryKey: ["contrato-eventos", contrato.id],
    queryFn: async () => (await db.from("contratos_eventos").select("*").eq("contrato_id", contrato.id).order("created_at")).data || [],
  });
  const [canais, setCanais] = useState({ whatsapp: !!c.signatario_telefone, email: !!c.signatario_email });
  const [ocupado, setOcupado] = useState(false);
  const [cpfTest, setCpfTest] = useState("");
  const atualizar = () => { refetch(); refEv(); qc.invalidateQueries({ queryKey: ["contratos"] }); };
  // Ao abrir um contrato do Autentique ainda em andamento, consulta o Autentique (o webhook pode não ter chegado).
  useEffect(() => {
    if (contrato.provedor !== "autentique" || !contrato.provedor_documento_id || contrato.status !== "enviado") return;
    atualizarAut({ data: { id: contrato.id } }).then((r) => { if (r?.mudou) atualizar(); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contrato.id]);
  const { data: criador } = useQuery({
    queryKey: ["contrato-criador", c.created_by],
    enabled: !!c.created_by,
    queryFn: async () => (await db.from("profiles").select("name").eq("user_id", c.created_by).maybeSingle()).data?.name as string | undefined,
  });
  const url = typeof window !== "undefined" ? `${window.location.origin}/contrato/${c.token}` : "";
  const ehTermo = tipoDoDocumento(c) === "termo";
  const [novoTermo, setNovoTermo] = useState(false);

  const doEnviar = async () => {
    if (!canais.whatsapp && !canais.email) { toast.error("Escolha WhatsApp e/ou e-mail."); return; }
    setOcupado(true);
    try {
      const r = await enviar({ data: { id: c.id, ...canais } });
      if (r.enviados.length) toast.success(`Enviado por ${r.enviados.join(" e ")}.`);
      Object.entries(r.erros).forEach(([k, v]) => toast.error(`${k}: ${v}`));
      atualizar();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao enviar."); } finally { setOcupado(false); }
  };
  const doEnviarAut = async () => {
    setOcupado(true);
    try { await enviarAut({ data: { id: c.id, canal: autCanal, verificacao: autVerif } }); toast.success("Enviado pelo Autentique."); atualizar(); }
    catch (e: any) { toast.error(e?.message ?? "Falha no Autentique."); } finally { setOcupado(false); }
  };
  const doAtualizarAut = async () => {
    setOcupado(true);
    try { const r = await atualizarAut({ data: { id: c.id } }); toast.success(r.mudou ? "Atualizado do Autentique." : "Sem novidades no Autentique."); atualizar(); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao consultar o Autentique."); } finally { setOcupado(false); }
  };
  const doAssinar = async (papel: "contratada" | "testemunha") => {
    if (papel === "testemunha" && !isValidCpf(cpfTest)) { toast.error("Informe seu CPF para assinar como testemunha."); return; }
    setOcupado(true);
    try { await assinar({ data: { id: c.id, papel, cpf: cpfTest } }); toast.success("Assinatura registrada."); atualizar(); }
    catch (e: any) { toast.error(e?.message ?? "Falha."); } finally { setOcupado(false); }
  };
  const [altSit, setAltSit] = useState(false);
  const [mover, setMover] = useState(false);
  const salvarObsFn = useServerFn(salvarObservacaoContratoFn);
  const [obsEd, setObsEd] = useState<string | null>(null);
  const salvarObs = async () => {
    try { await salvarObsFn({ data: { id: c.id, observacao: obsEd ?? "" } }); toast.success("Observação salva."); setObsEd(null); atualizar(); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
  };
  const doCancelar = async () => {
    const motivo = prompt("Motivo do cancelamento:");
    if (!motivo) return;
    try { await cancelar({ data: { id: c.id, motivo } }); toast.success("Contrato cancelado."); atualizar(); } catch (e: any) { toast.error(e?.message ?? "Falha."); }
  };
  const imprimir = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${rotuloDocumento(c)}</title><style>body{max-width:800px;margin:24px auto;padding:0 16px}${CONTRATO_CSS}</style></head><body><article class="contrato-doc">${c.conteudo_html ?? ""}</article>${registroHtml(c, eventos)}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };
  const s = situacao(c, hoje);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2">{rotuloDocumento(c)} · {c.cliente_nome} <SituacaoBadge s={s} /></DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3 text-sm">
          <div><div className="text-xs text-muted-foreground">Signatário</div>{c.signatario_nome} · CPF {mascararCpf(c.signatario_cpf || "")}</div>
          <div><div className="text-xs text-muted-foreground">{ehTermo ? "Tipo" : "Vigência"}</div>{ehTermo ? `Termo: ${c.modelo_termo_nome || "—"}` : c.vigencia_inicio ? `${formatDataBR(c.vigencia_inicio)} → ${formatDataBR(fimVigencia(c.vigencia_inicio, c.vigencia_meses, c.renovacao_automatica, hoje))}${c.renovacao_automatica ? " (renova)" : ""}` : "—"}</div>
          <div><div className="text-xs text-muted-foreground">Aberto pelo cliente</div>{dh(c.visualizado_em)}</div>
          <div><div className="text-xs text-muted-foreground">Enviado</div>{dh(c.enviado_em)}{c.provedor === "autentique" ? " pelo Autentique" : ""}</div>
          <div><div className="text-xs text-muted-foreground">{(c.dados as any)?.importado ? "Importado por" : "Criado por"}</div>{criador ?? "—"}</div>
          <div><div className="text-xs text-muted-foreground">{c.provedor === "gsystem" ? "Anexado no GSystem" : "Assinado pelo cliente"}</div>{c.provedor === "gsystem" ? dh((c.dados as any)?.anexado_em) : c.assinado_em ? `${dh(c.assinado_em)}${c.assinatura_nome ? ` · ${c.assinatura_nome}` : ""}` : "aguardando"}</div>
        </div>
        {documentos.length > 1 && <DocumentosDoCliente docs={documentos} atual={c.id} hoje={hoje} onAbrir={onAbrirId} />}
        {principal && (
          <p className="text-sm text-muted-foreground">Este documento faz parte do <button type="button" className="underline text-primary" onClick={() => onAbrirId?.(principal.id)}>nº {principal.numero}</button> do cliente na lista.</p>
        )}
        {c.provedor === "autentique" && (c.provedor_signatarios?.length ?? 0) > 0 && <QuemAssina lista={c.provedor_signatarios!} />}
        {c.status === "cancelado" && <p className="text-sm text-destructive">Cancelado: {c.cancelado_motivo}</p>}
        {c.provedor === "gsystem" && <ArquivoGsystem c={c} onMudou={atualizar} />}
        {c.provedor === "gsystem" && <MesmoQueAutentique c={c} onMudou={() => { atualizar(); qc.invalidateQueries({ queryKey: ["contratos-autentique-min"] }); }} />}
        {c.provedor === "autentique" && <ViaNoGsystem c={c} />}
        {(c.dados as any)?.importado && <AjusteImportado c={c} onSalvo={atualizar} />}

        {c.status === "enviado" && c.provedor === "proprio" && (
          <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1.5"><Checkbox checked={canais.whatsapp} onCheckedChange={(v) => setCanais({ ...canais, whatsapp: v === true })} />WhatsApp</label>
            <label className="flex items-center gap-1.5"><Checkbox checked={canais.email} onCheckedChange={(v) => setCanais({ ...canais, email: v === true })} />E-mail</label>
            <Button size="sm" onClick={doEnviar} disabled={ocupado}><Send className="h-4 w-4 mr-1" />{c.enviado_em ? "Reenviar link" : "Enviar"}</Button>
            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(url); toast.success("Link copiado."); }}><Copy className="h-4 w-4 mr-1" />Copiar link</Button>
          </CardContent></Card>
        )}
        {c.status === "rascunho" && aut?.configurado && (
          <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex items-center gap-1 font-medium"><ShieldCheck className="h-4 w-4" />Autentique{aut.sandbox ? " (modo teste)" : ""}</span>
            <Select value={autCanal} onValueChange={(v) => setAutCanal(v as any)}><SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="email">E-mail</SelectItem><SelectItem value="whatsapp">WhatsApp</SelectItem></SelectContent></Select>
            <Select value={autVerif} onValueChange={(v) => setAutVerif(v as any)}><SelectTrigger className="w-[230px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nenhuma">Sem verificação extra</SelectItem>
                <SelectItem value="LIVE">Documento + selfie + prova de vida</SelectItem>
                <SelectItem value="PF_FACIAL">Selfie validada no governo (SERPRO)</SelectItem>
                <SelectItem value="UPLOAD">Foto do documento (frente e verso)</SelectItem>
              </SelectContent></Select>
            <Button size="sm" variant="outline" onClick={doEnviarAut} disabled={ocupado}>{ocupado ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}Enviar pelo Autentique</Button>
            <span className="text-xs text-muted-foreground w-full">Você assina como CONTRATADA pelo e-mail da sua conta. Verificações extras consomem créditos do Autentique.</span>
          </CardContent></Card>
        )}
        {c.provedor === "autentique" && c.status !== "rascunho" && (
          <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex items-center gap-1 font-medium"><ShieldCheck className="h-4 w-4" />Assinatura pelo Autentique{c.provedor_sandbox ? " (teste)" : ""}</span>
            {c.provedor_link && <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(c.provedor_link!); toast.success("Link copiado."); }}><Copy className="h-4 w-4 mr-1" />Link do cliente</Button>}
            <Button size="sm" variant="outline" onClick={doAtualizarAut} disabled={ocupado}><RefreshCw className="h-4 w-4 mr-1" />Atualizar do Autentique</Button>
            {c.arquivo_assinado_url && <a href={c.arquivo_assinado_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline"><ExternalLink className="h-4 w-4" />PDF assinado</a>}
          </CardContent></Card>
        )}
        {c.status === "rascunho" && (
          <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">Assinatura própria:</span><span>ao enviar, o texto é congelado e recebe o código de integridade (SHA-256).</span>
            <label className="flex items-center gap-1.5"><Checkbox checked={canais.whatsapp} onCheckedChange={(v) => setCanais({ ...canais, whatsapp: v === true })} />WhatsApp</label>
            <label className="flex items-center gap-1.5"><Checkbox checked={canais.email} onCheckedChange={(v) => setCanais({ ...canais, email: v === true })} />E-mail</label>
            <Button size="sm" onClick={doEnviar} disabled={ocupado}>{ocupado ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}Enviar para assinatura</Button>
          </CardContent></Card>
        )}

        {ehTermoCiencia(c) && c.enviado_em && (
          <p className="text-sm text-muted-foreground">
            Prazo para ressalvas: até {dh(new Date(Date.parse(c.enviado_em) + PRAZO_CIENCIA_DIAS * 86_400_000).toISOString())}
            {c.status === "aceito_tacito" ? " — passou sem resposta: aceito tacitamente. O cliente ainda pode assinar pelo link." : c.status === "enviado" ? ". Sem assinatura até lá, vira \"Aceito tacitamente\" sozinho." : "."}
            {(c.dados as DadosContrato)?.contrato_referencia?.numero ? ` Cita o Contrato nº ${(c.dados as DadosContrato).contrato_referencia!.numero}.` : ""}
          </p>
        )}
        {(c.status === "enviado" || c.status === "assinado") && c.provedor === "autentique" && (
          <Card><CardContent className="p-3 text-sm space-y-1">
            <div>CONTRATANTE: {c.assinado_em ? `${c.assinatura_nome} em ${dh(c.assinado_em)} (IP ${c.assinatura_ip ?? "—"}${c.assinatura_geo ? `, ${c.assinatura_geo}` : ""})` : "aguardando"}</div>
            <div>CONTRATADA: {c.contratada_assinado_em ? `${c.contratada_assinado_nome} em ${dh(c.contratada_assinado_em)}` : "aguardando (assine pelo e-mail do Autentique)"}</div>
          </CardContent></Card>
        )}
        {(c.status === "enviado" || c.status === "assinado" || c.status === "aceito_tacito") && c.provedor === "proprio" && (
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Assinaturas</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2">
              <div>CONTRATANTE: {c.assinado_em ? `${c.assinatura_nome} em ${dh(c.assinado_em)} (IP ${c.assinatura_ip ?? "—"})` : "aguardando"}</div>
              <div className="flex flex-wrap items-center gap-2">CONTRATADA: {c.contratada_assinado_em ? `${c.contratada_assinado_nome} em ${dh(c.contratada_assinado_em)}` :
                <Button size="sm" variant="outline" onClick={() => doAssinar("contratada")} disabled={ocupado}><PenLine className="h-4 w-4 mr-1" />Assinar como CONTRATADA</Button>}</div>
              {(c.testemunhas || []).map((t, i) => <div key={i}>Testemunha {i + 1}: {t.nome} em {dh(t.assinado_em)}</div>)}
              {(c.testemunhas || []).length < 2 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="w-[170px]" placeholder="Seu CPF" value={cpfTest} onChange={(e) => setCpfTest(formatCpf(e.target.value))} />
                  <Button size="sm" variant="outline" onClick={() => doAssinar("testemunha")} disabled={ocupado}><PenLine className="h-4 w-4 mr-1" />Assinar como testemunha</Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {ehTermo && (c.dados as any)?.termo_anexo && (
          <p className="text-sm text-muted-foreground">Arquivo anexado: {(c.dados as any).termo_anexo.arquivo} · {((c.dados as any).termo_anexo.pessoas || []).length} pessoa(s) para assinar.</p>
        )}
        {c.conteudo_html && (
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Ver texto do {ehTermo ? "termo" : "contrato"}</summary>
            <style>{CONTRATO_CSS}</style>
            <article className="contrato-doc mt-3" dangerouslySetInnerHTML={{ __html: c.conteudo_html }} />
            <p className="text-[11px] text-muted-foreground break-all mt-2">SHA-256: {c.hash_sha256}</p>
          </details>
        )}

        <div className="space-y-1">
          <div className="text-sm font-medium">Trilha de auditoria</div>
          {eventos.length === 0 && <p className="text-sm text-muted-foreground">Sem eventos.</p>}
          {eventos.map((ev: any) => (
            <div key={ev.id} className="text-xs border-l-2 pl-2"><b>{dh(ev.created_at)}</b> · {EVENTO_LABEL[ev.tipo] ?? ev.tipo}{ev.descricao ? ` — ${ev.descricao}` : ""}{ev.ip ? ` · IP ${ev.ip}` : ""}</div>
          ))}
        </div>

        <div className="rounded-md border p-2 text-sm space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Observação</span>
            <Badge variant="outline" className={c.categoria === "fornecedor" ? "text-[10px] border-violet-500/50 text-violet-700" : "text-[10px]"}>{c.categoria === "fornecedor" ? "Aba Fornecedores" : "Aba Contratos"}</Badge>
            {obsEd === null && <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={() => setObsEd(c.observacao ?? "")}><PenLine className="h-3.5 w-3.5 mr-1" />{c.observacao ? "Editar" : "Adicionar"}</Button>}
          </div>
          {obsEd === null ? <p className="whitespace-pre-wrap">{c.observacao || <span className="text-muted-foreground">—</span>}</p> : (
            <div className="space-y-2">
              <Textarea rows={3} value={obsEd} onChange={(e) => setObsEd(e.target.value)} />
              <div className="flex gap-2 justify-end"><Button size="sm" variant="outline" onClick={() => setObsEd(null)}>Desistir</Button><Button size="sm" onClick={() => void salvarObs()}>Salvar observação</Button></div>
            </div>
          )}
        </div>
        {mover && <MoverCategoriaDialog ids={[c.id]} para={c.categoria === "fornecedor" ? "cliente" : "fornecedor"} observacaoInicial={c.observacao ?? ""} onClose={() => setMover(false)} onFeito={atualizar} />}
        {altSit && <AlterarSituacaoDialog contratos={[c]} onClose={() => setAltSit(false)} onFeito={atualizar} />}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setMover(true)}>{c.categoria === "fornecedor" ? "Mover para Contratos" : "Mover para Fornecedores"}</Button>
          {c.status !== "cancelado" && c.status !== "rascunho" && <Button variant="outline" onClick={() => setAltSit(true)}>Alterar situação</Button>}
          {c.status !== "cancelado" && c.status !== "rascunho" && <Button variant="ghost" className="text-destructive mr-auto" onClick={doCancelar}><Ban className="h-4 w-4 mr-1" />Cancelar {ehTermo ? "termo" : "contrato"}</Button>}
          {c.status !== "cancelado" && onAbrirId && <Button variant="outline" onClick={() => setNovoTermo(true)}><FileSignature className="h-4 w-4 mr-1" />Anexar termo para assinatura</Button>}
          {c.conteudo_html && <Button variant="outline" onClick={imprimir}><Printer className="h-4 w-4 mr-1" />Imprimir / PDF</Button>}
          <Button onClick={onClose}>Fechar</Button>
        </DialogFooter>
        {novoTermo && <TermoAnexoDialog origem={c} onClose={() => setNovoTermo(false)} onEnviado={(id) => { setNovoTermo(false); onAbrirId?.(id); }} />}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ modelos
function Modelos() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: modelos = [], isLoading } = useQuery({
    queryKey: ["contratos-modelos"],
    queryFn: async () => (await db.from("contratos_modelos").select("*").order("chave")).data || [],
  });
  const [texto, setTexto] = useState<Record<string, string>>({});
  const salvar = async (m: any) => {
    const conteudo = texto[m.id] ?? m.conteudo;
    const { error } = await db.from("contratos_modelos").update({ conteudo, versao: m.versao + 1, updated_by: user?.id, updated_at: new Date().toISOString() }).eq("id", m.id);
    if (error) toast.error(error.message); else { toast.success("Modelo salvo. Vale para os próximos envios; contratos já enviados não mudam."); qc.invalidateQueries({ queryKey: ["contratos-modelos"] }); }
  };
  if (isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Campos disponíveis: {"{{cliente_nome}} {{cliente_documento}} {{contrato_referencia}} {{cliente_qualificacao}} {{x:plano_frotas}} {{vigencia_texto}} {{vigencia_inicio_extenso}} {{remuneracao}} {{veiculos}} {{equipamentos}} {{valor_implantacao}} {{valor_mensalidade}} {{email_cobranca}} {{local}} {{data_extenso}} {{assinaturas}}"} e os demais valores do Termo. Linha curta em maiúsculas vira título.
      </p>
      {modelos.filter((m: any) => (m.tipo ?? "contrato") !== "termo").map((m: any) => (
        <Card key={m.id}>
          <CardHeader className="pb-2"><CardTitle className="text-sm">{m.nome} · versão {m.versao}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Textarea rows={18} className="font-mono text-xs" value={texto[m.id] ?? m.conteudo} onChange={(e) => setTexto({ ...texto, [m.id]: e.target.value })} />
            <Button size="sm" onClick={() => salvar(m)}>Salvar modelo</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ contratos importados do Autentique
/** Lista de quem assina no Autentique: papel, situação e datas (atualizada a cada consulta). */
function QuemAssina({ lista }: { lista: SignatarioAutentique[] }) {
  const papel = (p: string) => (p === "contratada" ? "Online Rastreamento" : p === "contratante" ? "Cliente" : "Outro");
  const situacaoDe = (s: SignatarioAutentique) =>
    s.recusado_em ? <Badge variant="destructive">Recusou {dh(s.recusado_em)}</Badge>
      : s.assinado_em ? <Badge className="bg-green-600">Assinou {dh(s.assinado_em)}</Badge>
      : <Badge variant="outline" className="border-amber-500 text-amber-700">Pendente{s.visualizado_em ? ` (abriu ${dh(s.visualizado_em)})` : ""}</Badge>;
  const temDetalhe = lista.some((s) => "assinado_em" in s);
  const pendentes = lista.filter((s) => !s.assinado_em && !s.recusado_em && (s.acao ?? "SIGN") !== "APPROVE");
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Quem assina {temDetalhe && <span className="font-normal text-muted-foreground">· {pendentes.length ? `${pendentes.length} pendente(s)` : "todos assinaram"}</span>}</CardTitle></CardHeader>
      <CardContent className="text-sm">
        {!temDetalhe && <p className="text-xs text-muted-foreground mb-2">Consultando o Autentique para trazer a situação de cada pessoa…</p>}
        <Table>
          <TableHeader><TableRow><TableHead>Nome</TableHead><TableHead>E-mail</TableHead><TableHead>Assina por</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader>
          <TableBody>
            {lista.map((s) => (
              <TableRow key={s.public_id}>
                <TableCell>{s.nome || "—"}</TableCell>
                <TableCell className="text-xs">{s.email || "—"}</TableCell>
                <TableCell className="text-xs">{papel(s.papel)}{s.acao && s.acao !== "SIGN" ? ` · ${s.acao === "APPROVE" ? "aprova" : "testemunha"}` : ""}</TableCell>
                <TableCell>{temDetalhe ? situacaoDe(s) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function AjusteImportado({ c, onSalvo }: { c: Contrato; onSalvo: () => void }) {
  const ajustar = useServerFn(ajustarContratoImportado);
  const [f, setF] = useState({
    cliente_nome: c.cliente_nome, cliente_documento: c.cliente_documento ? formatarDoc(c.cliente_documento) : "",
    vigencia_inicio: c.vigencia_inicio ?? (c.assinado_em ? c.assinado_em.slice(0, 10) : ""), vigencia_meses: String(c.vigencia_meses || 12), renovacao: c.renovacao_automatica,
  });
  const [salvando, setSalvando] = useState(false);
  // Busca o cliente no cadastro de Empresas (preenche o CNPJ).
  const [busca, setBusca] = useState("");
  const { data: empresas = [] } = useQuery({
    queryKey: ["contrato-empresas", busca.trim().toLowerCase()],
    enabled: busca.trim().length >= 3,
    queryFn: async () => ((await db.from("companies").select("id, name, cnpj").ilike("name", `%${busca.trim()}%`).order("name").limit(15)).data ?? []) as { id: string; name: string; cnpj: string | null }[],
  });
  const salvar = async () => {
    setSalvando(true);
    try {
      await ajustar({ data: { id: c.id, cliente_nome: f.cliente_nome, cliente_documento: f.cliente_documento, vigencia_inicio: f.vigencia_inicio || null, vigencia_meses: Number(f.vigencia_meses) || 12, renovacao_automatica: f.renovacao } });
      toast.success("Dados do contrato importado salvos."); onSalvo();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); } finally { setSalvando(false); }
  };
  return (
    <Card><CardContent className="p-3 space-y-2 text-sm">
      <div className="font-medium">Importado do Autentique — complete cliente e vigência para os alertas de renovação</div>
      <div className="grid gap-2 sm:grid-cols-5 items-end">
        <div className="sm:col-span-2">
          <Label>Cliente</Label>
          <Input list={`empresas-${c.id}`} value={f.cliente_nome} placeholder="Digite para buscar em Empresas"
            onChange={(e) => {
              const v = e.target.value;
              const emp = empresas.find((x) => x.name === v);
              setF({ ...f, cliente_nome: v, ...(emp?.cnpj ? { cliente_documento: emp.cnpj } : {}) });
              setBusca(v);
            }} />
          <datalist id={`empresas-${c.id}`}>{empresas.map((x) => <option key={x.id} value={x.name}>{x.cnpj ?? ""}</option>)}</datalist>
        </div>
        <div><Label>CPF/CNPJ</Label><Input value={f.cliente_documento} onChange={(e) => setF({ ...f, cliente_documento: e.target.value })} /></div>
        <div><Label>Início vigência</Label><Input type="date" value={f.vigencia_inicio} onChange={(e) => setF({ ...f, vigencia_inicio: e.target.value })} /></div>
        <div><Label>Meses</Label><Input inputMode="numeric" value={f.vigencia_meses} onChange={(e) => setF({ ...f, vigencia_meses: e.target.value.replace(/\D/g, "") })} /></div>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2"><Switch checked={f.renovacao} onCheckedChange={(v) => setF({ ...f, renovacao: v })} />Renovação automática</label>
        <Button size="sm" onClick={salvar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
      </div>
    </CardContent></Card>
  );
}

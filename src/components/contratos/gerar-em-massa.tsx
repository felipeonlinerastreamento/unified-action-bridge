// Contratos × Contatos › Empresas (22/12/2026):
// - BuscarEmpresa: no editor, escolher o cliente no cadastro de Empresas (nome, CPF/CNPJ e contatos).
// - GerarEmMassaDialog: escolher várias empresas, o documento (termo de ciência ou contrato), os contatos de
//   cada uma e enviar por WhatsApp e/ou e-mail. Servidor: gerarContratosEmMassaFn (5 por chamada).
// Regras puras em src/lib/contratos-empresas.ts.
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Search, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import { formatarDoc, NOME_TERMO_CIENCIA, PLANOS, PRAZO_CIENCIA_DIAS, type DadosContrato } from "@/lib/contratos";
import { EQUIPAMENTOS_PADRAO } from "@/lib/contratos-modelos";
import { hojeSP } from "@/lib/finance";
import { contatoPadrao, contatosDaEmpresa, empresaCombina, tipoPessoaDoDocumento, type EmpresaContrato } from "@/lib/contratos-empresas";
import { gerarContratosEmMassaFn } from "@/lib/contratos.functions";

const db = supabase as any;

function useEmpresas() {
  return useQuery({
    queryKey: ["contratos-empresas"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const out: EmpresaContrato[] = [];
      for (let i = 0; i < 20_000; i += 1000) {
        const { data, error } = await db.from("companies").select("id, name, cnpj, phone, emails, contacts, is_active").order("name").range(i, i + 999);
        if (error) throw new Error(error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });
}

/** Campo de busca no cadastro de Empresas (nome ou CPF/CNPJ). */
export function BuscarEmpresa({ onEscolher }: { onEscolher: (e: EmpresaContrato) => void }) {
  const q = useEmpresas();
  const [t, setT] = useState("");
  const achadas = useMemo(() => (t.trim().length < 2 ? [] : (q.data ?? []).filter((e) => empresaCombina(e, t)).slice(0, 8)), [q.data, t]);
  return (
    <div className="relative">
      <Label>Buscar em Contatos › Empresas</Label>
      <div className="relative">
        <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Nome ou CPF/CNPJ do cliente" value={t} onChange={(e) => setT(e.target.value)} />
      </div>
      {achadas.length > 0 && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-md max-h-72 overflow-y-auto">
          {achadas.map((e) => (
            <button key={e.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onClick={() => { onEscolher(e); setT(""); }}>
              <span className="font-medium">{e.name}</span>
              <span className="text-xs text-muted-foreground ml-2">{e.cnpj ? formatarDoc(e.cnpj) : "sem CPF/CNPJ"}{e.is_active === false ? " · inativa" : ""} · {contatosDaEmpresa(e).length} contato(s)</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const COLS_EMPRESAS: TableColumn<EmpresaContrato>[] = [
  { id: "nome", label: "Empresa", value: (e) => e.name },
  { id: "doc", label: "CPF/CNPJ", value: (e) => (e.cnpj ? formatarDoc(e.cnpj) : "sem CPF/CNPJ") },
  { id: "tipo", label: "Tipo", value: (e) => tipoPessoaDoDocumento(e.cnpj) ?? "Sem documento válido" },
  { id: "situacao", label: "Situação", value: (e) => (e.is_active === false ? "Inativa" : "Ativa") },
  { id: "contatos", label: "Contatos com canal", value: (e) => contatosDaEmpresa(e).length, kind: "number" },
];

/**
 * Campo "Nome / Razão social" que completa pelo cadastro de Empresas: ao digitar o início do nome (ou o CPF/CNPJ),
 * mostra as empresas e, ao escolher, preenche o resto (onEscolher). Digitar livre continua valendo.
 */
export function NomeComEmpresas({ valor, onChange, onEscolher }: { valor: string; onChange: (v: string) => void; onEscolher: (e: EmpresaContrato) => void }) {
  const q = useEmpresas();
  const [aberto, setAberto] = useState(false);
  const achadas = useMemo(() => {
    const t = valor.trim();
    if (!aberto || t.length < 2) return [];
    const lista = (q.data ?? []).filter((e) => empresaCombina(e, t));
    const comeca = (e: EmpresaContrato) => e.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().startsWith(t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
    return lista.sort((a, b) => Number(comeca(b)) - Number(comeca(a)) || a.name.localeCompare(b.name, "pt-BR")).slice(0, 8);
  }, [q.data, valor, aberto]);
  return (
    <div className="relative">
      <Label>Nome / Razão social</Label>
      <Input value={valor} placeholder="Comece a digitar: completa pelo cadastro de Empresas"
        onChange={(e) => { onChange(e.target.value); setAberto(true); }}
        onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)} />
      {achadas.length > 0 && (
        <div className="absolute z-50 mt-1 w-full min-w-[320px] rounded-md border bg-popover shadow-md max-h-72 overflow-y-auto">
          {achadas.map((e) => (
            <button key={e.id} type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { onEscolher(e); setAberto(false); }}>
              <span className="font-medium">{e.name}</span>
              <span className="block text-xs text-muted-foreground">{e.cnpj ? formatarDoc(e.cnpj) : "sem CPF/CNPJ"}{e.is_active === false ? " · inativa" : ""} · {contatosDaEmpresa(e).length} contato(s)</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Resultado = { companyId: string; nome: string; id: string | null; numero: number | null; status: string; enviados: string[]; erros: string[] };

const COLS_RESULTADO: TableColumn<Resultado>[] = [
  { id: "nome", label: "Empresa", value: (r) => r.nome || r.companyId },
  { id: "numero", label: "Nº", value: (r) => r.numero ?? "", kind: "number" },
  { id: "status", label: "Situação", value: (r) => (r.status === "enviado" ? "Enviado" : r.status === "rascunho" ? "Rascunho" : "Erro") },
  { id: "envio", label: "Enviado por", value: (r) => r.enviados.join(", ") },
  { id: "erros", label: "Erros", value: (r) => r.erros.join(" · ") },
];

export function GerarEmMassaDialog({ onClose }: { onClose: () => void }) {
  const q = useEmpresas();
  const qc = useQueryClient();
  const gerar = useServerFn(gerarContratosEmMassaFn);
  const [modelo, setModelo] = useState<"termo_ciencia" | "licenciamento">("termo_ciencia");
  const [busca, setBusca] = useState("");
  const [soAtivas, setSoAtivas] = useState(true);
  const [sel, setSel] = useState<Record<string, string[]>>({}); // empresa → chaves dos contatos
  const [enviar, setEnviar] = useState(true);
  const [whats, setWhats] = useState(true);
  const [mail, setMail] = useState(true);
  const [comuns, setComuns] = useState<Partial<DadosContrato> & { renovacao_automatica?: boolean }>({
    data_documento: hojeSP(), local: "São José da Lapa, MG", planos: ["frotas"], instalacao: "credenciado", vigencia_meses: 12,
    vigencia_inicio: hojeSP(), equipamentos: EQUIPAMENTOS_PADRAO, renovacao_automatica: true,
  });
  const [confirmar, setConfirmar] = useState(false);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const parar = useRef(false);
  const set = (k: string, v: unknown) => setComuns((p) => ({ ...p, [k]: v }));

  const empresas = useMemo(() => q.data ?? [], [q.data]);
  const porId = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const preFiltradas = useMemo(() => empresas.filter((e) => (!soAtivas || e.is_active !== false) && empresaCombina(e, busca)), [empresas, soAtivas, busca]);
  const tabela = useTableColumns("contratos-massa-empresas", COLS_EMPRESAS, preFiltradas);
  const filtradas = tabela.filteredRows as EmpresaContrato[];
  const selecionadas = Object.keys(sel).map((id) => porId.get(id)).filter(Boolean) as EmpresaContrato[];
  const aptas = selecionadas.filter((e) => tipoPessoaDoDocumento(e.cnpj) && (sel[e.id]?.length ?? 0) > 0);

  const alternar = (e: EmpresaContrato, marcar: boolean) => setSel((p) => {
    const n = { ...p };
    if (!marcar) { delete n[e.id]; return n; }
    const c = contatoPadrao(contatosDaEmpresa(e));
    n[e.id] = c ? [c.chave] : [];
    return n;
  });
  const marcarFiltradas = (marcar: boolean) => setSel((p) => {
    const n = { ...p };
    for (const e of filtradas) {
      if (!marcar) delete n[e.id];
      else if (!n[e.id]) { const c = contatoPadrao(contatosDaEmpresa(e)); n[e.id] = c ? [c.chave] : []; }
    }
    return n;
  });

  const rodar = async () => {
    setConfirmar(false);
    parar.current = false;
    setResultados([]);
    const fila = aptas.map((e) => {
      const lista = contatosDaEmpresa(e);
      const escolhidos = sel[e.id].map((k) => lista.find((c) => c.chave === k)).filter(Boolean) as ReturnType<typeof contatosDaEmpresa>;
      return { companyId: e.id, contatos: escolhidos.map((c) => ({ nome: c.nome, telefone: c.telefone || null, email: c.email || null })) };
    });
    let feitos = 0;
    try {
      for (let i = 0; i < fila.length && !parar.current; i += 5) {
        setAndamento(`Gerando ${Math.min(i + 5, fila.length)} de ${fila.length}…`);
        const r = await gerar({ data: { modelo, comuns, itens: fila.slice(i, i + 5), enviar, whatsapp: whats, email: mail } });
        feitos += r.resultados.length;
        setResultados((ant) => [...ant, ...r.resultados]);
      }
      toast.success(`${feitos} documento(s) processado(s).`);
    } catch (e: any) { toast.error(e?.message ?? "Falha na geração em massa."); }
    finally { setAndamento(null); qc.invalidateQueries({ queryKey: ["contratos"] }); }
  };

  const tabRes = useTableColumns("contratos-massa-resultado", COLS_RESULTADO, resultados);
  const ok = resultados.filter((r) => r.id).length;
  const enviados = resultados.filter((r) => r.status === "enviado").length;

  return (
    <Dialog open onOpenChange={(o) => !o && !andamento && onClose()}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Gerar em massa a partir de Contatos › Empresas</DialogTitle></DialogHeader>

        <section className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div><Label>Documento</Label>
              <Select value={modelo} onValueChange={(v) => setModelo(v as any)}>
                <SelectTrigger className="w-[360px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="termo_ciencia">{NOME_TERMO_CIENCIA}</SelectItem>
                  <SelectItem value="licenciamento">Contrato de licenciamento + Termo de Adesão</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>Data do documento</Label><Input type="date" value={comuns.data_documento ?? ""} onChange={(e) => set("data_documento", e.target.value)} /></div>
            <div><Label>Local</Label><Input value={comuns.local ?? ""} onChange={(e) => set("local", e.target.value)} /></div>
          </div>
          {modelo === "termo_ciencia" ? (
            <p className="text-xs text-muted-foreground">Cada termo cita o último contrato enviado ao cliente (se houver). Sem assinatura em {PRAZO_CIENCIA_DIAS} dias corridos depois do envio, vira "Aceito tacitamente".</p>
          ) : (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Os mesmos plano e valores para todos os selecionados. Endereço e veículos vêm do GSystem de cada cliente; o que faltar deixa o contrato como rascunho para completar.</p>
              <div className="flex flex-wrap gap-4">
                {PLANOS.map((p) => (
                  <label key={p.key} className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={(comuns.planos ?? []).includes(p.key)} onCheckedChange={(v) => set("planos", v ? [...(comuns.planos ?? []), p.key] : (comuns.planos ?? []).filter((x) => x !== p.key))} />{p.label}
                  </label>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <div><Label>Instalação</Label>
                  <Select value={comuns.instalacao ?? "credenciado"} onValueChange={(v) => set("instalacao", v)}><SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="credenciado">Técnico credenciado</SelectItem><SelectItem value="cliente">Técnico do cliente</SelectItem></SelectContent></Select>
                </div>
                <div><Label>Início da vigência</Label><Input type="date" value={comuns.vigencia_inicio ?? ""} onChange={(e) => set("vigencia_inicio", e.target.value)} /></div>
                <div><Label>Meses</Label><Input inputMode="numeric" value={String(comuns.vigencia_meses ?? 12)} onChange={(e) => set("vigencia_meses", Number(e.target.value.replace(/\D/g, "")) || 12)} /></div>
                <label className="flex items-center gap-2 text-sm mt-6"><Switch checked={comuns.renovacao_automatica !== false} onCheckedChange={(v) => set("renovacao_automatica", v)} />Renovação automática</label>
                {(["kit_instalacao", "valor_implantacao", "valor_mensalidade", "valor_visita_frustrada", "valor_telemetria", "valor_identificador", "valor_modulo_camera", "valor_camera_motorista", "valor_cracha"] as const).map((k) => (
                  <div key={k}><Label className="text-xs">{({ kit_instalacao: "Kit instalação", valor_implantacao: "Implantação (R$)", valor_mensalidade: "Mensalidade (R$)", valor_visita_frustrada: "Visita frustrada (R$)", valor_telemetria: "Extravio telemetria (R$)", valor_identificador: "Extravio identificador (R$)", valor_modulo_camera: "Extravio módulo câmera (R$)", valor_camera_motorista: "Extravio câmera motorista (R$)", valor_cracha: "Crachá extra (R$)" } as Record<string, string>)[k]}</Label>
                    <Input value={(comuns as any)[k] ?? ""} onChange={(e) => set(k, e.target.value)} /></div>
                ))}
              </div>
              <div><Label>Equipamentos e especificações</Label><Textarea rows={2} value={comuns.equipamentos ?? ""} onChange={(e) => set("equipamentos", e.target.value)} /></div>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar empresa por nome ou CPF/CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={soAtivas} onCheckedChange={setSoAtivas} />Só ativas</label>
            <Button size="sm" variant="outline" onClick={() => marcarFiltradas(true)}>Marcar as {filtradas.length} da lista</Button>
            <Button size="sm" variant="ghost" onClick={() => setSel({})}>Limpar seleção</Button>
            <Badge variant="outline">{selecionadas.length} selecionada(s) · {aptas.length} pronta(s)</Badge>
          </div>
          <TableToolbar state={tabela} fileName="contratos-massa-empresas" count={filtradas.length} />
          {q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : (
            <div className="max-h-[38vh] overflow-y-auto rounded border">
              <Table>
                <TableHeader><TableRow><TableHead className="w-8" />
                  {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
                  <TableHead>Enviar para</TableHead></TableRow></TableHeader>
                <TableBody>
                  {filtradas.slice(0, 500).map((e) => {
                    const lista = contatosDaEmpresa(e);
                    const marcada = !!sel[e.id];
                    const docOk = !!tipoPessoaDoDocumento(e.cnpj);
                    return (
                      <TableRow key={e.id}>
                        <TableCell><Checkbox checked={marcada} onCheckedChange={(v) => alternar(e, v === true)} aria-label={`Selecionar ${e.name}`} /></TableCell>
                        {tabela.visibleColumns.map((c) => (
                          <TableCell key={c.id} className={`text-xs ${c.id === "nome" ? "font-medium" : ""} ${c.id === "doc" && !docOk ? "text-destructive" : ""}`}>{String(c.value(e) ?? "")}</TableCell>
                        ))}
                        <TableCell className="text-xs">
                          {!lista.length ? <span className="text-destructive">Sem contato com WhatsApp ou e-mail</span> : !marcada ? <span className="text-muted-foreground">{lista.length} contato(s)</span> : (
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                              {lista.map((c) => (
                                <label key={c.chave} className="flex items-center gap-1">
                                  <Checkbox checked={sel[e.id].includes(c.chave)} onCheckedChange={(v) => setSel((p) => ({ ...p, [e.id]: v ? [...p[e.id], c.chave] : p[e.id].filter((k) => k !== c.chave) }))} />
                                  {c.nome}{c.principal ? " ★" : ""}<span className="text-muted-foreground">{[c.telefone && "WhatsApp", c.email && "e-mail"].filter(Boolean).join(" + ")}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filtradas.length > 500 && <TableRow><TableCell colSpan={tabela.visibleColumns.length + 2} className="text-xs text-center text-muted-foreground">Mostrando 500 de {filtradas.length}; use a busca para achar as outras.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">O primeiro contato marcado de cada empresa é quem assina; os outros recebem o mesmo link. Como os contatos não têm CPF, o link abre com o CPF/CNPJ do cliente.</p>
        </section>

        <section className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2"><Switch checked={enviar} onCheckedChange={setEnviar} />Enviar agora (desligado = só gera os rascunhos)</label>
          {enviar && <>
            <label className="flex items-center gap-1.5"><Checkbox checked={whats} onCheckedChange={(v) => setWhats(v === true)} />WhatsApp</label>
            <label className="flex items-center gap-1.5"><Checkbox checked={mail} onCheckedChange={(v) => setMail(v === true)} />E-mail</label>
          </>}
        </section>

        {resultados.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium">Resultado: {ok} gerado(s){enviar ? `, ${enviados} enviado(s)` : ""}, {resultados.length - ok} com erro</p>
            <TableToolbar state={tabRes} fileName="contratos-massa-resultado" count={tabRes.filteredRows.length} />
            <div className="max-h-56 overflow-y-auto rounded border">
              <Table>
                <TableHeader><TableRow>{tabRes.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs"><ColumnFilterHeader column={c} state={tabRes} /></TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {(tabRes.filteredRows as Resultado[]).map((r) => (
                    <TableRow key={r.companyId}>
                      {tabRes.visibleColumns.map((c) => <TableCell key={c.id} className={`text-xs ${c.id === "erros" ? "text-destructive" : ""}`}>{String(c.value(r) ?? "")}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          {andamento ? <Button variant="outline" onClick={() => { parar.current = true; }}><Loader2 className="h-4 w-4 mr-1 animate-spin" />{andamento} Parar</Button>
            : <Button variant="outline" onClick={onClose}>Fechar</Button>}
          <Button onClick={() => setConfirmar(true)} disabled={!!andamento || !aptas.length || (enviar && !whats && !mail)}>
            <Send className="h-4 w-4 mr-1" />{enviar ? `Gerar e enviar ${aptas.length}` : `Gerar ${aptas.length} rascunho(s)`}
          </Button>
        </DialogFooter>

        {confirmar && (
          <Dialog open onOpenChange={(o) => !o && setConfirmar(false)}>
            <DialogContent>
              <DialogHeader><DialogTitle>Confirmar</DialogTitle></DialogHeader>
              <div className="text-sm space-y-2">
                <p>Vai gerar <b>{aptas.length}</b> {modelo === "termo_ciencia" ? "termo(s) de ciência" : "contrato(s) de licenciamento"}, um por empresa{enviar ? <> e enviar o link por <b>{[whats && "WhatsApp", mail && "e-mail"].filter(Boolean).join(" e ")}</b> para os contatos marcados</> : " como rascunho (nada é enviado)"}.</p>
                {selecionadas.length > aptas.length && <p className="text-amber-700">{selecionadas.length - aptas.length} selecionada(s) ficam de fora (sem CPF/CNPJ válido ou sem contato marcado).</p>}
                {enviar && <p className="text-muted-foreground">Os envios saem um a um, com intervalo, pelo WhatsApp da Central e pela caixa de e-mail do Gestão.</p>}
              </div>
              <DialogFooter className="gap-2"><Button variant="outline" onClick={() => setConfirmar(false)}>Voltar</Button><Button onClick={() => void rodar()}>Confirmar</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

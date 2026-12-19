// Aplicações › Instalação › Instalações feitas: máquina, equipamento e o ponto CAN (onde foi feito e o que trouxe).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cable, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import {
  alternarInformacao, buscarComSugestoes, catalogosDoEquipamento, descricaoMaquina, hojeSaoPaulo, informacoesTexto, INFORMACOES_CAN,
  limparTextos, PROTOCOLOS_CAN, TIPOS_MAQUINA, validarRegistro, type RegistroInstalacao,
} from "@/lib/instalacao";
import { AnexosInstalacao } from "./anexos-instalacao";
import { nomeDoCatalogo, useCatalogosInstalacao } from "./catalogos-tab";
import { CampoBusca, SugestoesProximas } from "./busca-instalacao";

const db = supabase as any;
const SEM_CATALOGO = "__nenhum__";

export type RegistroLinha = RegistroInstalacao & { id: string; created_by: string | null; created_at: string; updated_at: string };

const diaBr = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);

function camposRegistro(r: RegistroInstalacao): RegistroInstalacao {
  const t = (v: string | null | undefined) => v ?? "";
  return {
    data_instalacao: r.data_instalacao, cliente: t(r.cliente), placa: t(r.placa), maquina_tipo: t(r.maquina_tipo),
    maquina_marca: t(r.maquina_marca), maquina_modelo: t(r.maquina_modelo), maquina_ano: t(r.maquina_ano),
    equipamento: t(r.equipamento), equipamento_serie: t(r.equipamento_serie), catalogo_id: r.catalogo_id ?? null,
    can_ponto: t(r.can_ponto), can_fios: t(r.can_fios), can_protocolo: t(r.can_protocolo),
    can_informacoes: [...(r.can_informacoes ?? [])], can_informacoes_obs: t(r.can_informacoes_obs),
    tecnico: t(r.tecnico), observacoes: t(r.observacoes),
  };
}

const novo = (): RegistroInstalacao => camposRegistro({ data_instalacao: hojeSaoPaulo(), maquina_marca: "", equipamento: "", can_informacoes: [] });

export function RegistrosTab({ podeExcluirTudo }: { podeExcluirTudo: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const catalogos = useCatalogosInstalacao();
  const lista = useQuery({
    queryKey: ["instalacao-registros"],
    queryFn: async () => {
      const { data, error } = await db.from("instalacao_registros").select("*")
        .order("data_instalacao", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as RegistroLinha[];
    },
  });
  const nomeCatalogo = useMemo(() => new Map((catalogos.data ?? []).map((c) => [c.id, nomeDoCatalogo(c)])), [catalogos.data]);

  const colunas = useMemo<TableColumn<RegistroLinha>[]>(() => [
    { id: "data", label: "Data", value: (r) => r.data_instalacao, kind: "date", optionLabel: diaBr },
    { id: "maquina", label: "Máquina", value: (r) => descricaoMaquina(r) },
    { id: "marca", label: "Marca", value: (r) => r.maquina_marca, defaultHidden: true },
    { id: "tipo", label: "Tipo de máquina", value: (r) => r.maquina_tipo, defaultHidden: true },
    { id: "placa", label: "Placa / frota", value: (r) => r.placa },
    { id: "cliente", label: "Cliente", value: (r) => r.cliente },
    { id: "equipamento", label: "Equipamento", value: (r) => r.equipamento },
    { id: "serie", label: "Série", value: (r) => r.equipamento_serie, defaultHidden: true },
    { id: "ponto", label: "Ponto CAN", value: (r) => r.can_ponto },
    { id: "protocolo", label: "Protocolo", value: (r) => r.can_protocolo, defaultHidden: true },
    { id: "fios", label: "Fios CAN", value: (r) => r.can_fios, defaultHidden: true },
    { id: "trouxe", label: "O que o CAN trouxe", value: (r) => informacoesTexto(r.can_informacoes) },
    { id: "catalogo", label: "Catálogo", value: (r) => (r.catalogo_id ? nomeCatalogo.get(r.catalogo_id) ?? "" : ""), defaultHidden: true },
    { id: "tecnico", label: "Técnico", value: (r) => r.tecnico },
  ], [nomeCatalogo]);
  const [busca, setBusca] = useState("");
  const resultado = useMemo(() => buscarComSugestoes(lista.data ?? [], busca, (r) => ({
    marca: r.maquina_marca, modelo: r.maquina_modelo,
    outros: [r.maquina_tipo, r.equipamento, r.placa, r.cliente, r.can_ponto, r.tecnico],
  })), [lista.data, busca]);
  const tabela = useTableColumns("instalacao-registros", colunas, resultado.exatos);
  const [aberto, setAberto] = useState<{ id: string | null; form: RegistroInstalacao } | null>(null);

  const salvar = useMutation({
    mutationFn: async () => {
      if (!aberto) return null;
      const erros = validarRegistro(aberto.form);
      if (erros.length) throw new Error(erros.join(" "));
      const linha = limparTextos({ ...aberto.form });
      if (aberto.id) {
        const { error } = await db.from("instalacao_registros").update(linha).eq("id", aberto.id);
        if (error) throw error;
        return aberto.id;
      }
      const { data, error } = await db.from("instalacao_registros").insert(linha).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ["instalacao-registros"] });
      if (aberto && !aberto.id && id) {
        toast.success("Instalação registrada. Agora você pode anexar as fotos do ponto CAN.");
        setAberto({ ...aberto, id });
      } else {
        toast.success("Instalação salva.");
        setAberto(null);
      }
    },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao salvar."),
  });

  const excluir = useMutation({
    mutationFn: async (r: RegistroLinha) => {
      const { data, error } = await db.from("instalacao_registros").delete().eq("id", r.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem registrou, ou um gestor, pode excluir esta instalação.");
    },
    onSuccess: () => { toast.success("Instalação excluída."); qc.invalidateQueries({ queryKey: ["instalacao-registros"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao excluir."),
  });

  const set = (k: keyof RegistroInstalacao, v: any) => setAberto((a) => (a ? { ...a, form: { ...a.form, [k]: v } } : a));
  const sugestoes = (f: (r: RegistroLinha) => string | null | undefined) =>
    Array.from(new Set((lista.data ?? []).map(f).filter((v): v is string => !!v && !!v.trim()))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const marcas = useMemo(() => sugestoes((r) => r.maquina_marca), [lista.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const equipamentos = useMemo(() => Array.from(new Set([...sugestoes((r) => r.equipamento), ...(catalogos.data ?? []).map((c) => c.modelo)])).sort(), [lista.data, catalogos.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const tecnicos = useMemo(() => sugestoes((r) => r.tecnico), [lista.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const catalogosAtivos = (catalogos.data ?? []).filter((c) => c.ativo || c.id === aberto?.form.catalogo_id);
  const sugeridos = aberto ? catalogosDoEquipamento(catalogos.data ?? [], aberto.form.equipamento) : [];
  const linhas = tabela.filteredRows;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Cada instalação feita: a máquina, o equipamento, onde foi o ponto CAN e o que ele trouxe.</p>
        <Button size="sm" onClick={() => setAberto({ id: null, form: novo() })}><Plus className="h-4 w-4 mr-1" /> Nova instalação</Button>
      </div>
      <CampoBusca valor={busca} onChange={setBusca} placeholder="Buscar máquina, equipamento, placa (ex.: Caterpillar 320)" />
      {busca.trim() && resultado.exatos.length === 0 && !lista.isLoading && (
        <SugestoesProximas consulta={busca} sugestoes={resultado.sugestoes} nome="instalação"
          rotulo={(r) => descricaoMaquina(r)} detalhe={(r) => [r.equipamento, r.can_ponto].filter(Boolean).join(" · ")}
          onAbrir={(r) => setAberto({ id: r.id, form: camposRegistro(r) })} />
      )}
      <TableToolbar state={tabela} fileName="instalacoes-ponto-can" count={linhas.length} />
      <div className="rounded-md border max-h-[65vh] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              <TableHead className="w-[80px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.isLoading ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
            ) : lista.error ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-destructive text-sm">Não foi possível carregar as instalações (migração 0163 aplicada?).</TableCell></TableRow>
            ) : linhas.length === 0 ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-sm text-muted-foreground">Nenhuma instalação registrada. Clique em "Nova instalação" (ex.: J-R12 numa Caterpillar).</TableCell></TableRow>
            ) : linhas.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => setAberto({ id: r.id, form: camposRegistro(r) })}>
                {tabela.visibleColumns.map((col) => (
                  <TableCell key={col.id} className={col.id === "trouxe" || col.id === "ponto" ? "max-w-[280px] whitespace-normal" : undefined}>
                    {col.id === "data" ? diaBr(r.data_instalacao) : col.id === "maquina" ? <span className="font-medium">{descricaoMaquina(r)}</span> : String(col.value(r) ?? "")}
                  </TableCell>
                ))}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir / editar" onClick={() => setAberto({ id: r.id, form: camposRegistro(r) })}><Pencil className="h-3.5 w-3.5" /></Button>
                    {(podeExcluirTudo || r.created_by === user?.id) && (
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" title="Excluir" disabled={excluir.isPending}
                        onClick={() => { if (confirm(`Excluir a instalação de ${descricaoMaquina(r)} (${diaBr(r.data_instalacao)}) e as fotos dela?`)) excluir.mutate(r); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!aberto} onOpenChange={(o) => { if (!o) setAberto(null); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Cable className="h-5 w-5" /> {aberto?.id ? "Instalação" : "Nova instalação"}</DialogTitle>
            <DialogDescription>Registre a máquina, o equipamento e o ponto CAN, para a próxima instalação igual já saber onde ligar.</DialogDescription>
          </DialogHeader>
          {aberto && (
            <div className="space-y-4">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Máquina</h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label>Data *</Label>
                    <Input type="date" value={aberto.form.data_instalacao} onChange={(e) => set("data_instalacao", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Marca *</Label>
                    <Input list="instalacao-marcas" value={aberto.form.maquina_marca} onChange={(e) => set("maquina_marca", e.target.value)} placeholder="Ex.: Caterpillar" />
                    <datalist id="instalacao-marcas">{marcas.map((m) => <option key={m} value={m} />)}</datalist>
                  </div>
                  <div className="space-y-1">
                    <Label>Modelo</Label>
                    <Input value={aberto.form.maquina_modelo ?? ""} onChange={(e) => set("maquina_modelo", e.target.value)} placeholder="Ex.: 320" />
                  </div>
                  <div className="space-y-1">
                    <Label>Ano</Label>
                    <Input value={aberto.form.maquina_ano ?? ""} onChange={(e) => set("maquina_ano", e.target.value)} placeholder="Ex.: 2019" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Tipo de máquina</Label>
                    <Input list="instalacao-tipos-maquina" value={aberto.form.maquina_tipo ?? ""} onChange={(e) => set("maquina_tipo", e.target.value)} placeholder="Ex.: Máquina pesada" />
                    <datalist id="instalacao-tipos-maquina">{TIPOS_MAQUINA.map((t) => <option key={t} value={t} />)}</datalist>
                  </div>
                  <div className="space-y-1">
                    <Label>Placa / frota</Label>
                    <Input value={aberto.form.placa ?? ""} onChange={(e) => set("placa", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Cliente</Label>
                    <Input value={aberto.form.cliente ?? ""} onChange={(e) => set("cliente", e.target.value)} />
                  </div>
                </div>
              </section>

              <section className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-semibold">Equipamento instalado</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Equipamento *</Label>
                    <Input list="instalacao-equipamentos" value={aberto.form.equipamento} placeholder="Ex.: J-R12"
                      onChange={(e) => {
                        const v = e.target.value;
                        setAberto((a) => {
                          if (!a) return a;
                          const achados = catalogosDoEquipamento(catalogos.data ?? [], v);
                          const catalogo_id = a.form.catalogo_id || (achados.length === 1 ? achados[0].id! : null);
                          return { ...a, form: { ...a.form, equipamento: v, catalogo_id } };
                        });
                      }} />
                    <datalist id="instalacao-equipamentos">{equipamentos.map((m) => <option key={m} value={m} />)}</datalist>
                  </div>
                  <div className="space-y-1">
                    <Label>Série / IMEI</Label>
                    <Input value={aberto.form.equipamento_serie ?? ""} onChange={(e) => set("equipamento_serie", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Catálogo usado</Label>
                    <Select value={aberto.form.catalogo_id ?? SEM_CATALOGO} onValueChange={(v) => set("catalogo_id", v === SEM_CATALOGO ? null : v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SEM_CATALOGO}>Nenhum</SelectItem>
                        {catalogosAtivos.map((c) => <SelectItem key={c.id} value={c.id}>{nomeDoCatalogo(c)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {sugeridos.length > 0 && !aberto.form.catalogo_id && (
                      <p className="text-xs text-muted-foreground">Há catálogo para {aberto.form.equipamento}: escolha acima.</p>
                    )}
                  </div>
                </div>
              </section>

              <section className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-semibold">Ponto CAN</h3>
                <div className="space-y-1">
                  <Label>Onde foi feito o ponto CAN</Label>
                  <Textarea rows={2} value={aberto.form.can_ponto ?? ""} onChange={(e) => set("can_ponto", e.target.value)}
                    placeholder="Ex.: conector de diagnóstico atrás do banco do operador, lado direito" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Fios (CAN H / CAN L)</Label>
                    <Input value={aberto.form.can_fios ?? ""} onChange={(e) => set("can_fios", e.target.value)} placeholder="Ex.: CAN H amarelo (pino C), CAN L verde (pino D)" />
                  </div>
                  <div className="space-y-1">
                    <Label>Protocolo</Label>
                    <Input list="instalacao-protocolos" value={aberto.form.can_protocolo ?? ""} onChange={(e) => set("can_protocolo", e.target.value)} placeholder="Ex.: J1939" />
                    <datalist id="instalacao-protocolos">{PROTOCOLOS_CAN.map((p) => <option key={p} value={p} />)}</datalist>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>O que o ponto CAN trouxe</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 rounded border p-2">
                    {INFORMACOES_CAN.map((i) => (
                      <label key={i.value} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={aberto.form.can_informacoes.includes(i.value)}
                          onCheckedChange={() => set("can_informacoes", alternarInformacao(aberto.form.can_informacoes, i.value))} />
                        {i.label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Outras informações / o que não veio</Label>
                  <Textarea rows={2} value={aberto.form.can_informacoes_obs ?? ""} onChange={(e) => set("can_informacoes_obs", e.target.value)}
                    placeholder="Ex.: horímetro bate com o painel; nível de combustível não veio" />
                </div>
              </section>

              <section className="space-y-2 border-t pt-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Técnico</Label>
                    <Input list="instalacao-tecnicos" value={aberto.form.tecnico ?? ""} onChange={(e) => set("tecnico", e.target.value)} />
                    <datalist id="instalacao-tecnicos">{tecnicos.map((t) => <option key={t} value={t} />)}</datalist>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Observações</Label>
                    <Textarea rows={2} value={aberto.form.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} />
                  </div>
                </div>
              </section>

              {aberto.id ? (
                <div className="border-t pt-3"><AnexosInstalacao dono="registros" id={aberto.id} podeExcluirTudo={podeExcluirTudo} /></div>
              ) : (
                <p className="text-xs text-muted-foreground border-t pt-3">Depois de salvar, você anexa as fotos do ponto CAN aqui mesmo.</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(null)}>Fechar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>
              {salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

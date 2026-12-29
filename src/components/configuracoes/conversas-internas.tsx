import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { camposDaMarcacao, NOME_SITUACAO, situacaoDaConversa, type ModoMarcacao, type SituacaoConversa } from "@/lib/situacao-conversa";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

const db = supabase as any;

type Linha = {
  id: string; contato: string; telefone: string; grupo: boolean; canal: string; canalId: string | null; setor: string;
  interno: boolean; situacao: SituacaoConversa; motivo: string; manual: boolean | null; ultima: string | null;
};

const ehGrupo = (fone: string) => /-|group|@g\.us/i.test(fone) || fone.replace(/\D/g, "").length > 15;
const marcacao = (m: boolean | null) => (m == null ? "Automático" : "Manual");

/**
 * Configurações › Robô de atendimento › Conversas internas (migração 0202): todas as conversas com a marcação
 * Cliente × Interno × Fornecedor, para conferir e trocar várias de uma vez. "Automático" devolve a decisão à rotina de 15 min.
 */
export function ConversasInternas() {
  const qc = useQueryClient();
  const [dias, setDias] = useState("90");
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [salvando, setSalvando] = useState(false);
  const { data: linhas = [], isLoading } = useQuery({
    queryKey: ["conversas-internas", dias],
    staleTime: 30_000,
    queryFn: async (): Promise<Linha[]> => {
      const [{ data: canais }, chats] = await Promise.all([
        db.from("channels").select("id, name"),
        (async () => {
          const out: any[] = [];
          for (let de = 0; de < 20_000; de += 1000) {
            let q = db.from("zapi_chats").select("id, contact_name, phone, channel_id, sector_name, interno, interno_motivo, interno_manual, last_message_at")
              .order("last_message_at", { ascending: false, nullsFirst: false }).range(de, de + 999);
            if (dias !== "todos") q = q.gte("last_message_at", new Date(Date.now() - Number(dias) * 86_400_000).toISOString());
            const { data, error } = await q;
            if (error) throw error;
            out.push(...(data ?? []));
            if ((data ?? []).length < 1000) break;
          }
          return out;
        })(),
      ]);
      const nomeCanal = new Map(((canais ?? []) as any[]).map((c) => [c.id, c.name]));
      return chats.map((c) => ({
        id: c.id,
        contato: c.contact_name || c.phone || "",
        telefone: ehGrupo(String(c.phone ?? "")) ? "Grupo" : String(c.phone ?? ""),
        grupo: ehGrupo(String(c.phone ?? "")),
        canal: nomeCanal.get(c.channel_id) ?? "",
        canalId: c.channel_id ?? null,
        setor: c.sector_name ?? "",
        interno: c.interno === true,
        situacao: situacaoDaConversa(c.interno, c.interno_motivo),
        motivo: c.interno ? (c.interno_motivo ?? "") : "",
        manual: c.interno_manual ?? null,
        ultima: c.last_message_at ?? null,
      }));
    },
  });

  const colunas = useMemo<TableColumn<Linha>[]>(() => [
    { id: "contato", label: "Contato", value: (l) => l.contato },
    { id: "telefone", label: "Telefone", value: (l) => l.telefone },
    { id: "canal", label: "Canal", value: (l) => l.canal },
    { id: "setor", label: "Setor", value: (l) => l.setor },
    { id: "situacao", label: "Situação", value: (l) => NOME_SITUACAO[l.situacao] },
    { id: "motivo", label: "Por quê", value: (l) => l.motivo },
    { id: "marcacao", label: "Marcação", value: (l) => marcacao(l.manual) },
    { id: "ultima", label: "Última mensagem", kind: "date", value: (l) => (l.ultima ? l.ultima.slice(0, 10) : "") },
  ], []);
  const tabela = useTableColumns("conversas-internas", colunas, linhas);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "conversas-internas", resetKeys: [tabela.filters, dias] });
  const visivel = (id: string) => tabela.visibleIds.includes(id);
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  const filtradas = tabela.filteredRows;
  const todasMarcadas = filtradas.length > 0 && filtradas.every((l) => selecionadas.has(l.id));
  const alternarTodas = () => setSelecionadas(todasMarcadas ? new Set() : new Set(filtradas.map((l) => l.id)));
  const alternar = (id: string) => setSelecionadas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const aplicar = async (modo: ModoMarcacao) => {
    const ids = [...selecionadas];
    if (!ids.length) return;
    const campos = camposDaMarcacao(modo);
    setSalvando(true);
    try {
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await db.from("zapi_chats").update(campos).in("id", ids.slice(i, i + 200));
        if (error) throw error;
      }
      toast.success(`${ids.length} conversa(s) ${modo === "interno" ? "marcadas como internas" : modo === "fornecedor" ? "marcadas como fornecedor" : modo === "cliente" ? "marcadas como cliente" : "voltaram ao automático (o sistema decide em até 15 minutos)"}.`);
      setSelecionadas(new Set());
      qc.invalidateQueries({ queryKey: ["conversas-internas"] });
      qc.invalidateQueries({ queryKey: ["chat-interno"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const internas = linhas.filter((l) => l.situacao === "interno").length;
  const fornecedores = linhas.filter((l) => l.situacao === "fornecedor").length;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">Conversas internas</CardTitle>
          <CardDescription>
            Equipe, técnicos, parceiros, grupos internos e fornecedores ficam fora dos números do atendimento. O sistema marca sozinho a cada
            15 minutos (pelo nome, pelo telefone do RH, dos técnicos e dos fornecedores); o que for marcado aqui à mão não muda mais.
            {linhas.length > 0 && ` De ${linhas.length} conversas, ${internas} estão como internas e ${fornecedores} como fornecedor.`}
          </CardDescription>
        </div>
        <Select value={dias} onValueChange={(v) => { setDias(v); setSelecionadas(new Set()); }}>
          <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="30">Conversas dos últimos 30 dias</SelectItem>
            <SelectItem value="90">Conversas dos últimos 90 dias</SelectItem>
            <SelectItem value="todos">Todas as conversas</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <TableToolbar state={tabela} fileName="conversas-internas" count={filtradas.length} />
          {selecionadas.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-2 py-1 text-sm">
              <span>{selecionadas.size} selecionada(s):</span>
              <Button size="sm" variant="secondary" className="h-7" disabled={salvando} onClick={() => aplicar("interno")}>Marcar como interno</Button>
              <Button size="sm" variant="secondary" className="h-7" disabled={salvando} onClick={() => aplicar("fornecedor")}>Marcar como fornecedor</Button>
              <Button size="sm" variant="secondary" className="h-7" disabled={salvando} onClick={() => aplicar("cliente")}>Marcar como cliente</Button>
              <Button size="sm" variant="ghost" className="h-7" disabled={salvando} onClick={() => aplicar("auto")}>Voltar ao automático</Button>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
            </div>
          )}
        </div>
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"><Checkbox checked={todasMarcadas} onCheckedChange={alternarTodas} aria-label="Selecionar todas as filtradas" /></TableHead>
                  {colunas.filter((c) => visivel(c.id)).map((c) => <TableHead key={c.id}>{th(c.id)}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtradas.length === 0 && (
                  <TableRow><TableCell colSpan={colunas.length + 1} className="text-center text-muted-foreground">Nenhuma conversa com esses filtros.</TableCell></TableRow>
                )}
                {paginacao.linhas.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell><Checkbox checked={selecionadas.has(l.id)} onCheckedChange={() => alternar(l.id)} aria-label={`Selecionar ${l.contato}`} /></TableCell>
                    {visivel("contato") && (
                      <TableCell>
                        <Link to="/central" search={{ chat: l.id, channel: l.canalId ?? undefined } as any} className="hover:underline">{l.contato || "—"}</Link>
                      </TableCell>
                    )}
                    {visivel("telefone") && <TableCell className="whitespace-nowrap text-muted-foreground">{l.telefone || "—"}</TableCell>}
                    {visivel("canal") && <TableCell className="whitespace-nowrap">{l.canal || "—"}</TableCell>}
                    {visivel("setor") && <TableCell className="whitespace-nowrap">{l.setor || "—"}</TableCell>}
                    {visivel("situacao") && (
                      <TableCell>
                        {l.situacao === "fornecedor"
                          ? <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">Fornecedor</Badge>
                          : l.interno
                          ? <Badge variant="outline" className="border-sky-500/50 text-sky-700 dark:text-sky-300">Interno</Badge>
                          : <Badge variant="secondary">Cliente</Badge>}
                      </TableCell>
                    )}
                    {visivel("motivo") && <TableCell className="text-muted-foreground">{l.motivo || "—"}</TableCell>}
                    {visivel("marcacao") && <TableCell className="whitespace-nowrap">{marcacao(l.manual)}</TableCell>}
                    {visivel("ultima") && <TableCell className="whitespace-nowrap">{l.ultima ? new Date(l.ultima).toLocaleString("pt-BR") : "—"}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination state={paginacao} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

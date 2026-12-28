// Aplicações › Catálogo › Técnicos: o que os técnicos fazem no catálogo pelo app do Seu Instalador —
// comentários (observações) nos arquivos, catálogos novos e fotos/vídeos enviados — com quem e quando.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ExternalLink, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

const db = supabase as any;

export type AtividadeCatalogo = {
  id: string;
  tipo: "Comentário" | "Catálogo novo" | "Arquivo enviado";
  quando: string;
  quem: string;
  pelo: "App do técnico" | "Gestão";
  catalogoId: string;
  catalogo: string;
  arquivo: string | null;
  texto: string | null;
  padrao: boolean;
};

const nomeCat = (c: any) => (c ? [c.maquina_marca, c.maquina_modelo].filter(Boolean).join(" ") || c.modelo || c.titulo || "—" : "—");
const dia = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const diaBr = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

const COLUNAS: TableColumn<AtividadeCatalogo>[] = [
  { id: "quando", label: "Data", value: (r) => dia(r.quando), kind: "date", optionLabel: diaBr },
  { id: "tipo", label: "O que foi", value: (r) => r.tipo },
  { id: "quem", label: "Quem", value: (r) => r.quem },
  { id: "pelo", label: "Por onde", value: (r) => r.pelo },
  { id: "catalogo", label: "Catálogo", value: (r) => r.catalogo },
  { id: "arquivo", label: "Arquivo", value: (r) => r.arquivo },
  { id: "texto", label: "Comentário", value: (r) => r.texto },
  { id: "padrao", label: "Padrão", value: (r) => (r.padrao ? "Sim" : "Não"), defaultHidden: true },
];

export function useAtividadeCatalogo() {
  return useQuery({
    queryKey: ["instalacao-atividade"],
    queryFn: async () => {
      const cat = "instalacao_catalogos(titulo, maquina_marca, maquina_modelo, modelo)";
      const [obs, cats, anex] = await Promise.all([
        db.from("instalacao_observacoes").select(`id, catalogo_id, arquivo_nome, texto, origem, autor_nome, created_at, padrao, ${cat}`).order("created_at", { ascending: false }).limit(2000),
        db.from("instalacao_catalogos").select("id, titulo, maquina_marca, maquina_modelo, modelo, enviado_por, created_at, descricao").eq("origem", "app").order("created_at", { ascending: false }).limit(2000),
        db.from("instalacao_anexos").select(`id, catalogo_id, nome, enviado_por, created_at, ${cat}`).not("enviado_por", "is", null).not("catalogo_id", "is", null).order("created_at", { ascending: false }).limit(2000),
      ]);
      for (const r of [obs, cats, anex]) if (r.error) throw r.error;
      const linhas: AtividadeCatalogo[] = [
        ...(obs.data ?? []).map((o: any) => ({
          id: `o-${o.id}`, tipo: "Comentário" as const, quando: o.created_at, quem: o.autor_nome || "Sem nome",
          pelo: o.origem === "app" ? ("App do técnico" as const) : ("Gestão" as const), catalogoId: o.catalogo_id,
          catalogo: nomeCat(o.instalacao_catalogos), arquivo: o.arquivo_nome ?? null, texto: o.texto, padrao: !!o.padrao,
        })),
        ...(cats.data ?? []).map((c: any) => ({
          id: `c-${c.id}`, tipo: "Catálogo novo" as const, quando: c.created_at, quem: c.enviado_por || "Sem nome",
          pelo: "App do técnico" as const, catalogoId: c.id, catalogo: nomeCat(c), arquivo: null, texto: c.descricao ?? null, padrao: false,
        })),
        ...(anex.data ?? []).map((a: any) => ({
          id: `a-${a.id}`, tipo: "Arquivo enviado" as const, quando: a.created_at, quem: a.enviado_por,
          pelo: "App do técnico" as const, catalogoId: a.catalogo_id, catalogo: nomeCat(a.instalacao_catalogos), arquivo: a.nome, texto: null, padrao: false,
        })),
      ];
      return linhas.sort((a, b) => b.quando.localeCompare(a.quando));
    },
  });
}

/** Quantos registros dos técnicos (app) nos últimos 7 dias, para o número na aba. */
export function novosDosTecnicos(linhas: AtividadeCatalogo[] | undefined, agora = Date.now()): number {
  return (linhas ?? []).filter((r) => r.pelo === "App do técnico" && agora - new Date(r.quando).getTime() < 7 * 86_400_000).length;
}

export function AtividadeTecnicosTab({ aoAbrirCatalogo }: { aoAbrirCatalogo: (id: string) => void }) {
  const q = useAtividadeCatalogo();
  const [soTecnicos, setSoTecnicos] = useState(true);
  const base = useMemo(() => (q.data ?? []).filter((r) => !soTecnicos || r.pelo === "App do técnico"), [q.data, soTecnicos]);
  const tabela = useTableColumns("instalacao-atividade", COLUNAS, base);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "instalacao-atividade", resetKeys: [tabela.filters, soTecnicos] });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Comentários dos técnicos nos arquivos, catálogos novos e fotos/vídeos enviados pelo app, com quem e quando. Clique na linha para abrir o catálogo.</p>
        <label className="flex items-center gap-2 text-sm"><Switch checked={soTecnicos} onCheckedChange={setSoTecnicos} /> Só dos técnicos (app)</label>
      </div>
      <TableToolbar state={tabela} fileName="catalogo-atividade-tecnicos" count={tabela.filteredRows.length} />
      <div className="rounded-md border max-h-[65vh] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              <TableHead className="w-[60px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
            ) : q.error ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-sm text-destructive">Não foi possível carregar. {(q.error as Error).message}</TableCell></TableRow>
            ) : paginacao.linhas.length === 0 ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-sm text-muted-foreground">Nada ainda. Quando um técnico comentar, enviar fotos ou um catálogo novo pelo app, aparece aqui.</TableCell></TableRow>
            ) : paginacao.linhas.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => aoAbrirCatalogo(r.catalogoId)}>
                {tabela.visibleColumns.map((col) => (
                  <TableCell key={col.id} className={col.id === "texto" ? "max-w-[420px]" : undefined}>
                    {col.id === "quando" ? dataHora(r.quando)
                      : col.id === "tipo" ? <Badge variant={r.tipo === "Catálogo novo" ? "default" : "outline"}>{r.tipo}</Badge>
                      : col.id === "texto" ? (
                        <span className="line-clamp-3 whitespace-pre-wrap break-words">
                          {r.padrao && <span className="mr-1 inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700"><BadgeCheck className="h-3.5 w-3.5" />Padrão</span>}
                          {r.texto ?? ""}
                        </span>
                      )
                      : String(col.value(r) ?? "")}
                  </TableCell>
                ))}
                <TableCell><Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir o catálogo"><ExternalLink className="h-3.5 w-3.5" /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination state={paginacao} />
      </div>
    </div>
  );
}

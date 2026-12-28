// Observações de um arquivo do catálogo: as da equipe e as que os técnicos escrevem no app (migração 0183).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquarePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TAMANHO_MAXIMO_OBSERVACAO, textoObservacao } from "@/lib/instalacao";

const db = supabase as any;

type Observacao = { id: string; arquivo_id: string; texto: string; origem: string; autor_nome: string | null; created_by: string | null; created_at: string };

export function ObservacoesArquivo({ catalogoId, arquivoId, arquivoNome, podeExcluirTudo }: { catalogoId: string; arquivoId: string; arquivoNome: string; podeExcluirTudo: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  // Uma leitura só por catálogo; cada arquivo mostra as suas.
  const chave = ["instalacao-observacoes", catalogoId];
  const q = useQuery({
    queryKey: chave,
    queryFn: async () => {
      const { data, error } = await db.from("instalacao_observacoes")
        .select("id, arquivo_id, texto, origem, autor_nome, created_by, created_at").eq("catalogo_id", catalogoId).order("created_at");
      if (error) throw error;
      return (data ?? []) as Observacao[];
    },
  });
  const lista = (q.data ?? []).filter((o) => o.arquivo_id === arquivoId);

  const salvar = useMutation({
    mutationFn: async () => {
      const r = textoObservacao(texto);
      if (r.erro) throw new Error(r.erro);
      const { error } = await db.from("instalacao_observacoes").insert({ catalogo_id: catalogoId, arquivo_id: arquivoId, arquivo_nome: arquivoNome, texto: r.texto });
      if (error) throw error;
    },
    onSuccess: () => { setTexto(""); toast.success("Observação salva."); qc.invalidateQueries({ queryKey: chave }); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível salvar a observação."),
  });
  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db.from("instalacao_observacoes").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem escreveu, ou um gestor, pode excluir.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chave }),
    onError: (e: any) => toast.error(e?.message ?? "Falha ao excluir."),
  });

  return (
    <div className="w-full">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="text-xs text-primary hover:underline inline-flex items-center gap-1">
        <MessageSquarePlus className="h-3.5 w-3.5" /> Observações{lista.length ? ` (${lista.length})` : ""}
      </button>
      {aberto && (
        <div className="mt-1.5 space-y-2 rounded-md bg-muted/50 p-2">
          {q.error && <p className="text-xs text-destructive">Não foi possível carregar as observações.</p>}
          {lista.map((o) => (
            <div key={o.id} className="flex items-start gap-2 text-sm">
              <div className="flex-1 min-w-0">
                <p className="whitespace-pre-wrap break-words">{o.texto}</p>
                <p className="text-xs text-muted-foreground">
                  {[o.autor_nome || "Sem nome", o.origem === "app" ? "técnico, pelo app" : null, new Date(o.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })].filter(Boolean).join(" · ")}
                </p>
              </div>
              {(podeExcluirTudo || (!!user && o.created_by === user.id)) && (
                <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" title="Excluir observação" disabled={excluir.isPending}
                  onClick={() => { if (confirm("Excluir esta observação?")) excluir.mutate(o.id); }}><Trash2 className="h-3.5 w-3.5" /></Button>
              )}
            </div>
          ))}
          <Textarea rows={2} maxLength={TAMANHO_MAXIMO_OBSERVACAO} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um complemento sobre este arquivo" />
          <Button size="sm" disabled={salvar.isPending || !texto.trim()} onClick={() => salvar.mutate()}>
            {salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Salvar observação
          </Button>
        </div>
      )}
    </div>
  );
}

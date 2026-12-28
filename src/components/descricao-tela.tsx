// Botão "i" ao lado do título de uma tela: mostra a descrição dela; admin edita (tabela descricoes_telas, migração 0191).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/use-auth";

const db = supabase as any;

export function DescricaoTela({ chave, padrao }: { chave: string; padrao: string }) {
  const { hasRole } = useAuth();
  const admin = hasRole("admin");
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["descricao-tela", chave],
    queryFn: async () => {
      const { data, error } = await db.from("descricoes_telas").select("texto, updated_at").eq("chave", chave).maybeSingle();
      if (error) throw error;
      return data as { texto: string; updated_at: string } | null;
    },
    staleTime: 5 * 60_000,
  });
  const texto = q.data?.texto?.trim() ? q.data.texto : padrao;
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState("");
  const salvar = useMutation({
    mutationFn: async (t: string) => {
      const { error } = await db.from("descricoes_telas").upsert({ chave, texto: t.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Descrição salva."); setEditando(false); qc.invalidateQueries({ queryKey: ["descricao-tela", chave] }); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível salvar."),
  });

  return (
    <Popover onOpenChange={(o) => { if (!o) setEditando(false); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Sobre esta tela" title="Sobre esta tela"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground align-middle">
          <Info className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,420px)] text-sm font-normal">
        {editando ? (
          <div className="space-y-2">
            <Textarea rows={6} value={rascunho} onChange={(e) => setRascunho(e.target.value)} maxLength={4000} placeholder="Para que serve esta tela, quem usa e cuidados." />
            <div className="flex justify-between gap-2">
              <Button size="sm" variant="ghost" onClick={() => setRascunho(padrao)} disabled={salvar.isPending}>Voltar ao texto padrão</Button>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditando(false)} disabled={salvar.isPending}>Cancelar</Button>
                <Button size="sm" onClick={() => salvar.mutate(rascunho)} disabled={salvar.isPending}>
                  {salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <p className="whitespace-pre-wrap text-foreground">{texto}</p>}
            {q.data?.updated_at && q.data.texto?.trim() && (
              <p className="text-xs text-muted-foreground">Editado em {new Date(q.data.updated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</p>
            )}
            {admin && (
              <Button size="sm" variant="outline" onClick={() => { setRascunho(texto); setEditando(true); }}>
                <Pencil className="h-3.5 w-3.5 mr-1" /> Editar descrição
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

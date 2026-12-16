/**
 * Contratos › "Enviar outro termo": cria um termo avulso (modelo do tipo 'termo') para um cliente que já
 * tem documento no Contratos. Os dados do cliente vêm do documento de origem; o termo nasce como
 * rascunho e abre no detalhe, onde é enviado pela assinatura própria ou pelo Autentique.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, FilePlus2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCpf, isValidCpf } from "@/lib/crm-proposal";
import { formatarDoc, soDigitos } from "@/lib/contratos";
import { criarTermo } from "@/lib/contratos.functions";

const db = supabase as any;

export type OrigemTermo = {
  id: string; cliente_nome: string; cliente_documento: string; tipo_documento?: string | null; created_at?: string;
  signatario_nome: string | null; signatario_cpf: string | null; signatario_email: string | null; signatario_telefone: string | null;
};

/** Um documento por cliente (CPF/CNPJ): o contrato mais recente, senão o termo mais recente. */
export function clientesCadastrados(docs: OrigemTermo[]): OrigemTermo[] {
  const por = new Map<string, OrigemTermo>();
  for (const d of docs) {
    const k = soDigitos(d.cliente_documento) || d.cliente_nome.trim().toLowerCase();
    const atual = por.get(k);
    const ehContrato = (x?: OrigemTermo) => x && x.tipo_documento !== "termo";
    if (!atual || (ehContrato(d) && !ehContrato(atual)) || (ehContrato(d) === ehContrato(atual) && String(d.created_at ?? "") > String(atual.created_at ?? ""))) por.set(k, d);
  }
  return [...por.values()].sort((a, b) => a.cliente_nome.localeCompare(b.cliente_nome, "pt-BR"));
}

export function NovoTermoDialog({ origem, documentos, onClose, onCriado }: {
  origem?: OrigemTermo | null;
  documentos?: OrigemTermo[];
  onClose: () => void;
  onCriado: (id: string) => void;
}) {
  const criar = useServerFn(criarTermo);
  const clientes = useMemo(() => clientesCadastrados(documentos ?? []), [documentos]);
  const [busca, setBusca] = useState("");
  const [cliente, setCliente] = useState<OrigemTermo | null>(origem ?? null);
  const [modeloId, setModeloId] = useState("");
  const [sig, setSig] = useState(() => paraSig(origem ?? null));
  const [ocupado, setOcupado] = useState(false);

  const { data: modelos = [], isLoading } = useQuery({
    queryKey: ["contratos-modelos-termo"],
    queryFn: async () => ((await db.from("contratos_modelos").select("id, nome, ativo").eq("tipo", "termo").order("nome")).data || []) as { id: string; nome: string; ativo: boolean }[],
  });
  const ativos = modelos.filter((m) => m.ativo !== false);

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const d = soDigitos(busca);
    return clientes.filter((c) => !t || c.cliente_nome.toLowerCase().includes(t) || (d.length >= 3 && soDigitos(c.cliente_documento).includes(d))).slice(0, 30);
  }, [clientes, busca]);

  const escolher = (c: OrigemTermo) => { setCliente(c); setSig(paraSig(c)); };

  const salvar = async () => {
    if (!cliente) { toast.error("Escolha o cliente."); return; }
    if (!modeloId) { toast.error("Escolha o modelo do termo."); return; }
    if (sig.nome.trim().length < 3 || !isValidCpf(sig.cpf)) { toast.error("Informe nome e CPF válido de quem assina."); return; }
    setOcupado(true);
    try {
      const r = await criar({ data: { origemId: cliente.id, modeloId, signatario: sig } });
      toast.success("Termo criado. Confira o texto e envie para assinatura.");
      onCriado(r.id);
    } catch (e: any) { toast.error(e?.message ?? "Falha ao criar o termo."); } finally { setOcupado(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Enviar outro termo para assinatura</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          {origem ? (
            <div><div className="text-xs text-muted-foreground">Cliente</div><b>{origem.cliente_nome}</b> · {formatarDoc(origem.cliente_documento)}</div>
          ) : (
            <div className="space-y-1">
              <Label>Cliente já cadastrado</Label>
              {cliente ? (
                <div className="flex items-center gap-2"><b>{cliente.cliente_nome}</b> · {formatarDoc(cliente.cliente_documento)}
                  <Button size="sm" variant="ghost" onClick={() => setCliente(null)}>Trocar</Button></div>
              ) : (
                <>
                  <Input placeholder="Buscar por nome ou CPF/CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
                  <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
                    {filtrados.length === 0 && <div className="p-2 text-muted-foreground">Nenhum cliente com contrato cadastrado.</div>}
                    {filtrados.map((c) => (
                      <button key={c.id} type="button" className="w-full text-left p-2 hover:bg-muted" onClick={() => escolher(c)}>
                        {c.cliente_nome} <span className="text-xs text-muted-foreground">{formatarDoc(c.cliente_documento)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="space-y-1">
            <Label>Modelo do termo</Label>
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : ativos.length === 0 ? (
              <p className="text-muted-foreground">Nenhum modelo de termo cadastrado. Um gestor cria em Contratos › Modelos › "Novo modelo de termo".</p>
            ) : (
              <Select value={modeloId} onValueChange={setModeloId}>
                <SelectTrigger><SelectValue placeholder="Escolha o termo" /></SelectTrigger>
                <SelectContent>{ativos.map((m) => <SelectItem key={m.id} value={m.id}>{m.nome}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><Label>Quem assina</Label><Input value={sig.nome} onChange={(e) => setSig({ ...sig, nome: e.target.value })} /></div>
            <div><Label>CPF</Label><Input value={sig.cpf} onChange={(e) => setSig({ ...sig, cpf: formatCpf(e.target.value) })} /></div>
            <div><Label>E-mail</Label><Input value={sig.email} onChange={(e) => setSig({ ...sig, email: e.target.value })} /></div>
            <div><Label>WhatsApp</Label><Input value={sig.telefone} onChange={(e) => setSig({ ...sig, telefone: e.target.value })} /></div>
          </div>
          <p className="text-xs text-muted-foreground">Os dados do cliente (qualificação, endereço, representante) vêm do cadastro dele no Contratos. O termo é criado como rascunho para você conferir o texto antes de enviar.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={salvar} disabled={ocupado || !ativos.length}>{ocupado ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FilePlus2 className="h-4 w-4 mr-1" />}Criar termo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function paraSig(c: OrigemTermo | null) {
  return {
    nome: c?.signatario_nome ?? "",
    cpf: c?.signatario_cpf ? formatCpf(c.signatario_cpf) : "",
    email: c?.signatario_email ?? "",
    telefone: c?.signatario_telefone ?? "",
  };
}

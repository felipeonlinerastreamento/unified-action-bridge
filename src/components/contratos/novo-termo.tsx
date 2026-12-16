/**
 * Contratos › "Anexar termo para assinatura": o usuário anexa o PDF do termo a um cliente que já tem
 * documento no Contratos e informa quem assina (nome, e-mail e WhatsApp). O termo vai direto para o
 * Autentique (enviarTermoAnexo) e aparece na lista como tipo Termo.
 */
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus, Send, Trash2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatarDoc, soDigitos, validarSignatariosTermo } from "@/lib/contratos";
import { enviarTermoAnexo } from "@/lib/contratos.functions";

export type OrigemTermo = {
  id: string; cliente_nome: string; cliente_documento: string; tipo_documento?: string | null; created_at?: string;
  signatario_nome: string | null; signatario_email: string | null; signatario_telefone: string | null;
};

type Pessoa = { nome: string; email: string; telefone: string };
const MAX_MB = 10;

/** Um documento por cliente (CPF/CNPJ): o contrato mais recente, senão o termo mais recente. */
export function clientesCadastrados(docs: OrigemTermo[]): OrigemTermo[] {
  const por = new Map<string, OrigemTermo>();
  const ehContrato = (x?: OrigemTermo) => !!x && x.tipo_documento !== "termo";
  for (const d of docs) {
    const k = soDigitos(d.cliente_documento) || d.cliente_nome.trim().toLowerCase();
    const atual = por.get(k);
    if (!atual || (ehContrato(d) && !ehContrato(atual)) || (ehContrato(d) === ehContrato(atual) && String(d.created_at ?? "") > String(atual.created_at ?? ""))) por.set(k, d);
  }
  return [...por.values()].sort((a, b) => a.cliente_nome.localeCompare(b.cliente_nome, "pt-BR"));
}

function base64(buf: ArrayBuffer): string {
  const u8 = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function TermoAnexoDialog({ origem, documentos, onClose, onEnviado }: {
  origem?: OrigemTermo | null;
  documentos?: OrigemTermo[];
  onClose: () => void;
  onEnviado: (id: string) => void;
}) {
  const enviar = useServerFn(enviarTermoAnexo);
  const clientes = useMemo(() => clientesCadastrados(documentos ?? []), [documentos]);
  const [busca, setBusca] = useState("");
  const [cliente, setCliente] = useState<OrigemTermo | null>(origem ?? null);
  const [titulo, setTitulo] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [pessoas, setPessoas] = useState<Pessoa[]>(() => [pessoaDe(origem ?? null)]);
  const [empresaAssina, setEmpresaAssina] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const d = soDigitos(busca);
    return clientes.filter((c) => !t || c.cliente_nome.toLowerCase().includes(t) || (d.length >= 3 && soDigitos(c.cliente_documento).includes(d))).slice(0, 30);
  }, [clientes, busca]);

  const mudar = (i: number, campo: keyof Pessoa, v: string) => setPessoas((ps) => ps.map((p, j) => (j === i ? { ...p, [campo]: v } : p)));

  const escolherArquivo = (f: File | null) => {
    if (!f) { setArquivo(null); return; }
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { toast.error("Anexe o termo em PDF."); return; }
    if (f.size > MAX_MB * 1024 * 1024) { toast.error(`O PDF passa de ${MAX_MB} MB.`); return; }
    setArquivo(f);
    if (!titulo.trim()) setTitulo(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim());
  };

  const confirmar = async () => {
    if (!cliente) { toast.error("Escolha o cliente."); return; }
    if (titulo.trim().length < 3) { toast.error("Informe o nome do termo."); return; }
    if (!arquivo) { toast.error("Anexe o PDF do termo."); return; }
    const erro = validarSignatariosTermo(pessoas);
    if (erro) { toast.error(erro); return; }
    setOcupado(true);
    try {
      const r = await enviar({ data: {
        origemId: cliente.id, titulo: titulo.trim(), arquivoNome: arquivo.name, pdfBase64: base64(await arquivo.arrayBuffer()),
        empresaAssina, signatarios: pessoas.map((p) => ({ nome: p.nome.trim(), email: p.email.trim(), telefone: p.telefone.trim() })),
      } });
      toast.success(`Termo nº ${r.numero} enviado para assinatura pelo Autentique.${r.whatsapp.length ? ` Link também pelo WhatsApp para ${r.whatsapp.join(", ")}.` : ""}`);
      r.erros.forEach((e) => toast.error(`WhatsApp — ${e}`));
      onEnviado(r.id);
    } catch (e: any) { toast.error(e?.message ?? "Falha ao enviar o termo."); } finally { setOcupado(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !ocupado && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Anexar termo para assinatura</DialogTitle></DialogHeader>
        <div className="space-y-4 text-sm">
          {origem ? (
            <div><div className="text-xs text-muted-foreground">Cliente</div><b>{origem.cliente_nome}</b> · {formatarDoc(origem.cliente_documento)}</div>
          ) : (
            <div className="space-y-1">
              <Label>Cliente</Label>
              {cliente ? (
                <div className="flex items-center gap-2"><b>{cliente.cliente_nome}</b> · {formatarDoc(cliente.cliente_documento)}
                  <Button size="sm" variant="ghost" onClick={() => setCliente(null)}>Trocar</Button></div>
              ) : (
                <>
                  <Input placeholder="Buscar cliente por nome ou CPF/CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
                  <div className="max-h-44 overflow-y-auto rounded-md border divide-y">
                    {filtrados.length === 0 && <div className="p-2 text-muted-foreground">Nenhum cliente encontrado.</div>}
                    {filtrados.map((c) => (
                      <button key={c.id} type="button" className="w-full text-left p-2 hover:bg-muted" onClick={() => { setCliente(c); if (!pessoas.some((p) => p.nome || p.email || p.telefone)) setPessoas([pessoaDe(c)]); }}>
                        {c.cliente_nome} <span className="text-xs text-muted-foreground">{formatarDoc(c.cliente_documento)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Arquivo do termo (PDF)</Label>
              <label className="flex items-center gap-2 rounded-md border px-3 py-2 cursor-pointer hover:bg-muted">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate">{arquivo ? arquivo.name : "Escolher PDF"}</span>
                <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => escolherArquivo(e.target.files?.[0] ?? null)} />
              </label>
            </div>
            <div className="space-y-1"><Label>Nome do termo</Label><Input placeholder="Ex.: Termo aditivo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} /></div>
          </div>

          <div className="space-y-2">
            <Label>Quem assina</Label>
            {pessoas.map((p, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1.3fr_1.3fr_1fr_auto] items-center">
                <Input placeholder="Nome" value={p.nome} onChange={(e) => mudar(i, "nome", e.target.value)} />
                <Input placeholder="E-mail" type="email" value={p.email} onChange={(e) => mudar(i, "email", e.target.value)} />
                <Input placeholder="WhatsApp" value={p.telefone} onChange={(e) => mudar(i, "telefone", e.target.value)} />
                <Button size="icon" variant="ghost" disabled={pessoas.length === 1} onClick={() => setPessoas((ps) => ps.filter((_, j) => j !== i))} aria-label="Remover pessoa"><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setPessoas((ps) => [...ps, { nome: "", email: "", telefone: "" }])}><Plus className="h-4 w-4 mr-1" />Adicionar pessoa</Button>
            <p className="text-xs text-muted-foreground">Cada pessoa precisa de e-mail ou WhatsApp. Com e-mail, o Autentique manda o convite por e-mail; com os dois, o link também vai pelo WhatsApp da Central.</p>
          </div>

          <label className="flex items-center gap-2"><Checkbox checked={empresaAssina} onCheckedChange={(v) => setEmpresaAssina(v === true)} />Eu também assino pela empresa (com o e-mail do meu login)</label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button onClick={confirmar} disabled={ocupado}>{ocupado ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}Enviar para assinatura</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function pessoaDe(c: OrigemTermo | null): Pessoa {
  return { nome: c?.signatario_nome ?? "", email: c?.signatario_email ?? "", telefone: c?.signatario_telefone ?? "" };
}

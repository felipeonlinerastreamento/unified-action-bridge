// Bloco "Cadastro do veículo no GSystem" no atendimento: aparece quando a conversa registrou uma instalação em
// placa nova (menu Ações). Quem trata o protocolo completa os dados comerciais e envia ao GSystem.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Loader2, Truck } from "lucide-react";
import { toast } from "sonner";
import { FormVeiculoNovo } from "@/components/central/acoes-equipamento";
import { VEICULO_NOVO_VAZIO, type VeiculoNovoForm } from "@/lib/acoes-equipamento";
import { cadastroPendenteDoTicket, cancelarCadastroPendente, enviarCadastroPendente } from "@/lib/acoes-equipamento.functions";

export function TicketCadastroVeiculoSection({ ticketId }: { ticketId: string }) {
  const carregar = useServerFn(cadastroPendenteDoTicket);
  const r = useQuery({ queryKey: ["cadastro-veiculo-pendente", ticketId], queryFn: () => carregar({ data: { ticketId } }) });
  if (!r.data?.length) return null;
  return (
    <div className="space-y-3">
      {r.data.map((p: any) => <Cadastro key={p.id} p={p} ticketId={ticketId} />)}
    </div>
  );
}

function separarMarcaModelo(t: string): { marca: string; modelo: string } {
  const partes = (t || "").trim().split(/\s+/);
  return { marca: partes[0] ?? "", modelo: partes.slice(1).join(" ") };
}

function Cadastro({ p, ticketId }: { p: any; ticketId: string }) {
  const qc = useQueryClient();
  const enviar = useServerFn(enviarCadastroPendente);
  const cancelar = useServerFn(cancelarCadastroPendente);
  const mm = separarMarcaModelo(p.marca_modelo);
  const [form, setForm] = useState<VeiculoNovoForm>({
    ...VEICULO_NOVO_VAZIO, ...(p.dados ?? {}), placa: p.placa,
    clienteDoc: p.dados?.clienteDoc ?? p.cliente_doc ?? "", marca: p.dados?.marca ?? mm.marca, modelo: p.dados?.modelo ?? mm.modelo,
  });
  const [ocupado, setOcupado] = useState<"" | "enviar" | "cancelar">("");
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string>(p.erro ?? "");
  const recarregar = () => qc.invalidateQueries({ queryKey: ["cadastro-veiculo-pendente", ticketId] });

  if (p.status !== "pendente") {
    return (
      <Card className="p-4 text-sm">
        <div className="flex items-center gap-2 font-medium">
          {p.status === "enviado" ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Truck className="h-4 w-4" />}
          Cadastro da placa {p.placa} — {p.status === "enviado" ? "enviado ao GSystem" : "cancelado"}
        </div>
        <p className="text-muted-foreground mt-1">{p.marca_modelo} · equipamento {p.equipamento_serie}</p>
      </Card>
    );
  }

  const enviarAgora = async () => {
    setErro("");
    setOcupado("enviar");
    try {
      const res = await enviar({ data: { id: p.id, form: { ...form, placa: p.placa } } });
      toast.success("Cadastro enviado ao GSystem.");
      toast.message(res.feito.join(" "));
      recarregar();
    } catch (e: any) {
      setErro(e?.message ?? "Falha ao enviar.");
    } finally {
      setOcupado("");
      setConfirmar(false);
    }
  };

  return (
    <Card className="p-4 space-y-3 border-amber-300">
      <div>
        <div className="flex items-center gap-2 font-medium"><Truck className="h-4 w-4" /> Cadastro do veículo no GSystem (pendente)</div>
        <p className="text-sm text-muted-foreground mt-1">
          Placa <strong className="font-mono">{p.placa}</strong> · {p.marca_modelo}{p.cliente_nome ? ` · ${p.cliente_nome}` : ""} · equipamento{" "}
          <span className="font-mono">{p.equipamento_serie}</span>{p.chip ? ` · chip ${p.chip}` : ""}
        </p>
        {p.observacao && <p className="text-sm mt-1"><span className="text-muted-foreground">Obs.:</span> {p.observacao}</p>}
      </div>
      <FormVeiculoNovo v={form} onChange={setForm} />
      {erro && <div className="whitespace-pre-line rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{erro}</div>}
      {confirmar ? (
        <div className="rounded-md border p-3 space-y-2 text-sm">
          <p>Vai cadastrar a placa {p.placa} no GSystem (entra na cobrança mensal do cliente), vincular o equipamento {p.equipamento_serie}{p.chip ? ` e o chip ${p.chip}` : ""} e marcar "Instalado" no Estoque. Confirma?</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmar(false)} disabled={!!ocupado}>Voltar</Button>
            <Button size="sm" onClick={() => void enviarAgora()} disabled={!!ocupado}>{ocupado === "enviar" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirmar e enviar"}</Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={!!ocupado} onClick={async () => {
            if (!confirm("Cancelar este cadastro pendente? Nada foi gravado no GSystem.")) return;
            setOcupado("cancelar");
            try { await cancelar({ data: { id: p.id } }); recarregar(); } catch (e: any) { setErro(e?.message ?? "Falha ao cancelar."); } finally { setOcupado(""); }
          }}>Cancelar cadastro</Button>
          <Button size="sm" onClick={() => setConfirmar(true)} disabled={!!ocupado}>Enviar ao GSystem</Button>
        </div>
      )}
    </Card>
  );
}

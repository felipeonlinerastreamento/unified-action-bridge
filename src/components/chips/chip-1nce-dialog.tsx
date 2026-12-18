// Diagnóstico de um chip 1NCE (Estoque › Chips e menu Ações da Central): cadastro, conexão, franquia,
// uso de 30 dias, eventos e ações (resetar; ativar, desativar e recarga só admin/gestor, com motivo).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw, Power, PowerOff, BatteryCharging, RotateCcw, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { acaoChip1nce, diagnosticoChip1nce } from "@/lib/nce.functions";
import { ACOES_NCE, rotuloConexao, rotuloStatusSim, textoFranquia, type AcaoNce } from "@/lib/nce";

const dataHora = (d: string | null | undefined) => {
  if (!d) return "—";
  const t = Date.parse(String(d).replace(" ", "T").replace(/\+0000$/, "Z"));
  return Number.isNaN(t) ? String(d) : new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
};

const NOME_ACAO: Record<string, string> = { reset: "Reset", ativar: "Ativação", desativar: "Desativação", recarga: "Recarga" };

export function Chip1nceDialog({ iccid, placa, placasSugeridas = [], onClose }: {
  iccid?: string | null; placa?: string | null; placasSugeridas?: string[]; onClose: () => void;
}) {
  const [alvo, setAlvo] = useState<{ iccid?: string; placa?: string } | null>(
    iccid ? { iccid } : placa ? { placa } : null,
  );
  const [digitado, setDigitado] = useState(placa ?? "");
  const diagnostico = useServerFn(diagnosticoChip1nce);
  const q = useQuery({
    queryKey: ["chip-1nce", alvo],
    enabled: !!alvo,
    retry: false,
    staleTime: 0,
    queryFn: () => diagnostico({ data: alvo! }),
  });
  const d = q.data as any;
  const [acao, setAcao] = useState<AcaoNce | null>(null);

  const buscar = (v: string) => {
    const t = v.trim();
    if (!t) return;
    setAlvo(/^\d[\d\s]{14,}$/.test(t) ? { iccid: t.replace(/\D/g, "") } : { placa: t.toUpperCase() });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chip 1NCE{d?.iccid ? ` ${d.iccid}` : ""}</DialogTitle>
          <DialogDescription>
            Situação do chip direto na 1NCE{d?.equipamento ? ` · equipamento ${d.equipamento}` : ""}.
          </DialogDescription>
        </DialogHeader>

        {!iccid && (
          <div className="space-y-2">
            <Label>Placa ou ICCID</Label>
            <div className="flex gap-2">
              <Input value={digitado} onChange={(e) => setDigitado(e.target.value)} onKeyDown={(e) => e.key === "Enter" && buscar(digitado)}
                placeholder="ABC1D23 ou 8988…" className="font-mono max-w-xs" />
              <Button variant="outline" onClick={() => buscar(digitado)}><Search className="h-4 w-4 mr-1" />Consultar</Button>
            </div>
            {placasSugeridas.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {placasSugeridas.map((p) => (
                  <Button key={p} size="sm" variant="outline" className="h-7 font-mono" onClick={() => { setDigitado(p); buscar(p); }}>{p}</Button>
                ))}
              </div>
            )}
          </div>
        )}

        {q.isFetching && <div className="py-8 text-center"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></div>}
        {q.error && !q.isFetching && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {d && !q.isFetching && !d.encontrado && <p className="text-sm text-amber-700">{d.motivo}</p>}

        {d?.encontrado && !q.isFetching && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={d.sim?.status === "Enabled" ? "secondary" : "destructive"}>{rotuloStatusSim(d.sim?.status)}</Badge>
              <Badge variant={d.conexao?.status?.description === "ONLINE" ? "default" : d.conexao?.status?.description === "ATTACHED" ? "secondary" : "destructive"}>
                {rotuloConexao(d.conexao?.status?.description)}
              </Badge>
              {d.conexao?.data_traffic_limit_state?.description === "REACHED" && <Badge variant="destructive">Limite de dados atingido</Badge>}
              {d.sim?.label && <Badge variant="outline">{d.sim.label}</Badge>}
              <Button size="sm" variant="ghost" className="h-7 ml-auto" onClick={() => q.refetch()}><RefreshCw className="h-3.5 w-3.5 mr-1" />Atualizar</Button>
            </div>
            {d.erroConexao && <p className="text-xs text-muted-foreground">Conexão: {d.erroConexao}</p>}

            <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              <Linha rotulo="IP fixo" valor={d.sim?.ip_address} />
              <Linha rotulo="IMEI" valor={d.sim?.imei ? `${d.sim.imei}${d.sim.imei_lock ? " (travado no IMEI)" : ""}` : null} />
              <Linha rotulo="MSISDN" valor={d.sim?.msisdn} />
              <Linha rotulo="Ativado em" valor={dataHora(d.sim?.activation_date)} />
              <Linha rotulo="Operadora agora" valor={[d.conexao?.location?.operator?.name, d.conexao?.location?.country?.name].filter(Boolean).join(" · ") || null} />
              <Linha rotulo="Última atualização de local" valor={dataHora(d.conexao?.location?.last_updated)} />
              <Linha rotulo="Serviços" valor={(d.conexao?.services || []).join(", ") || null} />
              <Linha rotulo="Tecnologia" valor={d.conexao?.pdp_contexts?.[0]?.rat_type ? String(d.conexao.pdp_contexts[0].rat_type) : null} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Franquia de dados</div>
                <div className="font-medium">{textoFranquia(d.cotaDados?.volume, d.cotaDados?.total_volume)}</div>
                <div className="text-xs text-muted-foreground">Validade: {dataHora(d.cotaDados?.expiry_date)}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">SMS</div>
                <div className="font-medium">{d.cotaSms?.volume != null ? `${d.cotaSms.volume} de ${d.cotaSms.total_volume ?? "?"}` : "—"}</div>
                <div className="text-xs text-muted-foreground">Validade: {dataHora(d.cotaSms?.expiry_date)}</div>
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between">
                <div className="font-medium">Uso nos últimos 30 dias</div>
                <div className="text-xs text-muted-foreground">{d.uso.dadosMb.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MB · {d.uso.sms} SMS</div>
              </div>
              {d.uso.dias.length ? <BarrasUso dias={d.uso.dias} /> : <p className="text-xs text-muted-foreground">{d.erroUso ?? "Sem uso no período."}</p>}
            </div>

            <div className="flex flex-wrap gap-2 border-t pt-3">
              <Button size="sm" variant="outline" onClick={() => setAcao("reset")}><RotateCcw className="h-4 w-4 mr-1" />Resetar conexão</Button>
              {d.pode.gerir && (d.sim?.status === "Enabled"
                ? <Button size="sm" variant="outline" onClick={() => setAcao("desativar")}><PowerOff className="h-4 w-4 mr-1" />Desativar</Button>
                : <Button size="sm" variant="outline" onClick={() => setAcao("ativar")}><Power className="h-4 w-4 mr-1" />Ativar</Button>)}
              {d.pode.gerir && <Button size="sm" variant="outline" onClick={() => setAcao("recarga")}><BatteryCharging className="h-4 w-4 mr-1" />Recarregar franquia</Button>}
            </div>

            {d.eventos.length > 0 && (
              <div>
                <div className="font-medium mb-1">Últimos eventos na rede</div>
                <ul className="space-y-0.5 text-xs">
                  {d.eventos.map((e: any, i: number) => (
                    <li key={i} className={e.alerta ? "text-amber-700" : undefined}>
                      <span className="text-muted-foreground">{dataHora(e.quando)}</span> · {e.tipo ?? ""}{e.descricao ? ` — ${e.descricao}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {d.historico.length > 0 && (
              <div>
                <div className="font-medium mb-1">Ações feitas pelo Gestão</div>
                <ul className="space-y-0.5 text-xs">
                  {d.historico.map((h: any, i: number) => (
                    <li key={i} className={h.ok ? undefined : "text-destructive"}>
                      <span className="text-muted-foreground">{dataHora(h.created_at)}</span> · {NOME_ACAO[h.acao] ?? h.acao}{h.ok ? "" : " (falhou)"}
                      {h.motivo ? ` — ${h.motivo}` : ""}{h.detalhe ? ` · ${h.detalhe}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {acao && d?.iccid && (
          <ConfirmarAcao iccid={d.iccid} acao={acao} onClose={() => setAcao(null)} onDone={() => { setAcao(null); void q.refetch(); }} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  return <div className="flex justify-between gap-2 border-b border-dashed py-0.5"><span className="text-muted-foreground">{rotulo}</span><span className="text-right font-mono text-xs">{valor || "—"}</span></div>;
}

function BarrasUso({ dias }: { dias: { dia: string; mb: number; sms: number }[] }) {
  const max = Math.max(...dias.map((d) => d.mb), 0.001);
  return (
    <div className="flex h-16 items-end gap-px mt-1" aria-label="Uso de dados por dia">
      {dias.map((d) => (
        <div key={d.dia} className="flex-1 bg-primary/70 rounded-t-sm min-h-[1px]" style={{ height: `${Math.max(2, (d.mb / max) * 100)}%` }}
          title={`${d.dia.split("-").reverse().join("/")}: ${d.mb.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} MB${d.sms ? ` · ${d.sms} SMS` : ""}`} />
      ))}
    </div>
  );
}

function ConfirmarAcao({ iccid, acao, onClose, onDone }: { iccid: string; acao: AcaoNce; onClose: () => void; onDone: () => void }) {
  const executar = useServerFn(acaoChip1nce);
  const [motivo, setMotivo] = useState("");
  const [rodando, setRodando] = useState(false);
  const info = ACOES_NCE[acao];
  const precisaMotivo = acao !== "reset";
  const confirmar = async () => {
    setRodando(true);
    try {
      const r = await executar({ data: { iccid, acao, motivo: motivo.trim() || undefined } });
      toast.success(r.detalhe);
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "A 1NCE recusou a ação.");
    } finally { setRodando(false); }
  };
  return (
    <AlertDialog open onOpenChange={(o) => !o && !rodando && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{info.rotulo}?</AlertDialogTitle>
          <AlertDialogDescription>Chip {iccid}. {info.aviso}</AlertDialogDescription>
        </AlertDialogHeader>
        {precisaMotivo && (
          <div className="space-y-1">
            <Label>Motivo</Label>
            <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente cancelou, equipamento retirado…" />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={rodando}>Cancelar</AlertDialogCancel>
          <AlertDialogAction disabled={rodando || (precisaMotivo && motivo.trim().length < 5)} onClick={(e) => { e.preventDefault(); void confirmar(); }}>
            {rodando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Confirmar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

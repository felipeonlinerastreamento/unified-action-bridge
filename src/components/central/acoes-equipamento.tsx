// Menu "Ações" da conversa: solicitação de serviço técnico (checklist → termo → Agendamento → Seu Instalador)
// e ações de equipamento (instalação, retirada e manutenção gravando no GSystem e no Estoque).
// Pedido do Felipe (08/12/2026). Seu Instalador fica para a próxima entrega (sem OS ligada, só avisa).

import { useEffect, useMemo, useState } from "react";
import { Chip1nceDialog } from "@/components/chips/chip-1nce-dialog";
import { ChipKoreDialog } from "@/components/chips/chip-kore-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, CheckCircle2, Loader2, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  NOMES_ACAO, NOME_SITUACAO, PERIODICIDADES, avisosEquipamento, detectarSeries, pendenciaAcao, placaNormal, placaValida,
  type EquipamentoResumo, type TipoAcao, type VeiculoNovoForm,
} from "@/lib/acoes-equipamento";
import {
  buscarEquipamentosAcao, chipsLivresAcao, consultarPlacaAcao, executarAcaoEquipamento, opcoesVeiculoNovo,
} from "@/lib/acoes-equipamento.functions";

import { SolicitacaoServicoDialog } from "./solicitacao-servico-dialog";
import { situacaoServicoDaConversa } from "@/lib/solicitacao-servico.functions";
import { tipoDoTermo, type TipoSolicitacao } from "@/lib/solicitacao-servico";
import { useTechnicalTermTypes } from "@/hooks/use-technical-term-types";
import { SolicitarServicoDialog } from "@/components/agenda/solicitar-servico-dialog";
import type { TermPrefill } from "@/components/agenda/solicitacoes-registrar";
import { listarTecnicos } from "@/lib/seu-instalador.functions";
import { asList } from "@/components/agenda/shared";

const sel = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

type Placa = Awaited<ReturnType<typeof consultarPlacaAcao>>;

/** Botão "Ações" no topo da conversa. */
export function MenuAcoesEquipamento({ chatId, clienteDoc, clienteNome, placas = [], textos = [], channelId, companyId, contactName, contactPhone }: {
  chatId: string | null; clienteDoc?: string | null; clienteNome?: string | null; placas?: string[]; textos?: (string | null | undefined)[];
  channelId?: string | null; companyId?: string | null; contactName?: string | null; contactPhone?: string | null;
}) {
  const [tipo, setTipo] = useState<TipoAcao | null>(null);
  const [servico, setServico] = useState<{ tipo: TipoSolicitacao | null; termo: { key: string; label: string } | null } | null>(null);
  const { active: termosAtivos } = useTechnicalTermTypes();
  const [enviarSi, setEnviarSi] = useState(false);
  const [chip1nce, setChip1nce] = useState(false);
  const [chipKore, setChipKore] = useState(false);
  const qc = useQueryClient();
  const situacaoFn = useServerFn(situacaoServicoDaConversa);
  const situacao = useQuery({
    queryKey: ["solicitacao-servico", chatId],
    enabled: !!chatId,
    queryFn: () => situacaoFn({ data: { chatId: chatId! } }),
    staleTime: 15_000,
  });
  const s = situacao.data;
  const podeEnviarSi = !!s && s.chamadoAberto && s.termoStatus === "aceito";
  // Itens do menu numa lista só, para o campo de pesquisa filtrar.
  const [busca, setBusca] = useState("");
  const todosGrupos: { titulo: string; itens: { id: string; rotulo: string; acao: () => void; desativado?: boolean }[] }[] = [
    {
      titulo: "Serviço técnico",
      itens: [
        ...(termosAtivos.length
          ? termosAtivos.map((t) => ({ id: `t-${t.key}`, rotulo: `Solicitar ${t.label}`, acao: () => setServico({ tipo: tipoDoTermo(t), termo: { key: t.key, label: t.label } }) }))
          : (["instalacao", "manutencao", "retirada"] as const).map((t) => ({
              id: `t-${t}`, rotulo: `Solicitar ${t === "instalacao" ? "instalação" : t === "manutencao" ? "manutenção" : "retirada"}`, acao: () => setServico({ tipo: t, termo: null }),
            }))),
        { id: "si", rotulo: `Enviar ao Seu Instalador${!podeEnviarSi ? " (depois do aceite)" : ""}`, acao: () => setEnviarSi(true), desativado: !podeEnviarSi },
      ],
    },
    {
      titulo: "Chip",
      itens: [
        { id: "chip-1nce", rotulo: "Diagnóstico do chip 1NCE", acao: () => setChip1nce(true) },
        { id: "chip-kore", rotulo: "Diagnóstico do chip Kore", acao: () => setChipKore(true) },
      ],
    },
    // Grupo "Equipamento (estoque e GSystem)" retirado do menu a pedido do Felipe (09/12); o diálogo
    // AcaoEquipamentoDialog continua no código, sem entrada no menu.
  ];
  const termoBusca = busca.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const grupos = todosGrupos
    .map((g) => ({ ...g, itens: termoBusca ? g.itens.filter((i) => `${g.titulo} ${i.rotulo}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(termoBusca)) : g.itens }))
    .filter((g) => g.itens.length);
  const textoSituacao = !s || !s.chamadoAberto ? null
    : s.termoStatus === "pendente" ? `#${s.protocolo}: aguardando aceite do cliente`
    : s.termoStatus === "aceito" ? `#${s.protocolo}: termo aceito`
    : s.termoStatus === "recusado" ? `#${s.protocolo}: termo recusado${s.motivoRecusa ? ` (${s.motivoRecusa})` : ""}`
    : s.termoStatus === "enviada" ? `#${s.protocolo}: enviado ao Seu Instalador` : null;
  return (
    <>
      <DropdownMenu onOpenChange={(v) => { if (v) { setBusca(""); void situacao.refetch(); } }}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1 h-8" title="Serviço técnico">
            <Wrench className="h-4 w-4" />
            <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Ações</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-h-[70vh] overflow-y-auto">
          <div className="p-1">
            <Input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Pesquisar ação…"
              className="h-8"
            />
          </div>
          {textoSituacao && <p className="px-2 pb-1 text-xs text-muted-foreground">{textoSituacao}</p>}
          {grupos.map((g, gi) => (
            <div key={g.titulo}>
              {gi > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{g.titulo}</DropdownMenuLabel>
              {g.itens.map((it) => (
                <DropdownMenuItem key={it.id} disabled={it.desativado} onClick={it.acao}>{it.rotulo}</DropdownMenuItem>
              ))}
            </div>
          ))}
          {!grupos.length && <p className="px-2 py-2 text-sm text-muted-foreground">Nenhuma ação encontrada.</p>}
        </DropdownMenuContent>
      </DropdownMenu>
      {tipo && <AcaoEquipamentoDialog tipo={tipo} chatId={chatId} clienteDoc={clienteDoc ?? ""} clienteNome={clienteNome ?? ""} placas={placas} textos={textos} onClose={() => setTipo(null)} />}
      {servico && chatId && (
        <SolicitacaoServicoDialog
          tipo={servico.tipo} termo={servico.termo} chatId={chatId} channelId={channelId} companyId={companyId} clientName={clienteNome}
          contactName={contactName} contactPhone={contactPhone} placas={placas}
          onClose={() => setServico(null)}
          onDone={() => { setServico(null); void situacao.refetch(); qc.invalidateQueries({ queryKey: ["service-tickets"] }); }}
        />
      )}
      {chip1nce && (
        <Chip1nceDialog
          placa={[...new Set(placas.map(placaNormal).filter(placaValida))][0] ?? null}
          placasSugeridas={[...new Set(placas.map(placaNormal).filter(placaValida))].slice(0, 6)}
          onClose={() => setChip1nce(false)}
        />
      )}
      {chipKore && (
        <ChipKoreDialog
          placa={[...new Set(placas.map(placaNormal).filter(placaValida))][0] ?? null}
          placasSugeridas={[...new Set(placas.map(placaNormal).filter(placaValida))].slice(0, 6)}
          onClose={() => setChipKore(false)}
        />
      )}
      {enviarSi && s?.prefill && <EnviarAoSeuInstalador term={s.prefill as TermPrefill} onClose={() => setEnviarSi(false)} onDone={() => { setEnviarSi(false); void situacao.refetch(); }} />}
    </>
  );
}

export function EnviarAoSeuInstalador({ term, onClose, onDone }: { term: TermPrefill; onClose: () => void; onDone: () => void }) {
  const fetchTecnicos = useServerFn(listarTecnicos);
  const tecnicos = useQuery({ queryKey: ["si-technicians"], queryFn: () => fetchTecnicos({ data: {} }), staleTime: 10 * 60_000 });
  return (
    <SolicitarServicoDialog
      open
      onOpenChange={(o) => !o && onClose()}
      technicians={asList(tecnicos.data)}
      defaultDate={new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}
      term={term}
      onCreated={() => { toast.success("Solicitação enviada ao Seu Instalador."); onDone(); }}
      onOpenOs={() => {}}
    />
  );
}

function AcaoEquipamentoDialog({ tipo, chatId, clienteDoc, clienteNome, placas, textos, onClose }: {
  tipo: TipoAcao; chatId: string | null; clienteDoc: string; clienteNome: string; placas: string[]; textos: (string | null | undefined)[]; onClose: () => void;
}) {
  const consultar = useServerFn(consultarPlacaAcao);
  const buscar = useServerFn(buscarEquipamentosAcao);
  const executar = useServerFn(executarAcaoEquipamento);
  const [placa, setPlaca] = useState("");
  const [infoPlaca, setInfoPlaca] = useState<Placa | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [marcaModelo, setMarcaModelo] = useState("");
  const [equip, setEquip] = useState<EquipamentoResumo | null>(null);
  const [antigos, setAntigos] = useState<EquipamentoResumo[]>([]);
  const [antigo, setAntigo] = useState<EquipamentoResumo | null>(null);
  const [chip, setChip] = useState("");
  const [descricao, setDescricao] = useState("");
  const [revisando, setRevisando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [resultado, setResultado] = useState<string[] | null>(null);
  const [erro, setErro] = useState("");

  const precisaPlaca = tipo !== "troca_chip" && tipo !== "reparo";
  const instala = tipo === "instalacao" || tipo === "troca_equipamento";
  const retira = tipo === "retirada" || tipo === "troca_equipamento";
  const novoVeiculo = tipo === "instalacao";

  // Sugestões da conversa: placas citadas (a do campo Placa primeiro) e séries que existem no espelho do GSystem.
  const placasSugeridas = useMemo(() => [...new Set(placas.map(placaNormal).filter(placaValida))].slice(0, 6), [placas]);
  const seriesTexto = useMemo(() => detectarSeries(textos), [textos]);
  const sugeridos = useQuery({
    queryKey: ["acao-equip-sugeridos", seriesTexto.join(",")],
    queryFn: () => buscar({ data: { texto: "", series: seriesTexto } }),
    enabled: seriesTexto.length > 0,
    staleTime: 60_000,
  });

  const consultarPlaca = async (valor?: string) => {
    const alvo = valor ?? placa;
    if (valor) setPlaca(valor);
    setErro("");
    setInfoPlaca(null);
    setAntigos([]);
    setAntigo(null);
    if (!placaValida(alvo)) { setErro("Placa inválida."); return; }
    setConsultando(true);
    try {
      const r = await consultar({ data: { placa: alvo } });
      setInfoPlaca(r);
      // O GSystem pode ter a placa no outro padrão (antigo ↔ Mercosul): segue com a placa como está lá.
      if (r.existe && r.placa && r.placa !== placaNormal(alvo)) {
        setPlaca(r.placa);
        toast.info(`No GSystem a placa está como ${r.placa}.`);
      }
      if (r.existe) {
        const series = [r.equipamento, r.secundario].filter(Boolean) as string[];
        if (series.length) {
          const eqs = await buscar({ data: { texto: "", series } });
          setAntigos(eqs);
          if (eqs.length === 1) setAntigo(eqs[0]);
        }
      }
    } catch (e: any) {
      setErro(e?.message ?? "Falha ao consultar a placa.");
    } finally {
      setConsultando(false);
    }
  };

  const pendencia = pendenciaAcao({
    tipo, placa, placaExiste: tipo === "instalacao" ? false : precisaPlaca ? (infoPlaca ? infoPlaca.existe : null) : true, veiculoNovo: novoVeiculo && !!marcaModelo.trim(),
    equipamento: equip, chipEscolhido: chip, equipamentoAntigo: antigo, descricao,
  });
  const bloqueio = novoVeiculo && !marcaModelo.trim() ? "Informe a marca e o modelo do veículo." : pendencia;

  const gravar = async () => {
    setErro("");
    setGravando(true);
    try {
      const r = await executar({
        data: {
          tipo, chatId, placa, codigo: equip?.codigo ?? null, codigoAntigo: antigo?.codigo ?? null, chip,
          veiculoNovo: null, marcaModelo: novoVeiculo ? marcaModelo : "", clienteDoc, clienteNome, descricao,
        },
      });
      setResultado(r.feito);
      toast.success(`${NOMES_ACAO[tipo]} gravada.`);
    } catch (e: any) {
      setErro(e?.message ?? "Falha ao gravar.");
      setRevisando(false);
    } finally {
      setGravando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !gravando) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{NOMES_ACAO[tipo]}</DialogTitle>
          <DialogDescription>
            {tipo === "instalacao"
              ? "Registra placa, modelo e equipamento nesta conversa. O cadastro no GSystem é completado depois, em Atendimentos."
              : "Grava no GSystem e no Estoque e deixa uma nota interna nesta conversa. O Seu Instalador ainda não é atualizado."}
          </DialogDescription>
        </DialogHeader>

        {resultado ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-green-700"><CheckCircle2 className="h-5 w-5" /> Gravado.</div>
            <ul className="list-disc pl-5 text-sm space-y-1">{resultado.map((t) => <li key={t}>{t}</li>)}</ul>
            <div className="flex justify-end"><Button onClick={onClose}>Fechar</Button></div>
          </div>
        ) : revisando ? (
          <Revisao
            tipo={tipo} placa={placa} infoPlaca={infoPlaca} novoVeiculo={novoVeiculo} marcaModelo={marcaModelo}
            equip={equip} antigo={antigo} chip={chip} descricao={descricao}
            gravando={gravando} onVoltar={() => setRevisando(false)} onConfirmar={() => void gravar()}
          />
        ) : (
          <div className="space-y-4">
            {(placasSugeridas.length > 0 && precisaPlaca) || (sugeridos.data?.length && (instala || tipo === "troca_chip")) ? (
              <section className="space-y-2 rounded-md border border-dashed p-2">
                <p className="text-xs text-muted-foreground">Sugestões desta conversa (clique para usar):</p>
                <div className="flex flex-wrap gap-1.5">
                  {precisaPlaca && placasSugeridas.map((p) => (
                    <Button key={p} type="button" size="sm" variant={placaNormal(placa) === p ? "default" : "outline"} className="h-7 font-mono"
                      onClick={() => (tipo === "instalacao" ? setPlaca(p) : void consultarPlaca(p))}>Placa {p}</Button>
                  ))}
                  {(instala || tipo === "troca_chip") && (sugeridos.data ?? []).map((e) => (
                    <Button key={e.codigo} type="button" size="sm" variant={equip?.codigo === e.codigo ? "default" : "outline"} className="h-7 font-mono"
                      title={`${e.modelo ?? ""}${e.chip ? " · com chip" : " · sem chip"}${e.placa ? ` · placa ${e.placa}` : ""}`}
                      onClick={() => setEquip(e)}>Equip. {e.serie}</Button>
                  ))}
                </div>
              </section>
            ) : null}
            {precisaPlaca && (
              <section className="space-y-2">
                <Label>Placa</Label>
                <div className="flex gap-2">
                  <Input value={placa} onChange={(e) => { setPlaca(e.target.value.toUpperCase()); setInfoPlaca(null); }} placeholder="ABC1D23" maxLength={8} className="max-w-[160px] font-mono" />
                  {tipo !== "instalacao" && (
                    <Button variant="outline" onClick={() => void consultarPlaca()} disabled={consultando}>
                      {consultando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Consultar no GSystem"}
                    </Button>
                  )}
                </div>
                {infoPlaca?.existe && (
                  <p className="text-sm">
                    <strong>{infoPlaca.placa}</strong>{infoPlaca.cliente ? ` · ${infoPlaca.cliente}` : ""}{infoPlaca.modelo ? ` · ${infoPlaca.modelo}` : ""}
                    {" · "}{infoPlaca.equipamento ? `equipamento ${infoPlaca.equipamento}` : "sem equipamento"}
                    {infoPlaca.secundario ? ` + secundário ${infoPlaca.secundario}` : ""}
                  </p>
                )}
                {tipo === "instalacao" && (
                  <p className="text-xs text-muted-foreground">
                    Placa nova: o cadastro fica pendente e, ao finalizar a conversa, o protocolo vai para Atendimentos como "A resolver" para completar os dados e enviar ao GSystem.
                  </p>
                )}
                {tipo !== "instalacao" && infoPlaca && !infoPlaca.existe && (
                  <p className="text-sm text-amber-700">
                    Placa não cadastrada no GSystem.{instala ? " Informe a marca e o modelo: o cadastro fica pendente e, ao finalizar a conversa, o protocolo vai para Atendimentos como \"A resolver\" para completar os dados e enviar ao GSystem." : ""}
                  </p>
                )}
              </section>
            )}

            {novoVeiculo && (
              <section className="space-y-2">
                <Label>Marca e modelo do veículo</Label>
                <Input value={marcaModelo} onChange={(e) => setMarcaModelo(e.target.value)} placeholder="Ex.: Mercedes 1113" maxLength={120} />
              </section>
            )}

            {retira && infoPlaca?.existe && (
              <section className="space-y-2">
                <Label>Equipamento que sai da placa</Label>
                {antigos.length ? (
                  <select className={sel} value={antigo?.codigo ?? ""} onChange={(e) => setAntigo(antigos.find((a) => a.codigo === Number(e.target.value)) ?? null)}>
                    <option value="">Escolha…</option>
                    {antigos.map((a) => <option key={a.codigo} value={a.codigo}>{a.serie}{a.modelo ? ` · ${a.modelo}` : ""}{a.chip ? ` · chip ${a.chip}` : ""}</option>)}
                  </select>
                ) : infoPlaca.equipamento ? (
                  <p className="text-sm text-amber-700">
                    O GSystem mostra o equipamento {infoPlaca.equipamento} nesta placa, mas ele não está no Estoque do Gestão. Sincronize em
                    Estoque › Sincronizados e consulte a placa de novo.
                  </p>
                ) : <p className="text-sm text-muted-foreground">A placa não tem equipamento no GSystem.</p>}
                <p className="text-xs text-muted-foreground">Só o equipamento sai da placa; o chip continua nele. No Estoque ele fica como "Com o técnico".</p>
              </section>
            )}

            {(instala || tipo === "troca_chip") && (
              <BuscaEquipamento
                rotulo={tipo === "troca_chip" ? "Equipamento" : "Equipamento que entra"}
                valor={equip} onEscolher={setEquip} placa={placa} mostrarAvisos={instala}
              />
            )}

            {((instala && equip && !equip.chip) || tipo === "troca_chip") && (
              <BuscaChip
                rotulo={tipo === "troca_chip" ? `Chip novo${equip?.chip ? ` (sai o ${equip.chip})` : ""}` : "Equipamento sem chip — escolha um chip para vincular"}
                valor={chip} onEscolher={setChip} destaque={tipo !== "troca_chip"}
              />
            )}

            <section className="space-y-2">
              <Label>{tipo === "reparo" ? "O que foi feito" : "Observação (opcional)"}</Label>
              <Textarea rows={2} value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={1000} />
            </section>

            {erro && <div className="whitespace-pre-line rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{erro}</div>}
            {bloqueio && !erro && <p className="text-sm text-muted-foreground">{bloqueio}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button disabled={!!bloqueio} onClick={() => setRevisando(true)}>Revisar</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Revisao(p: {
  tipo: TipoAcao; placa: string; infoPlaca: Placa | null; novoVeiculo: boolean; marcaModelo: string;
  equip: EquipamentoResumo | null; antigo: EquipamentoResumo | null; chip: string; descricao: string;
  gravando: boolean; onVoltar: () => void; onConfirmar: () => void;
}) {
  const passos: string[] = [];
  const pl = placaNormal(p.placa);
  if (p.novoVeiculo && p.equip) {
    passos.push(`Deixar pendente o cadastro da placa ${pl} (${p.marcaModelo}) com o equipamento ${p.equip.serie}${p.equip.chip ? "" : ` e o chip ${p.chip}`}. Nada é gravado no GSystem agora.`);
    passos.push('Ao finalizar esta conversa, o protocolo fica "A resolver"; em Atendimentos alguém completa os dados e envia ao GSystem.');
  }
  if (p.antigo) passos.push(`Desvincular ${p.antigo.serie} da placa ${pl} no GSystem (o chip continua nele) e marcar "Com o técnico" no Estoque.`);
  if (p.tipo === "troca_chip" && p.equip) passos.push(`Trocar o chip de ${p.equip.serie}${p.equip.chip ? ` (sai ${p.equip.chip})` : ""} para ${p.chip} no GSystem e em Estoque › Chips.`);
  if (p.equip && p.tipo !== "troca_chip" && !p.novoVeiculo) {
    if (!p.equip.chip) passos.push(`Vincular o chip ${p.chip} ao equipamento ${p.equip.serie}.`);
    passos.push(`Vincular ${p.equip.serie} à placa ${pl} no GSystem e marcar "Instalado" no Estoque.`);
  }
  if (p.tipo === "reparo") passos.push("Registrar o reparo na conversa (nada muda no GSystem nem no Estoque).");
  passos.push("Deixar uma nota interna nesta conversa com o que foi feito.");
  return (
    <div className="space-y-4">
      <p className="text-sm font-medium">Confira antes de gravar:</p>
      <ol className="list-decimal pl-5 text-sm space-y-1">{passos.map((t) => <li key={t}>{t}</li>)}</ol>
      {p.descricao.trim() && <p className="text-sm"><span className="text-muted-foreground">Observação:</span> {p.descricao}</p>}
      <p className="text-xs text-muted-foreground">Seu Instalador não é atualizado nesta versão.</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={p.onVoltar} disabled={p.gravando}>Voltar</Button>
        <Button onClick={p.onConfirmar} disabled={p.gravando}>{p.gravando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirmar e gravar"}</Button>
      </div>
    </div>
  );
}

function BuscaEquipamento({ rotulo, valor, onEscolher, placa, mostrarAvisos }: {
  rotulo: string; valor: EquipamentoResumo | null; onEscolher: (e: EquipamentoResumo | null) => void; placa: string; mostrarAvisos: boolean;
}) {
  const buscar = useServerFn(buscarEquipamentosAcao);
  const [texto, setTexto] = useState("");
  const [atraso, setAtraso] = useState("");
  useEffect(() => { const t = setTimeout(() => setAtraso(texto), 350); return () => clearTimeout(t); }, [texto]);
  const r = useQuery({
    queryKey: ["acao-equip-busca", atraso],
    queryFn: () => buscar({ data: { texto: atraso } }),
    enabled: atraso.replace(/[^0-9A-Za-z]/g, "").length >= 3 && !valor,
  });
  const avisos = valor && mostrarAvisos ? avisosEquipamento(valor, placa) : [];
  return (
    <section className="space-y-2">
      <Label>{rotulo}</Label>
      {valor ? (
        <div className="rounded-md border p-2 text-sm flex items-start justify-between gap-2">
          <div>
            <div className="font-mono">{valor.serie}</div>
            <div className="text-xs text-muted-foreground">
              {valor.modelo ?? "—"} · {valor.chip ? `chip ${valor.chip}` : <span className="text-amber-700">sem chip</span>}
              {valor.situacao ? ` · ${NOME_SITUACAO[valor.situacao] ?? valor.situacao}` : ""}{valor.placa ? ` · placa ${valor.placa}` : ""}
            </div>
            {avisos.map((a) => <div key={a} className="mt-1 flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3 w-3" />{a}</div>)}
          </div>
          <Button variant="ghost" size="sm" onClick={() => onEscolher(null)}>Trocar</Button>
        </div>
      ) : (
        <>
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Série / IMEI (mínimo 3 caracteres)" className="font-mono" />
          {r.isFetching && <p className="text-xs text-muted-foreground">Buscando…</p>}
          {r.data && (r.data.length ? (
            <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
              {r.data.map((e) => (
                <button key={e.codigo} type="button" className="w-full text-left p-2 text-sm hover:bg-muted" onClick={() => onEscolher(e)}>
                  <span className="font-mono">{e.serie}</span>
                  <span className="text-xs text-muted-foreground"> · {e.modelo ?? "—"} · {e.chip ? "com chip" : "sem chip"}{e.situacao ? ` · ${NOME_SITUACAO[e.situacao] ?? e.situacao}` : ""}{e.placa ? ` · placa ${e.placa}` : ""}</span>
                </button>
              ))}
            </div>
          ) : <p className="text-xs text-muted-foreground">Nenhum equipamento encontrado.</p>)}
        </>
      )}
    </section>
  );
}

function BuscaChip({ rotulo, valor, onEscolher, destaque }: { rotulo: string; valor: string; onEscolher: (c: string) => void; destaque: boolean }) {
  const buscar = useServerFn(chipsLivresAcao);
  const [texto, setTexto] = useState("");
  const r = useQuery({ queryKey: ["acao-chips", texto], queryFn: () => buscar({ data: { texto } }) });
  return (
    <section className={`space-y-2 ${destaque ? "rounded-md border border-amber-300 bg-amber-50/50 p-3 dark:bg-amber-950/20" : ""}`}>
      <Label className={destaque ? "text-amber-800 dark:text-amber-300" : undefined}>{rotulo}</Label>
      <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por ICCID ou número" className="font-mono" />
      <select className={sel} value={valor} onChange={(e) => onEscolher(e.target.value)}>
        <option value="">{r.isFetching ? "Carregando…" : "Escolha um chip livre…"}</option>
        {(r.data ?? []).map((c: any) => (
          <option key={c.iccid} value={c.iccid}>{c.iccid}{c.numero ? ` · ${c.numero}` : ""}{c.operadora ? ` · ${c.operadora}` : ""}{c.fornecedor ? ` · ${c.fornecedor}` : ""}</option>
        ))}
      </select>
    </section>
  );
}

export function FormVeiculoNovo({ v, onChange }: { v: VeiculoNovoForm; onChange: (v: VeiculoNovoForm) => void }) {
  const opcoes = useServerFn(opcoesVeiculoNovo);
  const r = useQuery({ queryKey: ["gsystem-opcoes-veiculo"], queryFn: () => opcoes(), staleTime: 10 * 60_000 });
  const set = (k: keyof VeiculoNovoForm) => (e: { target: { value: string } }) => onChange({ ...v, [k]: e.target.value });
  const campo = (k: keyof VeiculoNovoForm, rotulo: string, extra: Record<string, unknown> = {}) => (
    <div className="space-y-1"><Label className="text-xs">{rotulo}</Label><Input value={v[k]} onChange={set(k)} {...extra} /></div>
  );
  return (
    <section className="space-y-3 rounded-md border p-3">
      <p className="text-sm font-medium">Cadastro do veículo no GSystem</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {campo("clienteDoc", "CPF/CNPJ do cliente", { inputMode: "numeric" })}
        <div className="space-y-1">
          <Label className="text-xs">Plano</Label>
          <select className={sel} value={v.plano} onChange={set("plano")}>
            <option value="">{r.isLoading ? "Carregando…" : "Escolha…"}</option>
            {(r.data?.planos ?? []).map((p) => <option key={p.codigo} value={p.codigo}>{p.nome}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Periodicidade</Label>
          <select className={sel} value={v.periodicidade} onChange={set("periodicidade")}>
            {PERIODICIDADES.map((p) => <option key={p.valor} value={p.valor}>{p.nome}</option>)}
          </select>
        </div>
        {campo("mensalidade", "Mensalidade (R$)", { inputMode: "decimal" })}
        {campo("diaVencimento", "Dia de vencimento", { inputMode: "numeric" })}
        <div className="space-y-1">
          <Label className="text-xs">Tipo</Label>
          <select className={sel} value={v.tipo} onChange={set("tipo")}>
            <option value="">{r.isLoading ? "Carregando…" : "Escolha…"}</option>
            {(r.data?.tipos ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        {campo("marca", "Marca")}
        {campo("modelo", "Modelo")}
        {campo("cor", "Cor")}
        {campo("anoFabricacao", "Ano de fabricação", { inputMode: "numeric", maxLength: 4 })}
        {campo("anoModelo", "Ano do modelo", { inputMode: "numeric", maxLength: 4 })}
        {campo("renavam", "Renavam (opcional)", { inputMode: "numeric" })}
        {campo("chassi", "Chassi (opcional)")}
      </div>
      {r.isError && <p className="text-xs text-destructive">Não foi possível carregar planos e tipos do GSystem.</p>}
    </section>
  );
}

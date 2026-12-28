// Checklist da solicitação de serviço técnico (menu Ações › Serviço técnico). Interno: o cliente só recebe
// o termo de aceite, enviado sozinho ao contato responsável quando o checklist é gravado.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTiposServicoSi } from "@/hooks/use-tipos-servico-si";
import { escolherTipoServico } from "@/lib/solicitacao-si";
import { textoDoPadrao } from "@/lib/padrao-servicos";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Package, Plus, Trash2 } from "lucide-react";
import { useLiberacaoCatalog } from "@/hooks/use-liberacao-equipamento";
import { useDisponibilidade } from "@/components/estoque/disponibilidade-tab";
import { disponibilidadeDoItem, servicoUsaLaboratorio, textoDisponibilidade } from "@/lib/laboratorio-itens";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { consultarPlacaAcao } from "@/lib/acoes-equipamento.functions";
import { registrarSolicitacaoServico, validarEnderecoServico } from "@/lib/solicitacao-servico.functions";
import { RecuperarPlaca, useAcessoRecuperacao, useSituacaoRecuperacoes } from "@/components/configurador/recuperar-placa";
import { chavePlacaRecuperacao, procedimentosComTentativa } from "@/lib/recuperacao";
import {
  NOMES_SOLICITACAO, normalizarPlacas, precisaEquipamento, procedimentosIniciais, separarPlacas, temItensLaboratorio, validarSolicitacao,
  type DadosSolicitacao, type Procedimento, type TipoSolicitacao,
} from "@/lib/solicitacao-servico";

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export function SolicitacaoServicoDialog({ tipo: tipoInicial, termo, chatId, channelId, companyId, clientName, contactName, contactPhone, placas, onClose, onDone }: {
  tipo: TipoSolicitacao | null; termo?: { key: string; label: string } | null; chatId: string; channelId?: string | null; companyId?: string | null; clientName?: string | null;
  contactName?: string | null; contactPhone?: string | null; placas: string[]; onClose: () => void; onDone: () => void;
}) {
  const registrar = useServerFn(registrarSolicitacaoServico);
  const validarEnd = useServerFn(validarEnderecoServico);
  const [validandoEnd, setValidandoEnd] = useState(false);
  const [avisoEnd, setAvisoEnd] = useState<{ ok: boolean; texto: string; link?: string } | null>(null);
  // Termo sem tipo de serviço definido (ex.: um termo novo): o operador escolhe o tipo aqui.
  const [tipo, setTipo] = useState<TipoSolicitacao>(tipoInicial ?? "instalacao");
  const [tipoEscolhido, setTipoEscolhido] = useState(!!tipoInicial);
  const consultar = useServerFn(consultarPlacaAcao);
  const [d, setD] = useState<DadosSolicitacao>({
    endereco: "", contatoNome: contactName ?? "", contatoTelefone: contactPhone ?? "", placa: "",
    equipamentoId: "", localOcultacao: "", procedimentos: tipoInicial === "manutencao" ? procedimentosIniciais() : undefined,
  });
  const [buscando, setBuscando] = useState(false);
  // Outras placas do mesmo agendamento.
  const [novaExtra, setNovaExtra] = useState("");
  const [avisoExtra, setAvisoExtra] = useState("");
  const [buscandoExtra, setBuscandoExtra] = useState(false);
  const limpa = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const extras = d.placasExtras ?? [];
  const adicionarExtra = async (bruta: string, principal?: string): Promise<void> => {
    const varias = separarPlacas(bruta);
    if (varias.length > 1) { for (const p of varias) await adicionarExtra(p, principal); setNovaExtra(""); return; }
    const placa = limpa(bruta);
    setAvisoExtra("");
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) { setAvisoExtra("Placa inválida (AAA1111 ou AAA1A11)."); return; }
    if ((principal != null ? [limpa(principal)] : separarPlacas(d.placa)).includes(placa) || extras.includes(placa)) { setAvisoExtra("Essa placa já está na solicitação."); return; }
    setD((x) => (x.placasExtras ?? []).includes(placa) ? x : ({ ...x, placasExtras: [...(x.placasExtras ?? []), placa] }));
    setNovaExtra("");
    if (!comEquipamento) return;
    // Manutenção/retirada: traz o equipamento da placa e junta aos IDs.
    setBuscandoExtra(true);
    try {
      const r: any = await consultar({ data: { placa } });
      const equips = [r?.equipamento, r?.secundario].filter(Boolean) as string[];
      if (equips.length) {
        setD((x) => ({ ...x, equipamentoId: [...new Set([...String(x.equipamentoId ?? "").split(",").map((t) => t.trim()).filter(Boolean), ...equips])].join(", ") }));
        setAvisoExtra(`${placa}: equipamento ${equips.join(" e ")} incluído nos IDs.`);
      } else setAvisoExtra(`${placa}: ${r?.existe ? "sem equipamento vinculado" : "não encontrada no GSystem"}; informe o ID do equipamento.`);
    } catch {
      setAvisoExtra(`${placa}: não consegui consultar no GSystem; informe o ID do equipamento.`);
    } finally {
      setBuscandoExtra(false);
    }
  };
  const removerExtra = (placa: string) => setD((x) => ({ ...x, placasExtras: (x.placasExtras ?? []).filter((p) => p !== placa) }));
  const [avisoPlaca, setAvisoPlaca] = useState("");
  // Equipamentos da placa no GSystem (principal e secundário): com dois, escolhe um ou os dois.
  const [equipsDaPlaca, setEquipsDaPlaca] = useState<string[]>([]);
  const [marcados, setMarcados] = useState<string[]>([]);
  const marcar = (id: string) => {
    const novo = marcados.includes(id) ? marcados.filter((x) => x !== id) : [...marcados, id];
    setMarcados(novo);
    set({ equipamentoId: equipsDaPlaca.filter((x) => novo.includes(x)).join(", ") });
  };
  const [enviando, setEnviando] = useState(false);
  const [tentou, setTentou] = useState(false);
  const set = (p: Partial<DadosSolicitacao>) => setD((x) => ({ ...x, ...p }));

  // Tipo de serviço do Seu Instalador (lista sincronizada) — já sugerido pelo tipo da solicitação.
  const tiposSi = useTiposServicoSi();
  const listaSi = tiposSi.data?.tipos ?? [];
  useEffect(() => {
    if (d.servicoSiId || !listaSi.length || !tipoEscolhido) return;
    const t = escolherTipoServico(listaSi, termo?.label || tipo, (x) => x.nome) ?? escolherTipoServico(listaSi, tipo, (x) => x.nome);
    if (t) set({ servicoSiId: t.id, servicoSiNome: t.nome });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listaSi.length, tipo, tipoEscolhido]);

  // Padrão de serviços do cliente (Contatos › Empresas): os equipamentos dele, todos marcados de início.
  const padrao = useQuery({
    queryKey: ["padrao-servicos-empresa", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase.from("company_service_templates" as any)
        .select("id, name, description, position, liberacao_item_id").eq("company_id", companyId!).order("position");
      return ((data as any[]) ?? []).map((t) => ({ id: String(t.id), texto: textoDoPadrao(t), liberacaoItemId: t.liberacao_item_id ?? null })).filter((t) => t.texto);
    },
  });
  const itensPadrao = padrao.data ?? [];
  const [padraoIniciado, setPadraoIniciado] = useState(false);
  useEffect(() => {
    if (padraoIniciado || !itensPadrao.length) return;
    setPadraoIniciado(true);
    set({ equipamentosPadrao: itensPadrao.map((t) => t.texto) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itensPadrao.length]);
  const marcarPadrao = (texto: string) => {
    const atual = d.equipamentosPadrao ?? [];
    const novo = atual.includes(texto) ? atual.filter((x) => x !== texto) : [...atual, texto];
    set({ equipamentosPadrao: itensPadrao.map((t) => t.texto).filter((x) => novo.includes(x)) });
  };
  // Itens para o Laboratório: instalação já vem com os itens do padrão do cliente; disponibilidade pelo estoque físico.
  const catalogo = useLiberacaoCatalog(true);
  const estoque = useDisponibilidade(true);
  const itensLab = d.itensLaboratorio ?? [];
  const [novoItem, setNovoItem] = useState("");
  const [novaQtd, setNovaQtd] = useState(1);
  const [itensIniciados, setItensIniciados] = useState(false);
  useEffect(() => {
    if (itensIniciados || !tipoEscolhido || tipo !== "instalacao" || !padrao.data || !catalogo.data) return;
    setItensIniciados(true);
    const ids = [...new Set(((padrao.data as any[]) ?? []).map((t) => t.liberacaoItemId).filter(Boolean))] as string[];
    const doPadrao = ids.map((id) => catalogo.data!.find((c) => c.id === id)).filter(Boolean)
      .map((c) => ({ itemId: c!.id, itemName: c!.name, quantity: 1 }));
    if (doPadrao.length && !itensLab.length) set({ itensLaboratorio: doPadrao });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipoEscolhido, tipo, padrao.data, catalogo.data]);
  // Disponibilidade pelo cadastro do item (modelos vinculados em Encaminhamento › Liberação de Equipamento).
  const dispo = (nome: string, qtd = 1, itemId?: string | null) => {
    const c = (catalogo.data ?? []).find((x) => x.id === itemId) ?? (catalogo.data ?? []).find((x) => x.name === nome);
    return textoDisponibilidade(disponibilidadeDoItem(c ?? nome, estoque.data ?? []), qtd);
  };
  const corDispo = (tom: string) => (tom === "falta" ? "text-destructive" : tom === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground");
  const setItem = (i: number, q: number) => set({ itensLaboratorio: itensLab.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, Math.min(99, q || 1)) } : x)) });
  const faltam = validarSolicitacao(tipo, d);
  const comEquipamento = precisaEquipamento(tipo);

  const usarPlaca = async (texto: string, validar = false): Promise<void> => {
    const varias = separarPlacas(texto);
    if (varias.length > 1) {
      const [primeira, ...resto] = varias;
      set({ placa: primeira });
      for (const p of resto) if (!extras.includes(p)) await adicionarExtra(p, primeira);
      return usarPlaca(primeira, validar);
    }
    const placa = texto;
    set({ placa });
    setAvisoPlaca("");
    setEquipsDaPlaca([]);
    setMarcados([]);
    if (placa.replace(/[^A-Za-z0-9]/g, "").length < 7) { if (validar) setAvisoPlaca("Placa incompleta."); return; }
    if (!comEquipamento && !validar) return;
    setBuscando(true);
    try {
      const r: any = await consultar({ data: { placa } });
      if (!r.existe) setAvisoPlaca(comEquipamento ? "Placa não encontrada no GSystem: informe o ID do equipamento." : "Placa não encontrada no GSystem (veículo novo).");
      else if (!comEquipamento) { set({ placa: r.placa }); setAvisoPlaca(`Placa encontrada no GSystem${r.cliente ? `: ${r.cliente}` : ""}${r.modelo ? ` · ${r.modelo}` : ""}${r.equipamento ? ` · equipamento ${r.equipamento}` : ""}.`); }
      else if (r.equipamento) {
        const equips = [r.equipamento, r.secundario].filter(Boolean) as string[];
        setEquipsDaPlaca(equips);
        setMarcados(equips.length === 1 ? equips : []);
        set({ placa: r.placa, equipamentoId: equips.length === 1 ? equips[0] : "" });
        setAvisoPlaca(equips.length > 1
          ? `A placa tem ${equips.length} equipamentos${r.modelo ? ` · ${r.modelo}` : ""}: marque um ou os dois.`
          : `Equipamento instalado: ${r.equipamento}${r.modelo ? ` · ${r.modelo}` : ""}`);
      }
      else setAvisoPlaca(`Placa encontrada no GSystem (código ${r.codigo}${r.cliente ? `, ${r.cliente}` : ""}${r.situacao ? `, ${r.situacao}` : ""}), mas sem equipamento vinculado nela: informe o ID do equipamento.`);
    } catch (e: any) {
      setAvisoPlaca(e?.message ?? "Não consegui consultar a placa.");
    } finally {
      setBuscando(false);
    }
  };

  // "Tentar recuperar" já feito nesta placa (até 7 dias, sem volta): marca "Reconfigurar equipamento" e vai no checklist.
  const placaRec = tipo === "manutencao" && /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(limpa(d.placa)) ? limpa(d.placa) : "";
  const acessoRec = useAcessoRecuperacao();
  const recs = useSituacaoRecuperacoes(placaRec ? [placaRec] : []);
  const tentativa = placaRec ? recs.data?.[chavePlacaRecuperacao(placaRec)] : undefined;
  const textoTentativaAtual = tentativa?.valeParaManutencao ? tentativa.texto : "";
  useEffect(() => {
    setD((x) => {
      if ((x.tentativaRecuperacao ?? "") === textoTentativaAtual) return x;
      return { ...x, tentativaRecuperacao: textoTentativaAtual || undefined, procedimentos: textoTentativaAtual && x.procedimentos ? procedimentosComTentativa(x.procedimentos) : x.procedimentos };
    });
  }, [textoTentativaAtual]);

  const setProc = (i: number, p: Partial<Procedimento>) =>
    set({ procedimentos: (d.procedimentos ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)) });

  const enviar = async () => {
    setTentou(true);
    if (!tipoEscolhido) { toast.error("Escolha o tipo de serviço."); return; }
    if (faltam.length) return;
    setEnviando(true);
    try {
      const r = await registrar({ data: {
        chatId, channelId: channelId ?? null, companyId: companyId ?? null, clientName: clientName ?? "",
        contactName: contactName ?? "", contactPhone: contactPhone ?? "", tipo, termType: termo?.key, dados: normalizarPlacas(d) as any,
      } });
      if (r.enviado.length) toast.success(`Protocolo #${String(r.protocolo).padStart(5, "0")}: termo enviado ao cliente e chamado no Agendamento.`);
      else toast.warning(`Protocolo #${String(r.protocolo).padStart(5, "0")} registrado, mas o termo não foi enviado. Veja o sussurro na conversa.`);
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao registrar a solicitação.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !enviando && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitar {termo ? termo.label : NOMES_SOLICITACAO[tipo].toLowerCase()}</DialogTitle>
          <DialogDescription>
            Checklist interno: vai como observação no chamado e sussurro na conversa. O cliente recebe só o termo de aceite, enviado
            sozinho ao contato responsável. O chamado e a conversa passam para o setor Agendamento.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!tipoInicial && (
            <section className="space-y-2">
              <Label>Tipo de serviço</Label>
              <div className="flex gap-2">
                {(["instalacao", "manutencao", "retirada"] as const).map((t) => (
                  <Button key={t} type="button" size="sm" variant={tipoEscolhido && tipo === t ? "default" : "outline"}
                    onClick={() => { setTipo(t); setTipoEscolhido(true); setD((x) => ({ ...x, procedimentos: t === "manutencao" ? (x.procedimentos ?? procedimentosIniciais()) : undefined })); }}>
                    {NOMES_SOLICITACAO[t]}
                  </Button>
                ))}
              </div>
            </section>
          )}
          {tipo === "manutencao" && (
            <section className="space-y-2">
              <Label>Procedimentos remotos</Label>
              {placaRec && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-2">
                  <span className="text-xs text-muted-foreground">{tentativa ? tentativa.texto : `Reinício por SMS na placa ${placaRec}: ainda não tentado.`}</span>
                  <RecuperarPlaca placa={placaRec} pode={!!acessoRec.data?.pode} situacao={tentativa} />
                </div>
              )}
              {(d.procedimentos ?? []).map((p, i) => (
                <div key={p.item} className="rounded-md border p-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">{p.item}</span>
                    <div className="flex gap-1">
                      <Button type="button" size="sm" variant={p.situacao === "feito" ? "default" : "outline"} onClick={() => setProc(i, { situacao: "feito", motivo: "" })}>Feito</Button>
                      <Button type="button" size="sm" variant={p.situacao === "nao_foi_possivel" ? "default" : "outline"} onClick={() => setProc(i, { situacao: "nao_foi_possivel" })}>Não foi possível</Button>
                    </div>
                  </div>
                  {p.situacao === "nao_foi_possivel" && (
                    <Input value={p.motivo ?? ""} onChange={(e) => setProc(i, { motivo: e.target.value })} placeholder="Motivo" maxLength={500} />
                  )}
                </div>
              ))}
            </section>
          )}

          <section className="space-y-1">
            <Label>Tipo de serviço no Seu Instalador</Label>
            <Select value={d.servicoSiId ?? ""} onValueChange={(v) => { const t = listaSi.find((x) => x.id === v); set({ servicoSiId: v, servicoSiNome: t?.nome ?? "" }); }}>
              <SelectTrigger><SelectValue placeholder={tiposSi.isLoading ? "Carregando os serviços do Seu Instalador…" : tiposSi.isError ? "Não consegui carregar do Seu Instalador" : "Escolha o serviço"} /></SelectTrigger>
              <SelectContent>
                {listaSi.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Vai com a solicitação e já vem escolhido no envio ao Seu Instalador.</p>
          </section>

          {tipo !== "retirada" && itensPadrao.length > 0 && (
            <section className="space-y-1">
              <Label>Equipamentos do padrão do cliente</Label>
              {itensPadrao.map((t) => (
                <label key={t.id} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={(d.equipamentosPadrao ?? []).includes(t.texto)} onChange={() => marcarPadrao(t.texto)} />
                  <span>{t.texto}</span>
                </label>
              ))}
              <p className="text-xs text-muted-foreground">Do cadastro da empresa (Contatos › Empresas › Padrão de serviços). Os marcados vão no checklist e na solicitação ao Seu Instalador.</p>
            </section>
          )}
          {tipo !== "retirada" && companyId && !padrao.isLoading && itensPadrao.length === 0 && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs font-semibold text-destructive">
              Este cliente não tem padrão de serviços cadastrado (Contatos › Empresas › Padrão de serviços). CADASTRE POR FAVOR.
            </p>
          )}

          {tipoEscolhido && servicoUsaLaboratorio(tipo) && (
            <section className="space-y-2 rounded-md border p-2">
              <Label className="flex items-center gap-1.5"><Package className="h-4 w-4" /> Itens para o Laboratório liberar</Label>
              {itensLab.length === 0 && <p className="text-xs text-muted-foreground">Nenhum item. Adicione abaixo o que o Laboratório precisa separar.</p>}
              {itensLab.map((i, idx) => {
                const r = dispo(i.itemName, i.quantity, i.itemId);
                return (
                  <div key={`${i.itemId}-${idx}`} className="flex flex-wrap items-center gap-2 text-sm">
                    <Input type="number" min={1} max={99} value={i.quantity} onChange={(e) => setItem(idx, Number(e.target.value))} className="h-8 w-16" aria-label={`Quantidade de ${i.itemName}`} />
                    <span className="flex-1 min-w-[8rem]">{i.itemName}</span>
                    {tipo !== "retirada" && <span className={`text-xs ${corDispo(r.tom)}`}>{r.texto}</span>}
                    <button type="button" aria-label={`Remover ${i.itemName}`} onClick={() => set({ itensLaboratorio: itensLab.filter((_, j) => j !== idx) })}>
                      <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                    </button>
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center gap-2">
                <Select value={novoItem} onValueChange={setNovoItem}>
                  <SelectTrigger className="h-8 flex-1 min-w-[12rem]" aria-label="Item"><SelectValue placeholder={catalogo.isLoading ? "Carregando itens…" : "Escolha o equipamento ou acessório"} /></SelectTrigger>
                  <SelectContent>
                    {(catalogo.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}{tipo !== "retirada" ? ` — ${dispo(c.name, 1, c.id).texto}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input type="number" min={1} max={99} value={novaQtd} onChange={(e) => setNovaQtd(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} className="h-8 w-16" aria-label="Quantidade" />
                <Button type="button" size="sm" variant="outline" disabled={!novoItem} onClick={() => {
                  const c = (catalogo.data ?? []).find((x) => x.id === novoItem);
                  if (!c) return;
                  set({ itensLaboratorio: [...itensLab, { itemId: c.id, itemName: c.name, quantity: novaQtd }] });
                  setNovoItem("");
                  setNovaQtd(1);
                }}><Plus className="h-4 w-4 mr-1" /> Adicionar</Button>
              </div>
              {temItensLaboratorio(tipo, d) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Label htmlFor="data-liberacao-lab" className="text-sm">Data de liberação no Laboratório *</Label>
                  <Input id="data-liberacao-lab" type="date" className="h-8 w-44" min={hojeSP()} value={d.dataLiberacao ?? ""}
                    onChange={(e) => set({ dataLiberacao: e.target.value || undefined })} />
                </div>
              )}
              <p className="text-xs text-muted-foreground">O chamado entra também na fila do Laboratório com estes itens{d.dataLiberacao ? `, para liberar até ${d.dataLiberacao.split("-").reverse().join("/")}` : ""}. Disponibilidade: Estoque › Disponibilidade Física.</p>
            </section>
          )}

          <section className="space-y-2">
            <Label>Placa</Label>
            {placas.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {placas.slice(0, 6).map((p) => (
                  <Button key={p} type="button" size="sm" variant="outline" className="h-7 font-mono text-xs"
                    title={d.placa.trim() ? "Adicionar como outra placa do agendamento" : "Usar como placa principal"}
                    onClick={() => void (d.placa.trim() && limpa(d.placa) !== limpa(p) ? adicionarExtra(p) : usarPlaca(p))}>{p}</Button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Input value={d.placa} onChange={(e) => set({ placa: e.target.value.toUpperCase() })}
                onKeyDown={(e) => { if (e.key === "Enter" && d.placa) { e.preventDefault(); void usarPlaca(d.placa, true); } }}
                onBlur={() => { if (separarPlacas(d.placa).length > 1) void usarPlaca(d.placa); }}
                placeholder="ABC1D23; DEF4G56" maxLength={300} className="font-mono" />
              <Button type="button" variant="outline" onClick={() => void usarPlaca(d.placa, true)} disabled={buscando || !d.placa.trim()}>
                {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Validar placa"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Mais de uma placa no mesmo termo? Separe por ponto e vírgula ( ; ), ex.: ABC1D23; DEF4G56; GHI7J89.</p>
            {avisoPlaca && <p className="text-xs text-muted-foreground">{avisoPlaca}</p>}
            <div className="space-y-1 pt-1">
              <Label className="text-xs">Outras placas do agendamento{extras.length ? ` (${extras.length + 1} no total)` : ""}</Label>
              {extras.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {extras.map((p) => (
                    <span key={p} className="inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs">
                      {p}
                      <button type="button" aria-label={`Remover ${p}`} className="text-muted-foreground hover:text-destructive" onClick={() => removerExtra(p)}>×</button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input value={novaExtra} onChange={(e) => setNovaExtra(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === "Enter" && novaExtra.trim()) { e.preventDefault(); void adicionarExtra(novaExtra); } }}
                  placeholder="Outra placa (ou várias com ;)" maxLength={300} className="h-8 font-mono" />
                <Button type="button" size="sm" variant="outline" onClick={() => void adicionarExtra(novaExtra)} disabled={buscandoExtra || !novaExtra.trim()}>
                  {buscandoExtra ? <Loader2 className="h-4 w-4 animate-spin" /> : "Adicionar placa"}
                </Button>
              </div>
              {avisoExtra && <p className="text-xs text-muted-foreground">{avisoExtra}</p>}
            </div>
          </section>

          {comEquipamento && equipsDaPlaca.length > 1 && (
            <section className="space-y-1">
              <Label>Equipamentos da {NOMES_SOLICITACAO[tipo].toLowerCase()}</Label>
              {equipsDaPlaca.map((id, i) => (
                <label key={id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={marcados.includes(id)} onChange={() => marcar(id)} />
                  <span className="font-mono">{id}</span>
                  <span className="text-xs text-muted-foreground">{i === 0 ? "principal" : "secundário"}</span>
                </label>
              ))}
            </section>
          )}

          {comEquipamento && (
            <section className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>ID do equipamento</Label>
                <Input value={d.equipamentoId ?? ""} onChange={(e) => set({ equipamentoId: e.target.value })} placeholder="Vem da placa no GSystem" className="font-mono" maxLength={100} />
              </div>
              <div className="space-y-1">
                <Label>Local de ocultação</Label>
                <Input value={d.localOcultacao ?? ""} onChange={(e) => set({ localOcultacao: e.target.value })} placeholder="Ex.: atrás do painel, lado do motorista" maxLength={300} />
              </div>
            </section>
          )}

          <section className="space-y-1">
            <Label>Endereço do serviço</Label>
            <Textarea value={d.endereco} onChange={(e) => { set({ endereco: e.target.value }); setAvisoEnd(null); }} placeholder="Rua, número, bairro, cidade e ponto de referência" rows={2} maxLength={500} />
            <Label className="pt-1 block">Link da localização (opcional)</Label>
            <div className="flex gap-2">
              <Input value={d.localizacao ?? ""} onChange={(e) => { set({ localizacao: e.target.value }); setAvisoEnd(null); }} placeholder="Cole o link do Google Maps ou da localização do WhatsApp" maxLength={500} />
              <Button type="button" variant="outline" disabled={validandoEnd || (!d.endereco.trim() && !String(d.localizacao ?? "").trim())}
                onClick={async () => {
                  setValidandoEnd(true);
                  try {
                    const r: any = await validarEnd({ data: { endereco: d.endereco, localizacao: d.localizacao ?? "" } });
                    if (!r.ok) { setAvisoEnd({ ok: false, texto: r.erro }); return; }
                    // Pela localização: o endereço do ponto preenche o campo (mantém o que foi digitado como referência).
                    if (r.pelaLocalizacao) {
                      const antes = d.endereco.trim();
                      set({ endereco: antes && !/https?:\/\//.test(antes) ? `${r.endereco} (ref.: ${antes})`.slice(0, 500) : r.endereco, localizacao: r.link });
                    } else if (!String(d.localizacao ?? "").trim()) {
                      set({ localizacao: r.link });
                    }
                    setAvisoEnd({ ok: true, texto: r.endereco, link: r.link });
                  } catch (e: any) {
                    setAvisoEnd({ ok: false, texto: e?.message ?? "Falha ao validar." });
                  } finally {
                    setValidandoEnd(false);
                  }
                }}>
                {validandoEnd ? <Loader2 className="h-4 w-4 animate-spin" /> : "Validar endereço"}
              </Button>
            </div>
            {avisoEnd && (
              <p className={`text-xs ${avisoEnd.ok ? "text-muted-foreground" : "text-destructive"}`}>
                {avisoEnd.ok ? "Encontrado no mapa: " : ""}{avisoEnd.texto}
                {avisoEnd.link && <> · <a href={avisoEnd.link} target="_blank" rel="noreferrer" className="underline">ver no mapa</a></>}
              </p>
            )}
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Contato responsável</Label>
              <Input value={d.contatoNome} onChange={(e) => set({ contatoNome: e.target.value })} placeholder="Nome" maxLength={200} />
            </div>
            <div className="space-y-1">
              <Label>WhatsApp do responsável</Label>
              <Input value={d.contatoTelefone} onChange={(e) => set({ contatoTelefone: e.target.value })} placeholder="(31) 99999-0000" maxLength={40} />
            </div>
          </section>
          <p className="text-xs text-muted-foreground">O termo de aceite vai para o WhatsApp do contato responsável.</p>

          {tentou && faltam.length > 0 && (
            <p className="text-sm text-destructive">Falta: {faltam.join(", ")}.</p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={enviando}>Cancelar</Button>
            <Button onClick={() => void enviar()} disabled={enviando}>
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Gravar e enviar o termo"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

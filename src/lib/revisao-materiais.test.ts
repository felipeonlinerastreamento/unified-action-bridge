import { describe, expect, test } from "bun:test";
import {
  caminhoArquivo, erroArquivo, extrairJson, juntarApontamentos, lerResultado, lerTarefaManus, notaMedia,
  pedidoRevisao, situacaoResposta, tamanhoParaIa, ESQUEMA_RESULTADO,
} from "./revisao-materiais";

describe("pedidoRevisao", () => {
  test("leva só as verificações escolhidas, dados corretos e regras", () => {
    const t = pedidoRevisao({ titulo: "Post Natal", contexto: "Instagram", verificacoes: ["ortografia"], regrasMarca: "Azul #0055AA", dadosCorretos: "Tel (31) 3333-0000" });
    expect(t).toContain("Português e digitação");
    expect(t).not.toContain("Layout e acabamento");
    expect(t).toContain("Tel (31) 3333-0000");
    expect(t).toContain("Azul #0055AA");
    expect(t).toContain("Instagram");
  });
  test("sem escolha, confere tudo", () => {
    expect(pedidoRevisao({ titulo: "x", verificacoes: [] })).toContain("Layout e acabamento");
  });
});

describe("leitura das respostas", () => {
  test("extrai JSON com cerca e texto em volta", () => {
    expect(extrairJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extrairJson('Segue: {"a": 2} pronto')).toEqual({ a: 2 });
    expect(extrairJson("nada")).toBeNull();
  });
  test("normaliza categoria, gravidade e nota", () => {
    const r = lerResultado(JSON.stringify({
      resumo: "Boa peça", nota: 12, aprovado: false,
      problemas: [{ categoria: "Ortografia", gravidade: "Crítica", onde: "título", descricao: "Rastreamneto", correcao: "Rastreamento" }, { problema: "" }],
      pontos_fortes: ["cores"],
    }))!;
    expect(r.nota).toBe(10);
    expect(r.problemas).toHaveLength(1);
    expect(r.problemas[0]).toMatchObject({ categoria: "ortografia", gravidade: "alta", problema: "Rastreamneto", sugestao: "Rastreamento" });
  });
  test("resposta sem nada reconhecível", () => {
    expect(lerResultado("não consegui ver a imagem")).toBeNull();
    expect(lerResultado([1, 2])).toBeNull();
  });
});

describe("juntarApontamentos", () => {
  const p = (categoria: any, onde: string, problema: string, gravidade: any = "media") => ({ categoria, onde, problema, gravidade, sugestao: "" });
  test("junta o mesmo erro apontado por IAs diferentes e põe primeiro", () => {
    const g = juntarApontamentos([
      { provedor: "claude", resultado: { resumo: "", nota: 7, aprovado: false, pontos_fortes: [], problemas: [p("ortografia", "título", "Rastreamneto escrito errado"), p("layout", "rodapé", "logo cortado")] } },
      { provedor: "chatgpt", resultado: { resumo: "", nota: 6, aprovado: false, pontos_fortes: [], problemas: [p("ortografia", "título", "palavra Rastreamneto com erro de digitação", "alta")] } },
      { provedor: "muse", resultado: null },
    ]);
    expect(g).toHaveLength(2);
    expect(g[0].provedores).toEqual(["claude", "chatgpt"]);
    expect(g[0].gravidade).toBe("alta");
    expect(g[1].provedores).toEqual(["claude"]);
  });
  test("categorias diferentes não se juntam", () => {
    const g = juntarApontamentos([
      { provedor: "claude", resultado: { resumo: "", nota: null, aprovado: null, pontos_fortes: [], problemas: [p("marca", "título", "cor do título fora do padrão")] } },
      { provedor: "manus", resultado: { resumo: "", nota: null, aprovado: null, pontos_fortes: [], problemas: [p("legibilidade", "título", "cor do título com pouco contraste")] } },
    ]);
    expect(g).toHaveLength(2);
  });
});

describe("Manus", () => {
  test("pega o resultado estruturado quando terminou", () => {
    const r = lerTarefaManus([
      { type: "assistant_message", timestamp: 2, assistant_message: { content: "Vou analisar" } },
      { type: "structured_output_result", timestamp: 3, structured_output_result: { success: true, value: { resumo: "ok", problemas: [] } } },
      { type: "status_update", timestamp: 4, status_update: { agent_status: "stopped" } },
    ], "stopped");
    expect(r.situacao).toBe("concluido");
    expect(r.resultado).toEqual({ resumo: "ok", problemas: [] });
  });
  test("sem estruturado, lê o JSON do último texto", () => {
    const r = lerTarefaManus([{ type: "assistant_message", timestamp: 5, assistant_message: { content: '{"resumo":"x"}' } }], "stopped");
    expect(r.resultado).toEqual({ resumo: "x" });
  });
  test("rodando, aguardando e erro", () => {
    expect(lerTarefaManus([], "running").situacao).toBe("rodando");
    expect(lerTarefaManus([], "waiting").situacao).toBe("aguardando");
    expect(lerTarefaManus([{ type: "error_message", timestamp: 1, error_message: { content: "sem créditos" } }], "error").erro).toBe("sem créditos");
    expect(lerTarefaManus([], "stopped").situacao).toBe("erro");
  });
});

describe("demais regras", () => {
  test("situação: rodando há tempo demais vira atrasada", () => {
    const ini = new Date(Date.UTC(2026, 11, 28, 12, 0)).toISOString();
    expect(situacaoResposta({ provedor: "claude", status: "rodando", iniciado_em: ini }, Date.UTC(2026, 11, 28, 12, 3))).toBe("rodando");
    expect(situacaoResposta({ provedor: "claude", status: "rodando", iniciado_em: ini }, Date.UTC(2026, 11, 28, 12, 10))).toBe("atrasada");
    expect(situacaoResposta({ provedor: "manus", status: "rodando", iniciado_em: ini }, Date.UTC(2026, 11, 28, 12, 10))).toBe("rodando");
  });
  test("nota média", () => {
    expect(notaMedia([{ nota: 7 } as any, { nota: 8 } as any, null])).toBe(7.5);
    expect(notaMedia([null])).toBeNull();
  });
  test("arquivo aceito, caminho e redução", () => {
    expect(erroArquivo({ type: "image/png", size: 1000, name: "a.png" })).toBeNull();
    expect(erroArquivo({ type: "application/zip", size: 1000, name: "a.zip" })).toContain("imagem");
    expect(erroArquivo({ type: "application/pdf", size: 16 * 1024 * 1024, name: "a.pdf" })).toContain("15 MB");
    expect(caminhoArquivo("id1", "Arte Natal (final).png", "ia", 5)).toBe("revisoes/id1/5-ia-Arte-Natal-final-.png");
    expect(tamanhoParaIa(4000, 2000)).toEqual({ largura: 2000, altura: 1000, reduzir: true });
    expect(tamanhoParaIa(800, 600).reduzir).toBe(false);
  });
  test("esquema do Manus: tudo obrigatório e sem propriedades extras", () => {
    expect(ESQUEMA_RESULTADO.required).toEqual(Object.keys(ESQUEMA_RESULTADO.properties) as any);
    expect(ESQUEMA_RESULTADO.additionalProperties).toBe(false);
  });
});

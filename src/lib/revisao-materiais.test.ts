import { describe, expect, test } from "bun:test";
import {
  ehAudio,
  blocoSala,
  salaParaManus,
  MAX_CONTEXTO_MANUS,
  textoParaManus,
  MAX_TEXTO_MANUS,
  notaAudio,
  caminhoArquivo, erroArquivo, extrairJson, juntarApontamentos, lerResultado, lerTarefaManus, notaMedia,
  pedidoRevisao, situacaoResposta, tamanhoParaIa, ESQUEMA_RESULTADO, iasMencionadas, iasDaVez, blocoRodada, pedidoCurtoManus, pedidoSala, salasMencionadas } from "./revisao-materiais";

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

import { pedidoConversa, respostaManusDesde, textoDaConversa, textoPendencias, transcricaoConversa } from "./revisao-materiais";

describe("conversa", () => {
  const msgs = [
    { autor: "pessoa" as const, autor_nome: "Felipe", texto: "O telefone está certo?", created_at: "2026-12-28T10:00:00Z" },
    { autor: "chatgpt" as const, texto: "Está com um dígito a menos.", status: "concluido" as const, created_at: "2026-12-28T10:00:05Z" },
    { autor: "muse" as const, texto: "", status: "rodando" as const, created_at: "2026-12-28T10:00:06Z" },
    { autor: "pessoa" as const, autor_nome: "Felipe", texto: "Corrigi", anexo_nome: "v2.png", created_at: "2026-12-28T10:05:00Z" },
  ];
  test("transcrição só com o que já respondeu, na ordem, com anexos", () => {
    const t = transcricaoConversa(msgs);
    expect(t).toContain("Felipe (equipe): O telefone está certo?");
    expect(t).toContain("ChatGPT: Está com um dígito a menos.");
    expect(t).not.toContain("Muse");
    expect(t).toContain("[anexou: v2.png] Corrigi");
  });
  test("pendências entram como memória", () => {
    const p = textoPendencias([{ texto: "Telefone com dígito a menos", status: "pendente", categoria: "Informação" }, { texto: "Logo cortado", status: "conferido", conferido_nome: "Ana" }]);
    expect(p).toContain("pendentes de conferência (1)");
    expect(p).toContain("[Informação] Telefone com dígito a menos");
    expect(p).toContain("Logo cortado (por Ana)");
    expect(textoPendencias([])).toBe("");
  });
  test("instruções citam as outras IAs, a análise e o anexo novo", () => {
    const t = pedidoConversa({
      provedor: "claude", titulo: "Post", participantes: ["claude", "chatgpt", "manus"],
      minhaAnalise: { resumo: "Boa", nota: 8, aprovado: true, problemas: [], pontos_fortes: [] },
      pendencias: [{ texto: "Telefone", status: "pendente" }], temAnexoNovo: true,
    });
    expect(t).toContain("ChatGPT, Manus");
    expect(t).not.toContain("(Claude");
    expect(t).toContain("Nota 8");
    expect(t).toContain("arquivo novo");
    expect(t).toContain("- Telefone");
  });
  test("JSON vira texto", () => {
    expect(textoDaConversa('{"resumo":"Tudo certo","problemas":[{"problema":"vírgula","onde":"rodapé"}]}')).toBe("Tudo certo\n- rodapé: vírgula");
    expect(textoDaConversa("Olá")).toBe("Olá");
  });
  test("Manus: só a resposta depois do envio", () => {
    const ev = [
      { type: "assistant_message", timestamp: 1000, assistant_message: { content: "análise antiga" } },
      { type: "user_message", timestamp: 5000 },
      { type: "assistant_message", timestamp: 6000, assistant_message: { content: "resposta nova" } },
    ];
    expect(respostaManusDesde(ev, 5000, "stopped")).toEqual({ situacao: "concluido", texto: "resposta nova", erro: null });
    expect(respostaManusDesde(ev, 5000, "running").situacao).toBe("rodando");
    expect(respostaManusDesde(ev.slice(0, 1), 5000, "stopped").situacao).toBe("rodando");
    expect(respostaManusDesde(ev.slice(0, 2), 5000, "stopped").situacao).toBe("rodando");
    expect(respostaManusDesde([...ev.slice(0, 2), { type: "error_message", timestamp: 5500, error_message: { content: "sem créditos" } }], 5000, "error")).toMatchObject({ situacao: "erro", erro: "sem créditos" });
  });
});

import { ehVideo, notaVideo, tempoCurto, temposDosQuadros } from "./revisao-materiais";

describe("vídeo", () => {
  test("aceita vídeo até 100 MB", () => {
    expect(ehVideo({ type: "video/mp4", name: "a.mp4" })).toBe(true);
    expect(ehVideo({ type: "", name: "Reels.MOV" })).toBe(true);
    expect(erroArquivo({ type: "video/mp4", size: 80 * 1024 * 1024, name: "a.mp4" })).toBeNull();
    expect(erroArquivo({ type: "video/mp4", size: 120 * 1024 * 1024, name: "a.mp4" })).toContain("100 MB");
  });
  test("quadros espalhados e tempo curto", () => {
    expect(temposDosQuadros(100, 3)).toEqual([5, 50, 95]);
    expect(temposDosQuadros(0)).toEqual([0]);
    expect(tempoCurto(65)).toBe("1:05");
  });
  test("aviso no pedido conforme a IA recebe ou não o vídeo", () => {
    expect(notaVideo({ duracao: 30, recebeVideo: true })).toContain("você recebe o vídeo");
    expect(notaVideo({ duracao: 30, recebeVideo: false, doAnexo: true })).toContain("O anexo desta mensagem é um vídeo de 0:30");
  });
});

import { blocoSala, pedidoSala } from "./revisao-materiais";

describe("salas", () => {
  test("bloco da sala com e sem descrição", () => {
    expect(blocoSala({ nome: "Campanha Natal", descricao: "Tom festivo; público frotistas" })).toContain("siga em tudo");
    expect(blocoSala({ nome: "X", descricao: "" })).toBe("Sala (projeto): X.");
    const comGeral = blocoSala({ nome: "Financeiro", descricao: "Margem da OR", contextoGeral: "Grupo Online Rastreamento" });
    expect(comGeral.indexOf("Contexto geral da empresa")).toBe(0);
    expect(comGeral.indexOf("Grupo Online Rastreamento")).toBeLessThan(comGeral.indexOf("Margem da OR"));
    expect(blocoSala({ nome: "X", descricao: "", contextoGeral: "  " })).toBe("Sala (projeto): X.");
  });
  test("pedido da sala leva descrição, conversa, memória e revisões", () => {
    const t = pedidoSala({
      provedor: "muse", sala: { nome: "Feira 2027", descricao: "Estande da Fenatran" }, conversa: "Banner principal",
      participantes: ["claude", "muse"], pendencias: [{ texto: "Logo maior", status: "pendente" }], temAnexoNovo: true,
      revisoes: [{ titulo: "Folheto", nota: 8, problemas: 2 }],
    });
    expect(t).toContain('conversa "Banner principal"');
    expect(t).toContain("Estande da Fenatran");
    expect(t).toContain("outras IAs (Claude)");
    expect(t).toContain("- Logo maior");
    expect(t).toContain('"Folheto" (nota 8, 2 problema(s))');
    expect(t).toContain("anexou um arquivo");
  });
  test("revisão e conversa dentro de sala seguem a descrição", () => {
    expect(pedidoRevisao({ titulo: "a", verificacoes: [], sala: { nome: "S1", descricao: "Só azul" } })).toContain("Só azul");
    expect(pedidoConversa({ provedor: "claude", titulo: "a", participantes: ["claude"], pendencias: [], temAnexoNovo: false, sala: { nome: "S1", descricao: "Só azul" } })).toContain("Sala (projeto): S1");
  });
});

import { destinoMuse } from "./revisao-materiais";

describe("Muse: chave da Meta ou da OpenRouter", () => {
  test("chave da OpenRouter vai para a OpenRouter com meta/ no modelo", () => {
    expect(destinoMuse("sk-or-v1-abc", "muse-spark-1.3")).toMatchObject({ fonte: "openrouter", modelo: "meta/muse-spark-1.3", recebeVideo: true });
    expect(destinoMuse("sk-or-v1-abc", "meta/muse-spark-1.3").url).toBe("https://openrouter.ai/api/v1/chat/completions");
  });
  test("chave da Meta vai para a API da Meta, sem o prefixo", () => {
    const d = destinoMuse("LLM_123abc", "meta/muse-spark-1.3");
    expect(d).toMatchObject({ fonte: "meta", url: "https://api.meta.ai/v1/chat/completions", modelo: "muse-spark-1.3", recebeVideo: false });
    expect(destinoMuse("LLM_1", "", "https://x.y/v1/").url).toBe("https://x.y/v1/chat/completions");
  });
});

import { apelidoSala, blocoConvidados, salasMencionadas } from "./revisao-materiais";

describe("@sala: chamar o especialista de outra sala", () => {
  const salas = [
    { id: "1", nome: "Diretoria" }, { id: "2", nome: "Gestão Financeira" }, { id: "3", nome: "Comercial" },
    { id: "4", nome: "Comércio exterior", arquivada: true },
  ];
  test("apelido sem acento e com hífen", () => {
    expect(apelidoSala("Gestão Financeira")).toBe("gestao-financeira");
  });
  test("acha pelo nome, junto, por uma palavra e ignora e-mail, a própria sala e arquivadas", () => {
    expect(salasMencionadas("@diretoria o que acha?", salas).map((s) => s.id)).toEqual(["1"]);
    expect(salasMencionadas("chama @gestaofinanceira e @comercial", salas).map((s) => s.id)).toEqual(["2", "3"]);
    expect(salasMencionadas("@financeira", salas).map((s) => s.id)).toEqual(["2"]);
    expect(salasMencionadas("mande para felipe@diretoria.com", salas)).toEqual([]);
    expect(salasMencionadas("@diretoria", salas, "1")).toEqual([]);
    expect(salasMencionadas("@comer", salas).map((s) => s.id)).toEqual(["3"]);
  });
  test("bloco dos convidados traz a descrição", () => {
    const b = blocoConvidados([{ nome: "Diretoria", descricao: "Decide investimentos" }]);
    expect(b).toContain("Como especialista de");
    expect(b).toContain("@diretoria");
    expect(b).toContain("Decide investimentos");
    expect(blocoConvidados([])).toBe("");
  });
});

describe("@IA e orquestração das respostas", () => {
  test("@manus chama só o Manus; @todos chama todas; sem @ fica null", () => {
    expect(iasMencionadas("@manus\nAlguma dúvida?")).toEqual({ todos: false, ias: ["manus"] });
    expect(iasMencionadas("oi @muse e @ChatGPT")).toEqual({ todos: false, ias: ["chatgpt", "muse"] });
    expect(iasMencionadas("@todos opinem")?.todos).toBe(true);
    expect(iasMencionadas("sem marcação, e-mail felipe@manus.com")).toBeNull();
  });
  test("apelido de IA não vira sala", () => {
    const salas = [{ id: "1", nome: "Manuseio de Estoque" }, { id: "2", nome: "Financeiro" }];
    expect(salasMencionadas("@manus e @financeiro", salas).map((s) => s.id)).toEqual(["2"]);
  });
  test("rodada: próxima IA vê as respostas anteriores e a última fecha", () => {
    const b = blocoRodada([{ provedor: "claude", texto: "Margem baixa." }], true);
    expect(b).toContain("Claude já respondeu");
    expect(b).toContain("Recomendação final");
    expect(blocoRodada([], true)).toBe("");
    const s = pedidoSala({ provedor: "chatgpt", sala: { nome: "Geral", descricao: "" }, conversa: "c", participantes: ["claude", "chatgpt"], pendencias: [], temAnexoNovo: false, chamadas: ["chatgpt"] });
    expect(s).toContain("chamou com @ só: ChatGPT");
  });
  test("mensagem seguinte do Manus fica curta mesmo com conversa longa", () => {
    const longa = "x".repeat(50_000);
    const m = pedidoCurtoManus({ transcricao: longa, rodada: [{ provedor: "claude", texto: "y".repeat(20_000) }], ultima: true });
    expect(m.length).toBeLessThan(10_000);
  });
});


describe("áudio no chat", () => {
  test("aceita áudio só quando o chat pede, e .webm gravado no navegador é áudio", () => {
    const mb = 1024 * 1024;
    expect(erroArquivo({ type: "audio/mpeg", size: mb, name: "a.mp3" })).toMatch(/Envie uma imagem/);
    expect(erroArquivo({ type: "audio/mpeg", size: mb, name: "a.mp3" }, { audio: true })).toBeNull();
    expect(erroArquivo({ type: "audio/webm", size: mb, name: "gravacao.webm" }, { audio: true })).toBeNull();
    expect(erroArquivo({ type: "audio/ogg", size: 16 * mb, name: "a.ogg" }, { audio: true })).toMatch(/15 MB/);
    expect(erroArquivo({ type: "video/webm", size: mb, name: "v.webm" }, { audio: true })).toBeNull();
    expect(ehAudio({ type: "", name: "nota.m4a" })).toBe(true);
    expect(ehAudio({ type: "video/mp4", name: "v.mp4" })).toBe(false);
  });

  test("as IAs leem a transcrição; sem ela, pedem para escrever", () => {
    expect(notaAudio({ nome: "nota.webm", transcricao: "troca o telefone do rodapé" })).toContain('Transcrição do áudio: "troca o telefone do rodapé"');
    expect(notaAudio({ nome: "nota.webm", transcricao: null, erro: "Áudio vazio." })).toContain("não foi possível transcrever (Áudio vazio)");
  });

  test("o histórico mostra o que o áudio disse", () => {
    const t = transcricaoConversa([{ autor: "pessoa", autor_nome: "Ana", texto: "", anexo_nome: "a.webm", anexo_transcricao: "aumenta o logo", created_at: "2026-12-28T10:00:00Z" }]);
    expect(t).toContain('mandou o áudio a.webm, que diz: "aumenta o logo"');
  });
});

describe("limite do Manus", () => {
  test("texto curto passa igual; longo fica com começo e fim, dentro do limite", () => {
    expect(textoParaManus("oi")).toBe("oi");
    const longo = `ORIENTACOES ${"a".repeat(20_000)} ULTIMA-MENSAGEM`;
    const r = textoParaManus(longo);
    expect(r.length).toBeLessThanOrEqual(MAX_TEXTO_MANUS);
    expect(r.startsWith("ORIENTACOES")).toBe(true);
    expect(r.endsWith("ULTIMA-MENSAGEM")).toBe(true);
    expect(r).toContain("cortada aqui para caber no limite do Manus");
  });
});

describe("IA marcada continua na conversa", () => {
  test("sem @, segue a última IA marcada; @todos ou outra @ troca", () => {
    expect(iasDaVez("e agora?", ["@manus oi", "certo"])).toEqual({ todos: false, ias: ["manus"], continua: true });
    expect(iasDaVez("e agora?", ["@manus oi", "@todos opinem"])).toBeNull();
    expect(iasDaVez("@muse sua vez", ["@manus oi"])).toEqual({ todos: false, ias: ["muse"], continua: false });
    expect(iasDaVez("oi", [])).toBeNull();
    expect(iasDaVez("e agora?", ["@manus oi", "@financeiro veja isso"])?.ias).toEqual(["manus"]);
  });
});

describe("sala no Manus", () => {
  const sala = { nome: "Financeiro", descricao: "Gestor financeiro da empresa.", contextoGeral: `INICIO ${"x".repeat(15_000)} FIM-DO-CONTEXTO` };
  test("as outras IAs recebem o contexto geral inteiro antes da sala", () => {
    const b = blocoSala(sala);
    expect(b.indexOf("Contexto geral")).toBeLessThan(b.indexOf("Sala (projeto)"));
    expect(b).toContain("FIM-DO-CONTEXTO");
  });
  test("o Manus recebe a sala primeiro e o contexto geral resumido", () => {
    const b = blocoSala(salaParaManus(sala));
    expect(b.startsWith("Sala (projeto): Financeiro.")).toBe(true);
    expect(b).toContain("Gestor financeiro da empresa.");
    expect(b).not.toContain("FIM-DO-CONTEXTO");
    expect(b.length).toBeLessThan(MAX_CONTEXTO_MANUS + 500);
  });
  test("pedidoSala usa a versão curta só para o Manus", () => {
    const base = { sala, conversa: "Teste", participantes: ["claude", "manus"] as any, pendencias: [], temAnexoNovo: false };
    expect(pedidoSala({ ...base, provedor: "manus" })).not.toContain("FIM-DO-CONTEXTO");
    expect(pedidoSala({ ...base, provedor: "claude" })).toContain("FIM-DO-CONTEXTO");
  });
});

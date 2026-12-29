import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ASSUNTOS_SIMPLES, assuntoDaEquipe, assuntoSimples, lerAssuntosSimples, podeResponderSimples, soCumprimentouENadaMais, textoSimples } from "./robo-simples";
import type { MensagemConversa } from "./robo-agente";

let relogio = 0;
const em = () => new Date(Date.UTC(2026, 11, 28, 12, 0, relogio++)).toISOString();
const cli = (text: string, extra: Partial<MensagemConversa> = {}) => ({ created_at: em(), from_me: false, text, ...extra }) as MensagemConversa;
const equipe = (text: string) => ({ created_at: em(), from_me: true, sent_by_user_id: "u1", text }) as MensagemConversa;
const robo = (text: string) => ({ created_at: em(), from_me: true, is_bot_message: true, text }) as MensagemConversa;
const TODOS = ASSUNTOS_SIMPLES.map((a) => a.key);
const pode = (mensagens: MensagemConversa[], estado = {}, ligados = TODOS) => podeResponderSimples({ mensagens, estado, ligados });

describe("assunto simples (frases reais de clientes)", () => {
  test("só cumprimento", () => {
    for (const t of ["Bom dia", "Boa tarde, tudo bem?", "Olá, tudo bem? Aqui é a Paula", "OLÁ BOA TARDE", "Oi", "Hola", "Oi, tem alguém aí?", "Bom dia Flávio, tudo bem?"]) expect(assuntoSimples([cli(t)])).toBe("cumprimento");
    expect(assuntoSimples([cli("Bom dia"), cli("Tudo bem?")])).toBe("cumprimento");
    expect(assuntoSimples([cli("Boa tarde"), cli("tudo certo?")])).toBe("cumprimento");
    expect(assuntoSimples([cli("Boa tarde"), cli("tudo certo?"), cli("preciso acrescentar um veículo no meu login")])).toBeNull();
  });
  test("bom dia de quem já fez um pedido não é cumprimento", () => {
    expect(assuntoSimples([cli("Bom dia, nenhuma informação sobre a instalação, estou aguardando"), robo("Hummm, no momento estamos offline."), cli("Bom dia Andreia")])).toBeNull();
  });
  test("senha e acesso", () => {
    for (const t of ["Estou sem acesso ao site de telemetria", "favor resetar minha senha de acesso", "esqueci minha senha", "gostaria de solicitar meu acesso ao on line"]) expect(assuntoSimples([cli("Bom dia"), cli(t)])).toBe("acesso");
    expect(assuntoSimples([cli("Esqueci minha senha, meu e-mail é maria@empresa.com.br")])).toBeNull();
    expect(assuntoSimples([cli("É comum o aplicativo falhar?")])).toBeNull();
  });
  test("veículo não aparece", () => {
    for (const t of ["não conseguimos através do aplicativo rastrear a moto", "nao estou conseguindo visualiza a posicao do veiculo neste momento", "os rastreadores de nenhum dos carros estão funcionando.", "meu caminhão está sem comunicação"]) expect(assuntoSimples([cli(t)])).toBe("sem_posicao");
    expect(assuntoSimples([cli("a placa ABC1D23 não está atualizando")])).toBeNull();
  });
  test("roubo, reclamação, valores e cancelamento ficam com a equipe", () => {
    for (const t of ["Robaron a moto", "roubaram meu carro, não consigo rastrear a moto", "Preciso bloquear essa moto urgente", "alarme disparou", "quero cancelar", "consegue um desconto na mensalidade?", "Preciso pagar boleto", "isso é um absurdo, ninguém me responde", "quero negociar o valor"]) {
      expect(assuntoDaEquipe(t)).toBe(true);
      expect(assuntoSimples([cli("Bom dia"), cli(t)])).toBeNull();
    }
  });
  test("outros pedidos e mídia ficam com a equipe", () => {
    for (const t of ["Quero agendar uma manutenção", "Vocês atendem em Uberlândia?", "O técnico vem hoje?", "ok", "👍"]) expect(assuntoSimples([cli(t)])).toBeNull();
    expect(assuntoSimples([cli("não consigo rastrear a moto"), cli("", { media_type: "image" })])).toBeNull();
  });
});

describe("quando o robô fica quieto", () => {
  test("desligado por padrão e só o assunto ligado", () => {
    expect(pode([cli("Bom dia")], {}, [])).toBeNull();
    expect(pode([cli("esqueci minha senha")], {}, ["cumprimento"])).toBeNull();
    expect(pode([cli("Bom dia")])).toBe("cumprimento");
    expect(lerAssuntosSimples(null)).toEqual([]);
    expect(lerAssuntosSimples(["acesso", "boleto"])).toEqual(["acesso"]);
  });
  test("atendente na conversa, mesmo há horas", () => {
    expect(pode([cli("oi"), equipe("Bom dia, vou verificar"), cli("esqueci minha senha")])).toBeNull();
  });
  test("desligado de propósito, assumido por atendente ou já passado à equipe", () => {
    const m = [cli("Bom dia")];
    expect(pode(m, { desligado_em: em() })).toBeNull();
    expect(pode(m, { pausado: true, motivo: "Operador assumiu a conversa", pausado_em: em() })).toBeNull();
    expect(pode(m, { desligado_em: "2026-12-01T10:00:00.000Z" })).toBe("cumprimento"); // atendimento anterior
  });
  test("uma vez por assunto e no máximo duas por atendimento", () => {
    const m = [cli("Bom dia"), robo("Bom dia! Como posso te ajudar?"), cli("esqueci minha senha")];
    const feito = (simples: string[]) => ({ simples, simples_em: em() });
    expect(pode(m, feito(["cumprimento"]))).toBe("acesso");
    expect(pode(m, feito(["cumprimento", "acesso"]))).toBeNull();
    expect(pode([...m, robo("Me informe o e-mail")], feito(["cumprimento"]))).toBeNull(); // a última fala é nossa
  });
});

test("depois do cumprimento: não volta sozinho enquanto o cliente não disser o que precisa", () => {
  const oi = cli("Oi");
  const estado = { simples: ["cumprimento"], simples_em: em(), chamou_operador: true, pausado: true, pausado_em: em() };
  expect(soCumprimentouENadaMais([oi, robo("Bom dia! Em que posso ajudar?")], estado)).toBe(true);
  expect(soCumprimentouENadaMais([oi, robo("Bom dia! Em que posso ajudar?"), cli("quero agendar")], estado)).toBe(false);
  expect(soCumprimentouENadaMais([oi], {})).toBe(false);
  expect(pode([oi, robo("Bom dia! Em que posso ajudar?"), cli("oi?")], estado)).toBeNull(); // já é da equipe
});

test("texto aprovado, com a saudação só quando falta", () => {
  expect(textoSimples("Me informe a placa, por favor.", "Bom dia")).toBe("Bom dia!\nMe informe a placa, por favor.");
  expect(textoSimples("Me informe a placa.\n---\nOutra versão", null)).toBe("Me informe a placa.");
  expect(textoSimples("Oi, {{contactName}}!", null)).toBe("");
  expect(textoSimples("", "Bom dia")).toBe("");
});

test("a coluna nasce vazia: publicar não liga nada", () => {
  const sql = readFileSync(join(import.meta.dir, "../../drizzle/migrations/0205_robo_respostas_simples.sql"), "utf8");
  expect(sql).toContain("robo_simples_assuntos text[] NOT NULL DEFAULT '{}'");
});

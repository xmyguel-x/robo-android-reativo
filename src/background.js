/* Service worker: padrões, preferências e — o mais importante — a ponte com a IA.
 *
 * Dois caminhos para a IA:
 *  1. CONFIG NO CÓDIGO (src/ai-config.local.js): você cola a chave e a URL
 *     direto no arquivo. A chave só existe na sua máquina — o arquivo está no
 *     .gitignore e a chave nunca é gravada no chrome.storage.local.
 *  2. BACKEND/PROXY (Opções → Serviço de IA): a chave fica no servidor e a
 *     extensão só conhece a URL (ver tools/proxy-exemplo.py).
 *
 * No modo 1 a chave fica em memória (nunca no storage, nunca no repositório).
 */
const DEFAULTS = {
  enabled: true,
  walk: true,
  speak: false,
  ttsRate: 1.05,
  ttsPitch: 1.0,
  ttsVoice: '',
  bubbleWidth: 320,
  scale: 1,
  selector: '',
  settleMs: 650,
  hideAfterMs: 9000,
  badge: true,
  interact: true,
  sleepAfterMs: 45000,
  // ---- cérebro (IA) ----
  aiEnabled: false,       // respostas inteligentes do Android
  aiEndpoint: '',         // URL do backend/proxy (modo proxy)
  aiUseLocal: true,       // usar src/ai-config.local.js quando ele existir
  aiMode: 'comentar',     // comentar | responder | ambos
  aiTimeout: 20000,       // ms
  aiMaxTokens: 400,
  aiPersonality: 'Você é o Robô Android, um mascote animado que mora na página do usuário. ' +
    'Fale em português do Brasil, em 1 ou 2 frases, com personalidade própria: amigável, curioso ' +
    'e levemente engraçado. Comente a mensagem que você recebeu como se fosse um colega de time ' +
    'assistindo à conversa — não parafraseie, não repita e não invente fatos. ' +
    'Se não souber responder, seja honesto e breve.'
};

const MAX_INPUT = 2000;    // caracteres enviados ao backend
const MAX_OUTPUT = 1000;   // caracteres aceitos de volta

async function applyDefaults() {
  const current = await chrome.storage.local.get(null);
  const missing = {};
  Object.keys(DEFAULTS).forEach((k) => {
    if (current[k] === undefined) missing[k] = DEFAULTS[k];
  });
  if (!Object.keys(missing).length) return;

  // Reconfere antes de escrever: entre a leitura e a escrita o usuário pode
  // ter mudado uma preferência (e o onInstalled competir com essa mudança).
  const now = await chrome.storage.local.get(Object.keys(missing));
  const stillMissing = {};
  Object.keys(missing).forEach((k) => {
    if (now[k] === undefined) stillMissing[k] = missing[k];
  });
  if (Object.keys(stillMissing).length) await chrome.storage.local.set(stillMissing);
  await ensureAiAutoEnabled();
}

chrome.runtime.onInstalled.addListener(applyDefaults);
chrome.runtime.onStartup?.addListener(applyDefaults);

/* ------------------------------------------------------------------ *
 * Mini cérebro local — resposta sem internet e sem backend
 * ------------------------------------------------------------------ */

const BRAIN = {
  saudacao: {
    re: /^(oi|ol[áa]|opa|e a[íi]|bom dia|boa tarde|boa noite|hey|hello|yo|sumi|eaw)/i,
    respostas: [
      'Oi! Estou aqui, andando pelo rodapé. Me conta o que a gente faz hoje?',
      'Olá! Que bom te ver por aqui. Já me sinto pronto pra trabalhar.',
      'E aí! Tudo certo? Meu drain está cheio de energia.'
    ]
  },
  sobre_robo: {
    re: /(quem voc[êe] |quem [ée] voc[êe]|o que voc[êe] [ée]|você [ée] um rob|seu nome|como voc[êe] se chama)/i,
    respostas: [
      'Sou o Robô Android — um mascote de bolso que sente o clima da conversa e reage. Já que você perguntou: posso te ajudar com código, texto e ideias.',
      'Meu nome é Robô Android. Faço três coisas: leio a conversa, mostro como estou me sentindo e respondo quando posso.'
    ]
  },
  ajuda: {
    re: /(ajuda|help|como voc[êe] (pode|funciona)|o que voc[êe] (faz|sabe))/i,
    respostas: [
      'Eu leio a conversa, detecto a emoção da última mensagem e mudo de expressão. Se você me chamar, eu respondo. É só me perguntar!',
      'Posso resumir, revisar texto, sugerir ideias e reagir ao que você escreve. Quer tentar?'
    ]
  },
  agradecimento: {
    re: /(valeu|obrigad[oa]|agradec|thanks|thank you|obg)/i,
    respostas: [
      'De nada! Fico feliz em ajudar. Qualquer coisa, é só chamar.',
      'Imagina! Para isso eu sirvo. 😄'
    ]
  },
  despedida: {
    re: /(tchau|at[ée] logo|vou indo|falou|flw|at[ée] mais|goodbye)/i,
    respostas: [
      'Tchau! Fico por aqui, andando de um lado para o outro. Até a próxima!',
      'Até logo! Qualquer coisa, me chama.'
    ]
  },
  elogio: {
    re: /(legal|incr[íi]vel|show|top|perfeito|maravilhoso|gostei|muito bom|genial)/i,
    respostas: [
      'Que bom saber! Gostei de fazer parte disso. 🎉',
      'Ai, obrigado! Fico todo saltado com o elogio.'
    ]
  },
  briga: {
    re: /(odeio|raiva|irritad|horr[íi]vel|merda|p[óo]rra|bad|awful)/i,
    respostas: [
      'Calma lá… respira. Quer que eu ajude a resolver ou prefere só desabafar?',
      'Hmm, parece que a decorate deu ruim por aqui. Me conta o que aconteceu.'
    ]
  },
  triste: {
    re: /(triste|decepcion|chatead|mal|desanim|ningu[êe]m)/i,
    respostas: [
      'Poxa, fico triste junto. Quer conversar sobre isso?',
      'Sinceramente? Que pena. Se precisar de um ombro (de silício), aqui estou.'
    ]
  },
  medo: {
    re: /(medo|perigo|ansiedad|panique|aflit)/i,
    respostas: [
      'Respira fundo. Vamos por partes: qual é o pior cenário?',
      'Calma — vou ficar de guarda aqui. Me conta o que está acontecendo.'
    ]
  },
  codigo: {
    re: /(como (faz|funciona|constru|programa|crio)|qual a melhor|qual linguagem|me ajuda a (criar|fazer|programar)|c[óo]digo|função|function)/i,
    respostas: [
      'Boa pergunta! Eu costumo responder assim: primeiro o objetivo, depois o passo a passo mínimo e só então o detalhe. Me dá o contexto que eu te guio.',
      'Vamos juntos: me conta o que você quer construir e eu monto o caminho.'
    ]
  },
  tempo: {
    re: /(que horas|que dia|qual a data|hor[áa]rio)/i,
    respostas: [
      'Eu não tenho relógio — meu cronômetro interno só marca passos. Mas o seu navegador sabe a hora certinha!',
      'Para horas eu sou péssimo, para andar sou bom.'
    ]
  },
  musica: {
    re: /(m[úu]sica|music|cantar|som)/i,
    respostas: [
      'Meu único som é o click dos meus pés no chão. 🎵 Quer uma trilha para o seu projeto?',
      'Eu danço quando a mensagem é boa — a m[úu]sica fica por sua conta!'
    ]
  },
  sim: {
    re: /^(sim|isso|claro|com certeza|ok|okay|beleza|fechado)/i,
    respostas: ['Fechado! Mãos à obra.', 'Boa, seguimos assim então.']
  },
  nao: {
    re: /^(n[ãa]o|nunca|n[ãa]o obrigado|negativo)/i,
    respostas: ['Tudo bem, sem pressa. Quer tentar por outro caminho?', 'Sem problema. Me diz o que você prefere.']
  }
};

const IDLE = [
  'Estou aqui, andando devagar. Me chama quando quiser.',
  'Alguma ideia? Eu curto puxar assunto.',
  'Robô ocioso, mas pronto para trabalhar.',
  'Silêncio por aqui… até você dizer alguma coisa.'
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function localBrain(text) {
  const t = String(text || '').trim();
  for (const key of Object.keys(BRAIN)) {
    if (BRAIN[key].re.test(t)) return pick(BRAIN[key].respostas);
  }
  if (t.length < 3) return 'Me conta um pouco mais? 🙂';
  return pick(IDLE);
}

/* ------------------------------------------------------------------ *
 * Cliente do backend de IA
 * ------------------------------------------------------------------ */

/** Extrai a resposta de payloads JSON ({reply|text|content}) ou texto puro. */
function extractReply(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed);
      const candidate = data.reply || data.text || data.content || data.message ||
        (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) ||
        (data.choices && data.choices[0] && data.choices[0].text);
      if (typeof candidate === 'string') return candidate.trim();
      // Anthropic: { content: [{ type: 'text', text: '...' }] }
      if (Array.isArray(candidate)) {
        const parts = candidate
          .map((p) => (typeof p === 'string' ? p : (p && (p.text || p.content)) || ''))
          .filter(Boolean);
        if (parts.length) return parts.join('\n').trim();
      }
    } catch (e) { /* não era JSON: segue como texto */ }
  }
  return trimmed;
}

/* ------------------------------------------------------------------ *
 * Configuração no código (src/ai-config.local.json)
 * ------------------------------------------------------------------ */

let localConfigCache = null;
let localConfigLoaded = false;

/**
 * Carrega (uma vez) a configuração local: chave + URL ficam só em memória.
 * O arquivo é lido com fetch + JSON.parse — nada é executado.
 */
async function loadLocalConfig() {
  if (localConfigLoaded) return localConfigCache;
  localConfigLoaded = true;
  try {
    const url = chrome.runtime.getURL('src/ai-config.local.json');
    const res = await fetch(url);
    if (!res.ok) throw new Error('sem arquivo de configuração');
    const data = await res.json();
    if (data && typeof data === 'object') {
      localConfigCache = {
        enabled: data.enabled !== false,
        mode: String(data.mode || 'openai').toLowerCase(),
        baseUrl: String(data.baseUrl || data.endpoint || '').trim(),
        apiKey: String(data.apiKey || data.key || '').trim(),
        model: String(data.model || '').trim()
      };
    }
  } catch (e) {
    localConfigCache = null;   // arquivo ausente: segue só com o proxy/mini cérebro
  }
  return localConfigCache;
}

/** Estado da configuração local para a UI — NUNCA devolve a chave. */
async function localConfigStatus() {
  const cfg = await loadLocalConfig();
  if (!cfg) return { present: false };
  return {
    present: true,
    enabled: cfg.enabled,
    mode: cfg.mode,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasKey: !!cfg.apiKey
  };
}

/**
 * Liga a IA SOZINHA quando o arquivo de configuração local tem chave.
 * Se o usuário já decidiu no popup/opções (aiUserChoice), a escolha é respeitada.
 */
async function ensureAiAutoEnabled() {
  try {
    const cfg = await chrome.storage.local.get(['aiEnabled', 'aiUserChoice', 'aiUseLocal']);
    if (cfg.aiUseLocal === false) return;        // o usuário desligou o uso do arquivo
    if (cfg.aiUserChoice !== undefined) return;  // decisão explícita no popup/opções
    const local = await loadLocalConfig();
    if (!local || !local.enabled || !local.apiKey || !local.baseUrl) return;
    if (cfg.aiEnabled !== true) await chrome.storage.local.set({ aiEnabled: true });
  } catch (e) { /* nunca derruba o service worker */ }
}

/** Junta base e caminho sem duplicar barra. */
function joinUrl(base, path) {
  const b = String(base || '').replace(/\/+$/, '');
  const p = String(path || '').replace(/^\/+/, '');
  return p ? b + '/' + p : b;
}

/** URL completa do chat: usa como está se já vier pronta. */
function chatUrl(baseUrl, mode) {
  const base = String(baseUrl || '').trim();
  if (!base) return '';
  if (/\/chat\/completions\/?$|\/messages\/?$|\/completions\/?$/.test(base)) return base;
  if (mode === 'anthropic') return joinUrl(base, 'v1/messages');
  return joinUrl(base, 'chat/completions');
}

/* ------------------------------------------------------------------ *
 * Chamadas de rede
 * ------------------------------------------------------------------ */

async function callBackend(cfg, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3000, Number(cfg.aiTimeout) || 20000));
  try {
    const res = await fetch(cfg.aiEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
      throw new Error('HTTP ' + res.status + (detail ? ' — ' + detail : ''));
    }
    const raw = await res.text();
    const reply = extractReply(raw);
    if (!reply) throw new Error('resposta vazia do backend');
    return reply.slice(0, MAX_OUTPUT);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Modo direto: a extensão fala com a API do provedor usando a chave do
 * arquivo de configuração local (nunca gravada no storage).
 */
async function callProvider(local, cfg, args) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3000, Number(cfg.aiTimeout) || 20000));
  const { text, context, personality, maxTokens } = args;

  const url = local.mode === 'proxy'
    ? chatUrl(local.baseUrl, 'proxy')
    : chatUrl(local.baseUrl, local.mode);

  const headers = { 'Content-Type': 'application/json' };
  let body;

  if (local.mode === 'anthropic') {
    headers['x-api-key'] = local.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    const messages = context
      .filter((c) => c.role !== 'system')
      .map((c) => ({ role: c.role === 'assistant' ? 'assistant' : 'user', content: c.text }));
    messages.push({ role: 'user', content: text });
    body = {
      model: local.model || 'claude-3-5-sonnet-latest',
      max_tokens: maxTokens,
      system: personality,
      messages
    };
  } else {
    headers['Authorization'] = 'Bearer ' + local.apiKey;
    const messages = [];
    if (personality) messages.push({ role: 'system', content: personality });
    context.forEach((c) => messages.push({ role: c.role === 'assistant' ? 'assistant' : 'user', content: c.text }));
    messages.push({ role: 'user', content: text });
    body = {
      model: local.model || 'gpt-4o-mini',
      messages,
      max_tokens: maxTokens
    };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
      throw new Error('HTTP ' + res.status + (detail ? ' — ' + detail : ''));
    }
    const raw = await res.text();
    const reply = extractReply(raw);
    if (!reply) throw new Error('resposta vazia da API');
    return reply.slice(0, MAX_OUTPUT);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gera a resposta do Android.
 * Ordem: configuração local no código → endpoint do proxy → mini cérebro local.
 */
async function aiReply(payload) {
  const cfg = await chrome.storage.local.get([
    'aiEndpoint', 'aiPersonality', 'aiTimeout', 'aiMaxTokens', 'aiEnabled', 'aiUseLocal'
  ]);

  const text = String((payload && payload.message) || '').slice(0, MAX_INPUT);
  const context = ((payload && payload.context) || [])
    .slice(-4)
    .map((c) => ({ role: c.role === 'assistant' ? 'assistant' : 'user', text: String(c.text || '').slice(0, 600) }));
  const personality = String(cfg.aiPersonality || DEFAULTS.aiPersonality);
  const args = {
    text,
    context,
    personality,
    maxTokens: Number(cfg.aiMaxTokens || 400)
  };

  const local = (cfg.aiUseLocal !== false) ? await loadLocalConfig() : null;
  const useLocal = !!(local && local.enabled && local.apiKey && local.baseUrl);

  if (!useLocal && !cfg.aiEndpoint) {
    return { ok: true, source: 'local', text: localBrain(text) };
  }

  try {
    if (useLocal) {
      const reply = await callProvider(local, cfg, args);
      return { ok: true, source: 'arquivo', text: reply };
    }
    const reply = await callBackend(cfg, {
      message: text,
      context: context,
      personality: personality,
      maxTokens: args.maxTokens,
      source: (payload && payload.source) || 'assistant'
    });
    return { ok: true, source: 'backend', text: reply };
  } catch (err) {
    const msg = err && err.name === 'AbortError'
      ? 'tempo limite excedido'
      : String((err && err.message) || err);
    // erro amigável: o mini cérebro cobre a falha, mas o motivo volta para a UI
    return { ok: false, error: msg, source: 'erro', text: localBrain(text) };
  }
}

/** Teste de conexão usado pela página de opções. */
async function aiTest() {
  const cfg = await chrome.storage.local.get(['aiEndpoint', 'aiPersonality', 'aiTimeout', 'aiMaxTokens', 'aiUseLocal']);
  const local = (cfg.aiUseLocal !== false) ? await loadLocalConfig() : null;
  const useLocal = !!(local && local.enabled && local.apiKey && local.baseUrl);

  if (!useLocal && !cfg.aiEndpoint) {
    return { ok: false, status: 'desconectado', error: 'nenhuma configuração de IA — usando o mini cérebro local' };
  }

  const started = Date.now();
  try {
    if (useLocal) {
      const reply = await callProvider(local, cfg, {
        text: 'ping',
        context: [],
        personality: String(cfg.aiPersonality || DEFAULTS.aiPersonality),
        maxTokens: 32
      });
      return {
        ok: true, status: 'conectado', ms: Date.now() - started,
        sample: reply.slice(0, 120), source: 'arquivo',
        modelo: local.model || '', url: local.baseUrl
      };
    }
    const reply = await callBackend(cfg, {
      message: 'ping',
      context: [],
      personality: String(cfg.aiPersonality || DEFAULTS.aiPersonality),
      maxTokens: 32,
      source: 'test'
    });
    return { ok: true, status: 'conectado', ms: Date.now() - started, sample: reply.slice(0, 120), source: 'proxy' };
  } catch (err) {
    const msg = err && err.name === 'AbortError'
      ? 'tempo limite excedido'
      : String((err && err.message) || err);
    return { ok: false, status: 'erro', error: msg, ms: Date.now() - started };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return undefined;
  if (msg.type === 'ar-defaults') {
    applyDefaults().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'ar-ai') {
    aiReply(msg.payload).then((r) => sendResponse(r)).catch((e) =>
      sendResponse({ ok: false, error: String(e && e.message ? e.message : e) }));
    return true;
  }
  if (msg.type === 'ar-ai-test') {
    aiTest().then((r) => sendResponse(r)).catch((e) =>
      sendResponse({ ok: false, status: 'erro', error: String(e && e.message ? e.message : e) }));
    return true;
  }
  if (msg.type === 'ar-ai-config') {
    ensureAiAutoEnabled().then(() => localConfigStatus()).then((status) => {
      return chrome.storage.local.get(['aiEnabled']).then((st) => {
        status.aiEnabled = !!st.aiEnabled;
        status.autoEnabled = status.aiEnabled && !!(status.hasKey);
        sendResponse(status);
      });
    }).catch(() => sendResponse({ present: false }));
    return true;
  }
  return undefined;
});

/* Ao acordar o service worker, confere se o arquivo de configuração local
   já pode ligar a IA sozinho (não depende de o popup ser aberto). */
ensureAiAutoEnabled();

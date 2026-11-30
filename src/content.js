/**
 * Robô Android Reativo — content script.
 *
 * 1. Injeta um mascote (Robô Android em SVG articulado) no canto da tela.
 * 2. Observa o DOM e lê a última mensagem do assistente.
 * 3. Detecta a "reação" (humor) da mensagem.
 * 4. Anima o robô conforme a reação e reproduz o texto no balão de fala.
 */
(function () {
  'use strict';

  if (window.__arMascotLoaded) return;
  window.__arMascotLoaded = true;
  const VERSION = '1.2.0';          // compare com o manifest para detectar aba desatualizada
  window.__arMascotVersion = VERSION;

  /* ------------------------------------------------------------------ *
   * Configurações
   * ------------------------------------------------------------------ */

  const DEFAULTS = {
    enabled: true,
    walk: true,          // passeia andando pelo rodapé
    speak: false,        // TTS (voz do navegador)
    ttsRate: 1.05,
    ttsPitch: 1.0,
    ttsVoice: '',
    bubbleWidth: 320,
    scale: 1,
    selector: '',        // seletor CSS da mensagem do assistente (vazio = auto)
    settleMs: 650,       // tempo que o texto precisa ficar parado (streaming)
    hideAfterMs: 9000,   // esconde o balão após a fala
    badge: true,
    interact: true,      // permite arrastar, cutucar e fazer carinho no robô
    sleepAfterMs: 45000, // dorme sozinho após esse tempo sem mensagem (0 = nunca)
    aiEnabled: false,    // respostas inteligentes do Android
    aiMode: 'comentar'   // comentar | responder | ambos
  };

  const S = Object.assign({}, DEFAULTS);

  const REACTIONS = {
    neutral:   { label: 'neutro',      color: '#6b7280', face: 'neutral',   anim: 'nod',      fx: [] },
    happy:     { label: 'alegre',      color: '#f59e0b', face: 'happy',     anim: 'bounce',   fx: [['sparkle', '✦']] },
    excited:   { label: 'empolgado',   color: '#f97316', face: 'excited',   anim: 'jump',     fx: [['confetti', '◆']] },
    love:      { label: 'apaixonado',  color: '#ec4899', face: 'love',      anim: 'heartbeat', fx: [['heart', '♥']] },
    sad:       { label: 'triste',      color: '#3b82f6', face: 'sad',       anim: 'droop',    fx: [['drop', '●']] },
    angry:     { label: 'irritado',    color: '#ef4444', face: 'angry',     anim: 'shake',    fx: [['steam', '▲']] },
    surprised: { label: 'surpreso',    color: '#8b5cf6', face: 'surprised', anim: 'pop',      fx: [['mark', '!']] },
    thinking:  { label: 'pensando',    color: '#6366f1', face: 'thinking',  anim: 'tilt',     fx: [['mark', '…']] },
    confused:  { label: 'confuso',     color: '#a855f7', face: 'confused',  anim: 'wobble',   fx: [['mark', '?']] },
    tired:     { label: 'cansado',     color: '#64748b', face: 'tired',     anim: 'sway',     fx: [['zzz', 'z']] },
    scared:    { label: 'assustado',   color: '#0ea5e9', face: 'scared',    anim: 'tremble',  fx: [['drop', '●']] },
    celebrate: { label: 'comemorando', color: '#10b981', face: 'excited',   anim: 'spin',     fx: [['confetti', '●']] },
    proud:     { label: 'orgulhoso',   color: '#f59e0b', face: 'proud',     anim: 'chest',    fx: [['sparkle', '✦']] },
    sleeping:  { label: 'dormindo',    color: '#64748b', face: 'sleeping',  anim: 'snooze',   fx: [] },
    error:     { label: 'deu ruim',    color: '#ef4444', face: 'angry',     anim: 'glitch',   fx: [['mark', '✕']] }
  };

  /* ------------------------------------------------------------------ *
   * Léxico de detecção de reação (PT-BR + EN)
   * ------------------------------------------------------------------ */

  const LEXICON = {
    happy: ['feliz', 'alegre', 'alegria', 'maravilhoso', 'maravilhosa', 'otimo', 'boa', 'bom', 'perfeito', 'perfeita', 'sucesso', 'concluido', 'feito', 'pronto', 'pronta', 'obrigado', 'obrigada', 'valeu', 'legal', 'show', 'top', 'aprovado', 'funcionou', 'happy', 'glad', 'great', 'awesome', 'perfect', 'thanks', 'thank you', 'done', 'works'],
    excited: ['incrivel', 'fantastico', 'espetacular', 'empolgado', 'empolgada', 'animado', 'animada', 'uau', 'uau!', 'hype', 'insano', 'maluco', 'demais', 'excited', 'amazing', 'incredible', 'yay', 'lets go', 'bora', 'awesome'],
    love: ['amo', 'amar', 'amor', 'carinho', 'carinhoso', 'fofo', 'fofa', 'adoro', 'adorar', 'coracao', 'love', 'adore', 'lovely', 'cute', 'sweet', 'adorei'],
    sad: ['triste', 'tristeza', 'decepcionado', 'decepcionante', 'infeliz', 'dor', 'sofrimento', 'chateado', 'chateada', 'arrependido', 'culpa', 'sad', 'sorry', 'unfortunately', 'disappointed', 'regret', 'depressing', 'sinto muito'],
    angry: ['irritado', 'irritada', 'raiva', 'odio', 'furioso', 'furiosa', 'irritante', 'odeio', 'odeia', 'revoltado', 'nervoso', 'angry', 'hate', 'annoying', 'frustrated', 'furious', 'mad', 'irritado com'],
    surprised: ['inesperado', 'surpreso', 'surpresa', 'chocado', 'chocada', 'whoa', 'surprising', 'surprised', 'wow', 'really', 'será que', 'sera que'],
    thinking: ['talvez', 'pensando', 'pensar', 'vou verificar', 'verificando', 'analisando', 'considerando', 'deixa eu', 'provavelmente', 'parece que', 'thinking', 'let me check', 'checking', 'analyzing', 'considering', 'maybe', 'perhaps', 'hmm', 'seems', 'probably', 'analisando isso'],
    confused: ['confuso', 'confusa', 'duvida', 'nao sei', 'como assim', 'estranho', 'estranha', 'perplexo', 'confused', 'unclear', 'not sure', 'why', 'huh'],
    tired: ['cansado', 'cansada', 'exausto', 'exausta', 'tedioso', 'tediosa', 'demorado', 'demorou', 'cansar', 'tired', 'exhausted', 'bored', 'tedious', 'so tired', 'sem forca'],
    scared: ['medo', 'assustado', 'assustada', 'panico', 'perigo', 'cuidado', 'alerta', 'scared', 'afraid', 'danger', 'panic', 'warning', 'careful', 'atencao'],
    celebrate: ['parabens', 'parabéns', 'congratulo', 'congratulacoes', 'comemorar', 'vitoria', 'celebrar', 'celebrate', 'congrats', 'congratulations', 'victory', 'hooray', 'we did it', 'finalmente'],
    proud: ['orgulho', 'orgulhoso', 'orgulhosa', 'orgulhooso', 'conquistei', 'proud', 'accomplished', 'nailed it', 'orgulho de'],
    sleeping: ['dormir', 'dormindo', 'dorme', 'dormiu', 'sonolento', 'sonolenta', 'soneca', 'cochilar', 'cochilo', 'boa noite', 'bom sono', 'bons sonhos', 'sonhos', 'ate amanha', 'sleep', 'sleeping', 'asleep', 'sleepy', 'goodnight', 'good night', 'bedtime', 'zzz'],
    error: ['erro', 'falha', 'falhou', 'nao funcionou', 'quebrou', 'problema', 'bug', 'exception', 'error', 'failed', 'failure', 'broken', "didn't work", "doesn't work", 'crashou', 'consegui corrigir']
  };

  const EMOJI = {
    '\u{1F600}': 'happy', '\u{1F603}': 'happy', '\u{1F604}': 'happy', '\u{1F601}': 'happy',
    '\u{1F60A}': 'happy', '\u{1F642}': 'happy', '\u{1F60C}': 'happy', '\u{1F97A}': 'love',
    '\u{1F60D}': 'love', '\u{1F618}': 'love', '\u{1F617}': 'love', '\u{1F60B}': 'love',
    '\u{2764}': 'love', '\u{1F9E1}': 'love', '\u{1F494}': 'love', '\u{1F495}': 'love',
    '\u{1F62D}': 'sad', '\u{1F622}': 'sad', '\u{1F61E}': 'sad', '\u{1F614}': 'sad',
    '\u{1F63F}': 'sad', '\u{1F494}': 'sad', '\u{1F621}': 'angry', '\u{1F92C}': 'angry',
    '\u{1F620}': 'angry', '\u{1F624}': 'angry', '\u{1F4A2}': 'angry',
    '\u{1F62E}': 'surprised', '\u{1F632}': 'surprised', '\u{1F92F}': 'surprised',
    '\u{1F631}': 'scared', '\u{1F628}': 'scared', '\u{1F630}': 'scared',
    '\u{1F633}': 'surprised', '\u{1F6A8}': 'scared',
    '\u{1F914}': 'thinking', '\u{1F928}': 'confused', '\u{1F615}': 'confused',
    '\u{1F971}': 'tired', '\u{1F62A}': 'sleeping', '\u{1F634}': 'sleeping', '\u{1F4A4}': 'sleeping',
    '\u{1F389}': 'celebrate', '\u{1F38A}': 'celebrate', '\u{1F973}': 'celebrate',
    '\u{1F3AF}': 'celebrate', '\u{1F44F}': 'celebrate', '\u{1F64C}': 'celebrate',
    '\u{1F525}': 'excited', '\u{1F4AA}': 'excited', '\u{2728}': 'excited',
    '\u{26A1}': 'excited', '\u{1F680}': 'excited', '\u{1F388}': 'excited',
    '\u{2705}': 'happy', '\u{1F44D}': 'happy', '\u{1F64F}': 'happy',
    '\u{274C}': 'error', '\u{26D4}': 'error', '\u{1F6D1}': 'error',
    '\u{1F6A8}': 'scared', '\u{26A0}': 'scared'
  };

  const strip = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const LEX_NORM = {};
  for (const key of Object.keys(LEXICON)) {
    LEX_NORM[key] = LEXICON[key].map(strip);
  }

  /** Detecta a reação predominante de uma mensagem. */
  function detectReaction(raw) {
    const text = raw || '';
    const norm = strip(text);
    const score = {};
    const bump = (k, v) => { score[k] = (score[k] || 0) + v; };

    for (const key of Object.keys(LEX_NORM)) {
      for (const word of LEX_NORM[key]) {
        if (!word) continue;
        let from = 0, hits = 0;
        while (hits < 3) {
          const at = norm.indexOf(word, from);
          if (at === -1) break;
          hits++;
          from = at + word.length;
        }
        if (hits) bump(key, hits * (1 + word.length / 40));
      }
    }

    for (const ch of text) {
      const e = EMOJI[ch];
      if (e) bump(e, 3.2);
    }

    // pontuação da própria mensagem
    const excl = (text.match(/!/g) || []).length;
    const dots = (text.match(/\.{3}|…/g) || []).length;
    const letters = text.replace(/[^\p{L}]/gu, '');
    if (excl >= 2) bump('excited', excl * 0.5);
    if (dots >= 1) bump('tired', dots * 0.4);
    if (letters.length >= 12 && letters === letters.toUpperCase()) bump('excited', 1.6);

    let best = 'neutral', bestScore = 0;
    for (const k of Object.keys(score)) {
      if (score[k] > bestScore) { best = k; bestScore = score[k]; }
    }
    return { id: best, score: bestScore };
  }

  /* ------------------------------------------------------------------ *
   * Limpeza de texto (markdown -> texto puro)
   * ------------------------------------------------------------------ */

  function cleanText(t) {
    return String(t || '')
      .replace(/```[\s\S]*?```/g, ' [código] ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(^|[^*])(\*|_)([^*_]+)\2/g, '$1$3')
      .replace(/^\s*[-*+]\s+/gm, '• ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* ------------------------------------------------------------------ *
   * DOM: robô + balão
   * ------------------------------------------------------------------ */

  const STAR = 'M0 -8 L2.6 -2.6 L8 0 L2.6 2.6 L0 8 L-2.6 2.6 L-8 0 L-2.6 -2.6 Z';
  const HEART = 'M0 6.5 C-6.5 1.5 -8 -3.5 -4.5 -6 C-1.8 -7.8 0 -5.5 0 -3.6 C0 -5.5 1.8 -7.8 4.5 -6 C8 -3.5 6.5 1.5 0 6.5 Z';

  const EYE = (cx, cy, r) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '"/>';
  const ARC = (d) => '<path d="' + d + '"/>';

  const ROBOT_SVG = [
    '<svg class="ar-svg" viewBox="0 0 207 243" xmlns="http://www.w3.org/2000/svg" data-face="neutral" aria-hidden="true">',
    '  <g class="ar-legs">',
    '    <g class="ar-leg ar-leg-l"><rect class="ar-limb" x="65" y="180" width="28" height="58" rx="11"/></g>',
    '    <g class="ar-leg ar-leg-r"><rect class="ar-limb" x="114" y="180" width="28" height="58" rx="11"/></g>',
    '  </g>',
    '  <g class="ar-arms">',
    '    <g class="ar-arm ar-arm-l"><rect class="ar-limb" x="6" y="82" width="27" height="82" rx="13.5"/></g>',
    '    <g class="ar-arm ar-arm-r"><rect class="ar-limb" x="174" y="82" width="27" height="82" rx="13.5"/></g>',
    '  </g>',
    '  <g class="ar-body"><path d="M40 78 H166 V176 A14 14 0 0 1 152 190 H54 A14 14 0 0 1 40 176 Z"/></g>',
    '  <g class="ar-head">',
    '  <g class="ar-antennas">',
    '    <path class="ar-ant ar-ant-l" d="M61 2 L73 26"/>',
    '    <path class="ar-ant ar-ant-r" d="M146 2 L134 26"/>',
    '  </g>',
    '    <path class="ar-head-shape" d="M40 75 A63 57 0 0 1 166 75 Z"/>',
    '    <g class="ar-face ar-face-neutral"><g class="ar-eyes">', EYE(73.5, 48, 5.4), EYE(132.5, 48, 5.4), '</g></g>',
    '    <g class="ar-face ar-face-happy"><g class="ar-eyes">',
    '      ', ARC('M67.5 51.5 q6 -7 12 0'), ARC('M126.5 51.5 q6 -7 12 0'),
    '    </g></g>',
    '    <g class="ar-face ar-face-excited"><g class="ar-eyes">',
    '      <path class="ar-star" transform="translate(73.5,47) scale(1.05)" d="', STAR, '"/>',
    '      <path class="ar-star" transform="translate(132.5,47) scale(1.05)" d="', STAR, '"/>',
    '    </g></g>',
    '    <g class="ar-face ar-face-love"><g class="ar-eyes">',
    '      <path class="ar-heart" transform="translate(73.5,45) scale(1.25)" d="', HEART, '"/>',
    '      <path class="ar-heart" transform="translate(132.5,45) scale(1.25)" d="', HEART, '"/>',
    '    </g></g>',
    '    <g class="ar-face ar-face-sad"><g class="ar-eyes">',
    '      ', ARC('M67.5 45 q6 7 12 0'), ARC('M126.5 45 q6 7 12 0'),
    '    </g></g>',
    '    <g class="ar-face ar-face-angry"><g class="ar-eyes">',
    '      ', ARC('M67 43 l13 9'), ARC('M140 43 l-13 9'),
    '    </g></g>',
    '    <g class="ar-face ar-face-surprised"><g class="ar-eyes">',
    '      ', EYE(73.5, 47, 8), '<circle class="ar-pupil" cx="73.5" cy="49" r="3.4"/>',
    '      ', EYE(132.5, 47, 8), '<circle class="ar-pupil" cx="132.5" cy="49" r="3.4"/>',
    '    </g></g>',
    '    <g class="ar-face ar-face-thinking"><g class="ar-eyes">',
    '      ', EYE(73.5, 43, 5.4), EYE(132.5, 48, 5.4),
    '    </g></g>',
    '    <g class="ar-face ar-face-confused"><g class="ar-eyes">',
    '      ', EYE(72, 49, 4), EYE(133, 44, 6.4),
    '    </g></g>',
    '    <g class="ar-face ar-face-tired"><g class="ar-eyes">',
    '      <rect class="ar-eye-bar" x="67" y="46.2" width="13" height="3.6" rx="1.8"/>',
    '      <rect class="ar-eye-bar" x="126" y="46.2" width="13" height="3.6" rx="1.8"/>',
    '    </g></g>',
    '    <g class="ar-face ar-face-scared"><g class="ar-eyes">',
    '      ', EYE(73.5, 46, 8), '<circle class="ar-pupil" cx="73.5" cy="48" r="3.6"/>',
    '      ', EYE(132.5, 46, 8), '<circle class="ar-pupil" cx="132.5" cy="48" r="3.6"/>',
    '    </g></g>',
    '    <g class="ar-face ar-face-proud"><g class="ar-eyes">',
    '      ', EYE(73.5, 45, 5.4), EYE(132.5, 45, 5.4),
    '    </g></g>',
    '    <g class="ar-face ar-face-sleeping"><g class="ar-eyes">', ARC('M66 50 h14'), ARC('M126 50 h14'), '</g></g>',
    '  </g>',
    '</svg>'
  ].join('');

  let root, actor, robot, svg, phys, lift, shadowEl, bubble, badge, badgeLabel, bubbleText, fx, hideTimer;
  let chatLog, chatForm, chatInput;

  function buildDom() {
    root = document.createElement('div');
    root.id = 'ar-root';

    actor = document.createElement('div');
    actor.className = 'ar-actor';

    fx = document.createElement('div');
    fx.className = 'ar-fx';

    const shadow = document.createElement('div');
    shadow.className = 'ar-shadow';

    bubble = document.createElement('div');
    bubble.className = 'ar-bubble';
    bubble.innerHTML =
      '<div class="ar-bubble-head">' +
      '<span class="ar-badge"><span class="ar-dot"></span><span class="ar-badge-text">neutro</span></span>' +
      '<button class="ar-close" type="button" title="Fechar">&times;</button>' +
      '</div>' +
      '<div class="ar-text"></div>' +
      '<div class="ar-log"></div>' +
      '<form class="ar-form">' +
      '<input class="ar-input" type="text" placeholder="fale com o robô…" autocomplete="off">' +
      '<button class="ar-send" type="submit" title="Enviar">&#10148;</button>' +
      '</form>';
    badge = bubble.querySelector('.ar-badge');
    badgeLabel = bubble.querySelector('.ar-badge-text');
    bubbleText = bubble.querySelector('.ar-text');
    chatLog = bubble.querySelector('.ar-log');
    chatForm = bubble.querySelector('.ar-form');
    chatInput = bubble.querySelector('.ar-input');
    bubble.querySelector('.ar-close').addEventListener('click', () => hideBubble());
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = chatInput.value.trim();
      if (!value) return;
      chatInput.value = '';
      robotReply(value, true);
    });

    robot = document.createElement('div');
    robot.className = 'ar-robot';
    robot.innerHTML = '<div class="ar-phys">' + ROBOT_SVG + '</div>';
    svg = robot.querySelector('.ar-svg');
    phys = robot.querySelector('.ar-phys');

    // "lift" carrega robô, balão e partículas: sobe e desce com a física (a sombra fica no chão)
    lift = document.createElement('div');
    lift.className = 'ar-lift';
    lift.appendChild(fx);
    lift.appendChild(bubble);
    lift.appendChild(robot);
    shadowEl = shadow;

    actor.appendChild(shadow);
    actor.appendChild(lift);
    root.appendChild(actor);
    document.documentElement.appendChild(root);

    bindInteraction();
    applySettings();
  }

  function applySettings() {
    if (!root) return;
    root.style.display = S.enabled ? '' : 'none';
    bubble.style.width = Math.max(200, S.bubbleWidth) + 'px';
    robot.style.width = Math.round(120 * S.scale) + 'px';
    robot.style.left = Math.round(80 - 60 * S.scale) + 'px';
    actor.style.width = Math.round(160 * S.scale) + 'px';
    fx.style.width = actor.style.width;
    fx.style.left = robot.style.left;
    const shadow = actor.querySelector('.ar-shadow');
    if (shadow) shadow.style.width = Math.round(96 * S.scale) + 'px';
    // o campo de conversa só aparece quando a IA está ligada
    if (chatForm) chatForm.style.display = S.aiEnabled ? 'flex' : 'none';
    if (chatLog) chatLog.style.display = chatLog.children.length ? 'block' : 'none';
    robot.style.pointerEvents = S.interact ? 'auto' : 'none';
  }

  /* ------------------------------------------------------------------ *
   * Física, caminhada e interação
   * ------------------------------------------------------------------ */

  const GRAVITY = 2400;          // px/s²
  const STRETCH_DUR = 1.4;       // espreguiçada / bocejo (s)

  const walk = { pos: 0, goal: null, last: 0, phase: 0, speed: 76, pauseUntil: 0 };

  // estado físico: posição vertical, velocidades e molas (squash/stretch, inclinação, antenas...)
  const P = {
    vx: 0, y: 0, vy: 0, grounded: true, dragging: false, stunUntil: 0,
    sx: 1, sxV: 0, sy: 1, syV: 0,
    tilt: 0, tiltV: 0, head: 0, headV: 0,
    antL: 0, antLV: 0, antR: 0, antRV: 0,
    armL: 0, armLV: 0, armR: 0, armRV: 0,
    legL: 0, legLV: 0, legR: 0, legRV: 0,
    spin: 0, spinning: false,
    ex: 0, ey: 0, ax: 0, prevVx: 0,
    waveT: 0, waveDur: 1.4, stretchT: 0, talkUntil: 0,
    nextFidget: Date.now() + 6000,
    wander: { x: 0, y: 0, until: 0 }
  };
  const pointer = { x: -1, y: -1, at: 0 };
  let drag = null;
  let dragSamples = [];
  let saying = false;
  let faceToken = 0;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function spring(key, target, k, c, dt) {
    const vk = key + 'V';
    P[vk] += ((target - P[key]) * k - P[vk] * c) * dt;
    P[key] += P[vk] * dt;
  }

  function bounds() {
    const w = Math.round(160 * S.scale);
    return { min: 4, max: Math.max(4, window.innerWidth - w - 8) };
  }

  function homeX() {
    const b = bounds();
    return b.max - 20;
  }

  function pickGoal() {
    const b = bounds();
    walk.goal = Math.round(b.min + Math.random() * (b.max - b.min));
    walk.pauseUntil = Date.now() + 1400 + Math.random() * 2200;
  }

  function floorY() { return window.innerHeight - 4; }
  function maxY() { return Math.max(0, window.innerHeight - Math.round(141 * S.scale) - 24); }

  /* ---- ações físicas ---- */

  function hop(v) {
    if (!P.grounded || P.dragging) return;
    P.vy = v;
    P.grounded = false;
    P.sy = 0.84; P.sx = 1.1; P.syV = 0; P.sxV = 0;   // agacha rápido e estica no ar
  }

  function dust(n, impact) {
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      const d = document.createElement('span');
      d.className = 'ar-dust';
      d.style.left = (80 + dir * (14 + Math.random() * 18)) + 'px';
      d.style.setProperty('--ar-dx', (dir * (12 + Math.random() * Math.min(46, impact / 28))).toFixed(0) + 'px');
      d.style.setProperty('--ar-s', (0.7 + Math.random() * 0.8).toFixed(2));
      actor.appendChild(d);
      setTimeout(() => d.remove(), 720);
    }
  }

  function land(impact) {
    const s = clamp(impact / 2600, 0, 0.34);
    P.sy = 1 - s; P.sx = 1 + s * 0.8; P.syV = 0; P.sxV = 0;   // achata e volta elástico
    if (impact > 160) dust(Math.min(8, 2 + Math.round(impact / 260)), impact);
    P.spinning = false; P.spin = 0;
    if (impact > 1050) stun(1700);
  }

  function stun(ms) {
    P.stunUntil = Date.now() + ms;
    tempFace('confused', ms);
    playReaction('confused');
    spawnFx('confused');
    say('confused', pick(['Uf... caí!', 'Ai, minha cabeça!', 'Tudo girando...']), 1800);
  }

  function tempFace(face, ms) {
    setFace(face);
    const t = ++faceToken;
    setTimeout(() => { if (t === faceToken && !sleeping && !P.dragging) setFace('neutral'); }, ms);
  }

  /** Falinha curta (não interrompe uma mensagem real que esteja no balão). */
  function say(reaction, text, ms) {
    if (typeTimer || (bubble.classList.contains('ar-visible') && !saying)) return false;
    saying = true;
    showBubble(reaction, text);
    bubbleText.textContent = text;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideBubble, ms || 1800);
    P.talkUntil = Date.now() + Math.min(1600, 260 + text.length * 55);
    return true;
  }

  /* ---- reações a toques ---- */

  const POKES = [
    ['surprised', 'Ei!'], ['happy', 'Oi! 👋'], ['happy', 'Hehe, cócegas!'],
    ['excited', 'Opa!'], ['surprised', 'Quem chamou?']
  ];
  const ANNOYED = ['Para com isso!', 'Chega de cutucar!', 'Ei, isso incomoda!'];
  const clicks = [];

  function poke() {
    const now = Date.now();
    clicks.push(now);
    while (clicks.length && now - clicks[0] > 2500) clicks.shift();
    armIdle();
    if (sleeping) {
      setSleeping(false);
      P.stretchT = 0;
      hop(620);
      tempFace('surprised', 1400);
      spawnFx('surprised');
      say('surprised', 'Hã? Eu estava dormindo...', 2200);
      return;
    }
    if (clicks.length >= 5) {
      clicks.length = 0;
      hop(520);
      tempFace('angry', 1800);
      spawnFx('angry');
      say('angry', pick(ANNOYED), 1800);
      return;
    }
    const pk = pick(POKES);
    hop(430 + Math.random() * 120);
    tempFace(REACTIONS[pk[0]].face, 1300);
    spawnFx(pk[0]);
    say(pk[0], pk[1], 1500);
  }

  function flip() {
    armIdle();
    if (sleeping) { poke(); return; }
    clicks.length = 0;
    hop(860);
    P.spinning = true; P.spin = 0;
    tempFace('excited', 1400);
    spawnFx('celebrate');
    say('celebrate', pick(['Uhuu!', 'Olha essa!', 'Giro perfeito!']), 1300);
  }

  function pet() {
    armIdle();
    if (sleeping) { setSleeping(false); P.stretchT = 0; }
    tempFace('love', 2800);
    spawnFx('love');
    say('love', pick(['Aaaw 💕', 'Gostei disso!', 'Hihi, que carinho']), 2200);
  }

  function startDrag() {
    P.dragging = true;
    actor.classList.add('ar-dragging');
    clearTimeout(idleTimer);
    if (sleeping) { setSleeping(false); P.stretchT = 0; }
    P.stretchT = 0; P.waveT = 0;
    P.vx = 0; P.vy = 0; P.grounded = false;
    P.spinning = false; P.spin = 0;
    dragSamples = [];
    faceToken++;
    setFace('scared');
  }

  function releaseDrag() {
    P.dragging = false;
    actor.classList.remove('ar-dragging');
    let vx = 0, vy = 0;
    if (dragSamples.length > 1) {
      const a = dragSamples[0], z = dragSamples[dragSamples.length - 1];
      const dtS = (z.t - a.t) / 1000;
      if (dtS > 0.02) { vx = (z.x - a.x) / dtS; vy = (z.y - a.y) / dtS; }
    }
    P.vx = clamp(vx, -2200, 2200);
    P.vy = clamp(vy, -2400, 2400);
    P.grounded = P.y <= 0.5 && Math.abs(P.vy) < 30;
    if (P.grounded) { P.y = 0; P.vy = 0; }
    tempFace('surprised', 900);
    armIdle();
  }

  function bindInteraction() {
    let pressTimer = null;
    let singleTimer = null;

    robot.addEventListener('contextmenu', (e) => e.preventDefault());

    robot.addEventListener('pointerdown', (e) => {
      if (!S.interact || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      try { robot.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      drag = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, long: false,
        gx: e.clientX - walk.pos, gy: (floorY() - e.clientY) - P.y
      };
      pressTimer = setTimeout(() => {
        if (drag && !drag.moved) { drag.long = true; pet(); }
      }, 650);
    });

    robot.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 7) {
        drag.moved = true;
        clearTimeout(pressTimer);
        startDrag();
      }
      if (drag.moved) {
        drag.tx = e.clientX - drag.gx;
        drag.ty = (floorY() - e.clientY) - drag.gy;
      }
    });

    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      clearTimeout(pressTimer);
      const d = drag;
      drag = null;
      try { robot.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (d.moved) { releaseDrag(); return; }
      if (d.long) return;
      if (singleTimer) {                 // segundo clique rápido = giro no ar
        clearTimeout(singleTimer);
        singleTimer = null;
        flip();
        return;
      }
      singleTimer = setTimeout(() => { singleTimer = null; poke(); }, 240);
    };
    robot.addEventListener('pointerup', end);
    robot.addEventListener('pointercancel', end);

    robot.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || !S.interact) return;
      if (!sleeping && P.grounded && !P.dragging && P.waveT <= 0 && P.stretchT <= 0) {
        P.waveT = P.waveDur = 1.4;
        tempFace('happy', 1400);
      }
    });

    window.addEventListener('pointermove', (e) => {
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = Date.now();
    }, { passive: true, capture: true });
  }

  /* ---- laço principal ---- */

  function tick(ts) {
    requestAnimationFrame(tick);
    if (!root) return;

    const dt = Math.min(0.033, (ts - walk.last) / 1000 || 0);
    walk.last = ts;
    if (!dt) return;
    const now = Date.now();
    const b = bounds();

    if (P.dragging && drag && drag.tx !== undefined) {
      // segurado: segue o cursor com um pequeno atraso elástico
      const ox = walk.pos, oy = P.y;
      const f = Math.min(1, 26 * dt);
      walk.pos += (clamp(drag.tx, b.min, b.max) - walk.pos) * f;
      P.y += (clamp(drag.ty, 0, maxY()) - P.y) * f;
      P.vx = (walk.pos - ox) / dt;
      P.vy = (P.y - oy) / dt;
      dragSamples.push({ t: ts, x: walk.pos, y: P.y });
      while (dragSamples.length > 2 && ts - dragSamples[0].t > 120) dragSamples.shift();
    } else if (!P.grounded) {
      // voo livre: gravidade, paredes e quique
      P.vy -= GRAVITY * dt;
      P.y += P.vy * dt;
      walk.pos += P.vx * dt;
      P.vx *= Math.max(0, 1 - 0.35 * dt);
      if (walk.pos < b.min) { walk.pos = b.min; P.vx = Math.abs(P.vx) * 0.55; P.sx = 0.9; }
      if (walk.pos > b.max) { walk.pos = b.max; P.vx = -Math.abs(P.vx) * 0.55; P.sx = 0.9; }
      const top = maxY();
      if (P.y > top) { P.y = top; P.vy = -Math.abs(P.vy) * 0.3; }
      if (P.y <= 0) {
        const impact = -P.vy;
        P.y = 0;
        land(impact);
        P.vx *= 0.8;
        if (impact > 300) P.vy = impact * 0.3;      // quica
        else { P.vy = 0; P.grounded = true; }
      }
    } else {
      // no chão: caminhada com aceleração e desaceleração suaves
      const still = sleeping || now < P.stunUntil;
      if (still) walk.goal = walk.pos;
      else if (!S.walk) walk.goal = homeX();
      else if (walk.goal === null) pickGoal();
      else if (Math.abs(walk.pos - walk.goal) < 2 && now > walk.pauseUntil) pickGoal();

      const dxg = (walk.goal === null ? walk.pos : walk.goal) - walk.pos;
      let desired = Math.abs(dxg) < 1.5 ? 0 : Math.sign(dxg) * walk.speed * Math.min(1, Math.abs(dxg) / 55 + 0.25);
      if (still) desired = 0;
      const rate = Math.abs(P.vx) > walk.speed * 1.4 ? 3.2 : 7;   // arremessado: desliza mais
      P.vx += (desired - P.vx) * Math.min(1, rate * dt);
      if (desired === 0 && Math.abs(P.vx) < 0.5) P.vx = 0;
      walk.pos += P.vx * dt;
      if (walk.pos < b.min) { walk.pos = b.min; P.vx = Math.abs(P.vx) * 0.4; }
      if (walk.pos > b.max) { walk.pos = b.max; P.vx = -Math.abs(P.vx) * 0.4; }
    }

    // aceleração suavizada alimenta o movimento secundário (antenas, cabeça, braços)
    P.ax += (((P.vx - P.prevVx) / dt) - P.ax) * Math.min(1, 10 * dt);
    P.prevVx = P.vx;

    const air = P.y > 1 || !P.grounded || P.dragging;
    const moving = air ? 0 : Math.min(1, Math.abs(P.vx) / 22);
    if (!air) walk.phase += (P.vx * dt / 92) * Math.PI * 2;
    const swing = Math.sin(walk.phase);
    const swing2 = Math.sin(walk.phase * 2);

    // espreguiçada (acordar / ociosidade) e aceno (mouse passando por cima)
    let stretchA = 0, waveA = 0;
    if (P.stretchT > 0 && !air) {
      P.stretchT -= dt;
      stretchA = Math.sin(clamp(1 - P.stretchT / STRETCH_DUR, 0, 1) * Math.PI);
    }
    if (P.waveT > 0 && !air) {
      P.waveT -= dt;
      const p = clamp(1 - P.waveT / P.waveDur, 0, 1);
      waveA = Math.min(1, 5 * p, 5 * (1 - p));
    }

    // alvos dos membros
    let legLT, legRT, armLT, armRT, tiltT;
    if (air) {
      const pend = clamp(P.vx * 0.006 + P.ax * 0.004, -30, 30);   // pêndulo: pernas ficam para trás
      const spread = P.dragging ? 6 : 16;
      const up = P.dragging ? 28 : 55 + clamp(-P.vy * 0.02, -25, 25);
      legLT = spread + pend; legRT = -spread + pend;
      armLT = up + pend * 0.5; armRT = -up + pend * 0.5;
      tiltT = P.dragging ? clamp(P.vx * 0.012 + P.ax * 0.003, -28, 28) : clamp(P.vx * 0.008, -20, 20);
    } else {
      legLT = swing * 20 * moving; legRT = -swing * 20 * moving;
      const drift = clamp(P.ax * 0.003, -12, 12);
      armLT = -swing * 9 * moving + drift; armRT = swing * 9 * moving + drift;
      tiltT = clamp(P.vx / walk.speed * 3.5, -9, 9) + clamp(P.ax * 0.004, -5, 5);
    }
    if (stretchA > 0) { armLT = 160 * stretchA; armRT = -160 * stretchA; }
    if (waveA > 0) armRT = -135 * waveA + Math.sin(ts * 0.02) * 14 * waveA;

    const stiff = air ? [140, 9] : [420, 26];
    spring('legL', legLT, stiff[0], stiff[1], dt);
    spring('legR', legRT, stiff[0], stiff[1], dt);
    spring('armL', armLT, stiff[0] * 0.7, stiff[1] * 0.8, dt);
    spring('armR', armRT, stiff[0] * 0.7, stiff[1] * 0.8, dt);
    spring('tilt', tiltT, 120, 11, dt);

    // squash & stretch: estica em velocidade vertical, comprime ao pousar
    const st = air ? clamp(Math.abs(P.vy) / 3200, 0, 0.12) : 0;
    spring('sx', 1 - st * 0.6 - stretchA * 0.02, 260, 12, dt);
    spring('sy', 1 + st + stretchA * 0.06, 260, 12, dt);

    // olhar: segue o cursor; sem cursor, passeia os olhos
    let lookX = 0, lookY = 0, lookRot = 0;
    if (!sleeping && !P.dragging) {
      if (pointer.x >= 0 && now - pointer.at < 6000) {
        const r = robot.getBoundingClientRect();
        const dx = pointer.x - (r.left + r.width / 2);
        const dy = pointer.y - (r.top + r.height * 0.3);
        const dist = Math.hypot(dx, dy) || 1;
        const m = Math.min(1, dist / 220);
        lookX = dx / dist * m * 5.5;
        lookY = dy / dist * m * 3.2;
        lookRot = clamp(dx / 600, -1, 1) * 5;
      } else {
        if (now > P.wander.until) {
          P.wander = { x: (Math.random() * 2 - 1) * 4.5, y: (Math.random() * 2 - 1) * 2.2, until: now + 1800 + Math.random() * 3200 };
        }
        lookX = P.wander.x; lookY = P.wander.y; lookRot = P.wander.x * 0.5;
      }
    }
    const lf = Math.min(1, 14 * dt);
    P.ex += (lookX - P.ex) * lf;
    P.ey += (lookY - P.ey) * lf;

    // cabeça e antenas: molas frouxas que "atrasam" em relação ao corpo
    spring('head', lookRot + clamp(-P.ax * 0.002, -6, 6), 180, 14, dt);
    const antT = -(P.ax * 0.011 + P.vx * 0.01);
    spring('antL', clamp(antT, -32, 32) + Math.sin(ts * 0.0021) * 1.6, 210, 5, dt);
    spring('antR', clamp(antT, -32, 32) + Math.sin(ts * 0.0017 + 1) * 1.6, 190, 5, dt);

    // "boca" (fenda cabeça/tronco): bocejo ou fala curta quando não há digitação
    if (!typeTimer) {
      let g = 0;
      if (stretchA > 0) g = 12 * stretchA;
      else if (now < P.talkUntil) g = Math.max(0, 5 + Math.sin(ts * 0.045) * 4 + Math.random() * 3);
      setMouth(g);
    }

    // pequenos cacoetes quando parado e acordado
    if (now > P.nextFidget) {
      P.nextFidget = now + 7000 + Math.random() * 9000;
      if (!sleeping && !air && Math.abs(P.vx) < 6 && !typeTimer && !saying && now > P.stunUntil && !P.dragging) {
        const roll = Math.random();
        if (roll < 0.4) P.stretchT = STRETCH_DUR;
        else if (roll < 0.75) hop(300);
        else { P.waveT = P.waveDur = 1.4; }
      }
    }

    // giro no ar
    let spinDeg = 0;
    if (P.spinning) {
      P.spin += (Math.PI * 2 / 0.6) * dt;
      if (P.spin >= Math.PI * 2) { P.spinning = false; P.spin = 0; }
      spinDeg = P.spin * 180 / Math.PI;
    }

    // aplica
    svg.style.setProperty('--ar-leg-l', P.legL.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-leg-r', P.legR.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-arm-l', P.armL.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-arm-r', P.armR.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-ant-l', P.antL.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-ant-r', P.antR.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-head-rot', P.head.toFixed(2) + 'deg');
    svg.style.setProperty('--ar-ex', P.ex.toFixed(2));
    svg.style.setProperty('--ar-ey', P.ey.toFixed(2));

    const bob = air ? 0 : -Math.abs(swing2) * 3.4 * moving;
    svg.style.transform = 'translateY(' + bob.toFixed(2) + 'px)' + (spinDeg ? ' rotate(' + spinDeg.toFixed(1) + 'deg)' : '');
    phys.style.transform = 'rotate(' + P.tilt.toFixed(2) + 'deg) scale(' + P.sx.toFixed(3) + ',' + P.sy.toFixed(3) + ')';
    lift.style.transform = 'translateY(' + (-P.y).toFixed(1) + 'px)';
    actor.style.transform = 'translateX(' + walk.pos.toFixed(1) + 'px)';

    const sh = 1 / (1 + P.y / 220);
    shadowEl.style.transform = 'translateX(-50%) scale(' + sh.toFixed(3) + ')';
    shadowEl.style.opacity = (0.3 + 0.7 * sh).toFixed(2);

    // mantém o balão dentro da viewport
    const flip = walk.pos + 80 * S.scale + S.bubbleWidth / 2 > window.innerWidth - 8;
    bubble.classList.toggle('ar-left', flip);
  }

  /* ------------------------------------------------------------------ *
   * Balão, digitação e voz
   * ------------------------------------------------------------------ */

  let typeTimer = null;
  let typeResolve = null;

  function hideBubble() {
    clearTimeout(hideTimer);
    bubble.classList.remove('ar-visible', 'ar-typing');
    saying = false;
  }

  function showBubble(reaction, text) {
    const r = REACTIONS[reaction] || REACTIONS.neutral;
    badge.style.color = r.color;
    badge.style.background = r.color + '1f';
    badgeLabel.textContent = r.label;
    badge.style.display = S.badge ? '' : 'none';
    bubble.classList.add('ar-visible');
    clearTimeout(hideTimer);
    if (S.hideAfterMs > 0) {
      hideTimer = setTimeout(hideBubble, S.hideAfterMs);
    }
  }

  /** A "boca" do robô é a fenda entre a cabeça e o tronco: a cabeça sobe e inclina ao falar. */
  function setMouth(v) {
    if (svg) svg.style.setProperty('--ar-gap', v.toFixed(1));
  }

  function mouthFor(ch) {
    if (/[aáàâãäoóôõ]/i.test(ch)) return 9 + Math.random() * 3;
    if (/[eéêèiíuúü]/i.test(ch)) return 6 + Math.random() * 3;
    if (/[\s.,;:!?…\n•]/.test(ch)) return 0;
    return 2.5 + Math.random() * 3;
  }

  function typeText(text, done) {
    clearInterval(typeTimer);
    if (typeResolve) { const prev = typeResolve; typeResolve = null; prev(); }
    bubbleText.textContent = '';
    bubble.classList.add('ar-typing');
    svg.classList.add('is-speaking');

    const full = text.length > 900 ? text.slice(0, 900) + '…' : text;
    if (!full) {
      bubble.classList.remove('ar-typing');
      svg.classList.remove('is-speaking');
      setMouth(0);
      done && done();
      return;
    }

    const perChar = Math.max(8, Math.min(42, 1400 / full.length));
    let i = 0;
    typeResolve = done || null;
    typeTimer = setInterval(() => {
      i++;
      bubbleText.textContent = full.slice(0, i);
      bubble.scrollTop = bubble.scrollHeight;
      setMouth(mouthFor(full[i - 1]));
      if (i >= full.length) {
        clearInterval(typeTimer);
        bubble.classList.remove('ar-typing');
        svg.classList.remove('is-speaking');
        setMouth(0);
        const r = typeResolve;
        typeResolve = null;
        r && r();
      }
    }, perChar);
  }

  function speak(text) {
    if (!S.speak || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 900));
      u.lang = 'pt-BR';
      u.rate = S.ttsRate;
      u.pitch = S.ttsPitch;
      const voices = speechSynthesis.getVoices() || [];
      const v = voices.find((x) => x.name === S.ttsVoice) ||
                voices.find((x) => /^pt[-_]BR/i.test(x.lang)) ||
                voices.find((x) => /^pt/i.test(x.lang)) ||
                voices.find((x) => /^pt/i.test(x.name));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* TTS é opcional */ }
  }

  /* ------------------------------------------------------------------ *
   * Efeitos de reação
   * ------------------------------------------------------------------ */

  function setFace(face) {
    svg.setAttribute('data-face', face);
  }

  let reactionTimer = null;

  function playReaction(reaction) {
    const r = REACTIONS[reaction] || REACTIONS.neutral;
    robot.className = 'ar-robot';
    // reinicia a animação
    void robot.offsetWidth;
    robot.classList.add('ar-react-' + r.anim);
    clearTimeout(reactionTimer);
    reactionTimer = setTimeout(() => robot.classList.remove('ar-react-' + r.anim), 2600);
  }

  /* ---- sono ---- */

  let sleeping = false;
  let idleTimer = null;
  let zTimer = null;
  let zCount = 0;

  function spawnZ() {
    if (!fx) return;
    const k = zCount++ % 3;
    const p = document.createElement('span');
    p.className = 'ar-p zz';
    p.dataset.kind = 'zzz';
    p.textContent = 'Z';
    p.style.fontSize = [14, 19, 25][k] + 'px';
    p.style.left = (104 + k * 7) + 'px';
    p.style.setProperty('--ar-dx', (12 + k * 8) + 'px');
    fx.appendChild(p);
    setTimeout(() => p.remove(), 2800);
  }

  function setSleeping(on) {
    if (on === sleeping || !svg) return;
    sleeping = on;
    faceToken++;
    svg.classList.toggle('is-sleeping', on);
    clearInterval(zTimer);
    if (on) {
      setFace('sleeping');
      spawnZ();
      zTimer = setInterval(spawnZ, 1100);
    } else {
      faceToken++;
      if (svg.getAttribute('data-face') === 'sleeping') setFace('neutral');
      P.stretchT = STRETCH_DUR;          // acordou: espreguiça e boceja
    }
  }

  function armIdle() {
    clearTimeout(idleTimer);
    if (S.sleepAfterMs > 0) idleTimer = setTimeout(() => setSleeping(true), S.sleepAfterMs);
  }

  function spawnFx(reaction) {
    const r = REACTIONS[reaction] || REACTIONS.neutral;
    if (!r.fx.length) return;
    const n = reaction === 'celebrate' ? 10 : 5;
    for (let i = 0; i < n; i++) {
      const [kind, glyph] = r.fx[i % r.fx.length];
      const p = document.createElement('span');
      p.className = 'ar-p ' + (kind === 'drop' ? 'fall' : kind === 'steam' ? 'rise' : kind === 'zzz' ? 'drift' : 'rise');
      p.dataset.kind = kind;
      p.textContent = glyph;
      p.style.setProperty('--ar-dx', (Math.random() * 70 - 35).toFixed(0) + 'px');
      p.style.left = (60 + Math.random() * 40).toFixed(0) + 'px';
      p.style.animationDelay = (i * 0.12).toFixed(2) + 's';
      fx.appendChild(p);
      setTimeout(() => p.remove(), 2200);
    }
  }

  /* ------------------------------------------------------------------ *
   * Entrega da mensagem
   * ------------------------------------------------------------------ */

  let deliveryToken = 0;

  async function deliver(text) {
    const token = ++deliveryToken;
    const react = detectReaction(text);
    const r = REACTIONS[react.id] || REACTIONS.neutral;
    saying = false;
    faceToken++;

    // fala imediatamente: o robô continua andando enquanto o balão transcreve
    clearTimeout(idleTimer);
    if (react.id !== 'sleeping') setSleeping(false);
    setFace(r.face);
    if (react.id === 'sleeping') setSleeping(true);
    showBubble(react.id, text);
    playReaction(react.id);
    spawnFx(react.id);
    speak(text);
    speakingWho = 'assistant';

    await new Promise((resolve) => {
      typeText(text, resolve);
    });
    if (token !== deliveryToken) return;
    armIdle();
    // o Android comenta a mensagem com a ajuda da IA (se ligado)
    if (S.aiEnabled) aiComment(text);
  }

  /* ------------------------------------------------------------------ *
   * Cérebro: o Android responde com a ajuda da IA
   *
   * Regras que evitam loop e duplicidade:
   *   - a resposta do Android NUNCA entra no DOM da página (só existe no
   *     balão), então ela não pode ser vista como "nova mensagem";
   *   - cada mensagem do assistente vira no máximo uma chamada à IA
   *     (dedup por texto + trava de execução);
   *   - só o texto necessário vai para o backend (a mensagem atual e, no
   *     máximo, três turnos de contexto).
   * ------------------------------------------------------------------ */

  const aiSeen = new Set();      // mensagens já levadas à IA
  let aiBusy = false;             // trava: uma chamada por vez
  let aiToken = 0;
  let lastUserText = '';
  let speakingWho = 'assistant';  // quem está falando no balão agora

  function aiMode() {
    return S.aiMode || 'comentar';
  }

  function aiKey(text) {
    // identidade estável da mensagem (sem depender de índice ou seletor)
    let h = 5381;
    const s = String(text || '').slice(0, 400);
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return String(h) + ':' + s.length;
  }

  function chatLine(who, text) {
    if (!chatLog) return;
    const line = document.createElement('div');
    line.className = 'ar-line ar-line-' + who;
    line.dataset.raw = text;
    line.textContent = text;
    chatLog.appendChild(line);
    while (chatLog.children.length > 8) chatLog.removeChild(chatLog.firstChild);
    chatLog.scrollTop = chatLog.scrollHeight;
    chatLog.style.display = 'block';
  }

  /** Guarda a fala atual no histórico antes de o Android falar de novo. */
  function archiveSpeech() {
    const txt = ((bubbleText && bubbleText.textContent) || '').trim();
    if (!txt || txt === '…') return;
    const last = chatLog && chatLog.lastElementChild;
    if (last && last.dataset && last.dataset.raw === txt) return;
    chatLine(speakingWho === 'robot' ? 'robot' : 'assistant', txt);
  }

  /** Contexto mínimo: as últimas falas do chat (nada mais da página). */
  function pageContext() {
    const g = currentGroup();
    if (!g) return [];
    const parts = splitRoles(g);
    const ctx = [];
    g.items.forEach((el) => {
      const txt = extractMessage(el);
      if (!txt) return;
      const role = parts.user.indexOf(el) !== -1 ? 'user' : 'assistant';
      ctx.push({ role: role, text: txt.slice(0, 600) });
    });
    return ctx.slice(-4);
  }

  async function askAI(text, source) {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'ar-ai',
        payload: { message: text, context: pageContext(), source: source || 'assistant' }
      });
      if (res && res.text) return res;
      return { ok: false, error: 'sem resposta do serviço de IA' };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  /**
   * O Android fala a resposta da IA: thinks, animate pela reação do próprio
   * texto e transcreve no balão.
   */
  async function robotReply(text, fromChat, source) {
    const token = ++aiToken;
    const mine = fromChat !== false;
    if (mine) chatLine('user', text);

    if (sleeping) setSleeping(false);
    clearTimeout(idleTimer);
    saying = false;
    faceToken++;
    setFace('thinking');
    showBubble('thinking', '…');
    badgeLabel.textContent = 'android pensando';
    bubble.classList.add('ar-visible');

    const res = await askAI(text, source);
    if (token !== aiToken) return;
    archiveSpeech();
    speakingWho = 'robot';

    const reply = (res && res.text) || 'Não consegui responder agora. 😕';
    if (!res || !res.ok) {
      chatLine('erro', 'falha: ' + (res && res.error ? res.error : 'erro desconhecido'));
    }

    const react = detectReaction(reply);
    const r = REACTIONS[react.id] || REACTIONS.neutral;

    chatLine('robot', reply);
    setFace(r.face);
    showBubble(react.id, reply);
    playReaction(react.id);
    spawnFx(react.id);
    speak(reply);
    await new Promise((resolve) => { typeText(reply, resolve); });
    if (token !== aiToken) return;
    armIdle();
  }

  /** O Android comenta a última mensagem do assistente. */
  async function aiComment(message) {
    if (!S.aiEnabled) return;
    if (aiMode() !== 'comentar' && aiMode() !== 'ambos') return;
    const key = aiKey(message);
    if (aiSeen.has(key)) return;
    aiSeen.add(key);
    if (aiBusy) return;
    aiBusy = true;
    try {
      await robotReply(message, false, 'assistant');
    } finally {
      aiBusy = false;
    }
  }

  /** O Android responde às mensagens do usuário. */
  async function maybeAnswerUser() {
    if (!S.aiEnabled) return;
    if (aiMode() !== 'responder' && aiMode() !== 'ambos') return;
    const g = currentGroup();
    if (!g) return;
    const parts = splitRoles(g);
    if (!parts.user.length) return;
    const lastUser = extractMessage(parts.user[parts.user.length - 1]);
    if (!lastUser || lastUser === lastUserText) return;
    const key = aiKey(lastUser);
    if (aiSeen.has(key)) return;
    aiSeen.add(key);
    lastUserText = lastUser;
    if (aiBusy) return;
    aiBusy = true;
    try {
      await robotReply(lastUser, false, 'user');
    } finally {
      aiBusy = false;
    }
  }

  function waitFor(x, timeout) {
    return new Promise((resolve) => {
      const started = Date.now();
      const iv = setInterval(() => {
        if (Math.abs(walk.pos - x) < 6 || Date.now() - started > timeout) {
          clearInterval(iv);
          resolve();
        }
      }, 60);
    });
  }
  /* ------------------------------------------------------------------ *
   * Leitura das mensagens do assistente
   *
   * Estratégia em três camadas:
   *   1. seletor manual (escolhido pelo usuário no popup) — tem prioridade;
   *   2. marcadores explícitos no DOM (data-role="assistant", classes, ...);
   *   3. descoberta estrutural: acha a lista de mensagens, classifica cada
   *      item como assistente/usuário/desconhecido e devolve os do assistente.
   * ------------------------------------------------------------------ */

  const ASSISTANT_SELECTORS = [
    '[data-role="assistant"]',
    '[data-role="agent"]',
    '[data-role="bot"]',
    '[data-role="model"]',
    '[data-author="assistant"]',
    '[data-author="agent"]',
    '[data-author="ai"]',
    '[data-message-author-role="assistant"]',
    '[data-message-author-role="agent"]',
    '[data-message-author="assistant"]',
    '[data-message-role="assistant"]',
    '[data-author-role="assistant"]',
    '[data-sender="assistant"]',
    '[data-testid*="assistant" i]',
    '[data-testid*="agent" i]',
    '[data-testid*="bot" i]',
    '[data-testid*="mcode" i]',
    '[data-testid*="mavis" i]',
    '[data-testid*="minimax" i]',
    '[class*="assistant" i]',
    '[class*="agent-message" i]',
    '[class*="bot-message" i]',
    '[class*="ai-message" i]',
    '[class*="assistant-message" i]',
    '[class*="model-response" i]',
    '[class*="gpt" i]',
    '[class*="mcode" i]',
    '[class*="mavis" i]',
    '[class*="minimax" i]',
    'article[class*="reply" i]',
    '[class*="markdown-body" i]'
  ];

  const ASSISTANT_WORDS = /(assistant|assistente|agente|\bagent\b|\bbot\b|\bai\b|modelo|\bmodel\b|gpt|gemini|claude|mcode|mavis|minimax)/i;
  const USER_WORDS = /(user|usuário|usuario|humano|human|\beu\b|\bme\b|customer|cliente|prompt|pergunta|question)/i;

  let activeSelector = '';
  let activeMode = '';
  let lastText = '';
  let settleTimer = null;
  let detectTimer = null;
  let group = null;
  let groupAt = 0;
  const GROUP_TTL = 3000;

  function ownNode(el) {
    return !!(el && el.closest && el.closest('#ar-root'));
  }

  function textOf(el) {
    return cleanText(el.innerText || el.textContent || '');
  }

  /** Classifica um item da lista de mensagens. */
  function classifyItem(el, parentRect) {
    const sig = [
      el.getAttribute('data-role'),
      el.getAttribute('data-author'),
      el.getAttribute('data-message-author-role'),
      el.getAttribute('data-message-role'),
      el.getAttribute('data-author-role'),
      el.getAttribute('data-sender'),
      el.getAttribute('aria-label'),
      el.getAttribute('itemprop'),
      el.getAttribute('class'),
      el.id
    ].filter(Boolean).join(' ');

    if (ASSISTANT_WORDS.test(sig)) return 'assistant';
    if (USER_WORDS.test(sig)) return 'user';

    // alinhamento: em chat LTR o usuário costuma ficar à direita
    const r = el.getBoundingClientRect();
    if (r.width && parentRect && parentRect.width) {
      const rel = (r.left - parentRect.left) / parentRect.width;
      if (rel > 0.55) return 'user';
      if (rel < 0.3) return 'assistant';
    }
    return 'unknown';
  }

  /** Procura listas de mensagens: irmãos repetidos (mesma tag + classe) com texto. */
  function structuralCandidates() {
    const out = [];
    const nodes = document.querySelectorAll('body *');
    let visited = 0;
    for (const el of nodes) {
      if (++visited > 6000) break;
      if (ownNode(el)) continue;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
      const kids = Array.from(el.children).filter((k) => !ownNode(k));
      if (kids.length < 2 || kids.length > 40) continue;
      const buckets = new Map();
      for (const k of kids) {
        const sig = k.tagName + '|' + (k.getAttribute('class') || '');
        if (!buckets.has(sig)) buckets.set(sig, []);
        buckets.get(sig).push(k);
      }
      for (const [sig, items] of buckets) {
        if (items.length < 2) continue;
        let substantial = 0;
        for (const it of items) {
          if (textOf(it).length > 12) substantial++;
        }
        if (substantial < 2) continue;
        out.push({ parent: el, sig: sig, items: items });
      }
    }
    return out;
  }

  /** Pai comum mais próximo de um conjunto de elementos. */
  function commonParent(els) {
    let node = els[0] && els[0].parentElement;
    while (node) {
      let ok = true;
      for (const el of els) {
        if (!node.contains(el)) { ok = false; break; }
      }
      if (ok) return node;
      node = node.parentElement;
    }
    return null;
  }

  /**
   * Monta o grupo de mensagens a partir de um seletor de "assistant".
   * O grupo inclui os irmãos (as mensagens do usuário), senão o Android
   * nunca enxergaria o que você escreveu.
   */
  function buildMarkerGroup(sel) {
    let els = [];
    try { els = Array.from(document.querySelectorAll(sel)); } catch (e) { return null; }
    const good = els.filter((el) => !ownNode(el) && textOf(el).length > 8);
    if (!good.length) return null;

    const parent = commonParent(good);
    let items = good;
    let roles = good.map(() => 'assistant');

    if (parent) {
      const kids = Array.from(parent.children).filter((k) => !ownNode(k));
      if (kids.length && kids.length <= 60) {
        const pr = parent.getBoundingClientRect();
        items = kids;
        roles = kids.map((it) => (good.indexOf(it) !== -1 ? 'assistant' : classifyItem(it, pr)));
      }
    }
    return {
      mode: 'marcador',
      selector: sel,
      parent: parent || good[0].parentElement,
      sig: null,
      items: items,
      roles: roles
    };
  }

  function detectGroup() {
    // camada 2 — marcadores explícitos
    for (const sel of ASSISTANT_SELECTORS) {
      const g = buildMarkerGroup(sel);
      if (g) return g;
    }

    // camada 3 — descoberta estrutural
    const cands = structuralCandidates();
    if (!cands.length) return null;

    let best = null;
    for (const c of cands) {
      const pr = c.parent.getBoundingClientRect();
      const roles = c.items.map((it) => classifyItem(it, pr));
      const nA = roles.filter((r) => r === 'assistant').length;
      const nU = roles.filter((r) => r === 'user').length;
      const nX = roles.filter((r) => r === 'unknown').length;

      let score;
      if (nA) score = 1000 + nA * 10 - nU * 5;
      else if (nU) score = 500 + nX * 10;
      else score = 100 + (nX % 2 === 0 ? 20 : 0);
      score += Math.min(c.items.length, 20);

      if (!best || score > best.score) {
        best = { mode: 'estrutura', selector: '', parent: c.parent, sig: c.sig, items: c.items, roles: roles, score: score };
      }
    }
    return best;
  }

  function currentGroup() {
    const now = Date.now();
    if (group && group.parent && group.parent.isConnected && now - groupAt < GROUP_TTL) {
      if (group.sig) {
        // re-coleciona os itens do mesmo grupo (pode ter mensagem nova)
        const kids = Array.from(group.parent.children).filter((k) => !ownNode(k));
        const same = kids.filter((k) => k.tagName + '|' + (k.getAttribute('class') || '') === group.sig);
        if (same.length) {
          group.items = same;
          group.roles = same.map((it) => classifyItem(it, group.parent.getBoundingClientRect()));
          return group;
        }
      } else if (group.selector) {
        // modo marcador: reconstroi o grupo para pegar mensagens novas
        const rebuilt = buildMarkerGroup(group.selector);
        if (rebuilt) {
          group.items = rebuilt.items;
          group.roles = rebuilt.roles;
          group.parent = rebuilt.parent;
        }
        return group;
      } else {
        return group;
      }
    }
    group = detectGroup();
    groupAt = now;
    if (group) {
      activeMode = group.mode;
      activeSelector = group.selector || '';
    }
    return group;
  }

  /** Separa as mensagens do assistente e do usuário dentro do grupo detectado. */
  function splitRoles(g) {
    const out = { assistant: [], user: [] };
    if (!g || !g.items.length) return out;
    const roles = g.roles || [];
    const nA = roles.filter((r) => r === 'assistant').length;
    const nU = roles.filter((r) => r === 'user').length;

    if (nA) {
      g.items.forEach((it, i) => {
        const r = roles[i];
        if (r === 'assistant') out.assistant.push(it);
        else if (r === 'user') out.user.push(it);
        else if (!nU) out.assistant.push(it);
      });
      return out;
    }
    if (nU) {
      g.items.forEach((it, i) => {
        if (roles[i] === 'user') out.user.push(it);
        else out.assistant.push(it);
      });
      return out;
    }
    // nada marcado: em chat as mensagens se alternam — a última resposta é do assistente
    g.items.forEach((it, i) => {
      if (i % 2 === 1) out.assistant.push(it);
      else out.user.push(it);
    });
    return out;
  }

  /** Itens que pertencem ao assistente dentro do grupo detectado. */
  function assistantItems(g) {
    return splitRoles(g).assistant;
  }

  const ROLE_LABEL = /^(assistant|agente|bot|robo|robô|ia|ai|modelo|model|eu|you|sistema|system|user|usuário|usuario|mcode|mavis|minimax|reply|resposta)$/i;

  /**
   * Extrai o texto da mensagem ignorando o rótulo do autor
   * (muitos chats trazem um cabeçalho "Assistant" acima do conteúdo).
   */
  function extractMessage(el) {
    let txt = cleanText(el.innerText || el.textContent || '');
    const lines = txt.split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length > 1) {
      const first = lines[0];
      const rich = el.children && el.children.length > 1;
      const shout = first === first.toUpperCase() && first.length <= 12 && /[A-ZÀ-Ý]/.test(first);
      if (ROLE_LABEL.test(first) || (rich && shout)) {
        lines.shift();
        txt = lines.join('\n');
      }
    }
    return txt;
  }

  function readMessages() {
    // camada 1 — seletor manual
    if (S.selector) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(S.selector)); } catch (e) { return []; }
      return els.filter((el) => !ownNode(el)).map(extractMessage).filter(Boolean);
    }
    const g = currentGroup();
    return assistantItems(g).map(extractMessage).filter(Boolean);
  }

  function scan() {
    if (!S.enabled) return;
    const messages = readMessages();
    if (root) {
      root.dataset.arMode = S.selector ? 'manual' : (activeMode || 'nenhum');
      root.dataset.arCount = String(messages.length);
    }
    if (messages.length) {
      const text = messages[messages.length - 1];
      if (text && text !== lastText) {
        lastText = text;
        deliver(text);
      }
    }
    // o Android pode responder às suas mensagens (modo "responder"/"ambos")
    maybeAnswerUser();
  }

  function scheduleScan() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(scan, Math.max(150, S.settleMs));
  }

  function startObserver() {
    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (ownNode(m.target)) continue;
        scheduleScan();
        break;
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }

  function ensureSelector() {
    if (S.selector) {
      activeSelector = S.selector;
      activeMode = 'manual';
      return activeSelector;
    }
    const g = currentGroup();
    if (g) {
      activeMode = g.mode;
      activeSelector = g.selector || '';
    }
    return activeSelector;
  }

  /* ------------------------------------------------------------------ *
   * Modo de seleção manual (picker)
   * ------------------------------------------------------------------ */

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      const s = '#' + CSS.escape(el.id);
      try { if (document.querySelectorAll(s).length === 1) return s; } catch (e) { /* ignore */ }
    }
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 7) {
      let part = node.tagName.toLowerCase();
      const cls = (node.getAttribute('class') || '')
        .split(/\s+/)
        .filter((c) => c && c.indexOf('ar-') !== 0 && c.indexOf('is-') !== 0)
        .slice(0, 2);
      if (cls.length) part += '.' + cls.map((c) => CSS.escape(c)).join('.');
      const parent = node.parentElement;
      if (parent) {
        const sibs = Array.prototype.filter.call(parent.children, (c) => c.tagName === node.tagName);
        if (sibs.length > 1) part += ':nth-of-type(' + (sibs.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      const test = parts.join(' > ');
      try { if (document.querySelectorAll(test).length === 1) return test; } catch (e) { /* ignore */ }
      node = parent;
    }
    return parts.join(' > ');
  }

  function startPicker() {
    const box = document.createElement('div');
    box.className = 'ar-picker-box';
    const tip = document.createElement('div');
    tip.className = 'ar-picker-tip';
    tip.textContent = 'Clique na mensagem do assistente para vincular o robô a ela (ESC cancela)';
    document.documentElement.appendChild(box);
    document.documentElement.appendChild(tip);

    let hovered = null;
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el.closest('#ar-root') || el === box || el === tip) { box.style.display = 'none'; hovered = null; return; }
      hovered = el;
      const r = el.getBoundingClientRect();
      box.style.display = 'block';
      box.style.left = r.left - 2 + 'px';
      box.style.top = r.top - 2 + 'px';
      box.style.width = r.width + 4 + 'px';
      box.style.height = r.height + 4 + 'px';
    };
    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const sel = cssPath(hovered || document.elementFromPoint(e.clientX, e.clientY));
      cleanup();
      if (sel) {
        S.selector = sel;
        activeSelector = sel;
        lastText = '';
        save({ selector: sel });
        scan();
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    function cleanup() {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      box.remove();
      tip.remove();
    }
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
  }

  /* ------------------------------------------------------------------ *
   * Armazenamento e mensagens do popup
   * ------------------------------------------------------------------ */

  function save(patch) {
    Object.assign(S, patch);
    try { chrome.storage.local.set(patch); } catch (e) { /* ignore */ }
  }

  function loadSettings() {
    try {
      chrome.storage.local.get(DEFAULTS, (items) => {
        Object.assign(S, items || {});
        applySettings();
        walk.pos = homeX();
        walk.goal = null;
        ensureSelector();
        if (S.sleepAfterMs > 0) setSleeping(true);   // começa dormindo
        scan();
      });
    } catch (e) {
      walk.pos = homeX();
      ensureSelector();
      setSleeping(true);
    }
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg) return;
      if (msg.type === 'ar-pick') { startPicker(); sendResponse({ ok: true }); }
      else if (msg.type === 'ar-chat-open') {
        if (chatForm) chatForm.style.display = 'flex';
        bubble.classList.add('ar-visible');
        clearTimeout(hideTimer);
        if (chatInput) setTimeout(() => chatInput.focus(), 60);
        sendResponse({ ok: true });
      } else if (msg.type === 'ar-scan') { ensureSelector(); scan(); sendResponse({ ok: true, selector: activeSelector }); }
      else if (msg.type === 'ar-reset') {
        save({ selector: '' });
        group = null;
        groupAt = 0;
        lastText = '';
        ensureSelector();
        scan();
        sendResponse({ ok: true, selector: activeSelector, mode: activeMode });
      }
      else if (msg.type === 'ar-state') {
        const msgs = readMessages();
        if (root) {
          root.dataset.arMode = S.selector ? 'manual' : (activeMode || 'nenhum');
          root.dataset.arCount = String(msgs.length);
        }
        sendResponse({
          ok: true,
          version: VERSION,
          selector: activeSelector || S.selector,
          mode: S.selector ? 'manual' : (activeMode || ''),
          count: msgs.length,
          enabled: S.enabled, walk: S.walk, speak: S.speak, lastText: lastText
        });
      } else if (msg.type === 'ar-set') { save(msg.patch || {}); applySettings(); sendResponse({ ok: true }); }
      return true;
    });
  } catch (e) { /* ignore */ }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      Object.keys(changes).forEach((k) => { S[k] = changes[k].newValue; });
      applySettings();
      ensureSelector();
    });
  } catch (e) { /* ignore */ }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  // gancho de diagnóstico (útil para depurar no console do navegador)
  window.__arDebug = function () {
    return {
      pos: Math.round(walk.pos), goal: walk.goal === null ? null : Math.round(walk.goal),
      vx: Math.round(P.vx), y: Math.round(P.y), grounded: P.grounded, sleeping: sleeping,
      stunUntil: P.stunUntil, walkOn: S.walk, pauseUntil: walk.pauseUntil, now: Date.now()
    };
  };

  buildDom();
  loadSettings();
  requestAnimationFrame((t) => { walk.last = t; requestAnimationFrame(tick); });

  const onResize = () => { walk.pos = Math.min(walk.pos, bounds().max); P.y = Math.min(P.y, maxY()); };
  window.addEventListener('resize', onResize);

  detectTimer = setInterval(() => {
    if (S.selector) return;
    const before = activeMode + '|' + activeSelector;
    group = null;          // força nova descoberta
    groupAt = 0;
    const found = ensureSelector();
    if (!found && !assistantItems(currentGroup()).length) return;
    if (before !== activeMode + '|' + activeSelector) {
      lastText = '';
      scheduleScan();
    }
  }, 5000);

  startObserver();
})();

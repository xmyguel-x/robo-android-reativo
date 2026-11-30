/* Opções do Robô Android Reativo. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // id do controle -> chave no chrome.storage
  const KEYMAP = {
    settle: 'settleMs',
    rate: 'ttsRate',
    pitch: 'ttsPitch',
    scale: 'scale',
    bubbleWidth: 'bubbleWidth',
    hideAfterMs: 'hideAfterMs',
    sleepAfterMs: 'sleepAfterMs',
    aiTimeout: 'aiTimeout'
  };
  const RANGES = Object.keys(KEYMAP);
  const CHECKS = ['speak', 'badge', 'interact', 'aiEnabled'];
  const SELECTS = ['aiMode'];
  const TEXTS = ['aiEndpoint', 'aiPersonality'];

  function fmt(key, v) {
    if (key === 'settle') return Math.round(v) + ' ms';
    if (key === 'rate' || key === 'pitch') return Number(v).toFixed(2);
    if (key === 'scale') return Math.round(v * 100) + '%';
    if (key === 'bubbleWidth') return Math.round(v) + ' px';
    if (key === 'hideAfterMs') return v === 0 ? 'nunca' : Math.round(v / 1000) + ' s';
    if (key === 'sleepAfterMs') return v === 0 ? 'nunca' : Math.round(v / 1000) + ' s';
    if (key === 'aiTimeout') return Math.round(v / 1000) + ' s';
    return v;
  }

  function paint(key) {
    const el = $(key);
    if (!el) return;
    const out = $(key + '-val');
    if (out) out.textContent = fmt(key, el.type === 'range' ? Number(el.value) : el.value);
  }

  function fillVoices() {
    const sel = $('voice');
    const voices = ('speechSynthesis' in window) ? speechSynthesis.getVoices() : [];
    sel.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = voices.length ? 'Automática (pt-BR)' : 'Automática (sem vozes instaladas)';
    sel.appendChild(auto);
    voices.forEach((v) => {
      const o = document.createElement('option');
      o.value = v.name;
      o.textContent = v.name + ' (' + v.lang + ')';
      sel.appendChild(o);
    });
  }

  async function init() {
    const stored = await chrome.storage.local.get(null);
    RANGES.forEach((k) => {
      const el = $(k);
      if (!el) return;
      const storeKey = KEYMAP[k];
      if (stored[storeKey] !== undefined) el.value = stored[storeKey];
      paint(k);
      el.addEventListener('input', () => {
        paint(k);
        const patch = {};
        patch[storeKey] = Number(el.value);
        chrome.storage.local.set(patch);
        push(patch);
      });
    });
    SELECTS.forEach((k) => {
      const el = $(k);
      if (!el) return;
      if (stored[k] !== undefined) el.value = stored[k];
      el.addEventListener('change', () => {
        const patch = {};
        patch[k] = el.value;
        chrome.storage.local.set(patch);
        push(patch);
      });
    });

    TEXTS.forEach((k) => {
      const el = $(k);
      if (!el) return;
      if (stored[k] !== undefined) el.value = stored[k];
      el.addEventListener('change', () => {
        const patch = {};
        patch[k] = el.value;
        chrome.storage.local.set(patch);
      });
    });

    CHECKS.forEach((k) => {
      const el = $(k);
      if (!el) return;
      el.checked = !!stored[k];
      el.addEventListener('change', () => {
        const patch = {};
        patch[k] = el.checked;
        chrome.storage.local.set(patch);
        push(patch);
      });
    });

    $('selector').value = stored.selector || '';
    $('selector').addEventListener('change', () => {
      const patch = { selector: $('selector').value.trim() };
      chrome.storage.local.set(patch);
      push(patch);
    });

    $('voice').value = stored.ttsVoice || '';
    $('voice').addEventListener('change', () => {
      const patch = { ttsVoice: $('voice').value };
      chrome.storage.local.set(patch);
      push(patch);
    });

    $('b-auto').addEventListener('click', () => {
      $('selector').value = '';
      const patch = { selector: '' };
      chrome.storage.local.set(patch);
      push(patch);
    });

    $('b-pick').addEventListener('click', async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs.length) return;
      chrome.tabs.sendMessage(tabs[0].id, { type: 'ar-pick' }, () => {
        void chrome.runtime.lastError;
      });
    });

    $('b-ai-test').addEventListener('click', async () => {
      const out = $('ai-status');
      out.textContent = 'testando…';
      try {
        const res = await chrome.runtime.sendMessage({ type: 'ar-ai-test' });
        if (res && res.ok) {
          out.textContent = 'conectado (' + (res.ms || 0) + ' ms)';
          out.className = 'val ok';
        } else {
          out.textContent = (res && res.status === 'desconectado') ? 'desconectado' : 'erro';
          out.className = 'val bad';
          if (res && res.error) out.title = res.error;
        }
      } catch (err) {
        out.textContent = 'erro';
        out.className = 'val bad';
        out.title = String(err && err.message ? err.message : err);
      }
    });

    $('b-reset').addEventListener('click', async () => {
      const keep = await chrome.storage.local.get(['aiPersonality']);
      await chrome.storage.local.clear();
      await chrome.storage.local.set({
        enabled: true, walk: true, speak: false, ttsRate: 1.05, ttsPitch: 1,
        ttsVoice: '', bubbleWidth: 320, scale: 1, selector: '', settleMs: 650,
        hideAfterMs: 9000, badge: true, interact: true, sleepAfterMs: 45000,
        aiEnabled: false, aiEndpoint: '', aiMode: 'comentar', aiTimeout: 20000,
        aiMaxTokens: 400, aiPersonality: keep.aiPersonality || ''
      });
      location.reload();
    });

    fillVoices();
    if ('speechSynthesis' in window) {
      speechSynthesis.onvoiceschanged = fillVoices;
    }
  }

  function push(patch) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs.length) return;
      chrome.tabs.sendMessage(tabs[0].id, { type: 'ar-set', patch: patch }, () => {
        void chrome.runtime.lastError;
      });
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

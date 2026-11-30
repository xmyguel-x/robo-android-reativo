/* Popup do Robô Android Reativo.
 *
 * Detalhe importante: numa aba que foi aberta ANTES da extensão ser
 * instalada (ou atualizada) não existe content script — e aí nenhum botão
 * "responde". Por isso o popup injeta o mascote sob demanda e mostra o
 * motivo real da falha quando não consegue.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const tab = { id: null };

  const MODE_LABEL = {
    manual: 'Manual — você escolheu o elemento',
    marcador: 'Automático — marcador no DOM',
    estrutura: 'Automático — estrutura do chat'
  };

  function activeTab() {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        tab.id = tabs && tabs.length ? tabs[0].id : null;
        resolve(tab.id);
      });
    });
  }

  /** Envia uma mensagem ao content script; nunca engole o erro. */
  function send(msg) {
    return new Promise((resolve) => {
      if (!tab.id) return resolve({ error: 'nenhuma aba ativa' });
      chrome.tabs.sendMessage(tab.id, msg, (res) => {
        const err = chrome.runtime.lastError;
        if (err) return resolve({ error: err.message || String(err) });
        if (!res) return resolve({ error: 'sem resposta do mascote' });
        resolve(res);
      });
    });
  }

  /** Garante que o mascote existe na aba: se não existir, injeta agora. */
  async function ensureMascot() {
    const state = await send({ type: 'ar-state' });
    if (!state.error) return { ok: true, state: state, injected: false };

    let info = null;
    try { info = await chrome.tabs.get(tab.id); } catch (e) { info = null; }
    if (!info) return { ok: false, error: 'a aba do chat foi fechada' };
    const url = info.url || '';
    if (!/^https?:|^file:/i.test(url)) {
      return { ok: false, error: 'esta página não permite extensão (chrome://, loja do Chrome…)' };
    }

    try {
      await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['src/robot.css'] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] });
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }

    // dá um instante para o mascote detectar o chat
    await new Promise((r) => setTimeout(r, 900));
    const after = await send({ type: 'ar-state' });
    if (after.error) return { ok: false, error: after.error };
    return { ok: true, state: after, injected: true };
  }

  function setToggle(id, value, patch, extra) {
    const el = $(id);
    if (!el) return;
    el.checked = !!value;
    el.addEventListener('change', (e) => {
      const p = Object.assign({}, patch);
      p[patch.key] = e.target.checked;
      if (extra) p[extra.key] = e.target.checked;   // aiUserChoice: o arquivo não re-liga sozinho
      chrome.storage.local.set(p);
      send({ type: 'ar-set', patch: p });
      if (patch.key === 'aiEnabled') renderAiStatus();
    });
  }

  function status(html, ok) {
    $('status').innerHTML = '<span class="dot' + (ok ? ' on' : '') + '"></span>' + html;
  }

  /** Mostra o estado do cérebro: desligado, chave no arquivo ou endpoint. */
  async function renderAiStatus() {
    const el = $('ai-status');
    if (!el) return;
    const stored = await chrome.storage.local.get(['aiEnabled', 'aiEndpoint']);
    let on = !!stored.aiEnabled;

    let local = { present: false };
    try {
      local = await chrome.runtime.sendMessage({ type: 'ar-ai-config' }) || { present: false };
    } catch (e) { /* service worker dormindo: sem config local */ }

    // o service worker pode ter ligado a IA sozinho (chave no arquivo)
    if (local && typeof local.aiEnabled === 'boolean') {
      const t = $('t-ai');
      if (t && t.checked !== local.aiEnabled) t.checked = local.aiEnabled;
      on = local.aiEnabled;
    }

    const parts = [];
    if (local.present && local.hasKey) {
      parts.push('chave no arquivo: ' + escapeHtml(local.baseUrl || '?') +
        (local.model ? ' (' + escapeHtml(local.model) + ')' : '') +
        (on ? '' : ' — ligue o toggle para usar'));
    } else if (stored.aiEndpoint) {
      parts.push('serviço: ' + escapeHtml(stored.aiEndpoint));
    } else {
      parts.push('sem configuração — usando o mini cérebro local');
    }
    if (local.present && !local.hasKey) parts.push('src/ai-config.local.json sem chave');

    el.innerHTML = (on ? '<b>IA ligada</b> · ' : 'IA desligada · ') + parts.join(' · ');
  }

  async function init() {
    const stored = await chrome.storage.local.get(['enabled', 'walk', 'speak', 'aiEnabled', 'aiEndpoint']);
    setToggle('t-enabled', stored.enabled !== false, { key: 'enabled' });
    setToggle('t-walk', stored.walk !== false, { key: 'walk' });
    setToggle('t-speak', !!stored.speak, { key: 'speak' });
    setToggle('t-ai', !!stored.aiEnabled, { key: 'aiEnabled' }, { key: 'aiUserChoice' });

    // URL do serviço de IA direto no popup
    const endpoint = $('ai-endpoint');
    if (endpoint) {
      endpoint.value = stored.aiEndpoint || '';
      endpoint.addEventListener('change', () => {
        const value = endpoint.value.trim();
        chrome.storage.local.set({ aiEndpoint: value });
        renderAiStatus();
      });
    }
    renderAiStatus();

    $('options').addEventListener('click', (e) => {
      e.preventDefault();
      chrome.runtime.openOptionsPage();
      window.close();
    });

    $('b-pick').addEventListener('click', async () => {
      await activeTab();
      const ready = await ensureMascot();
      if (!ready.ok) {
        status('Não consegui acessar esta aba: ' + escapeHtml(ready.error), false);
        return;
      }
      const res = await send({ type: 'ar-pick' });
      status(res.error
        ? 'Falha: ' + escapeHtml(res.error)
        : 'Modo seleção ativo na aba — clique na mensagem do assistente.', !res.error);
      if (!res.error) window.close();
    });

    $('b-redetect').addEventListener('click', async () => {
      await activeTab();
      status('Redetectando…', true);
      const ready = await ensureMascot();
      if (!ready.ok) {
        status('Não consegui acessar esta aba: ' + escapeHtml(ready.error), false);
        return;
      }
      const res = await send({ type: 'ar-reset' });
      if (res.error) {
        status('Falha: ' + escapeHtml(res.error), false);
        return;
      }
      const mode = MODE_LABEL[res.mode] || 'procurando o chat…';
      status('<b>' + mode + '</b>', true);
    });

    $('b-chat').addEventListener('click', async () => {
      await activeTab();
      const ready = await ensureMascot();
      if (!ready.ok) {
        status('Não consegui acessar esta aba: ' + escapeHtml(ready.error), false);
        return;
      }
      await send({ type: 'ar-chat-open' });
      window.close();
    });

    // aba com versão antiga do mascote (extensão atualizada depois da aba aberta)
    $('b-reload').addEventListener('click', async () => {
      await activeTab();
      status('Recarregando a aba…', true);
      try {
        await chrome.tabs.reload(tab.id);
      } catch (e) {
        status('Não consegui recarregar a aba: ' + escapeHtml(String((e && e.message) || e)), false);
        return;
      }
      await new Promise((r) => setTimeout(r, 1800));
      const ready = await ensureMascot();
      if (!ready.ok) {
        status('Ainda não consegui falar com o robô: ' + escapeHtml(ready.error), false);
        return;
      }
      const st = ready.state || {};
      const mode = MODE_LABEL[st.mode] || 'procurando o chat…';
      status('<b>' + mode + '</b><br>mascote atualizado ✓', true);
    });

    // ao abrir o popup, garante que o mascote está na aba
    await activeTab();
    if (!tab.id) {
      status('Abra uma página de chat para o robô aparecer.', false);
      return;
    }
    const ready = await ensureMascot();
    if (!ready.ok) {
      status('Esta aba não recebeu o robô: ' + escapeHtml(ready.error), false);
      return;
    }

    const state = ready.state || {};
    const mine = chrome.runtime.getManifest().version;
    if (state.version && state.version !== mine) {
      $('b-reload').hidden = false;
      status('<b>Aba desatualizada</b><br>ela ainda roda o mascote ' +
        escapeHtml(state.version) + '. Clique abaixo para atualizar.', false);
      return;
    }
    const mode = MODE_LABEL[state.mode] || 'procurando o chat…';
    const detail = state.selector
      ? '<code>' + escapeHtml(state.selector) + '</code>'
      : 'sem seletor fixo';
    status('<b>' + mode + '</b><br>' + detail + ' · ' + (state.count || 0) + ' mensagem(ns)', true);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  document.addEventListener('DOMContentLoaded', init);
})();

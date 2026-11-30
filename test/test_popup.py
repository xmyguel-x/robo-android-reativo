"""Testa os botões do POPUP da extensão 'Robô Android Reativo'.

O popup é aberto de verdade (chrome-extension://<id>/src/popup.html) sobre
uma aba de chat e confere que:

  - o status mostra o modo de detecção e o ponto verde
  - "Redetectar", "Falar com o robô" e "Selecionar mensagem" respondem
  - os toggles gravam no chrome.storage.local
  - o robô para com "Andar" desligado e volta a andar com ele ligado
  - quando a aba NÃO tem o mascote (ou é uma página chrome://), o popup
    mostra o motivo da falha em vez de ficar mudo  <-- sintoma reportado
  - a injeção via chrome.scripting funciona e falha com erro legível

Salva screenshots em test/shots/.
"""
import glob
import json
import os
import shutil
import socket
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHOTS = os.path.join(EXT, 'test', 'shots')
PORT = int(os.environ.get("AR_TEST_PORT", "8765"))
PROFILE = "/tmp/ar-profile-popup"

os.makedirs(SHOTS, exist_ok=True)

failures = []


def check(cond, label):
    status = "OK  " if cond else "FAIL"
    print(f"[{status}] {label}")
    if not cond:
        failures.append(label)
    return bool(cond)


# ---------------------------------------------------------------- servidor --
def port_open(port):
    with socket.socket() as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def ensure_server():
    """Sobe o servidor estático do projeto se ele não estiver no ar."""
    if port_open(PORT):
        return None
    proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=EXT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(40):
        if port_open(PORT):
            return proc
        time.sleep(0.25)
    proc.terminate()
    return None


def find_chrome():
    """Procura um Chromium completo — o headless shell não carrega extensões."""
    candidates = sorted(glob.glob("/root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome"))
    candidates += sorted(glob.glob("/root/.cache/ms-playwright/chromium-*/chrome-linux/chrome"))
    candidates += sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome")))
    for candidate in candidates:
        if os.path.exists(candidate):
            return candidate
    return None


# --------------------------------------------------------------- mock popup --
def override(target):
    """Faz o popup \"ver\" a aba que queremos (o popup real usa a aba ativa)."""
    return """
    (() => {
      const TARGET = %s;
      const _q = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = function (q, cb) {
        const p = _q({}).then(all => {
          if (TARGET === 'chat') {
            const chat = all.filter(t => t.url && t.url.includes('mock-chat'));
            return chat.length ? chat : all.filter(t => t.active);
          }
          if (TARGET === 'chrome') {
            return all.filter(t => t.url && t.url.startsWith('chrome://'));
          }
          return [{ id: 999999, url: 'http://exemplo.invalido/' }];
        });
        if (typeof cb === 'function') p.then(res => cb(res));
        return p;
      };
    })();
    """ % json.dumps(target)


def main():
    server = ensure_server()
    shutil.rmtree(PROFILE, ignore_errors=True)

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            user_data_dir=PROFILE,
            executable_path=find_chrome(),
            headless=True,
            args=[
                f"--disable-extensions-except={EXT}",
                f"--load-extension={EXT}",
                "--no-sandbox",
            ],
        )
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
        ext_id = sw.url.split("/")[2]

        chat = ctx.new_page()
        chat.set_viewport_size({"width": 1100, "height": 760})
        chat.goto(f"http://127.0.0.1:{PORT}/test/mock-chat.html?variant=role")
        chat.wait_for_timeout(2500)

        tabid = sw.evaluate(
            "async () => (await chrome.tabs.query({}))"
            ".find(t => t.url && t.url.includes('mock-chat')).id"
        )

        def estado():
            return sw.evaluate(
                """async (tabId) => {
                    const res = await chrome.scripting.executeScript({
                      target: { tabId },
                      func: () => (window.__arDebug ? window.__arDebug() : null)
                    });
                    return res[0].result;
                }""",
                tabid,
            ) or {}

        def pos():
            return estado().get("pos", 0)

        def open_popup(target="chat"):
            pg = ctx.new_page()
            pg.add_init_script(override(target))
            pg.set_viewport_size({"width": 320, "height": 560})
            pg.goto(f"chrome-extension://{ext_id}/src/popup.html")
            pg.wait_for_timeout(2000)
            return pg

        # 1. status inicial ------------------------------------------------
        print("1) status inicial")
        pop = open_popup()
        st = pop.inner_text("#status")
        print("   ", repr(st))
        check("Automático" in st, "status mostra o modo de detecção")
        check(pop.evaluate("() => !!document.querySelector('#status .dot.on')"), "ponto verde aceso")
        check(pop.evaluate("() => document.getElementById('b-reload').hidden"), "botão de atualizar escondido")

        # 2. Redetectar -----------------------------------------------------
        print("2) Redetectar")
        pop.click("#b-redetect")
        pop.wait_for_timeout(2500)
        print("   ", repr(pop.inner_text("#status")))
        check("Automático" in pop.inner_text("#status"), "Redetectar responde")
        pop.close()

        # 3. Falar com o robô -----------------------------------------------
        print("3) Falar com o robô")
        pop = open_popup()
        try:
            pop.click("#b-chat")
        except Exception as exc:  # noqa: BLE001
            print("   (clique ignorado)", exc)
        chat.wait_for_timeout(1500)
        visivel = chat.evaluate("() => document.querySelector('#ar-root .ar-bubble').classList.contains('ar-visible')")
        form = chat.evaluate("() => getComputedStyle(document.querySelector('#ar-root .ar-form')).display")
        print("    balão visível:", visivel, "| campo:", form)
        check(bool(visivel), "balão abriu")
        check(form == "flex", "campo de conversa apareceu")

        # 4. Selecionar mensagem (picker) ------------------------------------
        print("4) Selecionar mensagem")
        pop = open_popup()
        try:
            pop.click("#b-pick")
        except Exception as exc:  # noqa: BLE001
            print("   (clique ignorado)", exc)
        chat.wait_for_timeout(1500)
        picker = chat.evaluate("() => !!document.querySelector('.ar-picker-tip')")
        print("    picker na página:", picker)
        check(bool(picker), "picker ativou na página")
        chat.evaluate(
            "() => { document.querySelector('.ar-picker-tip')?.remove();"
            " document.querySelector('.ar-picker-box')?.remove(); }"
        )
        pop.close()   # depois de escolher, o popup se fecha sozinho

        # 5. toggle "Andar" + movimento do robô ------------------------------
        print("5) toggle 'Andar'")
        pop = open_popup()
        pop.evaluate("() => { const w = document.getElementById('t-walk'); w.checked = false; w.dispatchEvent(new Event('change')); }")
        pop.wait_for_timeout(1200)
        walk = sw.evaluate("async () => (await chrome.storage.local.get(['walk'])).walk")
        print("    storage walk:", walk)
        check(walk is False, "toggle grava no storage")

        # a aba do chat precisa estar em FOCO: em segundo plano o Chrome
        # congela o requestAnimationFrame e o robô praticamente não anda
        chat.bring_to_front()

        # espera o robô assentar (velocidade ~ 0)
        still = False
        for _ in range(60):
            if abs(estado().get("vx", 0)) < 4:
                still = True
                break
            chat.wait_for_timeout(400)
        print("    robô parou:", still, "| estado:", estado())
        amostras = []
        for _ in range(8):
            chat.wait_for_timeout(500)
            amostras.append(pos())
        parado = max(abs(amostras[i + 1] - amostras[i]) for i in range(len(amostras) - 1))
        print(f"    com 'andar' off: {amostras[0]} -> {amostras[-1]} (maior passo {parado}px)")
        check(parado < 15, "robô fica parado com 'andar' off")

        # liga de novo (o popup segue vivo em segundo plano)
        pop.evaluate("() => { const w = document.getElementById('t-walk'); w.checked = true; w.dispatchEvent(new Event('change')); }")
        chat.evaluate("() => window.__pushAssistant('oi, de novo!')")
        chat.wait_for_timeout(1500)
        amostras = []
        for _ in range(24):          # 12 s: o robô pausa ~2-3 s entre passos
            chat.wait_for_timeout(500)
            amostras.append(pos())
        andando = max(abs(amostras[i + 1] - amostras[i]) for i in range(len(amostras) - 1))
        print(f"    com 'andar' on: {amostras[0]} -> {amostras[-1]} (maior passo {andando}px)")
        check(andando > 20, "robô volta a andar com 'andar' on")
        pop.close()

        # 6. aba sem o mascote: o popup tem que FALAR o que houve ------------
        print("6) aba sem mascote (popup não pode ficar mudo)")
        pop = open_popup("ghost")
        st = pop.inner_text("#status")
        print("   ", repr(st))
        check(bool(st.strip()) and ("Não consegui" in st or "não recebeu o robô" in st),
              "popup explica a falha (aba inválida)")
        pop.click("#b-chat")
        pop.wait_for_timeout(800)
        st2 = pop.inner_text("#status")
        print("   ", repr(st2))
        check(bool(st2.strip()) and "Não consegui" in st2, "botão também explica a falha")
        pop.close()

        # 7. página chrome:// ------------------------------------------------
        print("7) popup em página chrome://")
        chrome_tab = sw.evaluate("async () => { const t = await chrome.tabs.create({url: 'chrome://version'}); return t.id; }")
        sw.evaluate("async (id) => { await new Promise(r => setTimeout(r, 800)); }", chrome_tab)
        pop = open_popup("chrome")
        st = pop.inner_text("#status")
        print("   ", repr(st))
        check("chrome://" in st or "não permite" in st, "erro legível em página restrita")
        check(pop.evaluate("() => !!document.querySelector('#status .dot.on')") is False, "ponto fica apagado no erro")
        pop.close()
        sw.evaluate("async (id) => { await chrome.tabs.remove(id); }", chrome_tab)

        # 8. injeção via chrome.scripting ------------------------------------
        print("8) injeção via chrome.scripting")
        r = sw.evaluate(
            """async (tabId) => {
                try {
                  await chrome.scripting.insertCSS({target: {tabId}, files: ['src/robot.css']});
                  await chrome.scripting.executeScript({target: {tabId}, files: ['src/content.js']});
                  const res = await chrome.scripting.executeScript({
                    target: {tabId},
                    func: () => document.querySelectorAll('#ar-root').length
                  });
                  return {ok: true, raizes: res[0].result};
                } catch (e) { return {ok: false, error: String((e && e.message) || e)}; }
            }""",
            tabid,
        )
        print("   ", r)
        check(r.get("ok"), "scripting injeta sem erro")
        check(r.get("raizes") == 1, "injeção dupla não cria dois robôs")

        r2 = sw.evaluate(
            """async () => {
                try {
                  const t = await chrome.tabs.create({url: 'chrome://version'});
                  await new Promise(r => setTimeout(r, 900));
                  await chrome.scripting.executeScript({target: {tabId: t.id}, files: ['src/content.js']});
                  return {ok: true};
                } catch (e) { return {ok: false, error: String((e && e.message) || e)}; }
            }"""
        )
        print("   ", r2)
        check((not r2.get("ok")) and "chrome://" in r2.get("error", ""), "chrome:// dá erro legível")

        pop = open_popup()
        pop.screenshot(path=os.path.join(SHOTS, "10-popup.png"))
        pop.close()

        ctx.close()

    if server is not None:
        server.terminate()

    print("\n" + ("=" * 60))
    if failures:
        print(f"FALHAS: {len(failures)}")
        for f in failures:
            print("  -", f)
        sys.exit(1)
    print("TODOS OS TESTES DO POPUP PASSARAM")


if __name__ == "__main__":
    main()

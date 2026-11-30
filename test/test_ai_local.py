"""Testa o modo de IA com a configuração NO CÓDIGO (src/ai-config.local.js).

Escreve um arquivo de configuração local temporário (com uma chave falsa),
sobe um provedor falso compatível com OpenAI e confere que:

  - a extensão lê a chave e a URL do arquivo e chama o provedor direto
  - o provedor recebe o header Authorization: Bearer <chave>
  - a personalidade e a mensagem chegam no corpo da requisição
  - a resposta do provedor aparece no balão do Android
  - a chave NÃO é gravada no chrome.storage.local

Ao final, o arquivo temporário é apagado.
"""
import json
import os
import shutil
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from server_util import ensure_server, find_chrome

EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CONFIG = os.path.join(EXT, 'src', 'ai-config.local.json')
PORT = int(os.environ.get("AR_TEST_PORT", "8765"))
AI_PORT = int(os.environ.get("AR_AI_LOCAL_PORT", "8778"))

FAKE_KEY = 'sk-teste-local-NAO-USAR'
FAKE_REPLY = 'Resposta do provedor local: entendi o que você quer! 🤖'

failures = []


def check(cond, label):
    status = "OK  " if cond else "FAIL"
    print(f"[{status}] {label}")
    if not cond:
        failures.append(label)
    return bool(cond)


class FakeProvider(BaseHTTPRequestHandler):
    """Emula um provedor compatível com OpenAI (/v1/chat/completions)."""

    received = []

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get('content-length') or 0)
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw)
        except Exception:  # noqa: BLE001
            body = {'raw': raw.decode('utf-8', 'replace')}
        FakeProvider.received.append({
            'path': self.path,
            'auth': self.headers.get('Authorization') or '',
            'body': body
        })
        payload = json.dumps({
            "choices": [{"message": {"role": "assistant", "content": FAKE_REPLY}}]
        }).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *args):
        pass


DEFAULT_CONFIG = json.dumps({
    "enabled": True,
    "mode": "openai",
    "baseUrl": "https://api.minimax.chat/v1",
    "apiKey": "",
    "model": "MiniMax-M2"
}, indent=2, ensure_ascii=False) + "\n"


def write_config():
    """Escreve a config local temporária e devolve o conteúdo original."""
    original = None
    if os.path.exists(CONFIG):
        with open(CONFIG, encoding='utf-8') as fh:
            original = fh.read()
    with open(CONFIG, 'w', encoding='utf-8') as fh:
        json.dump({
            "enabled": True,
            "mode": "openai",
            "baseUrl": f"http://127.0.0.1:{AI_PORT}/v1",
            "apiKey": FAKE_KEY,
            "model": "modelo-de-teste"
        }, fh, indent=2)
    return original


def main():
    provider = ThreadingHTTPServer(("127.0.0.1", AI_PORT), FakeProvider)
    threading.Thread(target=provider.serve_forever, daemon=True).start()
    print(f"provedor falso em http://127.0.0.1:{AI_PORT}/v1\n")

    server = ensure_server(PORT)
    original = write_config()
    shutil.rmtree("/tmp/ar-profile-ai", ignore_errors=True)

    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                user_data_dir="/tmp/ar-profile-ai",
                executable_path=find_chrome(),
                headless=True,
                args=[
                    f"--disable-extensions-except={EXT}",
                    f"--load-extension={EXT}",
                    "--no-sandbox",
                ],
            )
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")

            # NÃO ligamos aiEnabled aqui de propósito: com a chave no arquivo,
            # a extensão tem que ligar a IA sozinha.
            sw.evaluate("""async (cfg) => { await chrome.storage.local.set(cfg); }""", {
                "aiMode": "comentar",
                "aiTimeout": 8000
            })
            sw.evaluate("async () => { await chrome.storage.local.remove(['aiEnabled', 'aiUserChoice']); }")
            time.sleep(1.5)   # o service worker já acordou e reavaliou o arquivo

            auto = sw.evaluate("async () => (await chrome.storage.local.get(['aiEnabled'])).aiEnabled")
            print("0) IA ligada sozinha pelo arquivo:", auto)
            check(auto is True, "a IA liga sozinha com a chave no arquivo")

            page = ctx.new_page()
            page.set_viewport_size({"width": 1100, "height": 760})
            page.goto(f"http://127.0.0.1:{PORT}/test/mock-chat.html?variant=role")
            try:
                page.wait_for_function(
                    "() => (document.querySelector('#ar-root .ar-line-robot')||{}).textContent?.length > 3",
                    timeout=20000,
                )
            except Exception as exc:  # noqa: BLE001
                print("   (timeout aguardando resposta da IA)", exc)

            # 1. o provedor foi chamado?
            print("1) chamada ao provedor")
            check(len(FakeProvider.received) == 1,
                  f"o provedor foi chamado exatamente uma vez ({len(FakeProvider.received)})")
            if FakeProvider.received:
                req = FakeProvider.received[0]
                print("   path:", req['path'], "| auth:", req['auth'])
                check(req['auth'] == f"Bearer {FAKE_KEY}",
                      "o header Authorization leva a chave do arquivo")
                check(req['path'].endswith('/chat/completions'),
                      f"a URL montada está certa ({req['path']})")
                body = req['body']
                check(isinstance(body.get('messages'), list) and body['messages'],
                      "a requisição tem mensagens")
                check(body.get('model') == 'modelo-de-teste', "o modelo do arquivo foi usado")
                system = [m for m in body.get('messages', []) if m.get('role') == 'system']
                check(bool(system) and 'Robô Android' in system[0].get('content', ''),
                      "a personalidade foi enviada como system")
                last = body['messages'][-1] if body.get('messages') else {}
                check('Estou pronto para ajudar' in str(last.get('content', '')),
                      "a mensagem do assistente foi enviada")

            # 2. a resposta apareceu no balão?
            print("2) resposta no balão")
            lines = page.evaluate(
                "() => [...document.querySelectorAll('#ar-root .ar-line-robot')].map(e => e.textContent)")
            print("   ", lines[:2])
            check(FAKE_REPLY in " ".join(lines), "a resposta do provedor apareceu no balão")

            # 3. a chave NÃO foi para o storage
            print("3) a chave não fica no navegador")
            dump = sw.evaluate("async () => JSON.stringify(await chrome.storage.local.get(null))")
            check(FAKE_KEY not in dump, "a chave não está no chrome.storage.local")
            check('apiKey' not in dump, "não existe campo apiKey no storage")

            # 4. a configuração local é detectada pela UI (sem vazar a chave)
            print("4) status da configuração local")
            opt = ctx.new_page()
            opt.goto(f"chrome-extension://{sw.url.split('/')[2]}/src/options.html")
            opt.wait_for_timeout(2000)
            local_text = opt.inner_text("#ai-local-status")
            print("   opções:", repr(local_text))
            check("chave encontrada" in local_text, "Opções mostram que a chave foi encontrada")
            check(FAKE_KEY not in local_text, "Opções não mostram a chave")
            opt.close()

            pop = ctx.new_page()
            pop.goto(f"chrome-extension://{sw.url.split('/')[2]}/src/popup.html")
            pop.wait_for_timeout(2000)
            pop_text = pop.inner_text("#ai-status")
            print("   popup:", repr(pop_text))
            check("chave no arquivo" in pop_text, "o popup mostra que a chave está no arquivo")
            check(FAKE_KEY not in pop_text, "o popup não mostra a chave")
            pop.close()

            # 5. escolha explícita do usuário tem prioridade
            print("5) desligar na mão o arquivo não re-liga")
            sw.evaluate("""async () => {
                await chrome.storage.local.set({ aiEnabled: false, aiUserChoice: false });
            }""")
            # abrir as opções faz o service worker reavaliar o arquivo
            opt2 = ctx.new_page()
            opt2.goto(f"chrome-extension://{sw.url.split('/')[2]}/src/options.html")
            opt2.wait_for_timeout(1500)
            depois = sw.evaluate("async () => (await chrome.storage.local.get(['aiEnabled'])).aiEnabled")
            print("   aiEnabled depois de desligar:", depois)
            check(depois is False, "a escolha do usuário na tela vale mais que o arquivo")
            check(len(FakeProvider.received) == 1,
                  f"nenhuma chamada extra ao provedor ({len(FakeProvider.received)})")
            opt2.close()

            ctx.close()
    finally:
        provider.shutdown()
        # devolve o arquivo como estava (ou o modelo vazio, se não existia)
        with open(CONFIG, 'w', encoding='utf-8') as fh:
            fh.write(original if original is not None else DEFAULT_CONFIG)
        if server is not None:
            server.terminate()

    print("\n" + ("=" * 60))
    if failures:
        print(f"FALHAS: {len(failures)}")
        for f in failures:
            print("  -", f)
        sys.exit(1)
    print("TODOS OS TESTES DA IA LOCAL PASSARAM")


if __name__ == "__main__":
    main()

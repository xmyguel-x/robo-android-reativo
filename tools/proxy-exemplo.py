#!/usr/bin/env python3
"""Backend de referência para o cérebro do Robô Android.

Este servidor é o "proxy" entre a extensão e o modelo de linguagem. A chave da
API fica aqui, em variável de ambiente — nunca dentro da extensão, nunca no
repositório, nunca no chrome.storage.local.

    export ROBO_AI_KEY="sua-chave"
    export ROBO_AI_BASE_URL="https://api.openai.com/v1"   # qualquer endpoint compatível
    export ROBO_AI_MODEL="gpt-4o-mini"
    python3 tools/proxy-exemplo.py --port 8787

Depois, em chrome://extensions → Opções → Cérebro do Android (IA):
    Serviço de IA = http://127.0.0.1:8787/

Contrato (docs/AI_BACKEND_CONTRACT.md):
    POST /            {message, context[], personality, maxTokens}  ->  {"reply": "..."}
    GET  /healthz                                              ->  {"ok": true}

Notas:
  - O endpoint e o formato acima seguem o padrão "Chat Completions" compatível
    com OpenAI. Se você usar outro provedor, confira a documentação oficial dele
    e ajuste `call_model()` — não invente endpoint.
  - Por padrão o servidor só escuta em 127.0.0.1. Em produção, publique em
    HTTPS, com autenticação e com a lista de origens restrita.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_INPUT = 2000
MAX_OUTPUT = 1000


def call_model(payload):
    """Chama o modelo e devolve o texto. Ajuste aqui para outro provedor."""
    key = os.environ.get("ROBO_AI_KEY", "")
    base = os.environ.get("ROBO_AI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.environ.get("ROBO_AI_MODEL", "gpt-4o-mini")

    system = payload.get("personality") or "Você é o Robô Android, um mascote com personalidade própria."
    messages = [{"role": "system", "content": system}]
    for turn in payload.get("context", [])[-4:]:
        role = "assistant" if turn.get("role") == "assistant" else "user"
        messages.append({"role": role, "content": str(turn.get("text", ""))[:600]})
    messages.append({"role": "user", "content": payload.get("message", "")[:MAX_INPUT]})

    body = json.dumps({
        "model": model,
        "messages": messages,
        "temperature": 0.9,
        "max_tokens": int(payload.get("maxTokens") or 400),
    }).encode("utf-8")

    req = urllib.request.Request(
        base + "/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as res:
        data = json.loads(res.read().decode("utf-8"))
    text = data["choices"][0]["message"]["content"]
    return text.strip()[:MAX_OUTPUT]


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):  # noqa: N802
        self._json(204, {})

    def do_GET(self):  # noqa: N802
        if self.path.rstrip("/") in ("/healthz", ""):
            self._json(200, {"ok": True, "model": os.environ.get("ROBO_AI_MODEL", "")})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length)[:20000]
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception:  # noqa: BLE001
            self._json(400, {"error": "JSON inválido"})
            return
        try:
            reply = call_model(payload)
        except urllib.error.HTTPError as exc:
            self._json(502, {"error": "provedor respondeu " + str(exc.code)})
            return
        except Exception as exc:  # noqa: BLE001
            self._json(502, {"error": str(exc)})
            return
        self._json(200, {"reply": reply})

    def log_message(self, fmt, *args):
        # log enxuto: não imprime o conteúdo das mensagens
        sys.stderr.write("[proxy] " + (fmt % args) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--host", default="127.0.0.1")
    args = ap.parse_args()

    if not os.environ.get("ROBO_AI_KEY"):
        print("aviso: ROBO_AI_KEY não está definida — as chamadas ao modelo vão falhar.")

    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"proxy do Robô Android em http://{args.host}:{args.port}/")
    print("use essa URL em chrome://extensions → Opções → Cérebro do Android (IA)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nencerrado")


if __name__ == "__main__":
    main()

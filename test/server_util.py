"""Ajudantes compartilhados pelos testes da extensão.

- ensure_server(): sobe o servidor estático do projeto (mock-chat.html) se
  ele não estiver no ar — assim cada teste roda sozinho, sem terminal extra.
- find_chrome(): localiza um Chromium completo (o headless shell do Playwright
  NÃO carrega extensões).
"""
import glob
import os
import socket
import subprocess
import sys
import time

EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def port_open(port):
    with socket.socket() as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def ensure_server(port):
    """Devolve o processo do servidor iniciado agora, ou None se já havia um."""
    if port_open(port):
        return None
    proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=EXT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(40):
        if port_open(port):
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

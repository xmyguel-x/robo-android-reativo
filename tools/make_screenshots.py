#!/usr/bin/env python3
"""Gera docs/capturas.svg — as capturas reais da extensão para o README.

Carrega a extensão de verdade no Chromium, captura o robô reagindo, a IA
respondendo e o popup, monta um montage e grava em um SVG (a imagem fica
embutida em base64, então o GitHub renderiza sem precisar de PNG no repo).

Os recortes saem da posição real dos elementos na página (o robô anda, então
nada de coordenadas fixas).

Uso:  python3 tools/make_screenshots.py
"""
import base64
import glob
import io
import os
import shutil
import socket
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("AR_SHOT_PORT", "8791"))

sys.path.insert(0, os.path.join(ROOT, 'test'))
try:
    from server_util import find_chrome
except Exception:  # noqa: BLE001
    find_chrome = None


def port_open(port):
    with socket.socket() as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def start_server(port):
    if port_open(port):
        return None
    proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        if port_open(port):
            return proc
        time.sleep(0.25)
    proc.terminate()
    return None


def chrome_path():
    if find_chrome:
        c = find_chrome()
        if c:
            return c
    for p in sorted(glob.glob("/root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome")):
        if os.path.exists(p):
            return p
    return None


# --- posição real dos elementos na página -----------------------------------

BOX_JS = """
(sel) => {
  const els = sel.map(s => document.querySelector(s)).filter(Boolean);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  els.forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
  });
  if (x1 < 0) return null;
  const pad = 16;
  const left = Math.max(0, x0 - pad);
  const top = Math.max(0, y0 - pad);
  return {
    x: left, y: top,
    width: Math.min(window.innerWidth, x1 + pad) - left,
    height: Math.min(window.innerHeight, y1 + pad) - top
  };
}
"""


def box_of(page, selectors):
    return page.evaluate("sel => (" + BOX_JS + ")(sel)", selectors)


def capture():
    """Roda a extensão e devolve um dicionário de capturas (bytes PNG)."""
    from playwright.sync_api import sync_playwright

    server = start_server(PORT)
    shots = {}
    shutil.rmtree('/tmp/ar-shots', ignore_errors=True)
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                user_data_dir='/tmp/ar-shots',
                executable_path=chrome_path(),
                headless=True,
                args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}", "--no-sandbox"],
            )
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
            ext_id = sw.url.split('/')[2]

            page = ctx.new_page()
            page.set_viewport_size({"width": 1100, "height": 760})
            page.goto(f"http://127.0.0.1:{PORT}/test/mock-chat.html?variant=role")
            page.wait_for_timeout(2500)

            # 1. robô comemorando (reação real à mensagem do assistente)
            page.get_by_role("button", name="Comemorando").click()
            page.wait_for_timeout(2000)
            box = box_of(page, ['#ar-root .ar-bubble', '#ar-root .ar-actor'])
            if box:
                shots['reacao'] = page.screenshot(clip=box)

            # 2. IA respondendo (conversa no balão)
            sw.evaluate("""async (cfg) => { await chrome.storage.local.set(cfg); }""", {
                "aiEnabled": True, "aiMode": "comentar", "aiTimeout": 8000
            })
            page.goto(f"http://127.0.0.1:{PORT}/test/mock-chat.html?variant=role")
            try:
                page.wait_for_function(
                    "() => (document.querySelector('#ar-root .ar-line-robot')||{}).textContent?.length > 3",
                    timeout=20000)
            except Exception:  # noqa: BLE001
                pass
            page.wait_for_timeout(1500)
            box = box_of(page, ['#ar-root .ar-bubble'])
            if box:
                shots['ia'] = page.screenshot(clip=box)

            # 3. popup — apontado para a aba do chat, como o popup real faz
            pop = ctx.new_page()
            pop.add_init_script("""
              (() => {
                const _q = chrome.tabs.query.bind(chrome.tabs);
                chrome.tabs.query = function (q, cb) {
                  const p = _q({}).then(all => {
                    const chat = all.filter(t => t.url && t.url.includes('mock-chat'));
                    return chat.length ? chat : all.filter(t => t.active);
                  });
                  if (typeof cb === 'function') p.then(res => cb(res));
                  return p;
                };
              })();
            """)
            pop.set_viewport_size({"width": 320, "height": 560})
            pop.goto(f"chrome-extension://{ext_id}/src/popup.html")
            pop.wait_for_timeout(2500)
            shots['popup'] = pop.screenshot()
            pop.close()

            ctx.close()
    finally:
        if server is not None:
            server.terminate()
    return shots


def build_montage(shots):
    """Monta o PNG do montage a partir das capturas."""
    from PIL import Image, ImageDraw, ImageFont

    def load(key):
        return Image.open(io.BytesIO(shots[key])).convert('RGB')

    def font(size, bold=False):
        paths = [
            '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
            '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
        ]
        for p in paths:
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
        return ImageFont.load_default()

    W, H = 1240, 720
    canvas = Image.new('RGB', (W, H), '#f3f4f0')
    draw = ImageDraw.Draw(canvas)

    def paste_panel(img, at, target_w, radius=18):
        w, h = img.size
        target_h = max(1, int(h * target_w / w))
        crop = img.resize((target_w, target_h), Image.LANCZOS)
        canvas.paste(crop, at)
        draw.rounded_rectangle([at[0], at[1], at[0] + target_w, at[1] + target_h],
                               radius, outline='#e2e6ec', width=2)
        return target_h

    h1 = paste_panel(load('ia'), (30, 96), 360)
    h2 = paste_panel(load('reacao'), (430, 96), 470)
    h3 = paste_panel(load('popup'), (930, 96), 280)

    f_bold = font(20, bold=True)
    f = font(16)
    draw.text((30, 42), 'A IA responde no balão', font=f_bold, fill='#14171e')
    draw.text((430, 42), 'Cada reação vira expressão e animação', font=f_bold, fill='#14171e')
    draw.text((930, 42), 'O popup', font=f_bold, fill='#14171e')
    draw.text((30, 96 + h1 + 16), 'O Android responde com texto próprio ao assistente.', font=f, fill='#7c7a72')
    draw.text((430, 96 + h2 + 16), 'Comemorando, triste, irritado, pensando… 15 humores.', font=f, fill='#7c7a72')
    draw.text((930, 96 + h3 + 16), 'IA, expressões e status à mão.', font=f, fill='#7c7a72')
    draw.text((30, 686), 'Robô Android Reativo · v1.2.1 · capturas reais da extensão rodando no Chromium', font=f, fill='#9a988f')

    buf = io.BytesIO()
    canvas.save(buf, format='PNG', optimize=True)
    return buf.getvalue()


def main():
    from PIL import Image  # noqa: F401  (checa se o Pillow está disponível)

    shots = capture()
    faltando = [k for k in ('ia', 'reacao', 'popup') if k not in shots]
    if faltando:
        raise SystemExit('não consegui capturar: ' + ', '.join(faltando))

    png = build_montage(shots)
    b64 = base64.b64encode(png).decode('ascii')

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     viewBox="0 0 1240 720" width="1240" height="720">
  <image width="1240" height="720" xlink:href="data:image/png;base64,{b64}" />
</svg>
'''
    out = os.path.join(ROOT, 'docs', 'capturas.svg')
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write(svg)
    print('gerado:', out, '(%d KB de PNG embutido)' % (len(png) // 1024))


if __name__ == '__main__':
    main()

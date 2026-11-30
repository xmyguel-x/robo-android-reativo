#!/usr/bin/env python3
"""Gera docs/preview.svg (imagem de capa do repositório).

Por que SVG e não PNG: o SVG é texto puro, então versiona e renderiza no GitHub
sem passar por upload binário.

A arte do robô NÃO é copiada aqui: o script extrai o SVG real de
`src/content.js` (a constante ROBOT_SVG) e só troca as cores/faces. Assim a
capa nunca fica defasada em relação ao mascote da extensão — inclusive a
"boca", que na versão atual não é desenhada: ela é a fenda entre a cabeça e o
tronco (a cabeça sobe e inclina ao falar).
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, 'src', 'content.js')

GREEN = '#a4c639'
DARK = '#14171e'
MUTED = '#7c7a72'
WHITE = '#ffffff'


# --------------------------------------------------------------------- arte --

def _split_top_level(text):
    """Divide um array JS em elementos, respeitando strings e parênteses."""
    parts, buf, depth, quote = [], [], 0, None
    for ch in text:
        if quote:
            buf.append(ch)
            if ch == quote and buf[-2:-1] != '\\':
                quote = None
            continue
        if ch in "'\"":
            quote = ch
            buf.append(ch)
            continue
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ',' and depth == 0:
            parts.append(''.join(buf))
            buf = []
            continue
        buf.append(ch)
    if ''.join(buf).strip():
        parts.append(''.join(buf))
    return parts


def _unescape_js(text):
    return (text.replace("\\'", "'")
                .replace('\\"', '"')
                .replace('\\n', '\n')
                .replace('\\\\', '\\'))


def extract_robot_svg(content_js):
    """Roda o pedaço de JS que monta o ROBOT_SVG e devolve o SVG pronto."""
    star = re.search(r"const STAR = '([^']*)'", content_js).group(1)
    heart = re.search(r"const HEART = '([^']*)'", content_js).group(1)
    block = re.search(r"const ROBOT_SVG = \[(.*?)\]\.join\(''\);", content_js, re.S).group(1)

    out = []
    for raw in _split_top_level(block):
        el = raw.strip()
        if not el:
            continue
        if el.startswith("'"):
            out.append(_unescape_js(el[1:-1]))
        elif el == 'STAR':
            out.append(star)
        elif el == 'HEART':
            out.append(heart)
        elif el.startswith('EYE('):
            nums = re.findall(r'-?\d+(?:\.\d+)?', el)
            out.append('<circle cx="%s" cy="%s" r="%s"/>' % (nums[0], nums[1], nums[2]))
        elif el.startswith('ARC('):
            d = re.search(r"ARC\('([^']*)'\)", el).group(1)
            out.append('<path d="%s"/>' % d)
        else:
            raise ValueError('elemento desconhecido no ROBOT_SVG: ' + el[:60])
    # o <svg> do mascote não tem width/height (na extensão quem dá o tamanho é o
    # CSS). Na capa precisa de tamanho fixo, senão ele ocupa o viewport inteiro.
    svg = ''.join(out)
    svg = svg.replace('<svg class="ar-svg" viewBox="0 0 207 243"',
                      '<svg class="ar-svg" width="207" height="243" viewBox="0 0 207 243"', 1)
    return svg


# ------------------------------------------------------------------- estilos --

BASE_CSS = """
  .ar-face { display: none; }
  .ar-body, .ar-head-shape, .ar-limb { fill: %(green)s; }
  .ar-antennas path { fill: none; stroke: %(green)s; stroke-width: 5; stroke-linecap: round; }
  .ar-eyes { fill: #fff; }
  .ar-eyes path { fill: none; stroke: #fff; stroke-width: 4.4; stroke-linecap: round; }
  .ar-eyes circle { fill: #fff; }
  .ar-eyes rect { fill: #fff; }
  .ar-eyes .ar-pupil { fill: %(green)s; }
  .ar-eyes .ar-heart, .ar-eyes .ar-star { fill: #fff; stroke: none; }
""" % {'green': GREEN}


def robot(robot_svg, face, uid, x, y, scale, extra_css=''):
    """Um robô com a expressão `face` (usa a arte real do content.js)."""
    css = "#%s .ar-face-%s { display: inline; }" % (uid, face)
    return f'''
  <g id="{uid}" transform="translate({x},{y}) scale({scale})">
    <style>{css}</style>
    {robot_svg}
  </g>'''


def bubble(x, y, w, h, badge, text, sub=None, ai=None):
    """Balão no estilo do da extensão (branco, borda suave, etiqueta de humor)."""
    out = [f'''
  <g>
    <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="22" fill="#fff" stroke="#e9e3d6" />
    <path d="M{x + 18} {y + h} l-40 34 l58 -26 z" fill="#fff" stroke="#e9e3d6" />''']
    if badge:
        out.append(f'''
    <rect x="{x + 26}" y="{y + 26}" width="150" height="30" rx="15" fill="{GREEN}" opacity="0.18" />
    <circle cx="{x + 44}" cy="{y + 41}" r="5.5" fill="{GREEN}" />
    <text x="{x + 60}" y="{y + 47}" font-size="14" font-weight="700" fill="#4e6b12" letter-spacing="1">{badge}</text>''')
    ty = y + (96 if badge else 56)
    out.append(f'''    <text x="{x + 26}" y="{ty}" font-size="24" font-weight="500" fill="{DARK}">{text}</text>''')
    if sub:
        out.append(f'''    <text x="{x + 26}" y="{ty + 34}" font-size="18" fill="{MUTED}">{sub}</text>''')
    if ai:
        out.append(f'''
    <rect x="{x + 26}" y="{y + h - 76}" width="{w - 52}" height="52" rx="14" fill="#f4f7ec" />
    <text x="{x + 44}" y="{y + h - 48}" font-size="17" fill="#4e6b12"><tspan font-weight="700">android:</tspan> {ai}</text>''')
    out.append('  </g>')
    return ''.join(out)


def main():
    with open(CONTENT, encoding='utf-8') as fh:
        content_js = fh.read()
    robot_svg = extract_robot_svg(content_js)
    if 'ar-face' not in robot_svg:
        raise SystemExit('a arte do robô não foi reconhecida em src/content.js')

    gallery = [
        ('neutral', 'neutro'),
        ('happy', 'alegre'),
        ('excited', 'empolgado'),
        ('love', 'apaixonado'),
        ('thinking', 'pensando'),
        ('angry', 'irritado'),
    ]

    mini = []
    for i, (face, label) in enumerate(gallery):
        x = 356 + i * 133
        mini.append(robot(robot_svg, face, 'mini%d' % i, x, 430, 0.55))
        mini.append(f'<text x="{x + 57}" y="588" text-anchor="middle" font-size="16" '
                    f'font-weight="600" fill="{MUTED}">{label}</text>')

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 700" width="1200" height="700"
     font-family="Outfit, 'Segoe UI', system-ui, sans-serif">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f8f7f2" />
      <stop offset="1" stop-color="#eaf1dd" />
    </linearGradient>
  </defs>
  <style>{BASE_CSS}</style>
  <rect width="1200" height="700" fill="url(#bg)" />

  <ellipse cx="196" cy="430" rx="128" ry="19" fill="{DARK}" opacity="0.08" />
  {robot(robot_svg, 'excited', 'heroi', 40, 96, 1.42)}
  {bubble(360, 74, 800, 250, 'EMPOLGADO',
          'Uau, que coisa incr&#237;vel!! O rob&#244; j&#225; est&#225; andando e falando.',
          'Cada rea&#231;&#227;o da mensagem vira uma anima&#231;&#227;o diferente.',
          ai='deixa eu dar uma olhada nisso! &#128512;')}

  <rect x="330" y="356" width="830" height="280" rx="24" fill="#fff" opacity="0.72" stroke="#e9e3d6" />
  <text x="356" y="396" font-size="15" font-weight="700" fill="{MUTED}" letter-spacing="1">EXPRESS&#209;ES</text>
  {''.join(mini)}
</svg>
'''

    out = os.path.join(ROOT, 'docs', 'preview.svg')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write(svg)
    print('gerado:', out, '(%d bytes)' % len(svg.encode('utf-8')))


if __name__ == '__main__':
    main()

# Robô Android Reativo

Extensão Chrome (Manifest V3) que transforma a mensagem do assistente em **gesto**: o Robô Android
lê a última mensagem da página, sente a **reação** que ela carrega e anda pela tela **falando** —
com a mensagem transcrita em um balão de fala.

![Robô Android Reativo](docs/preview.svg)

![Capturas reais da extensão](docs/capturas.svg)

> A capa e as capturas são **geradas pelo próprio código**: `tools/make_preview.py` monta a capa
> vetorial extraindo a arte do robô direto de `src/content.js` (nunca desanda junto com o mascote) e
> `tools/make_screenshots.py` roda a extensão num Chromium de verdade para fotografar o robô
> reagindo, a IA respondendo e o popup. Para atualizar: `python3 tools/make_preview.py &&
> python3 tools/make_screenshots.py`.

## O que ela faz

| Comportamento | Detalhe |
|---|---|
| **Lê a mensagem** | Observa o DOM e captura o texto do assistente (com streaming: espera o texto parar) |
| **Acha o chat sozinho** | 3 camadas de detecção — manual, marcador no DOM e descoberta estrutural |
| **Sente a reação** | Léxico PT-BR/EN + emoji + pontuação → 15 humores detectáveis |
| **Anima** | Cada humor tem uma animação de corpo, uma expressão facial e partículas |
| **Fala** | Balão com efeito de máquina de escrever (e voz opcional via Web Speech API) |
| **Anda** | Passeia pelo rodapé com ciclo de passos real (as pernas giram com a distância percorrida) |
| **Responde (IA)** | O Android responde com texto próprio — chave e URL no arquivo `src/ai-config.local.json` ou em um backend |

Tudo roda localmente no navegador. **Por padrão nenhum texto sai do navegador** — só quando você
ligar a IA e apontar um backend (veja a seção *Cérebro (IA)*).

## Interação e física

O robô tem física própria (gravidade, quique, inércia) e responde ao mouse/toque. Dá para desligar em **Opções → Robô interativo**.

| Ação | O que acontece |
| --- | --- |
| Passar o mouse por cima | Ele acena |
| Clique | Pula e fala uma frase curta (se estiver dormindo, acorda assustado) |
| Cliques repetidos (5×) | Fica irritado |
| Duplo clique | Pulo com giro no ar |
| Segurar parado (~0,6 s) | Carinho: olhos de coração |
| Arrastar | Ele é levantado: pernas e braços balançam, corpo inclina como pêndulo |
| Soltar em movimento | Arremesso com gravidade, quica no chão e nas paredes, levanta poeira; queda forte deixa ele tonto |
| Cursor na tela | Olhos e cabeça seguem o cursor (sem cursor, ele olha ao redor) |
| Parado | Se espreguiça/boceja, dá pulinhos e acena de vez em quando |

Animação: passos com aceleração suave, inclinação ao andar, antenas e cabeça elásticas (molas), squash & stretch ao pular e pousar, sombra que encolhe com a altura.

## Reações reconhecidas

| Humor | Gatilhos típicos | Expressão | Animação |
|---|---|---|---|
| `comemorando` | "parabéns", 🎉, 🥳 | olhos de estrela | giro de 360° + confete |
| `alegre` | "obrigado", "perfeito", ✅ | olhos arqueados | quique |
| `empolgado` | "incrível", "uau", 🔥, 😄 | olhos de estrela | pulo |
| `apaixonado` | "amo", ❤️, 🥰 | corações | batida |
| `triste` | "decepcionado", 😢, 😞 | olhos caídos | desmancha |
| `irritado` | "odeio", 😡, "erro" | sobrancelhas | tremor + glitch de cor |
| `surpreso` | "inesperado", 😮, ❗ | olhos arregalados | estalo de escala |
| `pensando` | "talvez", "vou verificar", 🤔 | olho para cima | inclinação + "…" |
| `confuso` | "não sei", "???" | olhos tortos | bamboleio |
| `cansado` | "cansado", 😴 | olhos semicerrados | balanço lento |
| `assustado` | "perigo", 😱, ⚠️ | olhos arregalados | tremor |
| `orgulhoso` | "conquistei", "accomplished" | olhar para cima | peito estufado |
| `deu ruim` | "falhou", "não funcionou", 🛑 | sobrancelhas | glitch |
| `neutro` | qualquer outra coisa | olhos normais | aceno |

## Instalação

### A partir do clone

```bash
git clone https://github.com/xmyguel-x/robo-android-reativo.git
cd robo-android-reativo
python3 tools/restore_assets.py     # materializa os ícones PNG (ver nota abaixo)
```

Depois:

1. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e selecione a pasta do projeto.
3. Abra o chat que você usa e recarregue a página (F5).

> No Chrome, o content script só roda em páginas `http(s)`. Se usar o app local em `file://`,
> habilite **Permitir acesso a URLs de arquivo** na página da extensão.

### Nota sobre os ícones

Os `icons/*.png` são versionados **em base64** — a API de push do GitHub só aceita texto, então os
binários não sobem íntegros por lá. O `tools/restore_assets.py` converte cada arquivo de base64
para PNG de verdade e liga o bloco `icons` do `manifest.json` (é idempotente). Se você baixou um
pacote com os ícones já prontos, esse passo não é necessário — a extensão carrega e funciona
mesmo sem ele, só fica com o ícone padrão do Chrome na barra.

## Apontar o robô para a sua mensagem

O robô **encontra o chat sozinho**. A detecção acontece em três camadas, nessa ordem:

1. **Manual** — se você já escolheu um elemento no popup, ele manda em tudo.
2. **Marcador no DOM** — quando a página marca o papel de cada mensagem
   (`data-role="assistant"`, `data-message-author-role`, `data-author`, `data-testid`,
   classes como `assistant`/`agent`/`bot`/`mcode`/`mavis`…).
3. **Estrutural** — quando não há marcador nenhum, a extensão **descobre a lista de mensagens
   sozinha**: acha os blocos repetidos (mesma tag + mesma classe, com texto), classifica cada um
   como *assistente*, *usuário* ou *desconhecido* e escolhe os do assistente. Os sinais usados,
   em ordem: atributos e classes → posição na tela (em chat LTR o usuário fica à direita) →
   alternância (em chat, as mensagens se alternam; a última resposta é a do assistente).

O popup mostra sempre qual camada está ativa (`Automático — marcador no DOM`,
`Automático — estrutura do chat`, `Manual`) e quantas mensagens foram lidas.

Se a sua página for muito exótica, aponte manualmente:

1. Abra o popup da extensão → **Selecionar mensagem na página**.
2. Clique no balão do assistente na página. O seletor CSS é salvo automaticamente.

E **Redetectar automaticamente** volta para a detecção por conta própria. Você também pode digitar
o seletor manualmente em **Opções → Leitura das mensagens**.

### Se o popup parecer "mudo"

Se nenhum botão do popup responder, o popup agora **diz o que está acontecendo** em vez de ficar
silencioso. São três casos possíveis:

| Situação | O que o popup mostra |
|---|---|
| A aba foi aberta **antes** de instalar/atualizar a extensão | O robô é **injetado na hora** (`chrome.scripting`) e os botões passam a funcionar |
| A aba ainda roda a **versão antiga** do mascote | Status *Aba desatualizada* + botão **Atualizar esta aba** (recarrega a aba) |
| A aba é uma página que bloqueia extensão (`chrome://`, loja do Chrome) | *Não consegui acessar esta aba: esta página não permite extensão…* |

Na maioria dos casos, **recarregar a aba (F5)** já resolve — o content script só é injetado em
páginas carregadas depois da instalação/atualização da extensão.

## Cérebro (IA): o Android respondendo com texto próprio

Além de reagir e repetir a mensagem do assistente, o Android pode **responder**. A resposta é
gerada por um modelo de linguagem, com a personalidade dele — não é uma paráfrase do que chegou.

### Jeito 1 — chave e URL direto no código (o mais direto)

Edite **`src/ai-config.local.json`** e cole a sua chave e a URL do serviço:

```json
{
  "enabled": true,
  "mode": "openai",
  "baseUrl": "https://api.minimax.chat/v1",
  "apiKey": "cole-aqui-sua-chave",
  "model": "MiniMax-M2"
}
```

Depois: salve → `chrome://extensions` → **Recarregar** na extensão. **Pronto — a IA liga sozinha**:
com `"enabled": true` e a chave preenchida, a extensão acende o cérebro sozinha, sem precisar
mexer em nenhum toggle. (Se você desligar o *Cérebro (IA)* na tela, a sua escolha vale: o arquivo
não religa sozinho.)

O arquivo já vem pronto no pacote; se você clonou do GitHub, copie
`src/ai-config.exemplo.json` para `src/ai-config.local.json`.

* `mode` — `openai` para qualquer API compatível com OpenAI (OpenAI, **MiniMax**, Groq, OpenRouter,
  Together, Ollama, LM Studio…), `anthropic` para a API nativa da Anthropic, `proxy` para o modo
  com backend (abaixo);
* `baseUrl` — a base da API. A extensão acrescenta `/chat/completions` sozinha (no modo `anthropic`,
  `/v1/messages`). Se você colar a URL completa, ela é usada como está;
* `model` — o nome do modelo;
* `enabled` — `true` faz a extensão **usar este arquivo e ligar a IA sozinha**.

**Segurança:** esse arquivo está no `.gitignore` — a chave **não vai para o GitHub** e **não é
gravada no navegador** (ela fica só em memória, enquanto a extensão está carregada). Não compartilhe
o ZIP com a chave preenchida.

### Jeito 2 — backend/proxy (a chave fica no servidor)

```bash
export ROBO_AI_KEY="sua-chave"
export ROBO_AI_BASE_URL="https://api.openai.com/v1"   # qualquer endpoint compatível
export ROBO_AI_MODEL="gpt-4o-mini"
python3 tools/proxy-exemplo.py --port 8787
```

### Apontar a extensão (jeito 2)

`chrome://extensions` → **Opções** → **Cérebro do Android (IA)**:

* **Respostas inteligentes** — liga/desliga;
* **Quando responder** — comentar a mensagem do assistente, responder às suas mensagens, ou os dois;
* **Chave e URL no código** — mostra se o `src/ai-config.local.json` foi encontrado (sem mostrar a chave);
* **Serviço de IA (proxy)** — `http://127.0.0.1:8787/`;
* **Testar conexão** — mostra *conectado*, *desconectado* ou *erro*, e por onde está falando
  (*arquivo* ou *proxy*).

Sem backend configurado, o Android usa o **mini cérebro local**: respostas curtas, sem internet e
sem chave nenhuma. O recurso continua funcionando (e testável) sem nenhum setup.

O contrato do backend está em [`docs/AI_BACKEND_CONTRACT.md`](docs/AI_BACKEND_CONTRACT.md) e a
auditoria da implementação em [`docs/AI_INTEGRATION_AUDIT.md`](docs/AI_INTEGRATION_AUDIT.md).

### Conversando direto com ele

Com a IA ligada aparece um campo no balão: escreva e o Android responde (e reage ao tom da própria
resposta). A resposta do Android **nunca** é enviada de volta para o campo do chat do site — ela
vive só no balão.

### Proteções

* cada mensagem vira **uma** chamada (dedup por hash + trava de execução);
* a resposta do Android não entra no DOM da página, então **não há loop**;
* só a mensagem atual e até 3 turnos de contexto vão para o backend (limite de 2000 caracteres);
* timeout, limite de tamanho e tratamento de erro — se o backend cair, o mini cérebro assume;
* o texto do modelo é apenas exibido e falado: nunca é executado nem vira instrução.

## Opções

* **Cérebro (IA)** — liga/desliga, quando responder, endpoint, personalidade, timeout e teste de conexão.
* **Voz** — ativar leitura em voz alta, escolher a voz, velocidade e tom.
* **Aparência** — tamanho do robô, largura do balão, tempo até o balão sumir, etiqueta de humor.
* **Ajustes rápidos** no popup: robô ativo, andar, falar, cérebro e "Falar com o robô agora".

## Como funciona por dentro

```
src/content.js   mascote, física, detecção de reação, balão, fluxo da IA
src/robot.css    layout do balão, expressões, keyframes de cada reação
src/popup.*      atalhos rápidos + seleção do elemento na página
src/options.*    preferências completas
src/background.js  padrões, mini cérebro local e ponte com o backend de IA
tools/           capa SVG, restauração dos ícones e proxy de exemplo
docs/            contrato do backend e auditoria da integração
```

O robô é um SVG articulado montado à mão: cabeça, antenas, corpo, braços e pernas são grupos
independentes. O ciclo de caminhada é calculado em `requestAnimationFrame` a partir da
**distância percorrida** (e não do tempo), então as pernas giram sempre na direção do movimento e
param quando o robô para.

## Testes

```bash
cd android-robot-extension
python3 test/test_extension.py     # mascote, detecção, reações, IA (modo proxy)
python3 test/test_popup.py         # botões do popup
python3 test/test_ai_local.py      # IA com a chave no arquivo (src/ai-config.local.json)
```

Cada teste sobe o servidor do mock-chat sozinho, se precisar — não é preciso abrir nenhum terminal
extra.

O teste carrega a extensão de verdade no Chromium, abre `test/mock-chat.html` e confere injeção
do mascote, leitura da mensagem, detecção de cada reação, expressão resultante e locomoção.

`test/test_popup.py` abre o **popup real** (`src/popup.html`) sobre a aba do chat e confere que os
botões respondem, que os toggles gravam no `chrome.storage.local`, que o robô para/anda com o
toggle *Andar*, que a injeção via `chrome.scripting` funciona (sem duplicar o mascote) e — o mais
importante — que **uma falha aparece na tela** em vez de deixar todos os botões mudos.

`test/test_ai_local.py` escreve uma configuração local temporária, sobe um provedor falso compatível
com OpenAI e confere que a chave do arquivo vira o header `Authorization`, que a personalidade e a
mensagem chegam na requisição, que a resposta aparece no balão e que **a chave não é gravada no
`chrome.storage.local`**.

O mock aceita `?variant=` e reproduz cinco DOMs de chat diferentes — é o que prova a detecção
automática:

| Variante | DOM | Camada esperada |
|---|---|---|
| `role` | `data-role="assistant"` | marcador |
| `attribute` | `data-message-author-role="assistant"` | marcador |
| `class` | `class="message assistant"` | marcador |
| `aligned` | sem marcador, usuário à direita | estrutura |
| `plain` | sem marcador, sem alinhamento | estrutura |

As capturas ficam em `test/shots/`.

## Privacidade

**Sem a IA ligada**, a extensão não faz nenhuma requisição de rede: leitura do DOM, detecção de
humor, animação e voz acontecem inteiramente no navegador.

**Com a IA ligada**, a mensagem atual do chat (mais até 3 turnos de contexto, no máximo 2000
caracteres) é enviada ao serviço que você configurou — o backend/proxy ou, no modo "chave no
código", o provedor escolhido por você. O texto do modelo é apenas exibido e falado: nada é
executado, nada é injetado no chat do site, e o histórico de mensagens não é registrado em log
pelo proxy de exemplo.

No modo "chave no código" (`src/ai-config.local.json`), a chave fica **só na sua máquina**: ela não
é gravada no `chrome.storage.local`, não entra no GitHub (o arquivo está no `.gitignore`) e não é
distribuída no pacote. Quem ainda preferir o proxy tem o mesmo recurso com a chave no servidor.

O botão *Testar conexão* mostra o estado da conexão (conectado / desconectado / erro) para você
saber exatamente para onde o texto está indo.

## Licença

MIT

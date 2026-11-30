# Auditoria: integração de IA do Robô Android

> Documento pedido em `ANDROID_AI_INTEGRATION_SPEC.md`. Relato do que **existia** no
> código quando a integração foi planejada, do que foi reaproveitado, dos riscos
> encontrados e do que foi de fato implementado e testado.

## 1. Como a extensão capturava as mensagens (antes)

| Peça | Arquivo | Papel |
|---|---|---|
| Observador de DOM | `src/content.js` → `startObserver()` | `MutationObserver` em `document.documentElement`, com `childList/subtree/characterData` |
| Selector da mensagem | `src/content.js` → `ASSISTANT_SELECTORS` / `detectGroup()` | 3 camadas: seletor manual → marcador no DOM → descoberta estrutural |
| Estabilização de streaming | `src/content.js` → `scheduleScan()` | timer de `settleMs` (650 ms) rearmado a cada mutação; só processa quando o texto para |
| Exibição | `src/content.js` → `deliver()` → `showBubble()` / `typeText()` | balão com efeito de máquina de escrever |
| Reação | `src/content.js` → `detectReaction()` | léxico PT/EN + emoji + pontuação → 14 humores |
| Voz | `src/content.js` → `speak()` | `speechSynthesis` |

**Ponto mais seguro para integrar a IA:** depois de `deliver()`, ou seja, quando o texto já
está estável (streaming concluído) e a mensagem já foi identificada como do assistente.
Foi aí que a chamada ao backend foi inserida.

## 2. Distinguir assistente / usuário / mensagens antigas

Já existia `classifyItem()`, que classifica cada item da lista como `assistant`, `user` ou
`unknown` (por atributo, classe e alinhamento na tela).

**Limitação encontrada na auditoria (e corrigida aqui):** no modo *marcador*, o grupo
detectado continha **apenas** as mensagens do assistente — as mensagens do usuário ficavam
invisíveis. Isso não afetava o mascote (que só lia o assistente), mas impedia o Android de
responder a você. A correção foi montar o grupo a partir do **pai comum** das mensagens
marcadas (`commonParent()` + `buildMarkerGroup()`), de modo que a lista inteira entra na
classificação, e separar os papéis com `splitRoles()`.

**Como evitar responder de novo à mesma mensagem:** `aiSeen` (conjunto de hashes do texto),
uma trava `aiBusy` (uma chamada por vez) e um `aiToken` (descarta respostas obsoletas).
O balão do Android **nunca** entra no DOM da página, então ele não pode ser lido como
"nova mensagem" — o que elimina o loop por construção.

## 3. A arquitetura permitia chamar uma API externa?

Sim, com uma ressalva de segurança. O `manifest.json` já pedia `host_permissions:
["<all_urls>"]`, o que dá ao service worker permissão de rede. O que **não** devia acontecer:
gravar a chave da API no `chrome.storage.local` (ela ficaria no disco do navegador e,
se o usuário distributing o pacote, no repositório).

## 4. Arquitetura escolhida para proteger a chave

A extensão **não guarda chave nenhuma**. Ela conversa com um backend seu:

```
contenúdo script ──(mensagem + contexto)──▶ service worker ──▶ backend do usuário ──▶ modelo
                                                      │                                      │
                                                      └──────(reply)─────────────────────────┘
```

* A chave fica no backend, em variável de ambiente/secret manager.
* A extensão só conhece a **URL** do backend.
* Contrato em `docs/AI_BACKEND_CONTRACT.md`; implementação de referência em
  `tools/proxy-exemplo.py` (Python puro, sem dependências).
* Sem backend configurado, o **mini cérebro local** assume: respostas curtas, sem rede,
  sem chave — o recurso continua utilizável e testável.

## 5. O que foi preservado

Mascote, 14 emoções (a 15ª, `dormindo`, veio na versão nova), balão com máquina de
escrever, caminhada com física,_cutucar/arrastar/carinho e a voz — **nada foi reescrito**;
a IA entrou como mais uma etapa dentro do fluxo que já existia.

## 6. Riscos encontrados (e como foram tratados)

| Risco | Tratamento |
|---|---|
| Loop: o Android responder à própria resposta | a resposta só existe no balão da extensão, fora do DOM da página |
| Chamadas duplicadas por streaming/animação | dedup por hash + trava `aiBusy` + `aiToken` |
| Corrida do `onInstalled` sobrescrevendo preferências | `applyDefaults()` reconfere o storage antes de escrever (corrigido nesta revisão) |
| Segredo vazando para o navegador/repo | a chave vive só no backend; a extensão não tem campo de chave |
| Resposta do modelo ser tratada como instrução | o texto é apenas exibido e falado — nunca executado nem injetado no chat |
| Envio de dados demais | só a mensagem atual + até 3 turnos; limite de 2000 caracteres de entrada e 1000 de saída |
| Backend fora do ar | timeout (20 s), mensagem amigável no balão e queda para o mini cérebro |
| Permissões amplas | nenhuma permissão nova foi adicionada |

## 7. O que foi implementado (e está testado)

* `src/background.js` — cliente do backend, mini cérebro local, teste de conexão.
* `src/content.js` — fluxo de comentário/resposta, dedup, trava, histórico no balão,
  campo de conversa direta com o Android.
* `src/options.html` / `src/options.js` — seção "Cérebro do Android (IA)": liga/desliga,
  quando responder, endpoint, personalidade, timeout e botão de teste de conexão.
* `src/popup.*` — atalho "Cérebro (IA)" e "Falar com o robô agora".
* `docs/AI_BACKEND_CONTRACT.md` — contrato do backend.
* `tools/proxy-exemplo.py` — proxy de referência.

## 8. Testes executados

`test/test_extension.py` carrega a extensão num Chromium real com um **backend de IA
emulado** e verifica:

1. o mascote é injetado e o balão existe;
2. a mensagem do assistente é detectada em **5 DOMs de chat diferentes**;
3. cada uma das 6 reações vira a expressão certa;
4. o robô se locomove e a animação de reação roda;
5. o Android fala a resposta vinda do backend;
6. o backend é chamado **exatamente uma vez** por mensagem;
7. a mensagem, a personalidade e o contexto chegam ao backend;
8. **nenhuma chamada extra** aparece depois — ou seja, não há loop;
9. a conversa digitada no balão também chega ao backend.

**Resultado: 34 verificações, todas passando.**

## 9. O que ainda não está pronto (honestidade)

* **Não há provedor escolhido nem modelo cadastrado** — a extensão é agnóstica e o backend
  é seu. O `tools/proxy-exemplo.py` usa o formato "Chat Completions" compatível com OpenAI;
  para outro provedor, ajuste `call_model()` conforme a **documentação oficial** dele.
* **Não há autenticação no backend**: o proxy de exemplo é para uso local. Em produção, use
  HTTPS + autenticação + restrição de origem.
* **A detecção automática foi validada contra mocks**, não contra o DOM real do app MCode:
  a página real pode exigir o seletor manual (um clique no balão do assistente).
* A IA não é usada para reagir a **páginas que não sejam o chat monitorado** — nem deve ser.

---

## 10. Adendo (v1.2.0): configuração no código, a pedido do usuário

O usuário pediu explicitamente uma opção para **colar a chave e a URL direto no código**, sem
montar proxy. Implementado como `src/ai-config.local.json`:

* a extensão chama o provedor **direto** (formato compatível com OpenAI; também Anthropic e proxy);
* a chave é lida com `fetch` + `JSON.parse` — **nada é executado**;
* a chave fica **apenas em memória** — nunca vai para o `chrome.storage.local`
  (verificado em `test/test_ai_local.py`);
* o arquivo está no **`.gitignore`**: não sobe para o GitHub nem entra no pacote publicado;
* a UI mostra apenas *chave encontrada · URL · modelo* — **a chave não aparece na tela**;
* o modo proxy continua disponível e tem **prioridade apenas quando não há chave local**.

Teste novo: `test/test_ai_local.py` — 13 verificações (header `Authorization` com a chave do
arquivo, URL montada, modelo, personalidade como `system`, mensagem enviada, resposta no balão,
chave ausente do storage, status na UI do popup e das opções).

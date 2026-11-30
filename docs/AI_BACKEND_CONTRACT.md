# Contrato do backend de IA

A extensão **não guarda chave de API**. Ela fala com um backend seu, que guarda a chave no servidor
(variável de ambiente / secret manager) e devolve só a resposta do modelo.

## Requisição

`POST <endpoint>` — `Content-Type: application/json`

```json
{
  "message": "Oi! Estou pronto para ajudar. O que vamos construir hoje?",
  "context": [
    { "role": "user", "text": "pode me ajudar com isso?" },
    { "role": "assistant", "text": "Oi! Estou pronto para ajudar…" }
  ],
  "personality": "Você é o Robô Android…",
  "maxTokens": 400,
  "source": "assistant"
}
```

| Campo | Significado |
|---|---|
| `message` | o texto que o Android deve responder (até 2000 caracteres) |
| `context` | até 4 turnos recentes da conversa, só do chat monitorado |
| `personality` | a instrução de sistema configurada pelo usuário |
| `maxTokens` | teto de tokens sugerido ao modelo |
| `source` | `assistant` (comentário da mensagem do assistente), `user` (resposta a você) ou `test` |

A extensão **nunca** envia senhas, formulários de outras abas, dados pessoais ou o conteúdo de
páginas que não sejam o chat monitorado.

## Resposta

Qualquer um destes formatos serve:

```json
{ "reply": "texto da resposta" }
```

ou `{"text": "..."}`, `{"content": "..."}`, `{"message": "..."}`, ou ainda a resposta direta de uma
API compatível com Chat Completions (`{"choices":[{"message":{"content":"..."}}]}`). Texto puro
também é aceito.

A resposta é limitada a 1000 caracteres e nunca é executada — é apenas exibida e falada.

## Erros e limites

* A extensão aplica timeout (configurável, padrão 20 s) e aborta a requisição.
* Erro de rede ou HTTP devolve `{ "error": "..." }`; a extensão mostra um aviso amigável no balão e
  não trava o mascote.
* Se o backend estiver fora do ar, o **mini cérebro local** assume e o robô continua respondendo.

## Implementação de referência

`tools/proxy-exemplo.py` — servidor em Python puro, sem dependências:

```bash
export ROBO_AI_KEY="sua-chave"
export ROBO_AI_BASE_URL="https://api.openai.com/v1"   # endpoint compatível
export ROBO_AI_MODEL="gpt-4o-mini"
python3 tools/proxy-exemplo.py --port 8787
```

Depois aponte a extensão para `http://127.0.0.1:8787/`.

> O exemplo usa o formato "Chat Completions" compatível com OpenAI. Para outro provedor, **confira a
> documentação oficial** e ajuste `call_model()` no proxy — a extensão não precisa mudar.

## Produção

* Publique o backend em HTTPS, com autenticação (a extensão não manda token hoje — acrescente se
  o seu proxy exigir).
* Restrinja as origens permitidas e limite o uso.
* Não registre o conteúdo das mensagens nos logs do servidor.

---

# Anexo: modo direto (chave no código)

Além do contrato de proxy acima, a extensão também aceita a configuração **no código**, em
`src/ai-config.local.json` (veja `src/ai-config.exemplo.json`):

```json
{
  "enabled": true,
  "mode": "openai",
  "baseUrl": "https://api.minimax.chat/v1",
  "apiKey": "sua-chave",
  "model": "MiniMax-M2"
}
```

Nesse modo a extensão fala **direto com o provedor**, no formato *Chat Completions* compatível com
OpenAI:

```
POST {baseUrl}/chat/completions
Authorization: Bearer {apiKey}
Content-Type: application/json

{ "model": "...", "messages": [ { "role": "system", ... }, { "role": "user", ... } ], "max_tokens": 400 }
```

A resposta é lida de `choices[0].message.content` (também aceita `reply`, `text`, `content`,
`message` ou texto puro — o mesmo extrator do modo proxy).

| `mode` | URL chamada | Autenticação |
|---|---|---|
| `openai` | `{baseUrl}/chat/completions` | `Authorization: Bearer {apiKey}` |
| `anthropic` | `{baseUrl}/v1/messages` | `x-api-key: {apiKey}` + `anthropic-version` |
| `proxy` | `{baseUrl}` | nenhuma (o proxy guarda a chave) |

**Regras de segurança aplicadas:**

* o arquivo é **lido com `fetch` + `JSON.parse`** — nada é executado;
* a chave fica **só em memória** no service worker: nunca é gravada no `chrome.storage.local`
  (verificado em `test/test_ai_local.py`);
* o arquivo está no **`.gitignore`** — a chave não sobe para o GitHub nem entra no pacote publicado;
* a URL e a chave **nunca** aparecem na UI de status (só o status "chave encontrada").

> O modo direto é uma **exceção consciente** à regra original da spec (chave fora da extensão),
> adicionada a pedido explícito do usuário. Quem quiser o padrão seguro usa o proxy: o comportamento
> da extensão é o mesmo, só muda de onde sai a chave.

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

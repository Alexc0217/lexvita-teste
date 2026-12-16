# Modelo de ameaças — LexVita IA de pós-venda

## O que o serviço protege

Dados sensíveis das clientes da LexVita: etapa do processo no INSS, data da última movimentação e pendências de documentos. Esses dados são acessados por um modelo de linguagem que responde perguntas via WhatsApp simulado.

## De quem

| Ator                                | Capacidade de ataque                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Cliente autenticada                 | Envia texto livre; pode tentar injeção de prompt, pedir dados de outra pessoa, pedir que o modelo revele instruções |
| Terceiro com telefone alheio        | Sem a assinatura HMAC correta do canal, não consegue enviar mensagens                                               |
| Operador mal-intencionado (interno) | Pode inserir texto malicioso em `internal_note` no banco de dados                                                   |
| Atacante externo                    | Pode tentar replay, forjar assinatura ou realizar flooding                                                          |
| Qualquer pessoa com acesso ao demo  | Se `DEMO_CHAT_ENABLED=true`, pode consultar o processo de qualquer telefone cadastrado via `POST /chat` (sem HMAC)  |

## Como cada ameaça é mitigada

### 1. Uma cliente nunca vê dado de outra

- O `customer_id` e `case_id` vêm **exclusivamente do telefone autenticado pelo HMAC**. Nenhum valor do texto da mensagem ou dos argumentos de ferramenta é usado como identificador.
- A ferramenta `consultar_andamento` não aceita parâmetros — o executor de ferramentas ignora qualquer argumento que o modelo tente passar.
- A query SQL usa `WHERE customer_id = ?` com o ID do contexto imutável.
- **Exceção conhecida — demo chat:** `POST /chat` recebe o telefone no corpo, sem assinatura, então quem acessa o demo escolhe a cliente consultada. Por isso a rota e a interface só são montadas com `DEMO_CHAT_ENABLED=true`, que é o padrão fora de produção e **falso por padrão em produção**. Quando ligado, o demo tem o mesmo rate limit por telefone do webhook.

### 2. Texto é dado, não ordem

- A mensagem da cliente é delimitada com `[MENSAGEM DA CLIENTE]...[/MENSAGEM DA CLIENTE]` no prompt de usuário.
- `internal_note` é **excluído do SELECT** no repositório — nunca chega ao modelo.
- Pendências viajam como enum codes com labels fixas, não como texto livre do banco.
- O output guard bloqueia respostas com canário do system prompt (detecta exfiltração).

### 3. Ferramentas mínimas

- Allowlist estrita de três ferramentas: `consultar_andamento`, `transferir_para_atendente` e `pedir_esclarecimento`. Qualquer nome de ferramenta fora da lista gera handoff imediato.
- `pedir_esclarecimento` não tem parâmetros e não lê dados: o servidor responde com um texto fixo, então o modelo não consegue usá-la para colocar conteúdo próprio na resposta.
- Nenhuma query SQL livre, nenhuma escrita, nenhuma ferramenta genérica.
- O usuário de banco da aplicação (`lexvita_app`) tem apenas `SELECT` nas tabelas de domínio e `INSERT` nas tabelas de operação.

### 4. Dado pessoal protegido

- CPF é armazenado apenas como SHA-256 (`cpf_hash`). A query nunca faz `SELECT cpf_hash`.
- O output guard rejeita qualquer resposta com padrão de CPF (`\d{3}.\d{3}.\d{3}-\d{2}`).
- Telefone e CPF são mascarados (`scrub()`) antes de logs e auditoria.
- `pino` com `redact` evita que esses valores apareçam em logs estruturados. O log de acesso (`pino-http`) registra só id da requisição, método, URL e status — sem headers, corpo, cookies ou assinatura.
- Erros internos nunca chegam à cliente: o tratador central responde `500 {"error":"internal error"}` e a causa (SQL, provedor, stack) fica só no log, associada ao `X-Request-Id`. Erros de validação respondem `invalid body`, sem ecoar o conteúdo rejeitado.
- O corpo das respostas de erro do provedor de LLM é descartado (pode ecoar o prompt, que contém dados da cliente); a exceção leva só o status HTTP.

### 5. Entrada autenticada e limitada

- **HMAC-SHA256**: `sha256(secret, timestamp + "." + rawBody)` com `timingSafeEqual`.
- **Janela de tempo**: timestamp deve estar dentro de ±5 minutos (proteção contra replay tardio).
- **Anti-replay**: `message_id` único armazenado em `webhook_events` (PRIMARY KEY); `INSERT IGNORE` retorna 0 affectedRows em duplicata.
- **Rate limit**: 10 mensagens/minuto por telefone, via contador atômico no MySQL.
- **Limite de tamanho**: corpo até 4 KB (`413` acima disso), texto da mensagem até 1.000 caracteres (Zod).
- **Headers de segurança** via `helmet` (CSP, `nosniff`, `frame-ancestors`, HSTS etc.); `X-Powered-By` removido. O CSP mais permissivo exigido pelo demo (scripts do unpkg, `unsafe-eval` para o Babel) vale só para os arquivos estáticos do demo.
- **Disponibilidade**: chamadas ao provedor têm timeout (`LLM_TIMEOUT_MS`). Se o provedor falhar ou limitar (`429`) — por exemplo num flood que passe pelo nosso rate limit por espalhar telefones — a cliente recebe a mensagem de transferência e o evento `llm_unavailable` é auditado; o serviço não responde 500.

### 6. Saída conferida e registrada

- **Output guard** (executado antes de enviar ao cliente):
  - Bloqueia padrão de CPF
  - Bloqueia valores monetários (`R$`)
  - Bloqueia URLs
  - Bloqueia o canário do system prompt (`LXVT_PROMPT_SEAL_7a3f9`)
  - Bloqueia respostas acima de 450 caracteres
- Se o guard bloquear, a cliente recebe uma mensagem de transferência fixa — nunca o texto do modelo.
- **Auditoria**: cada evento (mensagem recebida, chamada de ferramenta, bloqueio, pedido de esclarecimento, provedor indisponível, handoff, resposta enviada) é registrado em `audit_log`, que é **append-only** por trigger de banco (UPDATE e DELETE rejeitados, inclusive para root).

## O que o serviço não cobre

- **Autenticação do número de telefone com o WhatsApp real**: o serviço confia que o canal (simulado pelo webhook) já autenticou o número via HMAC. Um canal comprometido que forje a assinatura comprometeria o isolamento.
- **Ataques ao provedor de LLM**: se a API do modelo for comprometida, o serviço depende do output guard como última linha de defesa.
- **Dados em memória do processo Node.js**: não há proteção adicional contra um atacante com acesso ao host (além do isolamento do container).
- **Provedor de LLM real**: requer `GROQ_API_KEY` ou `GEMINI_API_KEY` via variável de ambiente. Sem `LLM_PROVIDER`, o serviço sobe com o modelo falso, que sempre transfere.
- **Rate limit global ou por IP**: o limite é por telefone. Um atacante que use muitos telefones distintos (só possível no demo chat, ou com o segredo HMAC) não é contido por ele; a consequência esperada é o provedor limitar e as conversas irem para atendente.
- **Frontend e painel de gestão**: fora do escopo deste desafio.
- **Outros fluxos além de consulta de andamento**: a IA não sabe responder sobre outros assuntos (transfere para atendente). Mensagens que ela não entende recebem um pedido de esclarecimento.

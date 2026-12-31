# Plano de Design e Funcionamento — Bruma (Chat Efémero 1-para-1, Render, sem BD)

## 1. Visão Geral e Restrições de Arquitetura
- **Nome:** **Bruma** (remete para algo leve, passageiro e que se dissipa — alinhado com mensagens temporárias).
- **Tipo de aplicação:** Chat 1-para-1 efémero, sem autenticação nem base de dados externa.
- **Estado:** 100% em memória (RAM) no servidor (Node.js + WebSockets/Socket.io).
- **Deploy no Render:** Web Service de **1 instância** (sem autoscaling horizontal). Reconexões curtas usam *grace period* (3s) antes de apagar salas por saída.
- **Regras de retenção:**
  - Máximo de **10 mensagens** por sala (as anteriores são descartadas/apagadas do estado).
  - **Eliminar conversa:** remove a sala do servidor e fecha o chat para ambos.
  - **Sair da sessão:** apaga todas as salas onde o utilizador participa, notifica os outros participantes e remove o perfil temporário.
  - **Salas pendentes expiram após 10 minutos** se não forem aceites.
- **Stack:** Node.js, Express, Socket.io, frontend estático (HTML/CSS/JS vanilla, módulos ES), Jest + Supertest para testes.

---

## 2. Estrutura de Ficheiros
```
bruma/
├── package.json            # dependências e scripts (start, test)
├── package-lock.json       (ignorado no git)
├── render.yaml             # configuração do deploy no Render
├── .gitignore              # node_modules, .env, logs, build
├── plan.md                 # este documento
├── correções.md            # histórico de correções aplicadas
├── src/
│   ├── server.js           # Express + Socket.io, eventos WebSocket, graceful shutdown
│   └── state.js            # estado em memória: users, rooms, messages
├── public/
│   ├── index.html          # HTML (apenas estrutura, importa CSS e JS)
│   ├── css/
│   │   └── style.css       # paleta Bruma, layout, variáveis CSS
│   └── js/
│       ├── socket-client.js # conexão WebSocket, eventos socket.io, sessão
│       ├── ui.js           # manipulação do DOM, renderização
│       └── app.js          # orquestração, estado da aplicação
└── tests/
    ├── state.test.js       # testes de unidade do estado
    └── server.test.js      # testes de integração HTTP + estado
```

---

## 3. Identidade Visual e Design System ("Bruma")
- **Direção estética:** Atmosfera de **pôr do sol com bruma** — fundos quentes e profundos (âmbar/ameixa escuro), painéis translúcidos subtis (`backdrop-blur`), bordas suaves e acentos em laranja/pêssego.
- **Paleta:**
  - Fundo principal (crepúsculo): `#161114`
  - Painéis / cards (translúcidos): `rgba(38, 25, 24, 0.78)` com `backdrop-filter: blur(12px)`
  - Superfície interativa / hover: `#36211d`
  - Bordas subtis: `rgba(249, 115, 22, 0.16)`
  - Acento primário (pôr do sol): `#f97316` (hover `#fb923c`)
  - Gradiente botão principal: `linear-gradient(135deg, #f97316 0%, #ea580c 55%, #db2777 100%)`
  - Bolha de mensagem própria: `#ea580c` (texto `#fff7ed`)
  - Bolha de mensagem recebida: `#2b1c1a` (texto `#fde8d7`)
  - Texto principal: `#fff3e8` / secundário: `#c9a992`
  - Estados: pedido pendente `#fbbf24` (dourado), perigo/bloquear/eliminar `#e11d48` (carmesim)
  - Filtros de pesquisa: fundo `rgba(12,8,9,.35)`, borda `rgba(249,115,22,.14)`, formato pílula
- **Tipografia:** sans-serif limpa (`system-ui`, `-apple-system`, `Segoe UI`), cantos suaves (14px–18px), sombras quentes difusas.
- **Layout:** Desktop 3 colunas (utilizadores | definições | conversa, redimensionáveis), Mobile empilhado.
- **Idioma:** português de Portugal (tu/você conforme contexto).


## 4. Layout

### Ecrã de Login (desktop e mobile — igual)

```
+---------------------------------------------------+
|  [símbolo do site]  Bruma                         |
|                     Conversas que desaparecem     |
|                                                   |
|  Como queres ser chamado?                         |
|                                                   |
|  [ O teu nome                          0/32 ]     |
|                                                   |
|  [           Entrar no chat  →              ]     |
|                                                   |
|  Sem conta · Sem histórico · Apenas neste momento |
+---------------------------------------------------+
```

### Ecrã de Definições/Créditos

```
+--------------------------------+
| [Voltar]    Definições         |
|                                |
|    Mudar o nome                |
| [Escreva aqui o seu novo nome] |
|                                |
|     [Sair da sessão]           |
|                                |
| Site feito por: José Torres    |
| [link para repositório]        |
+--------------------------------+

link: https://github.com/palopao/bruma
```

### Layout Desktop (ecrã largo)

```
+---------------------------------------------------------+ 
| [1] [2] [3]        [4] | [7]   [8]            [9] [10]  | 
|                        |                           [11] | 
| [ Pesquisar... ]       |  (Alice:) olá                  | 
| [5]    [6]             |                      (Eu:) olá | 
|                        |  Alice: como estás?            | 
|  ● Alice   (Pedido)    |                                | 
|  ● Bob        🔒       |                                |
|  ● Carla               |                                | 
|  ● David               |                                | 
|                        |[ Escreve uma mensagem.. ][ ➤ ] | 
+---------------------------------------------------------+

1: símbolo do site
2: nº de pessoas online
3: nome do utilizador
4: Definições/Créditos
5: Conversas ativas
6: Bloqueados
7: Voltar
8: Nome de quem estamos a conversar
9: Eliminar conversa
10: Bloquear utilizador
11: Contagem de mensagens

```

### Layout Mobile (ecrã < 680px)

#### Ecrã de utilizadores (inicial)

```
+------------------------+ 
| [1] [2] [3]        [4] | 
|                        | 
| [ Pesquisar... ]       |
| [5]    [6]             | 
|                        | 
|  ● Alice   (Pedido)    | 
|  ● Bob        🔒       |
|  ● Carla               | 
|  ● David               |
|                        |
+------------------------+

1: símbolo do site
2: nº de pessoas online
3: nome do utilizador
4: Definições/Créditos
5: Conversas ativas
6: Bloqueados
```

#### Ecrã de chat (quando se clica num utilizador)

```
+--------------------------------+ 
| [7]   [8]            [9] [10]  | 
|                           [11] | 
|  (Alice:) olá                  | 
|                      (Eu:) olá | 
|  Alice: como estás?            | 
|                                | 
|                                |
|                                | 
|                                | 
|[ Escreve uma mensagem.. ][ ➤ ] | 
+--------------------------------+

7: Voltar
8: Nome de quem estamos a conversar
9: Eliminar conversa
10: Bloquear utilizador
11: Contagem de mensagens
```

---

## 5. Fluxos de Utilizador (UX)
1. **Entrada e registo temporário:** ecrã inicial com nome **Bruma**, pede `nome` (1–32 chars), gera `id` único + `reconnectToken` no servidor e abre o lobby.
2. **Explorar utilizadores online:** lista atualiza em tempo real via `users:sync`; oculta o próprio utilizador; **oculta utilizadores que bloquearam o atual**; filtra bloqueados localmente.
3. **Pedido de mensagem e início de chat:** utilizador A envia 1.ª mensagem para B → cria sala em estado `pending`; B recebe `room:request` e pode aceitar (`room:accept`) ou bloquear. Pedido aparece com botão "Aceitar" ao lado do nome na lista.
4. **Conversa ativa (limite 10 mensagens):** servidor faz `messages.slice(-10)`; UI mostra contador `X/10`.
5. **Bloquear:** `user:block` marca bloqueio, fecha salas entre o par, emite `room:deleted` com motivo `blocked` para ambos.
6. **Desbloquear:** `user:unblock` remove bloqueio; ambos recebem `users:sync` atualizado sem recarregar a página.
7. **Eliminar conversa:** `room:delete` apaga a sala para ambos, emite `room:deleted` com motivo `deleted`.
8. **Sair da sessão:** `session:leave` ou `disconnect` (grace period 3s) → apaga todas as salas do utilizador, notifica pares, remove perfil.

---

## 6. Modelo de Dados (Em Memória)
- **User:** `{ id, name, publicKey, reconnectToken, socketId, blockedIds: Set<string>, rooms: Set<string> }`
- **Message:** `{ id, senderId, text, ts }`
- **Room:** `{ id, participants: [userIdA, userIdB], initiatorId, status: "pending" | "active", messages: Message[] }` (sempre `length <= 10`)

---

## 7. Contrato de Eventos (WebSocket)
- **Cliente → Servidor:**
  - `session:join` (`{ name, reconnectToken?, publicKey? }`)
  - `session:leave` (`{}`)
  - `users:list` (`{}`)
  - `room:send` (`{ targetUserId, text }`)
  - `room:accept` (`{ roomId }`)
  - `user:block` (`{ targetUserId, roomId? }`)
  - `user:unblock` (`{ targetUserId }`)
  - `room:delete` (`{ roomId }`)
- **Servidor → Cliente:**
  - `session:ready` (`{ userId, name, reconnectToken }`)
  - `users:sync` (`{ users: Array<{ id, name, publicKey }> }`) — **filtrado por socket** (exclui quem me bloqueou e a mim próprio)
  - `room:request` (`{ roomId, fromUser, previewMessage }`)
  - `room:update` (`{ roomId, status, participants, messages }`)
  - `room:deleted` (`{ roomId, reason: "deleted" | "blocked" | "expired" }`)
  - `error:event` (`{ code, message }`)

---

## 8. Validações, Segurança e Limites
- `userId` e `roomId` gerados exclusivamente no servidor (`crypto.randomUUID`).
- `reconnectToken` gerado no servidor; cliente nunca envia `userId` para assumir sessão alheia.
- Sanitização de texto (escapar HTML no frontend; nunca usar `innerHTML` com input bruto).
- Limite de tamanho por mensagem (4000 chars de ciphertext) e *rate limit* (10 msg/min por socket).
- Verificar em cada evento se o emissor pertence à sala e se não há bloqueio ativo.
- `getUsersVisibleTo(myUserId)`: exclui o próprio utilizador e utilizadores que bloquearam o atual.
- Servir tudo num único serviço Node.js (Express + Socket.io + frontend estático) para evitar CORS extra no Render.
- CORS configurável via variável de ambiente `CORS_ORIGIN`.
- Health check em `GET /health`.
- Graceful shutdown para `SIGTERM`/`SIGINT`.

---

## 9. Testes
- **Jest** com `supertest` para integração HTTP.
- **72 testes** no total (estado + servidor), todos passando.
- Comando: `npm test`.

---

## 10. Testar Localmente o Site

### 10.1 Instalar dependências
```bash
npm install
```

### 10.2 Iniciar o servidor localmente
```bash
npm start
# ou: node src/server.js
```
O servidor escuta na porta `3000` (ou na variável de ambiente `PORT` se definida).

### 10.3 Abrir no navegador
Acesse: `http://localhost:3000`

### 10.4 Testar funcionalidades
1. **Entrar:** digite um nome (1–32 chars) e clique em "Entrar no chat".
2. **Abrir uma segunda janela/aba** em `http://localhost:3000` com outro nome para simular dois utilizadores.
3. **Ver utilizadores online:** ambos aparecem na lista "Online" (exceto quem bloqueou o outro).
4. **Iniciar chat:** um utilizador clica no outro e envia uma mensagem → aparece pedido `pending` para o destinatário.
5. **Aceitar chat:** o destinatário aceita → sala fica `active` e as mensagens aparecem.
6. **Limite de 10 mensagens:** envie mais de 10 → só as últimas 10 permanecem.
7. **Bloquear:** clique em "Bloquear" → a sala é fechada para ambos; o bloqueado não aparece mais na lista do bloqueador.
8. **Desbloquear:** clique no ícone 🔒 ao lado do nome bloqueado → ambos voltam a ver-se na lista.
9. **Eliminar conversa:** clique em "Eliminar conversa" → a sala é apagada para ambos.
10. **Sair da sessão:** clique em "Sair da sessão" → todas as salas são apagadas e volta ao ecrã de login.

### 10.5 Verificar endpoints
- `GET http://localhost:3000/` → HTML da página inicial (HTTP 200)
- `GET http://localhost:3000/health` → `{"status":"ok","service":"bruma"}` (HTTP 200)
- `GET http://localhost:3000/css/style.css` → CSS (HTTP 200)
- `GET http://localhost:3000/js/app.js` → JavaScript (HTTP 200)

### 10.6 Executar testes automatizados
```bash
npm test
```
Espera-se **43 testes passando**.

### 10.7 Testar vários utilizadores localmente
O servidor aceita múltiplos clientes WebSocket simultâneos. No entanto, o navegador armazena a sessão (`userId`, `name`) em `localStorage`, que é **compartilhado por janelas/abas do mesmo navegador** na mesma origem (`http://localhost:3000`). Se abrir duas páginas normais em separado, ambas terão a mesma sessão e serão o mesmo utilizador.

Para testar dois utilizadores distintos localmente, use um destes métodos:

**Método A: Janela anónima/incógnito (recomendado)**
1. Abra `http://localhost:3000` numa janela normal do navegador → entre com o nome "Alice".
2. Abra uma nova janela anónima/incógnito → `http://localhost:3000` → entre com o nome "Bob".
3. As duas janelas têm `localStorage` isolado, logo são utilizadores distintos.

**Método B: Navegadores diferentes**
1. Abra `http://localhost:3000` no Chrome → entre como "Alice".
2. Abra `http://localhost:3000` no Firefox → entre como "Bob".

**Método C: Limpar localStorage entre sessões (mesmo navegador)**
1. Entre como "Alice".
2. Abra o console do navegador (F12) e execute: `localStorage.clear()`
3. Recarregue a página e entre como "Bob".

**O que verificar com dois utilizadores:**
- Ambos aparecem na lista "Online" de cada um (a menos que haja bloqueio).
- Alice clica em Bob e envia uma mensagem → Bob recebe um pedido `room:request`.
- Bob aceita → a sala fica `active` para ambos.
- Mensagens trocadas aparecem em tempo real nas duas janelas.
- Limite de 10 mensagens é respeitado.
- Bloquear/desbloquear/eliminar conversa afeta ambas as janelas imediatamente.

---

## 11. Deploy no Render
1. Push do código para GitHub.
2. Render.com → **New Web Service** → conectar repositório.
3. Detecta `render.yaml` automaticamente (ou configurar manualmente):
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Root Directory:** vazio (ficheiros na raiz)
   - **Environment Variables:** não obrigatório (Render injeta `PORT`)
4. Link gerado: `https://<nome>.onrender.com` (alterável em Settings).
5. Graceful shutdown configurado para `SIGTERM`/`SIGINT`.

---

## 12. Checklist de Aceitação
- [x] Identidade visual **Bruma** aplicada com paleta de pôr do sol (laranja, âmbar, crepúsculo) e superfícies translúcidas.
- [x] Perfil temporário criado com ID único + reconnectToken ao inserir o nome.
- [x] Lista de utilizadores online sincronizada ao entrar/sair (filtrada por socket).
- [x] 1.ª mensagem cria sala pendente; responder ativa; bloquear impede novas mensagens.
- [x] Nunca ficam guardadas mais de 10 mensagens por sala.
- [x] Eliminar conversa apaga a sala para ambos os lados.
- [x] Sair da sessão apaga todas as salas desse utilizador e notifica os pares.
- [x] Frontend separado em módulos (CSS, socket-client, ui, app).
- [x] Health check endpoint `/health`.
- [x] Graceful shutdown (`SIGTERM`/`SIGINT`).
- [x] Rate limit por socket (10 msg/min).
- [x] Testes unitários e de integração passando (72/72).
- [x] Smoke test no Render (HTTP 200 em todos os endpoints estáticos).
- [x] Utilizador bloqueado por outro não aparece na lista de pesquisa do bloqueado.
- [x] Desbloquear atualiza a lista de ambos sem recarregar a página.
- [x] Salas pendentes expiram após 10 minutos.
- [x] Idioma: português de Portugal em toda a interface.
- [x] E2EE: mensagens encriptadas com ECDH + AES-GCM; servidor apenas armazena ciphertext.

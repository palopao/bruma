# Plano de Design e Funcionamento — Bruma (Chat Efémero 1-para-1, Render, sem BD)

## 1. Visão Geral e Restrições de Arquitetura
- **Nome:** **Bruma** (remete para algo leve, passageiro e que se dissipa — alinhado com mensagens temporárias).
- **Tipo de aplicação:** Chat 1-para-1 efémero, sem autenticação nem base de dados externa.
- **Estado:** 100% em memória (RAM) no servidor (Node.js + WebSockets/Socket.io).
- **Deploy no Render:** Web Service de **1 instância** (sem autoscaling horizontal). Reconexões curtas usam *grace period* (5s) antes de apagar salas por saída.
- **Regras de retenção:**
  - Máximo de **10 mensagens** por sala (as anteriores são descartadas/apagadas do estado).
  - **Eliminar conversa:** remove a sala do servidor e fecha o chat para ambos.
  - **Sair da sessão:** apaga todas as salas onde o utilizador participa, notifica os outros participantes e remove o perfil temporário.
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
    ├── state.test.js       # testes de unidade do estado (20 testes)
    └── server.test.js      # testes de integração HTTP + estado (10 testes)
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
- **Tipografia:** sans-serif limpa (`system-ui`, `-apple-system`, `Segoe UI`), cantos suaves (14px–18px), sombras quentes difusas.
- **Layout:** Desktop 3 colunas (utilizadores | conversa | sessão), Mobile empilhado.

---

## 4. Fluxos de Utilizador (UX)
1. **Entrada e registo temporário:** ecrã inicial com nome **Bruma**, pede `nome` (1–32 chars), gera `id` único no servidor e abre o lobby.
2. **Explorar utilizadores online:** lista atualiza em tempo real via `users:sync`; oculta o próprio utilizador; filtra bloqueados.
3. **Pedido de mensagem e início de chat:** utilizador A envia 1.ª mensagem para B → cria sala em estado `pending`; B recebe `room:request` e pode aceitar (`room:accept`) ou bloquear.
4. **Conversa ativa (limite 10 mensagens):** servidor faz `messages.slice(-10)`; UI mostra contador `X/10`.
5. **Bloquear:** `user:block` marca bloqueio, fecha salas entre o par, emite `room:deleted` com motivo `blocked`.
6. **Eliminar conversa:** `room:delete` apaga a sala para ambos, emite `room:deleted` com motivo `deleted`.
7. **Sair da sessão:** `session:leave` ou `disconnect` (grace period 5s) → apaga todas as salas do utilizador, notifica pares, remove perfil.

---

## 5. Modelo de Dados (Em Memória)
- **User:** `{ id, name, socketId, blockedIds: Set<string>, rooms: Set<string> }`
- **Message:** `{ id, senderId, text, ts }`
- **Room:** `{ id, participants: [userIdA, userIdB], initiatorId, status: "pending" | "active", messages: Message[] }` (sempre `length <= 10`)

---

## 6. Contrato de Eventos (WebSocket)
- **Cliente → Servidor:**
  - `session:join` (`{ name }`)
  - `session:leave` (`{}`)
  - `users:list` (`{}`)
  - `room:send` (`{ targetUserId, text }`)
  - `room:accept` (`{ roomId }`)
  - `user:block` (`{ targetUserId, roomId? }`)
  - `room:delete` (`{ roomId }`)
- **Servidor → Cliente:**
  - `session:ready` (`{ userId, name }`)
  - `users:sync` (`{ users: Array<{ id, name }> }`)
  - `room:request` (`{ roomId, fromUser, previewMessage }`)
  - `room:update` (`{ roomId, status, participants, messages }`)
  - `room:deleted` (`{ roomId, reason: "deleted" | "blocked" }`)
  - `error:event` (`{ code, message }`)

---

## 7. Validações, Segurança e Limites
- `userId` e `roomId` gerados exclusivamente no servidor (`crypto.randomUUID`).
- Sanitização de texto (escapar HTML no frontend; nunca usar `innerHTML` com input bruto).
- Limite de tamanho por mensagem (1000 chars) e *rate limit* (30 msg/min por socket).
- Verificar em cada evento se o emissor pertence à sala e se não há bloqueio ativo.
- Servir tudo num único serviço Node.js (Express + Socket.io + frontend estático) para evitar CORS extra no Render.
- CORS configurável via variável de ambiente `CORS_ORIGIN`.
- Health check em `GET /health`.

---

## 8. Testes
- **Jest** com `supertest` para integração HTTP.
- **20 testes de unidade** em `tests/state.test.js` (usuários, salas, mensagens, bloqueio, contagem).
- **10 testes de integração** em `tests/server.test.js` (HTTP `/` e `/health`, estáticos CSS/JS, fluxo de estado).
- Comando: `npm test`.

---

## 9. Testar Localmente o Site

### 9.1 Instalar dependências
```bash
npm install
```

### 9.2 Iniciar o servidor localmente
```bash
npm start
# ou: node src/server.js
```
O servidor escuta na porta `3000` (ou na variável de ambiente `PORT` se definida).

### 9.3 Abrir no navegador
Acesse: `http://localhost:3000`

### 9.4 Testar funcionalidades
1. **Entrar:** digite um nome (1–32 chars) e clique em "Enter chat".
2. **Abrir uma segunda janela/aba** em `http://localhost:3000` com outro nome para simular dois utilizadores.
3. **Ver utilizadores online:** ambos aparecem na lista "Online".
4. **Iniciar chat:** um utilizador clica no outro e envia uma mensagem → aparece pedido `pending` para o destinatário.
5. **Aceitar chat:** o destinatário aceita → sala fica `active` e as mensagens aparecem.
6. **Limite de 10 mensagens:** envie mais de 10 → só as últimas 10 permanecem.
7. **Bloquear:** clique em "Block" → a sala é fechada para ambos.
8. **Eliminar conversa:** clique em "Delete" → a sala é apagada para ambos.
9. **Sair da sessão:** clique em "Leave session" → todas as salas são apagadas e volta ao ecrã de login.

### 9.5 Verificar endpoints
- `GET http://localhost:3000/` → HTML da página inicial (HTTP 200)
- `GET http://localhost:3000/health` → `{"status":"ok","service":"bruma"}` (HTTP 200)
- `GET http://localhost:3000/css/style.css` → CSS (HTTP 200)
- `GET http://localhost:3000/js/app.js` → JavaScript (HTTP 200)

### 9.6 Executar testes automatizados
```bash
npm test
```
Espera-se **30/30 testes passando**.

### 9.7 Testar vários utilizadores localmente
O servidor aceita múltiplos clientes WebSocket simultâneos. No entanto, o navegador armazena a sessão (`userId`, `name`) em `localStorage`, que é **compartilhado por janelas/abas do mesmo navegador** na mesma origem (`http://localhost:3000`). Se abrir duas páginas normais em separado, ambas terão a mesma sessão e serão o mesmo utilizador.

Para testar dois utilizadores distintos localmente, use um destes métodos:

**Método A: Janela anónima/incógnito (recomendado)**
1. Abra `http://localhost:3000` numa janela normal do navegador → entre com o nome "Alice".
2. Abra uma nova janela anónima/incógnito (`Ctrl+Shift+N` no Chrome/Edge, `Cmd+Shift+N` no Safari, `Ctrl+Shift+P` no Firefox) → `http://localhost:3000` → entre com o nome "Bob".
3. As duas janelas têm `localStorage` isolado, logo são utilizadores distintos.

**Método B: Navegadores diferentes**
1. Abra `http://localhost:3000` no Chrome → entre como "Alice".
2. Abra `http://localhost:3000` no Firefox → entre como "Bob".

**Método C: Limpar localStorage entre sessões (mesmo navegador)**
1. Entre como "Alice".
2. Abra o console do navegador (F12) e execute: `localStorage.clear()`
3. Recarregue a página e entre como "Bob".

**O que verificar com dois utilizadores:**
- Ambos aparecem na lista "Online" de cada um.
- Alice clica em Bob e envia uma mensagem → Bob recebe um pedido `room:request`.
- Bob aceita → a sala fica `active` para ambos.
- Mensagens trocadas aparecem em tempo real nas duas janelas.
- Limite de 10 mensagens é respeitado.
- Bloquear/eliminar conversa afeta ambas as janelas imediatamente.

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
- [x] Perfil temporário criado com ID único ao inserir o nome.
- [x] Lista de utilizadores online sincronizada ao entrar/sair.
- [x] 1.ª mensagem cria sala pendente; responder ativa; bloquear impede novas mensagens.
- [x] Nunca ficam guardadas mais de 10 mensagens por sala.
- [x] Eliminar conversa apaga a sala para ambos os lados.
- [x] Sair da sessão apaga todas as salas desse utilizador e notifica os pares.
- [x] Frontend separado em módulos (CSS, socket-client, ui, app).
- [x] Health check endpoint `/health`.
- [x] Graceful shutdown (`SIGTERM`/`SIGINT`).
- [x] Rate limit por socket (30 msg/min).
- [x] Testes unitários e de integração passando (30/30).
- [x] Smoke test no Render (HTTP 200 em todos os endpoints estáticos).

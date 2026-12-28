# Plano de Design e Funcionamento — Bruma (Chat Efémero 1-para-1, Render, sem BD)

## 1. Visão Geral e Restrições de Arquitetura
- **Nome:** **Bruma** (remete para algo leve, passageiro e que se dissipa — alinhado com mensagens temporárias).
- **Tipo de aplicação:** Chat 1-para-1 efémero, sem autenticação nem base de dados externa.
- **Estado:** 100% em memória (RAM) no servidor (Node.js + WebSockets/Socket.io).
- **Deploy no Render:** Web Service de **1 instância** (sem autoscaling horizontal). Reconexões curtas usam *grace period* (ex.: 5s) antes de apagar salas por saída.
- **Regras de retenção:**
  - Máximo de **10 mensagens** por sala (as anteriores são descartadas/apagadas do estado).
  - **Eliminar conversa:** remove a sala do servidor e fecha o chat para ambos.
  - **Sair da sessão:** apaga todas as salas onde o utilizador participa, notifica os outros participantes e remove o perfil temporário.

---

## 2. Identidade Visual e Design System ("Bruma")
- **Direção estética:** Atmosfera de **pôr do sol com bruma** — fundos quentes e profundos (âmbar/ameixa escuro), painéis translúcidos subtis (`backdrop-blur`), bordas suaves e acentos em laranja/pêssego.
- **Paleta sugerida:**
  - Fundo principal (crepúsculo): `#161114` (com gradiente radial sutil `#2a191a` → `#161114`)
  - Painéis / cards (translúcidos): `rgba(38, 25, 24, 0.78)` com `backdrop-filter: blur(12px)`
  - Superfície interativa / hover: `#36211d`
  - Bordas subtis: `rgba(249, 115, 22, 0.16)`
  - Acento primário (pôr do sol): `#f97316` (hover `#fb923c`)
  - Gradiente de destaque / botão principal: `linear-gradient(135deg, #f97316 0%, #ea580c 55%, #db2777 100%)`
  - Bolha de mensagem própria: `#ea580c` (texto `#fff7ed`)
  - Bolha de mensagem recebida: `#2b1c1a` (texto `#fde8d7`)
  - Texto principal: `#fff3e8` / secundário: `#c9a992`
  - Estados: pedido pendente `#fbbf24` (dourado), perigo/bloquear/eliminar `#e11d48` (carmesim)
- **Tipografia e Estilo:**
  - Marca **Bruma** com sans-serif limpa e ligeiramente arredondada (`Plus Jakarta Sans` ou `Inter`), tracking aberto no logótipo.
  - `tabular-nums` para o contador `X/10` e timestamps curtos.
  - Cantos suaves (`14px`–`18px`) e sombras quentes difusas, evitando aspeto rígido/corporativo.
- **Layout (Desktop 3 colunas, Mobile empilhado/drawer):**
  1. **Coluna esquerda (Utilizadores online):** pesquisa rápida, lista de utilizadores ativos, badge dourado de pedido pendente.
  2. **Coluna central (Conversa ativa):** cabeçalho com nome do par, indicador visual `X/10` (ex.: barra ou pontos que vão "desvanecendo" as mensagens antigas), botões `Bloquear` e `Eliminar`, área de mensagens, input de envio.
  3. **Coluna direita / topo (Sessão):** logótipo **Bruma**, nome temporário, ID curto, botão `Sair da sessão`.

---

## 3. Fluxos de Utilizador (UX)
1. **Entrada e registo temporário:**
   - Ecrã inicial centrado sobre fundo de pôr do sol com o nome **Bruma** e breve subtítulo (*"Conversas que se dissipam"*).
   - Pede apenas `nome` (1–32 chars).
   - Submissão gera `id` único no servidor (`crypto.randomUUID()`) e abre o lobby.
2. **Explorar utilizadores online:**
   - Lista atualiza em tempo real via eventos de socket.
   - Ocultar o próprio utilizador; aplicar regra de visibilidade para bloqueados (esconder ou marcar como bloqueado).
3. **Pedido de mensagem e início de chat:**
   - Utilizador A clica num utilizador B e envia a 1.ª mensagem -> cria sala em estado `pending` para B.
   - B vê pedido na lista/caixa de pedidos com duas ações: **Responder** (muda para `active` e abre o chat) ou **Bloquear**.
4. **Conversa ativa (limite 10 mensagens):**
   - A cada mensagem válida, o servidor faz `messages.slice(-10)` e transmite o estado atualizado.
   - No UI, a mensagem mais antiga pode desvanecer-se suavemente (*fade out*) quando chega a 11.ª, reforçando o conceito **Bruma**.
5. **Bloquear:**
   - Marca bloqueio no servidor, impede novas mensagens entre o par e fecha a sala atual.
6. **Eliminar conversa:**
   - Confirmação rápida -> servidor apaga a sala -> ambos perdem o chat imediatamente.
7. **Sair da sessão:**
   - Botão `Sair` ou `disconnect` (após *grace period*) -> apaga todas as salas do utilizador, emite `room:deleted` aos pares e remove o utilizador.

---

## 4. Modelo de Dados (Em Memória)
- **User:** `{ id, name, socketId, blockedIds: Set<string>, rooms: Set<string>, disconnectTimer?: Timeout }`
- **Message:** `{ id, senderId, text, ts }`
- **Room:** `{ id, participants: [userIdA, userIdB], initiatorId, status: "pending" | "active", messages: Message[] }` (sempre `length <= 10`)

---

## 5. Contrato de Eventos (WebSocket)
- **Cliente -> Servidor:**
  - `session:join` (`{ name, resumeToken? }`)
  - `session:leave` (`{}`)
  - `users:list` (`{}`)
  - `room:send` (`{ targetUserId?, roomId?, text }`)
  - `room:accept` (`{ roomId }`)
  - `user:block` (`{ targetUserId, roomId? }`)
  - `room:delete` (`{ roomId }`)
- **Servidor -> Cliente:**
  - `session:ready` (`{ userId, name, resumeToken }`)
  - `users:sync` (`{ users: Array<{ id, name }> }`)
  - `room:request` (`{ roomId, fromUser, previewMessage }`)
  - `room:update` (`{ roomId, status, participants, messages }`)
  - `room:deleted` (`{ roomId, reason: "deleted" | "peer_left" | "blocked" }`)
  - `error:event` (`{ code, message }`)

---

## 6. Validações, Segurança e Limites
- `userId` e `roomId` gerados exclusivamente no servidor.
- Sanitização de texto (escapar HTML no frontend; nunca usar `innerHTML` com input bruto).
- Limite de tamanho por mensagem (ex.: 1000 chars) e *rate limit* por socket.
- Verificar em cada evento se o emissor pertence à sala e se não há bloqueio ativo.
- Servir tudo num único serviço Node.js (Express + WS/Socket.io + frontend estático) para evitar CORS extra no Render.

---

## 7. Checklist de Aceitação
- [ ] Identidade visual **Bruma** aplicada com paleta de pôr do sol (laranja, âmbar, crepúsculo) e superfícies translúcidas.
- [ ] Perfil temporário criado com ID único ao inserir o nome.
- [ ] Lista de utilizadores online sincronizada ao entrar/sair.
- [ ] 1.ª mensagem cria sala pendente; responder ativa; bloquear impede novas mensagens.
- [ ] Nunca ficam guardadas mais de 10 mensagens por sala.
- [ ] Eliminar conversa apaga a sala para ambos os lados.
- [ ] Sair da sessão apaga todas as salas desse utilizador e notifica os pares.
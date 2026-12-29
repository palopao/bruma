# Correções Pendentes — Bruma

Lista de bugs e melhorias encontrados durante testes locais, com sugestões de correção.

---

(Nenhuma correção pendente neste momento.)

---

## Histórico de correções aplicadas

- **Mensagens aparecem em cima, deviam ficar em baixo** — `renderMessages` renderiza em ordem cronológica; CSS `flex-direction: column`; `scrollTop` para o final via `requestAnimationFrame`.
- **Pedidos de conversa desaparecem se não forem clicados** — `renderPendingRequests` integrado no HTML; botão "Aceitar" no nome do utilizador na lista para pedidos pendentes.
- **Filtro de conversas ativas na pesquisa** — Checkbox "Conversas ativas" no HTML; filtrado em `renderUsers`.
- **Conversas com mensagens não lidas no topo** — Ordenação por `unreadByRoom` em `renderUsers`.
- **Site não atualiza ao enviar mensagem** — `room:update` emitido para ambos os participantes; `renderMessages` chamado em `onRoomUpdate`.
- **Símbolo para utilizadores bloqueados + filtro** — Botão 🔒 `blocked-toggle`; checkbox "Bloqueados"; filtro `blockedOnlyFilter`.
- **ID único não deve aparecer em lado nenhum** — `meId` removido do HTML; `setMyInfo(name)` não recebe `id`.
- **Não há indicação visual de pedido pendente na lista** — `<span class="pending-tag">Pedido</span>` ao lado do nome.
- **Erros são mostrados apenas via alert()** — Substituído por `showToast()` e `showConfirm()` (modal).
- **Não há confirmação antes de eliminar conversa com não lidas** — `onActivePeerDelete` verifica `unreadByRoom` e mostra confirmação específica.
- **Exceções não capturadas em `createUser`/`createRoom`** — `try/catch` nos handlers de socket.
- **HTML `lang="pt"` em vez de `"en"`** — Alterado para `lang="en"`.
- **Não existe evento `user:unblock` no servidor** — Handler `user:unblock` implementado em `server.js` + cliente.
- **`cleanupRateLimit` não chamado em `session:leave`** — Adicionado `cleanupRateLimit(socket.id)` no handler.
- **Salas `pending` não têm tempo de expiração** — Timer de 10 min (`schedulePendingRoom`), reason `'expired'`.
- **Não há validação de nomes de utilizador duplicados** — `isNameTaken`, código `name_taken`.
- **`state.js` exporta os Mapas diretamente** — Exporta apenas funções de acesso (ex.: `getUsers()`).
- **`renderMessages` inverte a ordem** — Renderiza em ordem cronológica; scroll para o final.
- **Estado da sala não persiste ao recarregar** — Cliente armazena `reconnectToken` no `localStorage`; servidor valida via `getUserByReconnectToken` e emite `room:update` via `emitUserRooms` na reconexão.
- **Grace period deixa salas órfãs** — Grace period de 3s; `removeUserWithRoomNotifications` limpa salas; `clearPendingRoomTimer` chamado na reconexão.
- **Sequestro de sessão via `reconnectToken`** — Cliente envia `reconnectToken` opaco (UUID); servidor valida via `getUserByReconnectToken`; não aceita `userId` do cliente.

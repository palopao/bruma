# Correções Pendentes — Bruma

Lista de bugs e melhorias encontrados durante testes locais, com sugestões de correção.

---

## Pendentes


| # | Problema | Correção | Dificuldade | Severidade |
|---|----------|----------|-------------|------------|
| 1 | E2EE degrada para texto claro se o destinatário não tiver `publicKey` sincronizada | Garantir que a chave pública é trocada antes do envio; recusar envio se não disponível | Média | Média |
| 2 | Mensagens próprias ilegíveis após recarregar a página | Persistir `ownKeyCache` ou re-derivar a chave a partir de dados locais | Média | Baixa |
| 3 | Chaves E2EE reutilizadas entre utilizadores no mesmo navegador | Limpar chaves E2EE em `clearStoredSession()` | Baixa | Média |
| 4 | `renderMessages` é async mas os callers não usam `await` | Tornar os fluxos que chamam `renderMessages` async e aguardar a renderização | Baixa | Baixa |
| 5 | `onLeaveSession` chama `socketReconnect()` desnecessariamente (socket permanece conectado) | Remover a chamada redundante | Baixa | Baixa |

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
- **HTML `lang="pt"` em vez de `"en"`** — Alterado para `lang="pt"`.
- **Não existe evento `user:unblock` no servidor** — Handler `user:unblock` implementado em `server.js` + cliente.
- **`cleanupRateLimit` não chamado em `session:leave`** — Adicionado `cleanupRateLimit(socket.id)` no handler.
- **Salas `pending` não têm tempo de expiração** — Timer de 10 min (`schedulePendingRoom`), reason `'expired'`.
- **Não há validação de nomes de utilizador duplicados** — `isNameTaken`, código `name_taken`.
- **`state.js` exporta os Mapas diretamente** — Exporta apenas funções de acesso (ex.: `getUsers()`).
- **`renderMessages` inverte a ordem** — Renderiza em ordem cronológica; scroll para o final.
- **Estado da sala não persiste ao recarregar** — Cliente armazena `reconnectToken` no `localStorage`; servidor valida via `getUserByReconnectToken` e emite `room:update` via `emitUserRooms` na reconexão.
- **Grace period deixa salas órfãs** — Grace period de 3s; `removeUserWithRoomNotifications` limpa salas; `clearPendingRoomTimer` chamado na reconexão.
- **Sequestro de sessão via `reconnectToken`** — Cliente envia `reconnectToken` opaco (UUID); servidor valida via `getUserByReconnectToken`; não aceita `userId` do cliente.
- **Utilizador bloqueado por outro não aparece na lista** — `getUsersVisibleTo(myUserId)` no servidor; emissões de `users:sync` filtradas por socket.
- **Desbloquear atualiza a lista de ambos sem recarregar** — `emitUsersSync(targetSocket)` no handler `user:unblock`.
- **Mensagens em português de Portugal** — Todas as strings visíveis ao utilizador traduzidas; `lang="pt"` no HTML.
- **Botões dos filtros com baixo contraste** — Estilo pílula com fundo translúcido, borda âmbar suave, hover e estado ativo melhorados.
- **Acessibilidade: `prefers-reduced-motion`** — Animações e transições desativadas quando o utilizador prefere movimento reduzido.
- **Acessibilidade: `:focus-visible`** — Anel de foco visível em âmbar para todos os elementos interativos navegáveis por teclado.
- **Acessibilidade: "Skip to content"** — Link no topo do body para saltar directamente para a aplicação.
- **Acessibilidade: `Escape` fecha confirm-dialog** — Tecla `Escape` resolve o diálogo de confirmação como "Cancelar".
- **Responsividade: Abas inteiras desaparecem ao diminuir largura** — Removido o botão de menu hambúrguer (não fazia nada); a barra de sessão mobile é tratada pelo novo layout de sessão.
- **Compressão de mensagens WebSocket** — Adicionado `perMessageDeflate` com threshold de 1024 bytes ao servidor Socket.io, ativando compressão automática de mensagens acima de 1KB.
- **Códigos binários para mensagens do sistema** — Adicionado mapeamento `ERROR_CODES` no servidor e `ERROR_CODES_MAP` no cliente, com campo `codeNum` em todas as emissões de `error:event`.
- **Limpeza automática de salas inativas** — Salas `active` são apagadas após 30 minutos de inatividade, com notificação `room:deleted` (reason: `'inactive'`) para os participantes.
- **Login não funciona depois de sair da sessão** — Removido `socket.disconnect(true)` do `session:leave` no servidor; o socket WebSocket mantém-se aberto para permitir novo login sem recarregar a página.
- **`unreadByRoom` não é limpo ao sair** — Adicionado `unreadByRoom.clear()` no `onLeaveSession` do frontend.
- **`onConnect` não sincroniza utilizadores** — Adicionado `socketRequestUsers()` dentro de `onConnect()` no frontend.
- **Sala pendente criada antes de validar utilizador alvo** — Já estava implementado: `getUser(targetUserId)` é chamado antes de `createRoom()` no servidor.
- **`addMessage` não verifica se room está ativo** — Adicionada verificação que bloqueia envio de mensagens para salas `pending` que já tenham mensagens (apenas a primeira mensagem é permitida para criar a sala).
- **Touch targets pequenos no mobile** — `.icon-btn` aumentado de 38px para 44px x 44px no CSS mobile.
- **Rate limit mais agressivo** — `RATE_LIMIT_MAX` reduzido de 30 para 10 mensagens por minuto por socket.
- **Validação de integridade (HMAC)** — Adicionado `hmacKey` ao estado do usuário, middleware `socket.use()` para validar HMAC em todas as mensagens WebSocket (exceto `session:join`), e assinatura HMAC no cliente usando Web Crypto API.
- **Layout desktop e mobile redesenhado** — Removida a `session-bar` (nome do utilizador e "Sair da sessão" movidos para a barra superior da sidebar e ecrã de Definições). Nova barra superior: símbodo do site, nº de pessoas online, nome do utilizador, botão de definições. Ecrã de Definições/Créditos adicionado (mudar nome, sair da sessão, créditos). Contagem de mensagens movida para o cabeçalho do chat. Layout mobile com ecrãs de utilizadores e chat em tela cheia.
- **Menu hambúrguer removido (mobile)** — Botão `#mobile-menu` não fazia nada; eliminado do HTML, CSS e JS.
- **Layout mobile implementado** — Ecrã de utilizadores com barra superior (nome + definições), pesquisa, filtros e lista; ecrã de chat com barra superior (voltar + nome do interlocutor), mensagens e campo de escrita. Alternância entre ecrãs via classe `mobile-chat-active`.
- **E2EE (encriptação ponta-a-ponta)** — Chaves ECDH P-256 por utilizador; mensagens encriptadas com AES-GCM (chave derivada por mensagem); servidor apenas armazena/relê ciphertext. HMAC mantido para integridade.
- **Colunas redimensionáveis (desktop)** — Handles de arrasto nas bordas direitas da sidebar e da coluna de definições; larguras persistidas em localStorage.
- **Popup de pedido removido** — Pedidos de conversa não abrem chat nem mostram popup; botão "Aceitar" aparece na pesquisa de pessoas.
- **Contagem de mensagens movida** — Deixou de estar na barra superior; agora aparece imediatamente abaixo, alinhada à direita.
- **Definições melhoradas** — Símbodo do utilizador + nome em cima; mudança de nome sem fechar a página (notificação); botão "Sair da sessão" mais acima; secção "Sobre o Bruma"; footer profissional com José Torres realçado.
- **Definições como coluna (desktop)** — Largura fixa (360px) à direita da pesquisa; chat abre à direita quando se clica num nome.
- **Erros corrigidos** — `scheduleActiveRoomCleanup` recebia string em vez de room; `initiatorId` TDZ; null reference em `onLeave`; favicon 404; showConfirm Escape duplo.

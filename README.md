# 🎮 Crash Game — Jungle Gaming Fullstack Challenge

## Setup Rápido

```bash
git clone https://github.com/LucasReisVillasBoas/fullstack-challenge-crash-game
cd fullstack-challenge
bun install
bun run docker:up
```

Acesse http://localhost:3000 — usuário: **player** / senha: **player123**

> `bun run docker:up` sobe toda a stack e cria automaticamente
> a wallet do player com R$1.000,00 de saldo inicial.

---

## Stack

| Camada | Tecnologia |
|--------|-----------|
| Runtime | Bun |
| Backend | NestJS + TypeScript strict |
| ORM | MikroORM v7 (PostgreSQL) |
| Mensageria | RabbitMQ (topic exchange) |
| Gateway | Kong 3.9 (declarativo) |
| Auth | Keycloak 26 (OIDC + PKCE S256) |
| WebSocket | socket.io |
| Frontend | Vite + React 18 + TanStack Query + Zustand |
| Estilo | Tailwind CSS v4 + dark mode |

---

## Arquitetura

```
Frontend (3000) → Kong (8000) → Game Service (4001)
                             → Wallet Service (4002)

Game Service ──→ RabbitMQ (crash-game exchange) ──→ Wallet Service
Wallet Service → RabbitMQ (wallet.events exchange) → Game Service
```

### Bounded Contexts

**Game Service** — ciclo de vida das rodadas, apostas, WebSocket
- Agregado `Round`: WAITING_BETS → RUNNING → CRASHED
- Entidade `Bet`: PENDING → WON | LOST | CANCELLED
- Game Engine: loop contínuo singleton via OnApplicationBootstrap

**Wallet Service** — saldo do jogador, operações monetárias
- Agregado `Wallet`: crédito/débito com optimistic locking
- Saldo sempre em `bigint` (centavos) — nunca float

---

## Fluxo de uma Aposta (Saga)

```
1. POST /games/bet → Game cria Bet(PENDING) + publica bet.placed
2. Wallet consome bet.placed → debita saldo → publica balance.debited
3. Game consome balance.debited → Bet vira ACTIVE
4. Durante RUNNING: POST /games/bet/cashout
5. Game publica bet.cashed_out → Wallet credita payout
--- ou ---
4. Multiplicador atinge crashPoint → todas as Bets ACTIVE viram LOST
5. Game publica round.crashed (dinheiro já foi debitado)
```

**Compensação:** Se saldo insuficiente, Wallet publica `debit.failed`
→ Game cancela a Bet e notifica o jogador via WebSocket.

---

## Provably Fair

Cada rodada tem crash point pré-determinado e verificável:

```
serverSeedHash = SHA256(serverSeed)  ← publicado ANTES das apostas
crashPoint = HMAC-SHA256(serverSeed, clientSeed:nonce)
serverSeed  ← revelado APENAS após o crash
```

Verificar qualquer rodada:
```bash
GET http://localhost:8000/games/rounds/:roundId/verify
```

---

## Eventos WebSocket

| Evento | Quando | Payload |
|--------|--------|---------|
| `round:betting-start` | Nova fase de apostas | roundId, serverSeedHash, bettingEndsAt |
| `round:start` | Multiplicador começa subir | roundId, startTimestamp |
| `round:tick` | A cada 100ms | multiplier, elapsedMs |
| `round:crashed` | Crash detectado | crashPoint, serverSeed, clientSeed |
| `bet:placed` | Aposta confirmada | username, amountCents |
| `bet:cashedout` | Cash out executado | username, multiplier, payoutCents |

**Sincronização:** O frontend calcula o multiplicador localmente via
`Math.E^(0.00006 * elapsed)` usando o `startTimestamp` do servidor.
Os ticks são heartbeat — não fonte primária. Isso garante animação
fluida independente de latência.

---

## Decisões de Arquitetura

**Por que comunicação assíncrona entre Game e Wallet?**
Desacoplamento total entre bounded contexts. Game não conhece
detalhes de implementação do Wallet. Falhas são isoladas — se
o Wallet cair, o Game continua aceitando apostas e processa
os débitos quando ele voltar (at-least-once delivery).

**Por que bigint para dinheiro?**
`0.1 + 0.2 = 0.30000000000000004` em float. Centavos inteiros
em bigint eliminam qualquer possibilidade de erro de arredondamento.
Todo o sistema — banco (BIGINT), memória (bigint), JSON (string),
frontend (BigInt) — nunca usa float para valores monetários.

**Por que pessimistic locking no cashout?**
Múltiplos requests simultâneos do mesmo jogador poderiam fazer
cashout duas vezes na mesma aposta. `SELECT FOR UPDATE` garante
que apenas um request processa o cashout.

**Por que Outbox pattern?**
Sem Outbox: banco atualizado mas broker pode não receber o evento
(falha de rede, restart). Com Outbox: evento salvo na mesma
transação da entidade — garantia de at-least-once delivery.

**Por que o multiplicador é calculado no cliente?**
Ticks chegam a cada 100ms mas latência de rede varia. Se o
frontend dependesse dos ticks, a animação seria irregular.
Com `startTimestamp` + fórmula local, a curva é perfeitamente
suave independente da rede.

**Trade-off: at-least-once vs exactly-once**
RabbitMQ garante at-least-once. Implementamos exactly-once
no Wallet via Inbox pattern: cada mensagem tem um `messageId`
único verificado antes do processamento. Duplicatas são
detectadas e ignoradas sem reprocessamento.

---

## Testes

```bash
# Unitários (sem Docker)
cd services/games && bun test tests/unit    # 183 testes
cd services/wallets && bun test tests/unit  # 86 testes

# E2E (requer docker:up)
cd services/games && bun test tests/e2e --timeout 60000  # 13 testes
```

**Total: 282+ testes, 0 falhas**

Cobertura:
- Round: ciclo de vida completo, invariantes, máquina de estados
- Bet: cálculo de payout, truncação IEEE 754 documentada
- Wallet: crédito/débito, saldo insuficiente, precisão monetária
- Provably Fair: 29 testes com vetores fixos e distribuição estatística
- E2E: aposta→cashout→saldo, aposta→crash→perdeu, erros de validação

---

## Serviços e Portas

| Serviço | Porta | URL |
|---------|-------|-----|
| Frontend | 3000 | http://localhost:3000 |
| Kong (API Gateway) | 8000 | http://localhost:8000 |
| Game Service | 4001 | http://localhost:4001/api/docs |
| Wallet Service | 4002 | http://localhost:4002/api/docs |
| Keycloak | 8080 | http://localhost:8080 (admin/admin) |
| RabbitMQ UI | 15672 | http://localhost:15672 (crash/crash) |
| PostgreSQL | 5434 | localhost:5434 |

## Usuário de Teste

| Campo | Valor |
|-------|-------|
| Username | player |
| Senha | player123 |
| Saldo inicial | R$1.000,00 |
| Realm | crash-game |

---

## Bônus Implementados

- ✅ **Outbox/Inbox Pattern** — at-least-once delivery + exactly-once processing
- ✅ **Provably Fair** — hash chain verificável, endpoint `/verify`
- ✅ **Pessimistic locking** — cashout concorrente seguro
- ✅ **Optimistic locking** — wallet com campo version
- ✅ **Game Engine resiliente** — erro em ciclo → loga + reinicia sem tight loop

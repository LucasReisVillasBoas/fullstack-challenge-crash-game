
# Crash Game — Regras Globais

## Sobre o Projeto
Monorepo de um Crash Game multiplayer em tempo real.
Empresa: Jungle Gaming (iGaming).
Dois microserviços NestJS comunicando via RabbitMQ.
Frontend React com WebSocket para sincronização em tempo real.

## Agentes Disponíveis
- arch-domain   → domain/ de ambos os serviços (agregados, VOs, interfaces)
- provably-fair → algoritmo criptográfico do crash point
- svc-game      → Game Service completo
- svc-wallet    → Wallet Service completo
- infra-devops  → Docker, Kong, migrations, seed
- frontend-ui   → Frontend React completo

## Sequência de Desenvolvimento
1. arch-domain     (contratos que todos dependem)
2. provably-fair   (isolado, sem dependências externas)
3. infra-devops    (infra pronta antes dos serviços)
4. svc-wallet      (mais simples, sem WebSocket)
5. svc-game        (depende de domain + wallet + infra)
6. frontend-ui     (consome tudo que foi construído)

## TypeScript
- strict: true em todo tsconfig
- noUncheckedIndexedAccess: true
- noImplicitReturns: true
- strictNullChecks: true
- Zero `any` — use `unknown` com type guards
- Zero barrel files dentro de domain/
- Exports explícitos e intencionais

## Regra Monetária (ELIMINATÓRIO se violado)
- NUNCA `number` ou `float` para valores monetários
- SEMPRE `bigint` representando centavos inteiros
- 100n = R$1,00 | 100000n = R$1.000,00
- Formatter centralizado: packages/shared/src/money.ts
- bigint serializado como string no JSON (JSON não suporta bigint nativo)
- NUNCA toFixed() diretamente para dinheiro no frontend

## Arquitetura em Camadas (obrigatório)
domain/
  - Regras de negócio puras
  - Zero dependência de framework
  - Nunca importar NestJS, Prisma, RabbitMQ
  - Agregados validam seus próprios invariantes

application/
  - Use cases orquestram fluxo
  - Nunca contêm regra de negócio (delegam ao domínio)
  - Dependem apenas de interfaces (nunca de implementações)

infrastructure/
  - Implementações de repositórios (Prisma)
  - Publishers e consumers RabbitMQ
  - Nunca contêm regra de negócio

presentation/
  - Controllers REST e WebSocket Gateway
  - Apenas recebem request, delegam ao use case, retornam response
  - Nunca contêm lógica

## Nomenclatura
- Eventos de domínio:  PascalCase + Event     → BetPlacedEvent
- Eventos RabbitMQ:    snake_case com ponto   → bet.placed
- Eventos WebSocket:   snake_case com dois-pontos → round:multiplier
- Arquivos:            kebab-case             → place-bet.use-case.ts
- Classes:             PascalCase             → PlaceBetUseCase
- Interfaces:          prefixo I              → IRoundRepository
- Erros de domínio:    sufixo Error           → InsufficientFundsError

## Commits (Conventional Commits — obrigatório)
Formato: type(scope): descrição em inglês

Types: feat | fix | test | chore | refactor | docs

Exemplos corretos:
  feat(domain): add Round state machine with WAITING_BETS/RUNNING/CRASHED
  feat(game): implement PlaceBet use case
  feat(wallet): add idempotent event consumer with inbox pattern
  fix(wallet): prevent negative balance on concurrent debits
  test(domain): add Round invariant violation tests
  chore(infra): add healthchecks to all docker-compose services

## Proibições Absolutas
- Math.random() → crash point vem exclusivamente do provably-fair
- console.log em produção → usar NestJS Logger
- float para dinheiro → bigint obrigatório
- lógica de negócio em Controllers ou Use Cases
- acesso direto ao banco fora de infrastructure/
- importar NestJS dentro de domain/
- tokens JWT em localStorage no frontend

## Padrões de Qualidade
- Todo use case tem teste unitário
- Todo agregado tem teste de invariantes
- Erros de domínio são classes tipadas (nunca throw new Error('string'))
- Toda operação assíncrona tem tratamento de erro explícito
- Sem código comentado no commit final
- Sem TODO sem issue associada

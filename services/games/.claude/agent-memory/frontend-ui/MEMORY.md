# Frontend Agent Memory

## Project Structure
- Monorepo root: `/Users/lucasreis/Documents/projects/fullstack-challenge/`
- Frontend source: `/Users/lucasreis/Documents/projects/fullstack-challenge/frontend/`
- docker-compose.yml: at monorepo root (not in services/)
- Root package.json uses bun workspaces: `["services/*", "packages/*", "frontend"]`

## Build Toolchain
- Package manager: bun (binary at `/Users/lucasreis/.bun/bin/bun` — not in PATH by default)
- Always use full path: `/Users/lucasreis/.bun/bin/bun run build`
- Node fallback available at `/Users/lucasreis/.nvm/versions/node/v22.20.0/bin/node`

## Critical Fix: `"type": "module"` Required
- Frontend `package.json` MUST have `"type": "module"`
- Without it, `@tailwindcss/vite` (ESM-only) fails during vite config bundling with:
  `"@tailwindcss/vite" resolved to an ESM file. ESM file cannot be loaded by require`
- Root cause: bun workspace shares node_modules with older esbuild from root

## Critical Fix: vite-env.d.ts Required
- Must create `src/vite-env.d.ts` with `/// <reference types="vite/client" />`
- Without it, TypeScript strict mode rejects `import.meta.env` with TS2339
- tsconfig.json does NOT include `"vite/client"` in lib — the d.ts file is the solution

## TanStack Router Pattern (manual, no plugin)
- Route tree defined manually in `src/routeTree.gen.ts`
- Router instance exported from routeTree.gen.ts and registered via module augmentation
- `main.tsx` imports `router` directly from routeTree.gen (not createRouter inline)
- Pattern: rootRoute -> loginRoute + callbackRoute + indexRoute

## WebSocket Events (backend contract)
- `round:current` — initial state on connect
- `round:betting-start` — new round opened
- `round:start` — round is running, has `startTimestamp`
- `round:tick` — multiplier update, has `{ multiplier: number }`
- `round:crashed` — has `{ crashPoint: string }` (parse with parseFloat)
- `bet:placed` — full Bet object
- `bet:cashedout` — has `{ betId, multiplier, payoutCents }`

## API Endpoints (Kong gateway at :8000)
- GET  /games/rounds/current
- GET  /games/rounds/history?page=1&limit=20
- POST /games/bet { amountCents: string }
- POST /games/bet/cashout
- GET  /games/bets/me
- GET  /wallets/me
- POST /wallets

## State Architecture
- Real-time state (WS events) -> Zustand gameStore
- Server data (REST) -> TanStack Query
- Auth state -> Zustand authStore (mirrors oidc-client-ts User)
- Tokens: sessionStorage ONLY via oidc-client-ts WebStorageStateStore

## Money Rules
- `amountCents` always as string between FE and BE
- formatMoney() uses BigInt conversion then toLocaleString pt-BR
- NEVER toFixed() for money display
- parseToCents() cleans input and rounds to integer cents

## Docker
- Frontend service uncommented in docker-compose.yml
- Dockerfile: oven/bun:1-alpine -> build -> nginx:alpine
- nginx serves on port 3000, SPA fallback to /index.html

## Component Implementation Patterns
- Toast: Zustand store (toastStore.ts) + useToast hook + Toaster component (auto-dismiss 4s)
- CrashChart: canvas + requestAnimationFrame, local multiplier formula in RUNNING mode
  - `localMultiplier = Math.floor(100 * Math.E ** (0.00006 * elapsed)) / 100`
  - getMultiplierY uses log scale capped at log(20) for Y axis
  - ResizeObserver to handle container size changes
  - pointsRef accumulates PointRecord[] for smooth curve
- BetControls: reads myBet from bets array in store, not just myBetId
- BetsList: shows last 50 bets reversed (newest first), grid 3-col layout
- RoundHistory: parses crashPoint as string -> parseFloat for color logic
- PlayerInfo: preferred_username cast needed as string | undefined from oidc profile
- All inline styles, no Tailwind classes (except for utility classes in index.css)

## Responsive Layout
- CSS class trick: .desktop-layout { display: none } + @media(min-width:768px) { display: flex }
- Mobile: 3 tabs [Jogo][Apostas][Historico] using TabName type union
- Desktop: 3-column flex layout (260px BetsList | flex-1 Chart+Controls | 200px RoundHistory)

## TypeScript Strict Patterns
- noUnusedLocals + noUnusedParameters: remove ALL unused vars/params
- Canvas: always check ctx !== null after getContext('2d')
- setTimeout return type: use `ReturnType<typeof setTimeout>` not `number`
- mouse event handlers on buttons: cast `e.currentTarget as HTMLButtonElement`

See `patterns.md` for deeper implementation notes.

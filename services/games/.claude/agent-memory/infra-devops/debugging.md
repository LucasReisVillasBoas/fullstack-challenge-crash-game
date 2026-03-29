# Debugging Log

## Session 2026-03-27: Full Stack Boot Investigation

### Issue 1: MikroORM migration crash (Bun + fs.glob)

**Error:**
```
TypeError: fs.glob does not support options.withFileTypes yet. Please open an issue on GitHub.
    at mapOptions (internal:fs/glob:45:14)
    at globSync (internal:fs/glob:18:68)
    at glob (/app/node_modules/@mikro-orm/core/utils/fs-utils.js:50:35)
    at discoverMigrations (/app/node_modules/@mikro-orm/core/utils/AbstractMigrator.js:168:22)
```

**Diagnosis:**
- `@mikro-orm/core/utils/fs-utils.js` has two glob implementations:
  1. Uses `tinyglobby` if available (good path)
  2. Falls back to `fs.globSync(..., {withFileTypes: true})` (broken in Bun 1.x)
- `tinyglobby` was not installed → Bun's broken `fs.globSync` used
- Bun 1.2.x and 1.3.x both affected — this is an unresolved upstream Bun bug

**Failed approach (node):** Switched CMD to `node node_modules/.bin/mikro-orm migration:up`
- Worked for globSync (Node 22 supports `fs.glob` natively)
- But failed because `mikro-orm.config.ts` is TypeScript and Node can't execute it without transpiler

**Solution:** Add `tinyglobby` to the image so MikroORM uses the good code path:
```dockerfile
RUN bun install
RUN bun add tinyglobby
```

### Issue 2: Kong declarative config rejected (ws/wss protocols)

**Error:**
```
error parsing declarative config file /kong/declarative/kong.yml:
in 'services': - in entry 1 of 'services': in 'routes': - in entry 2 of 'routes':
  in 'protocols': expected one of: grpc, grpcs, http, https, tcp, tls, tls_passthrough, udp
```

**Cause:** `kong.yml` had a WebSocket-specific route with:
```yaml
protocols:
  - http
  - https
  - ws     # INVALID
  - wss    # INVALID
```

**Fix:** Remove `ws`/`wss`. Kong proxies WebSocket upgrades transparently over `http`/`https`.
Kong documentation confirms that WebSocket is an HTTP upgrade — not a separate protocol in declarative config.

**Result:** Kong started cleanly after removing the invalid protocols.

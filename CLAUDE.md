# BilboTrans

PWA no oficial de transporte en Bizkaia, pensada para el móvil. Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4 + Motion + SWR + Leaflet, en Vercel. La UI y los comentarios van en castellano.

Redes activas por defecto: Metro Bilbao, Bizkaibus, Bilbobus, Euskotren y los tranvías de Bilbao y Vitoria (`src/lib/networks.ts`, `NEXT_PUBLIC_ENABLED_TRANSPORTS`). Renfe está oculto; no lo borres. Metro es la referencia de diseño para las demás.

## Dónde mirar
Lee solo lo que pida la tarea:

| Para | Documento |
|---|---|
| Pantallas, componentes, animaciones, sentidos de trenes | skill `bilbotrans-design` |
| Tokens, componentes y movimiento | `DESIGN_SYSTEM.md` |
| Fuentes de datos, métodos, rutas `/api/*`, caché | `docs/DATA.md` |
| Respuestas reales de cada operador y pruebas fechadas | `API.md` |
| Estado y siguientes fases | `PLAN.md` |
| Accesibilidad | `docs/ACCESSIBILITY.md` |
| Widget de Android | `android/README.md` |

`DOCUMENTATION.md`, `QUICK_REFERENCE.md`, `TRANSPORT_APIS.md` y `TRANSPORT_ARCHITECTURE.md` describen una versión anterior de la app: ante una discrepancia, mandan el código y `docs/DATA.md`.

## Código
- `src/app/{red}` rutas, `src/app/api/{red}` API propia.
- `src/components/{red}`, más `shared/` y `home/`.
- `src/lib/{red}` clientes, hooks SWR y lógica pura con tests (`*.test.ts`).
- `src/data/` catálogos precompilados, generados con `pnpm sync:*`; no se editan a mano.

## Comandos
- `pnpm dev`, `pnpm lint`, `pnpm test` (tests de `src/lib`; la lista de ficheros está en `package.json`, añade ahí los nuevos).
- `pnpm build` ejecuta antes `prebuild`, que descarga datos de Metro y reescribe ficheros en `src/data/metro/`.
- `pnpm sync:metro`, `sync:gtfs`, `sync:bilbobus`, `sync:bizkaibus`, `sync:euskotren`.

## Reglas
- Los componentes no llaman a los operadores: usan los hooks de `src/lib/{red}/hooks.ts` contra `/api/*`.
- El sentido de los trenes de Metro se calcula solo con `groupByDirection` (`src/lib/metro/direction.ts`).
- Tiempo real sin polling, y siempre con la antigüedad del dato a la vista.
- Código heredado, no lo tomes como ejemplo: `src/lib/metro/api.ts` (llama a Metro desde el navegador y separa por índice de `Platforms`), usado por `app/metro/route/route-content.tsx` y `LegacyStationPage` en `app/metro/station/[id]/page.tsx`.

## Buscar en el código
Si existe `graphify-out/graph.json`, `graphify explain "<símbolo>"` o `graphify path "A" "B"` sitúan relaciones sin abrir ficheros enteros. Tras cambios grandes, `graphify update .`.

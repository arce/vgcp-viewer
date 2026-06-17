# vgcp-viewer

A lightweight browser client for the **Vector Graphics Control Protocol (VGCP) v3.3** — a text-based protocol for remote manipulation of SVG scenes over HTTP.

Designed to run on low-capability devices such as **Android TV** boxes with older WebKit engines.

---

## How it works

A VGCP server pushes commands over HTTP (long-poll). The viewer fetches batches of commands, parses them, and renders the resulting SVG scene in real time directly in the browser — no frameworks, no build step.

```
VGCP Server  ──HTTP poll──▶  vgcp-viewer  ──SVG DOM──▶  Screen
```

---

## Compatibility

| Environment | Status |
|---|---|
| Modern browsers (Chrome, Firefox, Safari) | ✅ |
| Android TV (WebKit / old Chromium) | ✅ |
| Browsers without `fetch` | ✅ (XHR fallback) |
| Browsers without `Map` | ✅ (polyfill included) |
| Browsers without `AbortController` | ✅ (polyfill included) |

---

## Usage

Serve the folder with any static HTTP server and open `index.html`.

```bash
npx serve .
# or
python3 -m http.server 8080
```

By default the viewer connects to the API URL defined in `js/vgp-config.js`. You can override the session via URL parameter:

```
http://your-device/index.html?session=my-session
```

---

## Configuration (`js/vgp-config.js`)

| Key | Default | Description |
|---|---|---|
| `apiUrl` | `http://192.168.0.3:8888/server/vgp.php` | VGCP server endpoint |
| `sessionId` | `default` (or `?session=` param) | Session identifier |
| `initialInterval` | `500` ms | Starting poll interval |
| `minInterval` | `200` ms | Fastest poll rate (when commands are flowing) |
| `maxInterval` | `30000` ms | Slowest poll rate (when idle) |
| `decreaseFactor` | `0.8` | Interval multiplier on activity |
| `increaseFactor` | `1.2` | Interval multiplier on idle |
| `maxInactivityReset` | `300000` ms | Reset interval after 5 min of inactivity |
| `requestTimeout` | `10000` ms | HTTP request timeout |

---

## Supported VGCP Commands

### Document
| Command | Description |
|---|---|
| `VIEW w=<w> h=<h>` | Set viewport dimensions |
| `CLR` | Clear all elements (keeps styles and symbols) |
| `RST` | Full reset — elements, styles, symbols, viewport |
| `BYE` | Graceful disconnect |

### Primitives
`RCT` `CIR` `ELL` `LIN` `PAT` `PGN` `PLN` `TXT` `IMG` `GRP`

All primitives support common parameters: `id`, `grp`, `pos`, `class`, `fill`, `stroke`, `sw`, `op`, `tr`.

### Symbols
| Command | Description |
|---|---|
| `SYM id=<id> vb="<viewBox>"` | Begin symbol definition |
| `SYM end` | End symbol definition |
| `USE id=<id> sym=<sym-id> [x y w h]` | Instantiate a symbol |
| `SYM-DEL id=<id>` / `SYM-DEL all=t` | Delete symbol(s) |

### Attributes & Queries
| Command | Description |
|---|---|
| `ATTR id=<id> [attrs...]` | Update element attributes |
| `DEL id=<id>` / `DEL id=a,b,c` / `DEL all=t` | Delete element(s) |
| `GET` / `EX` | Query responses (display-only client — ignored) |

### Styles
| Command | Description |
|---|---|
| `STY sel=<selector> [props...]` | Create/update style rule |
| `STY-DEL sel=<selector>` / `STY-DEL all=t` | Delete style rule(s) |

Selectors: `.className`, `#id`, or type (`RCT`, `CIR`, …).

### Abbreviated attribute names
| VGCP | SVG | Notes |
|---|---|---|
| `sw` | `stroke-width` | |
| `op` | `opacity` | |
| `tr` | `transform` | `t()` `r()` `s()` expanded automatically |
| `fs` | `font-size` | |
| `ff` | `font-family` | |
| `fw` | `font-weight` | `b` → `bold`, `n` → `normal` |
| `ta` | `text-anchor` | `s` → `start`, `m` → `middle`, `e` → `end` |
| `pts` | `points` | polygons and polylines |
| `w` / `h` | `width` / `height` | |

---

## Project structure

```
vgcp-viewer/
├── index.html          # Shell — loads scripts, hosts #svg-container
├── js/
│   ├── vgp-config.js   # Configuration, polyfills (Map, AbortController)
│   ├── vgp-engine.js   # SVG renderer — style rules, symbols, hierarchy
│   ├── vgp-client.js   # HTTP polling, command parser, dispatch
│   └── vgp-main.js     # Bootstrap, lifecycle (visibility, cleanup)
└── protocol.md         # VGCP v3.3 specification
```

---

## Protocol reference

See [`protocol.md`](./protocol.md) for the full VGCP v3.3 specification.

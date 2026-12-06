# Panelscript demo GIF tooling

Makes Panelscript's `docs/img/demo.gif` (the README's animated demo): the real playground, driven in
headless Chromium, with the Absolutely Right script typed in steps and rendered after each one.
Lives on the `demo-gif-tools` branch only, not in `main`. Zero dependencies: Node 26 (runs `.ts` directly), a Chromium binary.

    cd /path/to/Panelscript
    npm ci && npm run build:playground
    node tools/demo-gif/demo-gif.ts                   # writes docs/img/demo.gif
    node demo-gif.ts --repo ~/Panelscript --out x.gif --frames /tmp/frames   # options

Chromium: `CHROME=/path/to/chrome`, else the newest `~/.cache/ms-playwright/chromium-*`. It runs with
`--no-sandbox`, and only loads the playground served from localhost.

| file | what |
| --- | --- |
| `demo-gif.ts` | serves `playground/dist`, scripts the five steps (type, Render, typo + fix, punchline), captures 1000x560 frames, encodes |
| `cdp.ts` | tiny Chrome DevTools Protocol client over Node's built-in WebSocket |
| `gif.ts` | GIF89a encoder: median cut + k-means global palette (no dithering), LZW, frame differencing with transparency, delays, loop; plus a decoder |
| `png.ts` | minimal PNG decoder (8-bit RGB/RGBA, filters 0-4) and encoder, via `node:zlib` |
| `inspect.ts` | `node inspect.ts x.gif [dir 0,10,-1]`: size, frames, delays, and dumps chosen frames as PNG |
| `chrome-check.ts` | `node chrome-check.ts x.gif shot.png`: Chromium decodes the GIF as an `<img>` and screenshots it |
| `gif.test.ts` | `node --test gif.test.ts`: LZW round-trip, frames/delays/differencing, palette, PNG round-trip |

Typecheck: `/path/to/Panelscript/node_modules/.bin/tsc -p tsconfig.json` (uses the repo's
`types/node-min.d.ts` by absolute path plus `node-extra.d.ts`; edit `tsconfig.json` if the repo moves).

Timing is assigned per frame (typing rhythm from a seeded PRNG), so reruns match except the
"Rendered in N ms" status text.

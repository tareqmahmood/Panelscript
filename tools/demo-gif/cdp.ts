// Dev only: drive a headless Chromium over the Chrome DevTools Protocol, with Node's built-in
// WebSocket (no puppeteer, no playwright package). Used by scripts/demo-gif.ts.
//   CHROME=/path/to/chrome overrides the browser; otherwise a Playwright-cached Chromium is used.
// It runs with --no-sandbox (many Linux hosts disable the user namespaces the sandbox needs), so
// only ever point it at pages we serve ourselves, like the local playground build.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

interface WS {
  send(data: string): void;
  close(): void;
  addEventListener(type: 'message', cb: (e: { data: string }) => void): void;
  addEventListener(type: 'open' | 'error' | 'close', cb: (e: unknown) => void): void;
}
declare const WebSocket: { new (url: string): WS };
declare function setTimeout(cb: () => void, ms: number): unknown;
declare function clearTimeout(t: unknown): void;

export const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));

/** The newest Chromium in Playwright's cache (Linux, macOS), unless CHROME is set. */
export function findChrome(): string {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const dirs = existsSync(cache)
    ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    : [];
  for (const d of dirs) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
      const p = join(cache, d, rel);
      if (existsSync(p)) return p;
    }
  }
  throw new Error('no Chromium found: set CHROME=/path/to/chrome');
}

type Json = Record<string, unknown>;

/** One page in a fresh headless Chromium, with a `send` for CDP commands on that page. */
export class Browser {
  private ws!: WS;
  private seq = 0;
  private readonly waiting = new Map<number, { res: (v: Json) => void; rej: (e: Error) => void }>();
  private sessionId = '';
  private readonly userDir: string;
  private readonly proc: ReturnType<typeof spawn>;

  private constructor(chrome: string, args: string[]) {
    this.userDir = mkdtempSync(join(tmpdir(), 'panelscript-cdp-'));
    this.proc = spawn(chrome, [
      '--headless', '--remote-debugging-port=0', `--user-data-dir=${this.userDir}`,
      '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', ...args,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
  }

  static async launch(args: string[] = []): Promise<Browser> {
    const b = new Browser(findChrome(), args);
    const url = await new Promise<string>((res, rej) => {
      let err = '';
      const t = setTimeout(() => rej(new Error(`chromium did not start:\n${err}`)), 20_000);
      b.proc.stderr?.on('data', (chunk) => {
        err += chunk.toString();
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
        if (m) {
          clearTimeout(t);
          res(m[1]!);
        }
      });
      b.proc.on('exit', (code) => rej(new Error(`chromium exited (${code}):\n${err}`)));
    });
    b.ws = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      b.ws.addEventListener('open', () => res());
      b.ws.addEventListener('error', () => rej(new Error('CDP websocket error')));
    });
    b.ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data) as { id?: number; result?: Json; error?: { message: string } };
      if (msg.id === undefined) return;
      const w = b.waiting.get(msg.id);
      if (!w) return;
      b.waiting.delete(msg.id);
      if (msg.error) w.rej(new Error(msg.error.message));
      else w.res(msg.result ?? {});
    });
    const { targetId } = (await b.raw('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    b.sessionId = ((await b.raw('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }).sessionId;
    return b;
  }

  private raw(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => this.waiting.set(id, { res, rej }));
  }

  /** A CDP command on the page. */
  send(method: string, params: Json = {}): Promise<Json> {
    return this.raw(method, params, this.sessionId);
  }

  /** Evaluate an expression in the page (promises awaited) and return its JSON value. */
  async eval<T = unknown>(expression: string): Promise<T> {
    const r = (await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as {
      result: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } };
    };
    if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  async close(): Promise<void> {
    try {
      await Promise.race([this.raw('Browser.close'), sleep(2000)]);
    } catch {
      // already gone
    }
    this.ws.close();
    this.proc.kill();
    await sleep(200);
    rmSync(this.userDir, { recursive: true, force: true });
  }
}

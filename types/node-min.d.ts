// Minimal hand-written declarations for the few Node built-ins used by tests and dev scripts,
// so we don't need @types/node. Extend only as needed.
declare module 'node:test' {
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function describe(name: string, fn: () => void): void;
}
declare module 'node:assert/strict' {
  const assert: {
    (value: unknown, message?: string): void;
    ok(value: unknown, message?: string): void;
    equal(a: unknown, b: unknown, message?: string): void;
    deepEqual(a: unknown, b: unknown, message?: string): void;
    notEqual(a: unknown, b: unknown, message?: string): void;
    match(s: string, re: RegExp, message?: string): void;
    doesNotMatch(s: string, re: RegExp, message?: string): void;
    throws(fn: () => unknown, expected?: RegExp | ((e: unknown) => boolean), message?: string): void;
  };
  export default assert;
}
declare module 'node:fs' {
  export function readFileSync(path: string, enc: 'utf8'): string;
  export function readFileSync(path: string): Uint8Array;
  export function writeFileSync(path: string, data: string | Uint8Array): void;
  export function mkdirSync(path: string, opts?: { recursive?: boolean }): void;
  export function readdirSync(path: string): string[];
  export function existsSync(path: string): boolean;
  export function copyFileSync(src: string, dest: string): void;
  export function rmSync(path: string, opts?: { recursive?: boolean; force?: boolean }): void;
  export function statSync(path: string): { size: number; isDirectory(): boolean; isFile(): boolean };
}
declare module 'node:path' {
  export function join(...p: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string, ext?: string): string;
  export function resolve(...p: string[]): string;
  export function extname(p: string): string;
  export const sep: string;
}
declare module 'node:http' {
  interface IncomingMessage { url?: string; method?: string }
  interface ServerResponse {
    writeHead(status: number, headers?: Record<string, string>): ServerResponse;
    end(data?: string | Uint8Array): void;
  }
  interface Server { listen(port: number, host: string, cb?: () => void): Server; close(cb?: () => void): void }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server;
}
declare module 'node:crypto' {
  interface Hash {
    update(data: string | Uint8Array, enc?: 'utf8'): Hash;
    digest(enc: 'hex'): string;
  }
  export function createHash(algorithm: 'sha256'): Hash;
}
declare module 'node:child_process' {
  export function spawnSync(cmd: string, args: string[], opts?: { encoding: 'utf8'; cwd?: string }): { status: number | null; stdout: string; stderr: string };
}
declare const process: { argv: string[]; execPath: string; env: Record<string, string | undefined>; exit(code?: number): never; cwd(): string };
declare const console: { log(...a: unknown[]): void; error(...a: unknown[]): void; warn(...a: unknown[]): void };

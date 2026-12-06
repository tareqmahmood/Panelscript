// Node built-ins used here beyond Panelscript's types/node-min.d.ts (declarations merge with it).
declare module 'node:zlib' {
  export function inflateSync(data: Uint8Array): Uint8Array;
  export function deflateSync(data: Uint8Array): Uint8Array;
}
declare module 'node:os' {
  export function tmpdir(): string;
  export function homedir(): string;
}
declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string;
}
declare module 'node:child_process' {
  interface ChildProcess {
    stderr: { on(ev: 'data', cb: (chunk: { toString(): string }) => void): void } | null;
    on(ev: 'exit', cb: (code: number | null) => void): void;
    kill(): boolean;
  }
  export function spawn(cmd: string, args: string[], opts?: { stdio?: ('ignore' | 'pipe' | 'inherit')[] }): ChildProcess;
}
declare module 'node:http' {
  interface Server { address(): { port: number } | string | null }
}

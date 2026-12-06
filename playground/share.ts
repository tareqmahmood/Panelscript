// Script <-> URL hash. `#z=` is base64url of deflate-raw(UTF-8) when CompressionStream exists;
// `#t=` is base64url of plain UTF-8. Both are always accepted on decode.

const toB64url = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromB64url = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array, stream: ReadableWritablePair<Uint8Array, BufferSource>): Promise<Uint8Array> {
  const buf = await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buf);
}

const hasDeflate = (): boolean => {
  try {
    return typeof CompressionStream === 'function' && !!new CompressionStream('deflate-raw');
  } catch {
    return false;
  }
};

export async function encodeScript(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (hasDeflate()) {
    try {
      return 'z=' + toB64url(await pipe(bytes, new CompressionStream('deflate-raw')));
    } catch {
      // fall through to plain
    }
  }
  return 't=' + toB64url(bytes);
}

/** Decode a location.hash (with or without '#'). Returns null if it isn't a script link. */
export async function decodeScript(hash: string): Promise<string | null> {
  const h = hash.replace(/^#/, '');
  const kind = h.slice(0, 2);
  const body = h.slice(2);
  if (!body || (kind !== 'z=' && kind !== 't=')) return null;
  try {
    let bytes = fromB64url(body);
    if (kind === 'z=') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

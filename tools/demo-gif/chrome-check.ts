// Load a GIF in Chromium as an <img> (data: URL), check it decodes at its size, and screenshot it.
//   node chrome-check.ts file.gif out.png
import { readFileSync, writeFileSync } from 'node:fs';
import { Browser } from './cdp.ts';
declare const Buffer: { from(s: string | Uint8Array, enc?: 'base64'): Uint8Array & { toString(enc: 'base64'): string } };
const gif = readFileSync(process.argv[2]!);
const b = await Browser.launch();
await b.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 560, deviceScaleFactor: 1, mobile: false });
const src = 'data:image/gif;base64,' + Buffer.from(gif).toString('base64');
await b.eval(`(async () => { document.body.style.margin = '0'; const i = new Image(); i.src = ${JSON.stringify(src)}; await i.decode(); document.body.append(i); })()`);
console.log('chromium decoded:', await b.eval<string>(`(() => { const i = document.images[0]; return i.complete + ' ' + i.naturalWidth + 'x' + i.naturalHeight; })()`));
const r = (await b.send('Page.captureScreenshot', { format: 'png' })) as { data: string };
writeFileSync(process.argv[3]!, Buffer.from(r.data, 'base64'));
await b.close();

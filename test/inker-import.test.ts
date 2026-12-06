import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pt } from '../src/core/geom.ts';
import { svgToPrims, SvgImportError } from '../src/inker/index.ts';

const MUG_SVG = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="body" x1="0" x2="1">
      <stop offset="0" stop-color="#e74c3c"/><stop offset="1" stop-color="#922b21"/>
    </linearGradient>
  </defs>
  <path d="M34 22 C39 14 31 10 36 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M50 22 C55 14 47 10 52 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M70 42 C93 40 93 74 68 72" fill="none" stroke="#c0392b" stroke-width="8"/>
  <rect x="22" y="28" width="50" height="62" rx="7" fill="url(#body)" stroke="#7b241c" stroke-width="1"/>
  <ellipse cx="47" cy="30" rx="25" ry="5.5" fill="#4a2c1a"/>
  <path d="M35 50 L59 50 L56 70 L38 70 Z" fill="#fdfefe" opacity="0.9"/>
  <path d="M41 58 L53 58" stroke="#e74c3c" stroke-width="2"/>
</svg>`;

const near = (p: Pt, x: number, y: number, eps = 1e-6): void => {
  assert.ok(Math.abs(p[0] - x) < eps && Math.abs(p[1] - y) < eps, `expected (${x}, ${y}), got (${p[0]}, ${p[1]})`);
};

test('the prototype mug imports like the prototype did', () => {
  const ps = svgToPrims(MUG_SVG, 900);
  assert.deepEqual(ps.map((p) => p.kind), ['line', 'line', 'shape', 'shape', 'shape', 'shape', 'line']);
  const [steam, , handle, body, coffee, label, stripe] = ps;
  assert.equal(steam!.closed, false);
  assert.equal(steam!.weight, 0.8);
  assert.equal(handle!.role, '#c0392b'); // thick stroke -> tube in stroke colour
  assert.ok(handle!.pts.length > 20);
  assert.equal(body!.role, '#bd3c2f'); // gradient -> mean colour
  assert.equal(body!.shade, true);
  assert.equal(body!.smooth, true);
  assert.equal(coffee!.role, '#4a2c1a');
  assert.equal(label!.opacity, 0.9);
  assert.equal(stripe!.closed, false);
  assert.equal(svgToPrims(MUG_SVG, 900).length, 7);
  assert.deepEqual(svgToPrims(MUG_SVG, 900), ps); // deterministic
});

test('rect, circle, polygon, polyline, line and style="" declarations', () => {
  const ps = svgToPrims(
    `<svg><rect x="0" y="0" width="10" height="5" style="fill: #00ff00; stroke: none"/>
      <circle cx="5" cy="5" r="2" fill="rgb(255, 0, 0)"/>
      <polygon points="0,0 10,0 5,8" fill="Navy"/>
      <polyline points="0 0 5 5 10 0" fill="none" stroke="black"/>
      <line x1="0" y1="0" x2="4" y2="3" stroke="#000"/>
      <rect width="4" height="4" fill="none"/></svg>`,
    1,
  );
  assert.deepEqual(ps.map((p) => [p.kind, p.role ?? null]), [
    ['shape', '#00ff00'], ['shape', '#ff0000'], ['shape', '#000080'], ['line', null], ['line', null],
  ]);
  assert.deepEqual(ps[0]!.pts, [[0, 0], [10, 0], [10, 5], [0, 5]]);
  assert.equal(ps[3]!.closed, false);
});

test('path commands: relative, H/V, S/T smooth curves, arcs and multiple subpaths', () => {
  const [sq] = svgToPrims('<svg><path d="m10 10 h10 v10 h-10 z" fill="#123456"/></svg>', 1);
  assert.deepEqual(sq!.pts, [[10, 10], [20, 10], [20, 20], [10, 20]]);
  assert.equal(sq!.closed, true);

  const [arc] = svgToPrims('<svg><path d="M0 0 A10 10 0 0 1 20 0" fill="none" stroke="#000"/></svg>', 1);
  const mid = arc!.pts[Math.floor(arc!.pts.length / 2)]!;
  near(arc!.pts[arc!.pts.length - 1]!, 20, 0);
  assert.ok(Math.abs(mid[1] + 10) < 0.5, `sweep=1 arc bulges up (y=-10), got ${mid[1]}`);
  // Packed arc flags, relative.
  const [arc2] = svgToPrims('<svg><path d="M0 0a10 10 0 0020 0" fill="none" stroke="#000"/></svg>', 1);
  assert.ok(arc2!.pts.some((p) => p[1] > 9), 'sweep=0 arc bulges down');

  const [sc] = svgToPrims('<svg><path d="M0 0 C 0 10 10 10 10 0 S 20 -10 20 0 Q 25 5 30 0 T 40 0" fill="none" stroke="#000"/></svg>', 1);
  near(sc!.pts[sc!.pts.length - 1]!, 40, 0);
  assert.ok(sc!.pts.some((p) => p[1] < -5), 'S reflects the previous control point');

  const two = svgToPrims('<svg><path d="M0 0 L10 0 L10 10 Z M20 0 l10 0 l0 10 z" fill="#ff0000"/></svg>', 1);
  assert.equal(two.length, 2);
  near(two[1]!.pts[0]!, 20, 0);
});

test('transforms: translate, scale, rotate, matrix, nested groups, viewBox origin', () => {
  const [a] = svgToPrims('<svg><g transform="translate(10 20)"><rect x="0" y="0" width="2" height="2" transform="scale(2)" fill="#000"/></g></svg>', 1);
  near(a!.pts[2]!, 14, 24);
  const [b] = svgToPrims('<svg><rect x="0" y="0" width="10" height="2" transform="rotate(90)" fill="#000"/></svg>', 1);
  near(b!.pts[1]!, 0, 10);
  const [c] = svgToPrims('<svg><rect x="0" y="0" width="10" height="2" transform="rotate(180 5 1)" fill="#000"/></svg>', 1);
  near(c!.pts[0]!, 10, 2);
  const [d] = svgToPrims('<svg><rect x="1" y="1" width="1" height="1" transform="matrix(1 0 0 1 5 6)" fill="#000"/></svg>', 1);
  near(d!.pts[0]!, 6, 7);
  const [e] = svgToPrims('<svg viewBox="100 50 10 10"><rect x="100" y="50" width="1" height="1" fill="#000"/></svg>', 1);
  near(e!.pts[0]!, 0, 0);
  // Stroke width scales with the transform, so a thin stroke can become a tube.
  const [f] = svgToPrims('<svg><path d="M0 0 L10 0" stroke="#ff0000" stroke-width="2" transform="scale(3)"/></svg>', 1);
  assert.equal(f!.kind, 'shape');
  // Inherited fill from a group; display:none skipped; defs not drawn.
  const g = svgToPrims('<svg><defs><rect width="5" height="5"/></defs><g fill="#00ff00"><rect width="5" height="5"/><rect width="5" height="5" style="display:none"/></g></svg>', 1);
  assert.equal(g.length, 1);
  assert.equal(g[0]!.role, '#00ff00');
});

test('radial gradient via href inheritance collapses to a mean colour', () => {
  const [p] = svgToPrims(
    `<svg xmlns:xlink="http://www.w3.org/1999/xlink"><defs><linearGradient id="a"><stop offset="0" style="stop-color:#000000"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
     <radialGradient id="b" xlink:href="#a"/></defs><circle cx="5" cy="5" r="5" fill="url('#b')"/></svg>`,
    1,
  );
  assert.equal(p!.role, '#808080');
  assert.equal(p!.shade, true);
});

test('hostile SVG is rejected with clear errors', () => {
  const bad: [string, RegExp][] = [
    ['<svg><script>alert(1)</script></svg>', /scripts are not allowed/],
    ['<svg onload="alert(1)"><rect width="1" height="1"/></svg>', /event-handler attribute 'onload'/],
    ['<svg><rect width="1" height="1" ONCLICK="x()"/></svg>', /event-handler attribute 'ONCLICK'/],
    ['<svg><foreignObject><div>hi</div></foreignObject></svg>', /foreignObject/],
    ['<svg><text x="0" y="0">hi</text></svg>', /<text> is not supported: the Letterer/],
    ['<svg><a href="https://evil.example/"><rect width="1" height="1"/></a></svg>', /external reference href="https:\/\/evil/],
    ['<svg><linearGradient id="g" xlink:href="http://x/y.svg#g"/></svg>', /external reference xlink:href/],
    ['<svg><a href="jav&#97;script:alert(1)"><rect width="1" height="1"/></a></svg>', /active or external content/],
    ['<svg><rect width="1" height="1" style="fill:url(http://evil/x.svg#p)"/></svg>', /url\(http:\/\/evil/],
    ['<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', /DOCTYPE/],
    ['<svg><image href="#x"/></svg>', /<image> is not supported/],
    ['<svg><style>rect{fill:red}</style></svg>', /<style> sheets are not supported/],
    ['<svg><use href="#a"/></svg>', /<use> is not supported/],
    ['<svg><svg:script>1</svg:script></svg>', /scripts are not allowed/],
    ['<svg><set attributeName="href" to="javascript:alert(1)"/></svg>', /active or external content|<set>/],
    ['<svg><rect width="1" height="1"></svg>', /does not match/],
    ['<svg><path d="M0 0 L 1 x" fill="#000"/></svg>', /expected a number/],
    ['<svg><rect width="1" height="1" fill="chartreusy"/></svg>', /unsupported colour 'chartreusy'/],
    ['<svg><rect width="1" height="1" fill="url(#nope)"/></svg>', /no gradient with that id/],
    ['<div/>', /expected <svg>/],
  ];
  for (const [src, re] of bad) {
    assert.throws(() => svgToPrims(src, 1), (e: unknown) => {
      assert.ok(e instanceof SvgImportError, `${src}: ${String(e)}`);
      assert.match((e as SvgImportError).message, re, src);
      return true;
    });
  }
  // Huge input is refused before parsing.
  assert.throws(() => svgToPrims(`<svg>${' '.repeat(300_000)}</svg>`, 1), /limit is 200000/);
});

test('error messages carry the line number', () => {
  assert.throws(() => svgToPrims('<svg>\n<rect/>\n<script/>\n</svg>', 1), /line 3/);
});

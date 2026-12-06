# Panelscript data model: styles, rigs, characters, poses, views

Status: implemented through milestone 4; kept as the design reference.
It responds to the owner's new direction: a library of styles and characters, not one house
style. Quality, consistency and LLM-friendliness still come first.

## 0. Principles and what the prototype taught us

The prototype already splits the work the right way. Pencils emit style-agnostic primitives
(`prim(kind, pts, role, w, shade, seed)`), and `ink()` turns them into a style. All five
styles render the same rig. This proposal keeps that contract and turns the hard-coded parts
into data:

| Prototype | Problem | Becomes |
|---|---|---|
| `STYLES[i]` flat dict (`lw`, `wobble`, `brush`, `halftone`, `misreg`, `eye`, `limb`, `balloon_n`, `font`, `pal`) | No grouping or ranges. The palette mixes character hues (`teal`) with scene roles (`sky1`). The loose style maps `denim` to paper by hand. | `Style`, grouped, validated, with `extends` (section 1) |
| `MIA`/`REX` dicts with `hair="bun"`, `beard`, `glasses`, `hood` booleans | Every new feature means a code change | `CharacterSpec` + `Part[]` attached to joints (section 3) |
| `build_char` hard-codes the human skeleton | No cats, robots or ghosts | `Rig` joint graph with semantic tags (section 2) |
| `POSES` dicts + the `if n == "slumped" and p["sit"]` special case | Composition depends on text order and has special cases | Pose channels and layers (section 4) |
| `EMOTIONS` parameter vectors, `blend()` with neutral top-up | Works well | Kept; extended with emanata and non-human channels |
| `face(kit=...)` branches on `"oval"`/`"dot"` | Kits are code paths | Named face kits that read the same parameter vector |
| facing `f = ±1`, `turn = 0.14*r*f` | Only two fixed three-quarter views | Continuous yaw, snapped named views (section 5) |
| `seed_of(name)` | Works well | Seeds keyed by `character.part.view` |

Four rules hold throughout:
1. **Identity belongs to the character, rendering belongs to the style.** A character never
   names a hex colour, line weight or eye kit unless it is part of who they are.
2. **Every name a script uses comes from a vocabulary with nearest-match errors.**
3. **Everything is a "word value" list.** The brief's `tired 0.8` pattern is used for styles,
   poses, emotions and views too.
4. **Validation ensures nothing breaks, and the gallery checks it looks good.**
   Validation can't make a style pretty, but it can stop one from breaking the Letterer
   or Inker.

## 1. Style schema

```ts
type Hex = `#${string}`;                 // #rrggbb only; no named colours, no url(), no rgba
type Swatch = 'skin1'|'skin2'|'skin3'|'skin4'|'skin5'|'skin6'|'white'|'cream'|'grey'|'charcoal'
  |'black'|'red'|'orange'|'mustard'|'yellow'|'leaf'|'green'|'teal'|'sky'|'denim'|'navy'|'purple'
  |'pink'|'brown'|'tan'|'ginger'|'metal'|'wood'|'blush'|'mouth';   // fixed vocabulary, ~30
type SceneRole = 'sky1'|'sky2'|'sky3'|'sun'|'ground'|'hill'|'foliage'|'trunk'|'wall'|'floor'|'lamp';

interface Style {
  id: string; extends?: string; description: string;          // description shows in the gallery
  line: {
    tool: 'pen' | 'brush' | 'marker';    // pen = even stroke; brush = swell/taper polygons (prototype brush_closed)
    weight: number;                      // px at strip scale. Prototype: clean 1.35 ... bold 3.4
    contrast: number;                    // brush swell on the shadow side, 0..1
    taper: number;                       // open-stroke end taper, 0..1
    wobble: number;                      // seeded amplitude px
    wobbleFreq: number;                  // cycles per 100px
    interiorScale: number;               // weight of face/fold lines relative to outline
    outline: 'all' | 'figures' | 'none'; // ligne claire = all, painterly = none
  };
  color: {
    mode: 'full' | 'spot' | 'mono';      // spot: only character accents keep hue (prototype "loose")
    paper: Hex; ink: Hex;
    swatches: Record<Swatch, Hex>;       // every style resolves every swatch (inherited from `base`)
    scene: Record<SceneRole, Hex>;
    snap: 'swatches' | 'swatches+scene'; // Inker palette snap target for raw SVG
  };
  shading: {
    method: 'none' | 'halftone' | 'hatch' | 'cel' | 'flat-shadow';
    light: number;                       // degrees, 315 = top-left
    density: number; spacing: number;    // halftone dot / hatch spacing px
    darken: number;                      // shade tone = swatch darkened by this
  };
  print: { misregistration: [number, number]; grain: number };
  figure: { limbScale: number; headScale: number; handKit: 'mitten' | 'ball' | 'fingers' };
  face: { eyes: EyeKit; mouth: MouthKit; brows: 'line' | 'block' | 'none'; nose: 'hook' | 'dot' | 'none' };
  balloon: {
    roundness: number;                   // superellipse n (prototype balloon_n)
    padding: number; borderScale: number;
    tail: 'curved' | 'straight' | 'wedge';
    fill: 'paper' | 'white';
  };
  type: {
    family: FontStack;                   // id from a curated list, not free text
    weight: 400 | 700 | 800; size: number; minSize: number;
    case: 'upper' | 'as-written'; letterSpacing: number; lineHeight: number;
    advance: number;                     // average glyph width in em; the Letterer measures with it
  };
  panel: { border: number; gutter: number; corner: number };
}
type EyeKit = 'dot' | 'oval' | 'bead' | 'button' | 'visor' | 'slit';
type MouthKit = 'line' | 'open-shape' | 'toothy' | 'w' | 'grille';
type FontStack = 'comic-rounded' | 'comic-hand' | 'clean-sans' | 'typewriter';
```

**Validation limits.** These are hard errors. Each has a message that gives the allowed range.

| Field | Range | Protects |
|---|---|---|
| `line.weight` | 0.8 – 4.5 | Faces stay readable at close-up and wide |
| `line.wobble` | 0 – min(2.5, 0.8 × weight) | Wobble can't detach eyes from the face or open closed shapes |
| `line.wobbleFreq` | 1 – 8 | Prevents zig-zag noise |
| `line.interiorScale` | 0.4 – 1.0 | Facial lines never heavier than outlines |
| `figure.limbScale` / `headScale` | 0.7 – 1.5 / 0.8 – 1.4 | Rig anchors and Letterer face boxes stay valid |
| `shading.spacing` | 2.5 – 12 | Element budget (halftone dot count) |
| `print.misregistration` | each 0 – 3 | Fills stay inside outlines |
| `balloon.roundness` | 1.6 – 6 | Tail-attachment search finds a usable edge |
| `balloon.padding` | 0.5 – 1.5 em | Text never touches the border |
| `type.size` / `minSize` | 12 – 22 / ≥ 11 | Legibility, and the "shrink balloon not font" rule |
| `type.advance` | 0.45 – 0.75 | Zero-dep text measurement stays within about 10% |
| contrast `ink` vs `paper`, text vs balloon fill | WCAG ratio ≥ 4.5 | Legibility |
| `extends` depth | ≤ 4, no cycles | Resolution cost and debuggability |
| Rendered element count per panel | ≤ 6,000 (warn at 3,000) | File size, playground speed |

`type.family` is an enum because a free-text font family could carry `url()`, and because
the Letterer can't measure an unknown font without dependencies. Each `FontStack` id maps to
a CSS stack plus a measured `advance`. Adding a font is a library change, not a script change.

**Inheritance.** `extends` resolves at load time by deep merge. Objects merge, while scalars and
arrays replace. Every style ultimately extends `base`, which defines every field, so a derived
style only names what differs. The resolved style is validated, not the delta.

**Override scopes** (innermost wins): built-in default → pack → strip header `style: retro` →
panel `(style memory)`. Panels only switch to a *named* style, with no inline field tweaks.
To change one field, define a named derived style in two lines. This keeps panel lines short
and makes every style that appears in a strip galleryable.

## 2. Rig as data

```ts
interface Rig {
  id: string; extends?: string;
  class: 'biped' | 'quadruped' | 'floater' | 'custom';      // picks pose variants (section 4)
  units: 'head';                                           // all lengths in head heights
  root: JointId;
  joints: Joint[];
  bones: Bone[];
  anchors: Record<AnchorName, { joint: JointId; at: Vec3 }>; // mouth, eyes, face, head.top, hand.L ...
  ground: 'feet' | 'hover' | 'base';                        // floater hovers; robot-on-wheels uses base
  layers: string[];                                         // coarse draw bands, back → front
}
interface Joint {
  id: JointId; parent: JointId | null;
  rest: Vec3;                // offset from parent in head units: x lateral, y up, z toward viewer
  limits?: { swing?: [number, number]; spread?: [number, number]; twist?: [number, number] };
  tags: Tag[];               // semantic, see below
  side?: 'L' | 'R';          // paired joints; poses address them by role, not side
}
interface Bone {
  from: JointId; to: JointId;
  draw: 'tube' | 'taper' | 'segmented' | 'blob' | 'skirt' | 'none';
  width: number; widthEnd?: number;   // head units, scaled by character build and style limbScale
  role: ColorRole;                    // 'bottom', 'top', 'skin', 'body' ...
  layer: string;
}
```

Rest offsets are **3D-ish** (`x`, `y`, `z`). They don't need to be true 3D. The only reason
for `z` is so yaw can foreshorten shoulders and hips and sort draw order (section 5).
Poses still author angles in the body's own planes.

**Semantic tags** let poses retarget across rigs:

| Tag | Human | Cat | Robot | Ghost |
|---|---|---|---|---|
| `spine` / `spine.top` | hip→neck | pelvis→withers | hip→neck | base→chest |
| `head`, `neck` | yes | yes | yes (rigid neck) | head only |
| `forelimb.upper/lower/end` | arm, hand | front leg, paw | arm, claw | stubby arm, nub |
| `hindlimb.upper/lower/end` | leg, foot | hind leg, paw | leg (or none, `ground: base`) | none |
| `support` | hindlimbs | all four legs | hindlimbs | none (hovers) |
| `tail`, `ear`, `antenna` | – | tail ×3, ears | antenna | wispy tail |
| `grasp` | hands | – | claws | – |

Poses refer to `forelimb.primary` and `forelimb.other`. The primary limb is the one nearer
the target, or the character's `handed` side, so poses never say left or right. Most of the
skill is in the **support** tag. A cat's forelimbs are `support`, so a gesture on
`forelimb.primary` needs the cat's `quadruped` variant (sit back, raise one paw) or fails.

**Draw order.** The order is coarse layer bands from `rig.layers`, for example
`back-parts, far-limbs, body, head, near-limbs, front-parts`. Within a band, items are sorted
by projected depth after yaw. "Far" and "near" are computed per frame from depth, not authored
per side. That is what lets the order flip when a character turns.

**Built-in rigs (v1 proposal):** `human` (builds vary by proportions, not by rig), `quadruped`,
`robot` (extends `human`, `segmented` bones, ball joints drawn at elbows and knees),
`floater` (spine, head and two arms, with a `skirt` bone with a wavy hem instead of legs).
Packs can add rigs in the same syntax.

## 3. Character spec

```ts
interface CharacterSpec {
  id: string; rig: string;                       // default 'human'
  build: Partial<Proportions> | BuildPreset;     // presets: short, average, tall, stocky, lanky, kid, small
  head: { shape: 'round' | 'oval' | 'long' | 'box' | 'pear'; size: number; aspect: number };
  face: { kind: 'auto' | EyeKit; eyeSpacing: number; eyeSize: number; ears: 'round' | 'pointed' | 'none' };
  colors: Partial<Record<ColorRole, Swatch | Hex>>;   // Hex is snapped to the nearest Swatch per style
  parts: Part[];
  handed: 'L' | 'R'; seed?: number;
}
interface Proportions { heightHeads: number; shoulders: number; hips: number; limbLength: number;
  limbWidth: number; torso: number; neck: number; belly: number; }   // ranges validated per rig
type ColorRole = 'skin' | 'hair' | 'top' | 'bottom' | 'shoes' | 'accent' | 'body' | 'light';
interface Part {
  id: string;
  kind: string | 'svg';            // builtin: 'hair.bun', 'glasses.round', 'beard.full', 'hood', 'tail.long' ...
  attach: JointId | AnchorName | [JointId, JointId];   // pair = stretches along a bone (sleeves, scarf)
  layer: string;                   // a rig layer band
  color?: ColorRole; params?: Record<string, number | string>;
  views?: PartViews;               // section 5
  chiral?: boolean;                // true: does not mirror when facing flips (side parting, eyepatch)
}
```

`face.kind: 'auto'` uses the style's eye kit. A character only pins a kit when it is part of
their identity. A robot's `visor` and a cat's `slit` eyes stay in every style. A human never
pins one, so Mia gets oval eyes in "bold" and dots in "loose", as in the study.

**Raw SVG parts.** `part cape: attach neck, layer back-parts, svg <svg ...>`. The Inker:
1. **Sanitises.** Allows `svg g path rect circle ellipse line polyline polygon defs linearGradient
   radialGradient stop` only. Drops `script`, `foreignObject`, `image`, `use`, `style`, `on*`
   attributes and any `href` or `url()` that isn't a local gradient id. Limits are 64 KB and
   4,000 path commands per part.
2. **Parses** to primitives (as `svg_to_prims` does). Gradients become their mean colour plus a
   `shade` flag, thick strokes become tubes and thin strokes are re-stroked at house weight.
3. **Snaps colours** to the *character's* colour roles first, then to the style's swatches.
   The cape follows `accent` in every style instead of matching some palette entry by chance.
4. **Fits** the part using `data-pivot="x y"` on the root `<svg>` (default: top centre of the
   viewBox), with a size set by `params.size` in head units.

**Shorthand.** The brief's one-line form stays. Keywords expand through a pack vocabulary,
and an unknown word gets an error that suggests the nearest match:

```
character mia: short, round glasses, messy bun, palette teal
```
expands to `build short`, `part glasses.round @eyes`, `part hair.bun @head`, `colors top teal`.

A cat and a robot (block form, the `character x:` line plus indented `key: word value` lines):

```
character pip: cat, small, ginger tabby          # rig quadruped, colors body ginger, accent cream
  ears: pointed
  tail: long, curl 0.6
  eyes: slit                                      # pinned: part of being a cat

character bolt: robot, tall, palette metal teal
  head: box, size 1.1
  eyes: visor
  colors: accent teal, light yellow
  part antenna: attach head.top, kind antenna.ball, color accent
```

Pip takes 4 lines and Bolt 5. A human with no unusual features takes 1.

## 4. Poses and emotions as data

**Poses** write to *channels* and belong to *layers*:

| Layer | Examples | Writes | Combination |
|---|---|---|---|
| `base` | standing, sitting, running, lying, hovering | root height, spine, support limbs | exactly one; two → error |
| `modifier` | slumped, leaning, crouched | spine, head offsets | **additive** to base |
| `gesture` | pointing, waving, arms crossed, shrugging | `forelimb.*`, head | absolute; two gestures on the same channel → error |
| `raw` | `forelimb.primary.upper 120` | one channel | applied last |

Poses apply in layer order, not text order, so `pointing, sitting` = `sitting, pointing`.
The prototype's "slumped keeps sitting arms" special case goes away because `slumped`
never writes arm channels. After composing, joint limits clamp. A clamp of more than 15° emits
a warning so the look step knows why a pose reads oddly.

**Blending.** Two bases can be weighted (`standing 0.6, crouched 0.4`). Angles interpolate
along the shortest arc, then clamp. Gestures don't blend. They are discrete choices.

**Angles** use the prototype convention in the body's frame: `swing` 0 = down, 90 = forward
(toward facing), 180 = up, and `spread` = sideways away from the body. Targets use `reach
<anchor>` (two-bone IK on the tagged chain) and `aim <anchor>` (straight chain, as in the
prototype's `angle_to`).

**Retargeting.** A pose has variants keyed by rig id, then rig class, then a generic
tag-based body. Resolution order: `rig.id` → `rig.class` → generic. It fails if the generic
body needs a tag the rig lacks, or if it writes a `support` limb while the base still uses it:

```
line 9:12: pose "waving" doesn't apply to rig "floater" (ghost "boo"): it needs
  forelimb.end, which this rig doesn't have.
  Try: "arms raised" (works on floater), or define a variant:
    pose waving for floater: forelimb.primary: swing 150, spread 20
```

**Emotions** are the prototype's parameter vectors plus new channels: `brow browH lid wide
happy px py mc mo skew blush` stay; `tears sweat steam sparkle` are emanata; `ears tail`
are read only by rigs that have them (a cat's ears flatten when `brow` is high and
`wide` is high). Blending is the prototype's `blend()`: a weighted mean with neutral top-up.
Emanata are combined by **max**, not mean, so `angry 0.5` still shows full steam at half size.
Face kits interpret thresholds (for example `happy > 0.5` gives closed-arc eyes), so the same
vector works for dots, ovals, visors and slits. A `visor` kit maps `lid` to bar height and
`mc` to a curved LED line.

Script definitions:

```
pose facepalm: gesture
  forelimb.primary: reach face
  head: tilt 15, look down 0.4

emotion sheepish:
  mix: embarrassed 0.6, amused 0.4
  py: 0.5
  blush: 0.8
```

`mix` makes emotions compositional. Explicit fields override the mix result.

**Built in now (milestone 4).** Poses: base `standing`, `sitting`, `running`; modifier
`slumped`, `crouched`, `leaning`; gesture `pointing`, `waving`, `arms raised`, `arms crossed`,
`shrugging`, `facepalm`, `thinking`, `hands on hips`, `typing` (a gesture that sits when no base
is given). Hand placements use `reach` (two-bone IK to face, chin, hip, desk height, or the other
elbow). Emotions: neutral, tired, smug, amused, joyful, horrified, worried, annoyed, surprised,
scared, sad, embarrassed, curious; `sweat` is a face value. Still planned (parse with a warning):
walking, lying, hovering, kneeling; wistful, angry, confused. A script `pose` or `emotion` with a
built-in's name overrides the built-in with a warning (`W-OVERRIDES-BUILTIN`), so scripts keep
working as the vocabulary grows. Characters, skin tones, hair, coverings, clothes and builds:
see [docs/cast.md](../cast.md).

## 5. Views and turning

**Decision: continuous yaw in the engine, snapped named views in the script.**

| View word | Yaw (°) | Head features |
|---|---|---|
| `front` | 0 | both eyes, centred |
| `facing right` / `facing left` (3/4) | +45 / −45 | features shifted, far eye squashed |
| `profile right` / `profile left` | +90 / −90 | near eye only, nose on outline |
| `back right` / `back left` (3/4 back) | +135 / −135 | ear, hair, cheek edge |
| `back` (alias `back view`) | 180 | hair and ears only |

Why both levels:
- **Consistency.** Raw-SVG parts and hand-tuned built-ins can only be checked at a finite set
  of views. Eight named views (five drawings plus mirroring) is a turnaround the gallery
  renders and a human looks at.
- **LLM-friendliness.** `facing left` is what a screenwriter writes, and it can't be wrong.
  A number like `turn 37` invites false precision.
- **Geometry still works between views.** The rig projects any yaw, so `turn 30` is accepted.
  It is quantised to 15° steps, and parts use their nearest authored view. The gallery only
  vouches for named views. Numeric turns are allowed but marked as `unverified` in
  render reports.

**Default facing.** If a script gives no view, the character uses the 3/4 view toward their
current conversation partner: the nearest character who speaks in the same panel, or else the
panel centre. That matches the prototype's Mia and Rex panel without the script saying so.

**Head yaw** is a separate channel on the `head` joint, relative to the body and limited to
±90 (a joint limit like any other). Syntax: `looking left`, `looking at rex`,
`head turn -40`. A 3/4 body with a front-facing head (to-camera aside) is
`facing right, looking front`.

**Rig projection.** For body yaw θ, each joint's world point `(x, y, z)` projects to screen
`x' = x·cosθ + z·sinθ`, with depth `d = −x·sinθ + z·cosθ`. Shoulder and hip width foreshorten
naturally, because a 16-unit shoulder span becomes about 11 at 45° and close to 0 in
profile, with a minimum width so the torso keeps some bulk. Limb directions are computed in the
body frame from `swing`/`spread`, rotated by θ and projected. A forward `swing 90` in
front view becomes short and pointed at the reader. That is accurate, but it reads badly, so
targeted poses pick a better view (below). Depth decides `near`/`far` per frame, so the near arm
draws over the torso and the far arm behind it in every view. Facing left is facing right with
yaw negated, so **mirroring is not a separate feature**, except for `chiral` parts.

**Face on yaw.** The prototype's `turn = 0.14·r·f` is the 45° case of a general rule. Features
sit at longitudes on the head ellipse (eyes ±25°, brows ±28°, nose and mouth 0°). For
`φ = lon + yaw`, a feature's screen x is `cx + r·sin φ` and its width scales by `cos φ`.
It is hidden when `cos φ < 0.15`. That gives:
- 3/4: both eyes, far eye narrower, mouth shifted toward the facing side
- profile: far eye and brow hidden; the head outline gets a *profile silhouette* (nose bump,
  lip notch, chin) built by the face kit; the mouth is half a curve ending at the outline
- 3/4 back: no eyes, the near ear moves to centre-cheek, plus a cheek line
- back: no features; the ears sit on the outline and hair covers the head

Each face kit defines how to draw its profile (`dot` eyes become a dot, `oval` becomes a
narrow ellipse, `visor` becomes a short bar wrapping the outline, and `slit` keeps the pupil).
That is one profile drawing per kit, not per character.

**Parts across views.** Built-in parts are parametric on the head or body ellipsoid, for
example a hair cap as a set of 3D points at longitude and latitude. They project at any yaw
and need no variants. Raw-SVG parts get an optional view trio:

```ts
interface PartViews {
  front: string;                     // svg; required
  side?: string;                     // drawn facing right; left = mirror (unless chiral)
  back?: string;
  missing?: 'squash' | 'hide' | 'silhouette';   // fallback when a view is not given
}
```

To choose a drawing, take the nearest authored view: front for |yaw| < 60, side for 60–120,
back above 120. If the nearest view is missing, apply `missing`:
- `squash` scales the front horizontally by `|cosθ|` (the default for clothing and body parts).
- `hide` suits face-mounted things such as glasses, badges and masks seen from behind.
- `silhouette` fills the front outline solid in the part colour and drops interior lines
  (the default for hair seen from behind).

Each fallback adds a render-report warning such as
`W-PART-VIEW: mia.part.scarf has no "back" view; used silhouette (add: part scarf back: <svg>)`.
Head-attached parts follow head yaw, and everything else follows body yaw.

**Interactions.**
- **Targeted poses.** If no view is given, `pointing at rex` picks the 3/4 view toward Rex,
  so the arm reads in profile-ish projection. An explicit view wins. `back, pointing at rex`
  is honoured, and if the arm clamps at its joint limit you get the clamp warning.
- **Letterer.** The `mouth` anchor is projected like any feature. In profile it sits on the
  outline, at the lip notch. If the mouth is hidden (3/4 back, back), the tail targets
  `head.top` with a shorter stop distance, and the Letterer places the balloon above the head
  rather than in front of the face. The "never cover faces" box shrinks to the visible face
  area, which is none for back views.
- **Mirroring.** Raw SVG `side` views are drawn facing right. Text inside a raw-SVG part (a
  shirt logo) would mirror wrongly, so parts containing `<text>` are rejected. Text belongs to
  the Letterer.

## 6. Script syntax summary

All definition blocks share one shape: a header line `kind name [extends parent | for rig]:
[word value, ...]`, then indented `key: word value, ...` lines. The brief's existing panel
and dialogue lines don't change. Additions:

```
title: ...            style: <name>            use: <pack>, <pack>
format: strip|vertical|square|mobile|carousel|story|book   (comic = book)
style <id> extends <id>:      line: weight 1.4, wobble 1.2 ...
character <id>: <shorthand words>             (optional indented block)
pose <id>[ for <rig|class>]: <layer>          (indented channel lines)
emotion <id>:                                 (indented mix / param lines)
prop <id> [side] [height <n>] [grip <x> <y>]: <svg>...</svg>
panel <shot> (style <id>): <setting>
  <char> (<poses>, <view>, <emotions>, holding <prop>): "dialogue"
  prop <id> [on <surface>], [near <char>], [facing left|right], [small|large|size <n>]
  prop <id> off
page[: <heading>]                             (between panels: the next panel starts a page)
```

Props are described in section 6a.

**Pages (format book).** A `page` line at column 1, between panels, starts a new comic-book
page; `page: Chapter II: The Crumble` also gives that page a heading (quotes optional). The
`title:` heads page 1, above page 1's own heading. A script with page lines *is* a book: it
renders as `book` without a `format:` line, and asking for another format (header, option,
`--format`) is `E-PAGE-FORMAT`; pages are not converted to strips. Any script can be rendered as
a book; without page lines it is paginated six panels to a page, evenly (7 panels: 4 + 3). A
written page holds up to nine panels, then overflows onto a page without a heading.
Diagnostics: `E-MISSING-COLON` (`page Chapter II`), `E-UNEXPECTED-INDENT` (a page line under a
panel, or lines under a page line), `W-EMPTY-PAGE` (two page lines in a row, or one after the last
panel). `page` is reserved (no character or prop of that name).

A book page is 640 x 960 base units (2:3), 1080 x 1620 px out, 24 margins, the style's gutter.
Each page's panels are split into rows of one to three by scoring every split: a panel has a
preferred shape (wide ~1.9, medium ~0.95, close-up ~0.8, wider with more people), rows get
heights so every panel is off its shape by the same factor (so rows fill the page exactly), and
the score is that factor's distance from 1 plus page rules (a wide shot wants its own row, a
two-shot does not want a third of a row, at most four tiers). Panels of similar shape share a row
equally; a wide shot beside a close-up gets more of it. `RenderResult.svgs` holds the pages,
`svg` a contact sheet; books of two or more pages get page numbers. `{ page: n }` draws only page
n (byte-identical to `svgs[n - 1]` of a full render: every panel is still staged cheaply for
continuity, only that page is drawn, inked and lettered) and `RenderResult.pages` gives the count;
the playground shows a book this way, one page at a time.

View words go in the same parenthetical as poses: `facing left`, `profile right`, `back`,
`turn 30`, `looking at rex`, `head turn -40`. The parser classifies each comma item by
vocabulary (pose, view, emotion, raw channel). An item matching two vocabularies is an error
when the strip is defined.

### Example 1: a custom style, a new pose and emotion, and views

```
title: Deadline
style: ink-night

style ink-night extends hybrid:
  line: weight 2.1, wobble 1.1
  color: mode spot
  shading: method halftone, spacing 4

pose facepalm: gesture
  forelimb.primary: reach face
  head: tilt 15

emotion sheepish:
  mix: embarrassed 0.6, amused 0.4
  blush: 0.8

character mia: short, round glasses, messy bun, palette teal
character rex: tall, scruffy beard, hoodie, palette mustard

panel wide: office, night
  mia (sitting, slumped, back, tired 0.9): "Ten minutes."
  rex (standing, facing left, worried): "You said that an hour ago."

panel medium: office, night
  mia (sitting, facepalm, facing right, sheepish)
  rex (standing, arms crossed, profile left, smug): "Mm-hm."
```

### Example 2: two styles (flashback panel)

```
title: The First Bike
style: clean

style memory extends loose:
  color: mode mono, paper #f3ead8, ink #4a3b2a
  line: wobble 1.6
  shading: method hatch, spacing 5
  balloon: roundness 2

emotion sheepish:
  mix: embarrassed 0.6, amused 0.4
  blush: 0.8

character rex: tall, scruffy beard, hoodie, palette mustard
character kid-rex: kid, shaggy hair, palette mustard
character dad: tall, moustache, flat cap, palette navy

panel medium: garage
  rex (standing, facing right, wistful): "I remember my first bike..."

panel wide (style memory): suburban street, summer
  kid-rex (running, profile right, joyful 0.8, scared 0.2)
  dad (running, pointing at kid-rex, facing right): "PEDAL!"
  caption: "...mostly the crash."

panel close-up: rex (looking front, amused 0.6, sheepish 0.4)
```

`kid-rex` is a separate character, but he shares Rex's palette word, so he reads as the same
person in both styles. The flashback style changes ink, fill and shading but leaves identity
alone.

### Example 3: non-human characters

```
title: Firmware Update
use: pets

character pip: cat, small, ginger tabby
  ears: pointed
  tail: long, curl 0.6

character bolt: robot, tall, palette metal teal
  head: box, size 1.1
  eyes: visor
  part antenna: attach head.top, kind antenna.ball, color accent

pose loaf for quadruped: base
  root: height 0.3
  support: tuck 1

panel wide: kitchen, morning
  bolt (standing, waving, facing left, joyful): "GOOD MORNING, PIP."
  pip (loaf, profile right, unimpressed)

panel medium: kitchen
  bolt (crouched, pointing at pip, curious): "Installing: CAT.LANGUAGE"
  pip (sitting, back, annoyed 0.5): "Mrrp."

panel close-up: bolt (horrified, wide 1, steam 0.6)
  caption: "Update failed: cat declined."
```

`waving` uses its `biped` variant on Bolt. Pip speaks in a back view, so the tail goes to
`head.top`. `pointing` on Pip would resolve through the `quadruped` variant (sit back, raise
a paw).

## 6a. Props (milestone 5)

Status: **built**. Code: `src/props/` (import, normalise, place), `src/props/library.ts` (built-ins),
`src/pencils/scene/props.ts` (hands and surfaces).

A prop is plain SVG. Built-in or written by Claude in the script, it goes through the same
path: the Inker's safe importer (`svgToPrims`: no `<script>`, event handlers, `<foreignObject>`,
external hrefs or `<text>`), then normalisation to a unit drawing (height 1, origin at the
bottom centre). At ink time it is restroked with the house line and seeded wobble, colours snap
to the panel style's palette, and gradients plus the largest body shape get the style's
shading (halftone in hybrid). Strokes are redrawn at set-piece weights: 0.8 for props standing
on the set, 0.9 for held props (character weight). Details too small to read at the drawn size
are dropped.

**Defining.** `prop <id>: <svg ...>...</svg>`, on one line or many. Header words after the id:
- `height <n>`: natural height in head heights of an average character (a mug is about 0.4,
  a laptop 0.7, a potted plant 1, a person about 2.7). Default 0.6. Props are drawn bigger
  than life, as comics do, so they read at strip size.
- `grip <x> <y>`: where the hand holds it, in the drawing's viewBox units (a mug's handle,
  a balloon's string end). Default: the centre, a little low.
- `side`: this drawing is the profile view (drawn facing right). A held prop uses it when the
  holder is seen within about 30° of profile; otherwise the front drawing.

Draw facing right; a holder facing left gets the drawing mirrored. The SVG is checked when
the script is parsed, so an unsafe or broken drawing is an error at its line inside the SVG
(`E-PROP-SVG`), with a fix.

**Built-ins** (no definition needed): `coffee-mug`, `laptop`, `phone`,
`rubber-duck`, `book`, `coffee-to-go`, `plant`, `sticky-note`, `pizza-slice`, `trophy`,
`umbrella`, `balloon`. A script definition with a built-in's name overrides it with a
warning (`W-OVERRIDES-BUILTIN`), the same rule as poses and emotions.

**Holding.** In a character's parenthetical: `holding coffee-mug`, `holding a large trophy`,
`holding phone size 0.8`. At most two (two hands).
- The prop is scaled to the holder (by head size), and its grip point goes on the hand. It
  draws over the arm and body and under the fist, so the hand closes over the grip.
- Which hand: a gesture's hand stays busy (a pointing hand never holds); with one arm gesturing
  the free hand is the lower one; otherwise the nearer hand, then the other. A prop in the far
  hand is drawn in front of the torso (with the hand over it) so it doesn't vanish behind the body.
- `arms raised, holding trophy` holds it aloft.
- Overhead props (built-in `balloon`, `umbrella`) lean outward so the string or shaft passes
  beside the head, and grow (up to 1.8x) until the top clears the head. Wide and medium shots
  keep them in frame.

**Placing.** An indented panel line, comma items in any order after the first:
```
prop laptop on desk
prop rubber-duck on desk, near priya, facing left, small
prop plant, near kenji            (no 'on': the floor)
prop rubber-duck off              (take it away)
```
- Surfaces: `desk`, `table`, `counter`, `bar`, `shelf`, `nightstand`, `bed`, `bench`, `floor`
  (`ground`). `table` takes whichever table-top the set has (desk, counter, bar, nightstand); if
  there is none, or it is far from the `near` character, a small side table is drawn beside them.
  A named piece the set lacks also gets a side table, with a warning saying to add it to the
  setting.
- Position: next to the `near` character on the side they face, else the visible middle of the
  surface; then the nearest spot clear of the characters' bodies and the other props on that
  surface. A desk with a prop on it loses its own mug in every panel of that room.
- Sizes: `small` = 0.7, `large` = 1.4, or `size <n>` (more than 0, at most 5): a multiplier on
  the prop's natural size. One size per prop.
- `facing left|right` mirrors it; with `near`, it faces that character by default.
- Continuity: a placed prop stays in later panels of the same place (same room, any time of
  day) until `prop <id> off`, or until someone in a panel there is `holding` it (picked up).
- Depth: placed props draw after the set and before the characters (they stand on pieces
  behind them); held props draw with their holder, as above.
- Close-ups show only props placed in that panel (carried-over ones would be specks in the
  distant set).
- The Letterer keeps balloons off every prop (placed and held) as a hard keep-out box. In a
  crowded panel that can push a balloon down; reorder the panel's lines (put an `sfx` last).

**Diagnostics.** `E-UNKNOWN-PROP` (nearest name suggested, or how to define it),
`E-UNKNOWN-SURFACE`, `E-TWO-SIZES`, `E-TOO-MANY-PROPS`, `E-PROP-SVG`, `E-DUPLICATE-PROP`,
`E-NOT-INDENTED` (a placement written at column 1). `holding coffee mug` asks for
`holding coffee-mug`. Unknown props are errors; when a pack the script doesn't use has the prop, the fix says `add 'use: <pack>'`. Render
warnings: a prop out of frame in its panel, no free spot on a surface, a missing set piece.

### Example 4: Claude draws a prop

```
character diego: average, broad, skin tan, locs, moustache, t-shirt, palette red
character noor: average, skin olive, hijab, palette navy

prop fire-extinguisher height 0.95 grip 40 12:
  <svg viewBox="0 0 90 140">
    <path d="M40 24 C72 16 84 36 80 60" fill="none" stroke="#2c2f36" stroke-width="6"/>
    <rect x="20" y="30" width="40" height="106" rx="16" fill="#c8553d"/>
    <rect x="25" y="62" width="30" height="30" rx="3" fill="#ffffff"/>
  </svg>
# burning-gpu is drawn the same way (see test/fixtures/ for full strips)

panel wide: server room
  prop burning-gpu on table, near diego
  diego (standing, arms raised, joyful): "It's LEARNING!"
  noor (standing, holding fire-extinguisher, horrified): "Learning WHAT?"
```

Full strips: `test/fixtures/rubber-duck.panel` (built-in props) and `examples/safety-eval.panel`
(a Claude-drawn clipboard).

## 7. Packs: storage, loading, galleries

**Superseded (milestone 8).** The first plan was packs as `.panel` files of definition blocks
compiled to TS at build time. Packs are now **plain data modules** instead: a `Pack` object holding
styles, characters (shorthand words), poses (`PoseDef`), emotions (mix plus face values), props
(SVG strings), setting phrases and coats. They are validated with the same rules as scripts.
Built-ins (`office`, `pets`, `noir`) are bundled in `src/packs/builtin/`; user packs are passed as
`renderScript(text, { packs: [pack] })`, and a script opts in with `use:`. No file or network I/O.
Short names only: a name two used packs both define is a `W-PACK-CONFLICT` (the later wins).
Gallery sheets: `npm run gallery` (proof sheets, no automated checks yet). Full reference:
[docs/packs.md](../packs.md).

## 8. Risks and open questions

**Riskiest part: views on hair and raw-SVG parts.** Projection makes rigs and faces turn
cheaply. Hair is the silhouette people recognise first, though. A parametric hair cap that
reads well in 3/4 can look like a helmet in profile or a blob from behind, and Claude-drawn
SVG parts have no 3D information at all. The fallbacks keep renders valid, but a squashed
front-view cape is valid without looking good. Mitigations: built-in hair gets hand-tuned
`side` and `back` silhouettes per type (not per character), every fallback adds a warning, and
the turnaround row makes failures visible. Pose retargeting to non-humans is the second
risk: a "waving" cat can easily look broken.

Other risks:
- **Combinatorial quality.** S styles × C characters × P poses × 8 views can't all be looked
  at. The galleries sample them, and the rest relies on validation. Goal 2 ("looks good")
  becomes a statement about the sampled set.
- **Style freedom vs consistency.** Panel-level style switching is useful for flashbacks, but
  if styles differ too much (`limbScale`, `headScale`), a character's silhouette changes
  between panels. Consider locking `figure.*` per strip.
- **Text measurement without dependencies.** A per-font `advance` average is crude. Narrow
  and wide words (`MMMM` vs `iiii`) may overflow. A small per-glyph width table per
  `FontStack` would make it robust, at roughly 1 KB each.
- **Scope.** This model is much larger than "one house style". Suggested order: style schema
  and `extends` with the 5 study styles → human rig as data with views → poses and emotions
  → packs and galleries → non-human rigs.
- **Script-defined styles** can't break rendering, but they can be ugly. Validation can't
  judge taste.

**Questions still open with the owner** (decisions that depend on them):

| Question | If yes / narrow | If no / broad |
|---|---|---|
| (a) Non-human characters in v1? | Ship `quadruped`, `robot` and `floater` rigs, `support`-aware retargeting and pose variants. Example 3 is in scope. Adds about one milestone. | Keep the joint-graph and tag *format* (cheap, and avoids a migration), but ship only `human` and `robot`-as-human-reskin. Defer variants and the `support` logic. Sections 2 and 4 shrink. |
| (b) Can scripts define styles, or only use a curated set? | Full `style` blocks as specified. Validation limits are the safety net, and taste becomes the risk. | Scripts pick curated styles and may only override `color.swatches` and `line.wobble`. Validation becomes simpler, and galleries cover every style that can ever appear. Flashback still works if `memory` is curated. |
| (c) "More flexible" than what? | If measured against **template comic makers** (fixed character and pose libraries): text-defined characters, poses and props are already the win, and fewer style axes are needed. | If measured against **AI image generators**: flexibility is cheap there, so the selling points become consistency, views and determinism. Section 5 and the gallery matter more than the number of style axes. If measured against **SVG sketch libraries** (rough-line renderers): the line and shading axes in section 1 need to match theirs. |

Also unresolved: whether numeric `turn` should exist at all, or be pack-author-only; whether
`kid-rex` should instead be `rex (age kid)` as a character variant; and whether style
packs need a licence and attribution field before third-party packs are accepted.

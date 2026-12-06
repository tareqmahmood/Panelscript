# Cast and character words

Characters are written in a few words: `character amara: tall, deep skin, box braids, mustard dress`.
Pencils maps the words to a build, colours and parts (`src/pencils/shorthand.ts`). Words it can't
draw yet come back as warnings, never errors.

Everyone uses the same face system: dot eyes, the same brows, nose and mouth. Gender comes from
the choices (hair, clothes, build). There is no "female" switch, and no feature is exaggerated
for anyone.

## Built-in cast

Use one of these ids in a panel without a `character` line to get the canonical look, or start a
`character` line from it to refine it (`character noor: navy hijab`).

| id | Look | Silhouette at strip size |
|---|---|---|
| `mia` | short, light skin, brown bun, round glasses, teal top, navy trousers | bun on top, glasses |
| `rex` | tall, light skin, shaggy dark brown hair and beard, mustard hoodie, jeans | big hair and beard, hood |
| `amara` | tall and slim, deep skin, long black box braids, mustard dress | tallest, braids to mid-back, dress |
| `kenji` | average and slim, fair skin, black fade (stubble-dot sides), navy blazer, red tie | narrow, short flat-top hair, tie |
| `priya` | short, brown skin, long wavy black hair, teal cardigan, navy skirt | long wavy hair, skirt |
| `diego` | average and broad, tan skin, dark brown locs, moustache, red t-shirt, jeans | wide shoulders, locs, bare forearms |
| `noor` | average, olive skin, red hijab, denim top, navy trousers | hijab framing the face, drape on the shoulders |
| `sam` | short and plus-size, light skin, auburn curly bob, mustard t-shirt, jeans | round build, curly bob |
| `grace` | short, elderly (stooped), deep skin, white coily puff, round glasses, red cardigan | stoop, white puff, glasses |
| `zuri` | kid, brown skin, coily puffs, teal dress | smallest, two puffs |
| `arjun` | tall and broad, brown skin, navy turban (wrapped layers), full black beard, teal top | turban, beard, widest |

The turnaround sheet (`node scripts/dev/turnaround-inked.ts`) has a cast line-up row in front,
three-quarter, profile and back views.

## Description words

**Build.** Height: `short`, `average` (`medium`), `tall`, `kid` (`child`, `small`, `little`,
`young`). Body shape, combinable with a height: `slim` (`slender`, `thin`), `broad` (`stocky`,
`burly`, `muscular`), `plus-size` (`plus size`, `round`, `curvy`, `heavy`), `elderly` (`old`,
`older`, `senior`). Elderly adds a stoop (the face stays level) and grey hair unless a hair colour
is given.

**Skin tone.** `skin light`, `fair`, `olive`, `tan`, `brown`, `deep`, written in either order:
`deep skin`, `skin tan`. `pale` = light, `medium` = tan, `dark` = deep. Each style has a colour
for every tone (palette roles `skin-light` … `skin-deep`; a style can override them:
`color: skin-deep #6b4330`). On `brown` and `deep`, ink eye dots get a small catchlight and
feature lines are slightly heavier, so eyes, brows and mouth stay legible, including in mono.

**Hair** types: `afro`, `coily puffs` (`puffs`), `puff`, `box braids` (`braids`), `locs`, `fade`,
`buzz cut`, `pixie`, `bob`, `curly bob`, `ponytail`, `bun`, `long hair` (straight), `long wavy hair`,
`shaggy` / `messy` / `curly` hair, `balding`, `bald`. A colour-only item (`grey hair`, `blonde`)
recolours the hair the character already has.

**Hair colour.** Hair, beards and moustaches take natural hair colours, never the character's spot
colour (`palette ...` only sets clothes):

| words | palette role |
|---|---|
| `black`, `jet` | `hair-black` |
| `dark`, `dark brown` | `hair-dark-brown` |
| `brown`, `brunette`, `chestnut` | `hair-brown` |
| `red`, `ginger`, `auburn`, `redhead`, `copper` | `hair-auburn` |
| `blonde`, `blond`, `golden`, `sandy`, `fair` | `hair-blonde` |
| `grey`, `gray`, `silver` | `hair-grey` |
| `white`, `snowy` | `hair-white` |
| `pink` / `blue` / `purple` (`violet`, `lilac`), dyed | `hair-pink`, `hair-blue`, `hair-purple` |

Write them with a hair word (`long black hair`, `blonde bob`, `pink hair`); `blonde`, `brunette`,
`ginger`, `redhead` and `auburn` also work alone. Dyed colours appear only when written. A clothing
colour on hair (`teal hair`) is a warning, not a tint. Without a colour, hair is brown; `elderly`
makes it grey. A beard or moustache can have its own colour (`grey beard`); otherwise it matches
the hair. Every style defines the `hair-*` roles (mono maps them by lightness like everything
else) and `sheen`, the light line colour for braid and loc strands and for folds on dark cloth,
where ink lines would vanish.

**Head coverings** take the spot palette (with an optional colour, e.g. `navy hijab`): `hijab` (hides hair and ears;
covers the neck and shoulders), `headwrap`, `turban`, `beanie`, `flat cap` (`cap`),
`headphones`. A covering hides any hair part under it.

**Face.** `round glasses`, `scruffy beard` (`beard`, `stubble`), `moustache`. A moustache lifts
off an open mouth, so a shout or a gasp is never hidden.

**Clothes.** `t-shirt` (short sleeves), `hoodie`, `blazer` (`jacket`, `suit`), `cardigan`,
`dress`, `skirt`, `tie`, `jeans` / `trousers`. A colour word sets that garment's colour:
`red skirt`, `navy blazer`. `palette <colour>` sets the top.

Clothing and covering colours are palette roles the style resolves: teal, mustard, navy, denim,
red, brown, brown2, dark, white. Hair colours are the `hair-*` roles above.

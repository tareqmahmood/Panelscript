# Existing comic, character and text-to-comic tools: what they allow and where they are rigid

Research date: 2026-12-06. Read-only web research, from primary sources where the site allowed it. Claims from third-party reviews are marked *(review)*. Anything not confirmed is marked **unverified**. A few vendor pages refused automated fetches (Midjourney docs, VRoid, Canva app listing); those points come from search snippets and are marked.

## 1. Comparison table

| Tool | Art style | Character customisation | Poses / expressions | Non-human, props | Balloons / layout | Text-driven? | LLM-friendly | Licence / cost | Output |
|---|---|---|---|---|---|---|---|---|---|
| Pixton | Fixed house style; the Canva app has 9 AI-rendered styles | Skin, hair, features, outfits, body shape *(review)* | Posable limbs, pose search, expressions | Library only | Panels and bubbles in a GUI | No | Low | Paid, quote-based for schools | PNG/PDF via print/download |
| Storyboard That | Several fixed asset libraries, plus "Stickies" | Colours only. "You cannot create your own character" | Presets, head tilt, 15 arm/leg positions | Large fixed library | GUI cells, many layouts | No | Low | Free (2 boards/week) to $9.99–$24.99/mo | Image, PDF, PPT |
| MakeBeliefsComix | One clip-art style | Pick a character. No editing | About 4 emotions per character | Animals, objects | Talk/thought balloons, 2–4 panels by default | No | Low | Free, ad-supported | Print, email, PDF |
| Comic Life 3 | Your own photos/art plus filters | None (bring your own) | None | None | Templates, balloons, lettering art | Has a Script Editor, used as a shot guide only | Low | Paid desktop app (price **unverified**) | Not listed (**unverified**) |
| Canva | Mixed clip-art | Depends on the element | Depends on the element | Element library | Grid templates, bubble elements | "Comic Page Maker" app writes the script with AI | Medium (inside Canva) | Freemium | PNG/PDF etc. |
| ToonyTool | Juvenile clip-art *(review)* | Templates | Limited | Some | Simple panels | No | Low | Free, no account *(review)* | Download/print |
| Gramener comicgen | About 23 hand-drawn characters, each in its artist's style | Choose a character. Layered face + body | About 44 emotions, about 40 poses, 2 angles | A few (e.g. bean) | Separate speech-bubble layer. No layout | URL/JS params | Medium (enums) | MIT code; art CC0/CC-BY | SVG, PNG |
| Rough.js / chart.xkcd | Sketchy rendering only | n/a | n/a | n/a | n/a | JS API | High | MIT | SVG/canvas |
| cmx.js (2013) | xkcd stick figures | None | Raw coordinate pose strings | No | Bubbles in markup | Markup | Medium | Open source (**unverified**) | In-browser SVG |
| comic-web-markup | Your own images | Your own images | "Moods" via image swap | Your own | Auto balloon placement | Markup DSL | Medium | MIT | SVG |
| ayvu | Built-in SVG assets, Comic Chat style | Not documented | Emotions in parens | Not documented | Bézier bubbles, auto panels | `Name (emotion): text` | High | GPL-3.0 | SVG (CLI/HTTP/WASM) |
| **scenet** | Not documented. Letters "over your own art" | `reference` per cast member | Named poses (e.g. `pointing`, `arms_crossed`); expressions not documented | Not documented | Balloon sizing, face avoidance, tails to mouth, reading order, RTL, pages | YAML DSL | Very high (Agent Skill, MCP server) | 0BSD | SVG, PDF |
| comicode | 9 character "types" (Stickman, Robot, Chibi...) | Python objects | 11 expressions, 12 poses | Robot, animal | 5 bubble types, 9 page templates | Python API | Medium | MIT | SVG/PNG/PDF. **Self-declared failed experiment** |
| castadi | Stable Diffusion | SD prompt tags | Prompt only | Prompt only | Auto panels, styled bubbles | Text script | Medium | No licence shown | Raster pages |
| Humaaans / Open Peeps | One style each (Pablo Stanley) | Hair, tops, pants / hair, face, body, accessories | A few bodies (standing, sitting, walking); rotate parts by hand | No | No | No (design-tool assets) | Low | CC0 | SVG/PNG |
| Avataaars / react-peeps | One style each | Enum props for each part | Faces only, no bodies (Avataaars) | No | No | React props | Medium | MIT (code) | SVG |
| DiceBear | 69 styles | Per-style enums, seeded | Mostly heads/busts | Bots, bears, pixel art | No | HTTP/JS, `seed` | High | MIT code; art licence per style | SVG, PNG, JSON |
| VRoid Studio | Anime 3D | Detailed face/hair/body/clothes | Pose in 3D | Humanoid only | No | No | Low | Free (**unverified**, page blocked) | VRM (**unverified**) |
| Spine / Live2D / Rive | Any (artist supplies art) | Skins / parameters / data binding | Bones + keyed parameters + state machines | Any | No | Runtime APIs | Indirect | Commercial | Runtime formats |
| Midjourney, GPT Image, Gemini (Nano Banana) | Any, by prompt | Reference images | Prompt only | Any | Text inside the image | Prompt | High for prompting, low for control | Paid / API | Raster |
| Dashtoon, LlamaGen, Pixton AI | Several AI styles | Template, AI or reference upload | Adjust via UI / prompt | Varies | Editable bubbles in studio | Script/story in | Medium | Freemium | Raster |

## 2. Per-tool notes

### Comic-maker apps

**Pixton.** The site advertises "backgrounds, characters, outfits, facial expressions, actions" ([pixton.com](https://www.pixton.com/)). Reviewers say limbs, neck, torso and head (front, back, three-quarter) are posable and that you can search a pose library for "run" ([techlearning](https://techlearning.com/how-to/what-is-pixton-and-how-can-it-be-used-to-teach-tips-and-tricks), [toptenreviews](https://www.toptenreviews.com/comic-book-software-pixton-review)) *(review)*. One review reports that changing a background silently changed the characters' poses and faces *(review, same toptenreviews page)*. The Pixton Canva app now has AI-generated characters in "nine styles, including 2D cartoon, anime, watercolor, and realistic", and claims identity is kept across poses ([pixton.com/canva-app](https://www.pixton.com/canva-app)). Export is PNG for single scenes, with 3x resolution available, plus print/PDF ([help](https://help.pixton.com/how-to-download-a-single-scene-as-an-image-file), [help](https://help.pixton.com/how-to-download-print-or-share-a-project)). Pricing is by quote ([pricing](https://www.pixton.com/pricing)). It has no script input and no vector export.

**Storyboard That.** The Character Poser has presets, head tilt, expressions, 15 arm/leg positions, 4 facing directions and RGB/HEX colours ([posing guide](https://www.storyboardthat.com/articles/e/character-posing)). The hard limit, from its own help centre: "you cannot create your own character", and uploaded images "can't be posed" ([help](https://help.storyboardthat.com/characters/can-i-make-my-own-character)). The free tier allows 2 storyboards a week with 3 cells. Paid plans run $9.99–$24.99/mo. Export is image, PDF or PowerPoint ([storyboardthat.com](https://www.storyboardthat.com/)).

**MakeBeliefsComix.** Free and ad-supported. It has a fixed cast of about 37–60+ characters with 4 emotions each, talk/thought balloons, and 2–4 panels by default (up to 18 in some reports) ([Common Sense](https://www.commonsensemedia.org/website-reviews/make-beliefs-comix), [UAB guide](https://www.uab.edu/icac/images/How-to_Guides/Make_Beliefs_Comix_How-to_Guide.pdf), [ECML](https://www.ecml.at/en/Resources/ICT/InventoryID/180)) *(reviews; counts conflict)*. Its editor lets you flip a character. Output is print or email ([makebeliefscomix.com/comix](https://makebeliefscomix.com/comix/)).

**Comic Life 3.** Lays out your own photos and art: templates, balloons, lettering art and photo filters. It has a Script Editor, but the script is only "a shot guide for a photo shoot". Pages are still built by drag and drop ([plasq](https://plasq.com/apps/comiclife/macwin/)). It supplies no characters.

**Canva.** Grid templates, a speech-bubble element search, and characters from the element library or third-party apps ([educatorstechnology](https://www.educatorstechnology.com/2023/04/canva-comic-strip-maker-great-tool.html)) *(review)*. A "Comic Page Maker" app reportedly scripts panels with AI, keeps characters consistent and offers 68 page layouts (from a search snippet of [the app listing](https://www.canva.com/your-apps/AAHOGE4h2M8/comic-page-maker); **unverified**, the page returned 403).

**ToonyTool.** Free, no account needed. Reviewers call its characters and props "fairly juvenile" ([ECML](https://ecml.at/en/Resources/ICT/InventoryID/177)) *(review; vendor site not checked)*.

### Programmatic and open-source

**Gramener comicgen.** The closest established parametric character API. About 23 characters, about 44 emotions and about 40 poses, but the poses depend on the angle (front/side, standing/sitting). URL: `?name=ethan&angle=side&emotion=wink&pose=normal`. It also has an npm function that returns an SVG string. Each character is layered SVG drawn by a different artist, so there is no common style. To add a character you hand-draw parts on a 500×600 artboard, under 10 KB, with at most 5 colours, and every part in a category must share dimensions ([repo](https://github.com/gramener/comicgen)). Code is MIT. Art is CC0 or CC-BY. No layout, script or rig: poses are fixed drawings.

**Rough.js.** Sketchy rendering of lines, curves, arcs, polygons and SVG paths, with roughness, bowing and hachure/cross-hatch/dots fills. Under 9 kB, MIT ([repo](https://github.com/rough-stuff/rough)). Its `seed` option gives deterministic output ([wiki](https://github.com/rough-stuff/rough/wiki)). **chart.xkcd** applies the same look to charts only, as SVG, MIT ([repo](https://github.com/timqian/chart.xkcd)). Both are good references for the Inker's seeded wobble. Neither has characters.

**cmx.js (Comix, 2013).** An xkcd-style markup with `scene`, `actor`, `bubble` and `drawing` tags. Actors are stick figures whose `pose` is a pipe-separated list of coordinates, edited by dragging ([David Walsh](https://davidwalsh.name/cmx-js), [repo](https://github.com/darwin/cmx.js)). This is the earliest "comic markup with rigs" found. Its raw-coordinate poses are not LLM-friendly.

**comic-web-markup.** A text DSL for panels, layers, dialogue and moods. Takes your own images and renders SVG with automatic balloon placement. MIT, 30 stars ([repo](https://github.com/abuseofnotation/comic-web-markup)).

**ayvu.** A Rust compiler inspired by Microsoft Comic Chat. The script is `Speaker (emotion): Speech`, and emotions can be inferred heuristically. It draws Bézier balloons and outputs SVG via CLI, HTTP or WASM. GPL-3.0, 0 stars, active as of Nov 2026 ([codeberg](https://codeberg.org/lumenpink/ayvu)). How characters are defined is not documented.

**scenet. The closest overlap with Panelscript.** A Python "semantic DSL for comic panels" compiled to SVG and PDF. The YAML has `camera` shot types, `cast` with `pose`/`facing`/position, staging relations (`left_of`, `looking_at`) and `say` lines. The compiler sizes balloons, "avoids covering faces", orders them for reading, points tails at the speaker's mouth, and supports right-to-left. It ships an Agent Skill and an MCP server, and is "deliberately AI-generated". 0BSD, alpha, v0.14.0 released 2026-12-05 ([PyPI](https://pypi.org/project/scenet/), [repo](https://github.com/creatoan/scenet), [docs](https://creatoan.github.io/scenet/)). Its docs describe no expression system, art styles, props, or way to define new characters. It letters "over your own art", so the character art itself seems to be the gap (**unverified**).

**comicode.** A Python, Manim-like API: `Stickman(...)`, `set_expression`, `set_pose`, `say/think/shout/whisper`. It has 9 character types, 11 expressions, 12 poses and 9 page templates, outputs SVG/PNG/PDF, and is MIT. Its README opens: "This project is a failed experiment". AI-generated stick-figure comics did not work because the space of poses and curves was too large to enumerate ([mirror](https://github.gg22.workers.dev/tapesymbolstate/comicode)). Whether the original lives at `anthropics/comicode`, as the install instructions say, is **unverified**.

**castadi.** A text script with pages, panels, `location:`, `[character]` tags and quoted dialogue, sent to the Stable Diffusion web UI. Consistency comes only from reusing prompt tags. The author calls ControlNet consistency "experimental" ([repo](https://github.com/vayoa/castadi)).

**Claude "comic" skill (bismuthdigital).** A community Claude Code skill that builds SVG explainer comics from pre-built character symbols, with 2 themes and a 1- or 4-panel layout ([claudskills](https://claudskills.com/skills/comic/)). A small fixed asset set.

### Character and avatar systems

**Humaaans** (mix hair, tops and pants, and rotate the parts by hand) and **Open Peeps** (hair, face, body, accessories; standing/sitting/walking; "584,688 possible combinations") are both CC0 design-tool libraries by Pablo Stanley with no code API ([humaaans.com](https://www.humaaans.com/), [openpeeps.com](https://www.openpeeps.com/)). **react-peeps** wraps Open Peeps as a React SVG component with `body/face/hair/facialHair/accessory` props. MIT ([repo](https://github.com/CeamKrier/react-peeps)).

**Avataaars.** A React SVG component with enum props: `topType`, `eyeType`, `eyebrowType`, `mouthType`, `clotheType`, colours. MIT. Heads and shoulders only, no poses ([repo](https://github.com/fangpenlin/avataaars)).

**DiceBear.** 69 styles, including Notionists, Open Peeps, Adventurer, Bottts and pixel art. The HTTP API is `api.dicebear.com/11.x/<style>/svg?seed=...` and takes options as query parameters, including weighted choices (`round:4,mono:1`). `seed` gives "a consistent avatar". Output is SVG, PNG or JSON metadata ([HTTP API](https://www.dicebear.com/how-to-use/http-api/)). Art licences vary by style, from CC0 to CC BY 4.0 to the artist's own terms ([styles](https://www.dicebear.com/styles/)). Its strengths are seed-based consistency and many styles. It does not do bodies, poses, or combining styles.

**VRoid Studio.** A 3D anime-avatar maker. Its page blocked fetching, so feature details are **unverified**.

**Rigging references.** Spine: a *skin* is a set of attachments, bones and constraints. Several skins can be visible at once, so outfits mix per item, and the same animations work with any skin ([Spine skins](https://en.esotericsoftware.com/spine-skins)). Live2D: each *parameter* (e.g. Mouth Open/Close) has a min/default/max and keyed shapes that are "automatically interpolated". A Standard Parameter List keeps animations reusable across models ([Live2D](https://docs.live2d.com/en/cubism-editor-manual/parameter/)). Rive: state machines with states that can blend timelines, layered graphs, and data binding as inputs ([Rive](https://rive.app/docs/editor/state-machine/state-machine)). Lessons for Panelscript: per-item skins for clothes, a standard named parameter set for faces, and blended states for weighted emotions.

### AI image generation

**Midjourney.** "Omni Reference" (`--oref`, weight `--ow` 0–1000) puts a reference character or object into V7 images at 2x GPU cost. Reports say V8 replaces it with an "Edit Model" ([docs](https://docs.midjourney.com/hc/en-us/articles/36285124473997), via search snippet; page returned 403. V8 change **unverified**).

**Gemini image (Nano Banana).** Up to 4–5 character reference images, up to 14 references in total, and "legible, stylized text". Output is 1K–4K raster with a SynthID watermark ([docs](https://aistudio.google.com/docs/image-generation)).

**OpenAI GPT Image.** Mask edits are "guidance" that "may not follow its exact shape". Higher complexity can "introduce unwanted changes" ([docs](https://developers.openai.com/api/docs/guides/image-generation)). The docs mention SVG output for some models. I did not check this further (**unverified**).

**Dashtoon.** A character maker that works from a template, an AI generation or a reference upload, and claims consistency across scenes. Free users get 1 character a day, premium 5 ([dashtoon](https://dashtoon.com/comic-character-maker)). **LlamaGen.** Story in, 4/6/8 panels per page out, claims "same faces, hair, and outfits", and lets you edit bubbles in its studio ([llamagen](https://llamagen.ai/text-to-comic)).

Across these tools, consistency is a statistical claim made through reference images, not a guarantee. Output is raster. Small edits can change things you didn't ask to change.

## 3. Gaps Panelscript can exploit (ranked by value to a webcomic maker)

1. **New characters without drawing assets.** Every library tool has a fixed cast. Storyboard That: "you cannot create your own character". MakeBeliefsComix and comicgen offer a fixed roster, and adding to comicgen needs hand-drawn, size-matched parts. Avatar systems stop at the parts their artists drew. A 5-line text spec that gives you a new, posable character is the single biggest difference. *Evidence: Storyboard That help, comicgen repo, DiceBear/Avataaars options.*

2. **Guaranteed consistency, deterministic and vector.** AI tools offer reference images and "consistency" claims, and their edits can drift (OpenAI masks are "guidance"; Pixton reportedly re-posed characters when the background changed). Parametric rendering with a seeded PRNG, as DiceBear's `seed` and Rough.js's `seed` do, makes consistency exact and lets snapshot tests check it. *Evidence: Gemini/Midjourney reference limits, OpenAI docs, DiceBear, Rough.js wiki.*

3. **Free poses from a rig, named and composable.** comicgen's poses are fixed drawings that depend on the angle. Storyboard That has 15 limb presets. cmx.js uses raw coordinates. comicode says that enumerating poses is what failed. Panelscript's approach of named presets that compose, resolve against targets (`pointing at rex`) and fall back to joint angles avoids both enumeration and raw-coordinate editing. *Evidence: comicgen, Storyboard That posing guide, cmx.js, comicode README.*

4. **Blended, parametric expressions.** Tools offer small fixed sets: 4 per character (MakeBeliefsComix), about 44 discrete faces (comicgen), 11 (comicode), and none documented in scenet. Nobody exposes weighted blends (`tired 0.7, amused 0.3`), although Live2D shows that keyed, interpolated parameters work. *Evidence: as cited, plus the Live2D parameter docs.*

5. **Props and non-humans drawn by the LLM, then normalised to the house style.** No tool found re-inks arbitrary SVG into a house style. comicgen asks contributors to keep "consistent stroke weight" and at most 5 colours by hand. Comic Life and comic-web-markup paste your art in as it is. This is Panelscript's most novel piece (the Inker). *Evidence: comicgen contribution rules, comic-web-markup, Comic Life.*

6. **Style as a filter, not as a separate asset pack.** DiceBear has 69 styles, but each is a separate drawn set, so you can't mix a Lorelei body with Bottts. comicgen characters each keep their artist's look. Pixton's 9 styles are AI renders. An Inker that restyles the same rig (loose ink, retro print, and so on) gives a "rich library of styles" without multiplying assets. *Evidence: DiceBear styles, comicgen credits, Pixton Canva app.*

7. **A good script plus a self-check loop.** Only scenet (MCP and Agent Skill), ayvu and comicode accept text or code, and the GUI apps accept none. A screenplay format with parser errors that give line, column and a suggested fix, plus the render, look, fix loop, is still uncommon. scenet is the direct competitor here, so this gap is narrower than it looks. *Evidence: scenet PyPI, ayvu, comicode.*

8. **Lettering quality in vector.** AI images bake text into pixels (Gemini claims "legible" text, but it can't be edited). Most apps place bubbles by hand. scenet already does face avoidance, mouth-anchored tails and reading order, so Panelscript has to match it and then add balloon types: whisper, shout, thought and SFX. *Evidence: Gemini docs, scenet, comicode bubble types.*

9. **Permissive licence, zero dependencies, runs in the browser.** ayvu is GPL-3.0. comicgen art is partly CC-BY. DiceBear art licences vary by style. scenet and comicode are Python. An MIT/0BSD, zero-dependency TypeScript library is the clean option for web use. *Evidence: licences cited above.*

## 4. Surprises and risks

- **scenet** (released 2026-12-05) already covers much of the Letterer, Camera and LLM-workflow plan: shot types, staging relations, face-avoiding balloons, mouth-pointing tails, an MCP server and an Agent Skill. Its documented gaps are character drawing, expressions, props and style. Panelscript should study it and compete on Pencils and the Inker.
- **comicode** says in its own README that an AI-driven stick-figure comic engine failed because poses could not be enumerated. That supports Panelscript's rig + parametric face + composable pose design, and warns against a fixed pose list.
- Pixton has moved to AI-generated characters in 9 styles, so the GUI apps are moving toward AI raster output rather than more flexible vector output.

# Cam's Footie Adventures: SE London

An open-world football game starring Cam, set in a real slice of south-east
London rebuilt street by street from OpenStreetMap data. He says **"shut up"** in his
own voice when he spawns, now and then when he leaves an area, and on the odd
full-power shot.

![Opening page](public/art/keyart_bosco.jpg)

## Play it

No build step. Serve the folder with any static server and open `index.html`:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

The page loads Three.js from jsDelivr and every asset from `public/`.

| Control | Action |
| --- | --- |
| `W A S D` / arrow keys | move (relative to the camera) |
| `Shift` | run |
| `Space` | jump (jump into the ball to head it) |
| hold `F` / mouse button, release | charge a kick and shoot; `A`/`D` while charging curls it |
| `B` | call the ball to your feet |
| `E` / `Enter` | go into a shop when you are within 3 m of the doorway (stepping onto the gold mat opens it on its own) |
| at the counter | `1`–`9` pick an option, `Tab` / `Q` switch tab (BUY, SWAP CARDS, CHAT), `Enter` picks the first option, `X` / `Esc` leave |
| `G` | emote |
| drag the mouse / `Q` `X` | look around |
| `M` | music on/off |
| `Esc` | menu |
| touch | left stick (push far to run), Xbox-style buttons: A jump, X kick (hold to charge), B ball, Y emote, drag to look |
| Xbox controller | left stick move, right stick look, A jump, X kick (hold), B ball, Y emote, RB/RT run, LT wide camera, Menu pauses, View opens the map |
| Xbox controller at the counter | d-pad / left stick moves the focus ring, A picks, B leaves, LB/RB switch tabs |

## The four worlds

All four are in one connected map (about 1.3 km by 0.9 km around Nunhead and
Telegraph Hill). Walk, or pick a world from the menu to drop straight in.

- **Nunhead** — Nunhead Green, the station, Evelina Road, the terraces. A small
  pitch is marked out along the Green's main lawn: knock down the three target
  boards standing in the far goal.
- **Bosco FC Stadium** — a full-size pitch on the site of the real pitch at St
  Thomas the Apostle College, wrapped in a two-tier all-seater bowl in the
  Emirates / Camp Nou mould: executive boxes between the tiers, a cantilever
  roof ring with floodlights, big screens behind both goals, a crowd on every
  row. A 3-minute five-a-side, Bosco FC v Nunhead Rovers: Cam, three
  team-mates and a keeper against four Rovers and theirs.
- **The Cage** — the fenced court at Edmund Waller School on Telegraph Hill.
  A 90-second three-a-side cage match.
- **Dr Harold Moody Park** — a free kickabout with a keeper on the park. The
  keeper only throws the ball out; a throw that rolls into a goal is a goal
  kick, never a goal.

## Life on the streets

People walk the pavements (rigged Higgsfield characters, cloned per person),
the odd car drives on the left and brakes for anyone in the road, Cam
included. Cats sit on the walls and wander off when you get close, flocks
circle above the parks, pigeons scatter from the greens. Lamp posts stand on
the pavements, terraces alternate between three London facades (stock brick,
Victorian bay-fronted, Edwardian red brick) and the shops get real shopfronts.

## Modelled scenery (Higgsfield → Meshy)

Every piece of scenery that isn't a flat surface is now a Higgsfield concept
turned into a 3D model with Meshy and instanced across the map (the trees are
the exception, see below): Victorian and Edwardian terrace house modules that
replace the textured boxes on the regular rows near Cam (the boxes stay in the
distance and are cut away up close); parked hatchbacks and vans on the
residential streets; bus shelters at the real bus stops; benches, bins and
flower beds in the parks; playgrounds on the playground polygons. Traffic uses
the same car models. The locker's hats and back bling are modelled the same
way (cap, crown, headphones, beanie, halo, kit bag, angel wings, balloons,
knight shield, jetpack, the Nunhead cat), with thumbnails from their concepts,
and the auras are additive sprite rings with rising sparks.

### Trees (Blender)

The London plane, oak and flowering cherry are built by `tools/make_trees.py`,
which draws a leaf texture per species and then runs Blender headless on
itself. Each tree is a branching trunk in the shared bark and a crown of leaf
sprays: flat cards carrying a painted sprig with a cut-out edge, radiating from
the branch ends, with normals that follow the crown so it shades as one soft
mass. Cards are modelled front and back, so the material stays single-sided
and the browser game and Unreal light it alike. The ambient-occlusion pass
skips cut-out meshes (it would shade each card as a solid square), and Unreal
imports the crowns without collision or Nanite.

The grass is a lawn rather than a meadow: short, fine tufts packed half a metre
apart round Cam, lit like the turf under them, sinking into it toward the edge
of the patch, and left off the marked pitches.

```
python tools/make_trees.py            # public/models/prop_tree_{plane,oak,cherry}.glb
python tools/make_trees.py --sheet    # also tools/.trees/leaf_sheet.png, the three sprigs side by side
```

## Shops, talking and cards

Ten real shops from the map have a shopkeeper at the door, and you can spot
them from streets away: a tall gold beacon of light rises from each one, a
floating "S" icon hangs above the door, and a gold doorway mat sits on the
pavement. Step onto the mat (`E` / `Enter`, or A on a controller or phone,
also works within 3 m) and the screen fades: you walk into the actual shop, a
room with stocked shelves, a counter and the shopkeeper behind it, who says
hello (voiced with Higgsfield). Walk up to the counter to open the BUY / SWAP
/ CHAT screen, and walk back out of the door to return to the street. The
minimap and compass hide while you are inside. A compass at the top
of the screen points to the nearest shop with its name and distance, and
hides during matches. Shops appear as navy "S" squares on the minimap and
the big map.

The counter screen has three tabs:

- **BUY** — a Top Cards pack (50 pts, 3 cards of any rarity), a Match Attax
  pack (120 pts, no commons) or a LucasAid (20 pts, 40-second speed boost).
- **SWAP CARDS** — swap 2 spares for a random card you are missing, swap 3
  spares for a card you choose from a grid, or sell a spare for 15 pts.
- **CHAT** — three random lines of banter with the shopkeeper.

Keys: `1`–`9` pick an option, `Tab` or `Q` switches tab, `X` or `Escape`
leaves, `Enter` picks the first option. On a controller the d-pad moves the
focus ring, A picks, B leaves and the bumpers switch tabs.

Cards go in the Cards tab of the menu: the Bosco FC Year 6 squad (ten
players, rename them in `src/cards.js`) plus five Nunhead legends. New cards
score points by rarity, duplicates score a little, the full album scores
1000.

## Matches, referee, penalties, crowd

Every stadium and cage match has a referee who keeps up with play and blows
for kick-off, goals and full time. The opposition, your team-mate and the
keepers are rigged players in Bosco sky blue, Rovers red and keeper green.
The crowd murmurs in the stadium and roars when you score, groans when you
miss, and the size of the cheer matches the ground: tens of thousands at the
stadium, a handful of kids at the Cage, a polite clap in the park. Pick
**Penalty Shootout** from the Worlds tab for five from the spot against the
Rovers keeper.

The opposition and your team-mates play properly now: the nearest outfield
player on each team chases the ball while the others take up support
positions between the ball and the goal they attack, they dribble with short
passes and shoot once they are inside the attacking third. The Dr Harold
Moody Park pitch is fitted inside the real green polygon from the map, so the
goals are on the grass rather than the pavement.

### Nunhead Green

The Green is surveyed rather than guessed. Its OpenStreetMap outline reaches
into the carriageways the game draws, which once put its boundary fence down
the middle of the road and left no honest rectangle of grass for a pitch.
`tools/green_plan.py` works out what is really lawn once the roads, pavements
and paths are drawn and writes `public/maps/green.json`:

- the **pitch**: the largest small-sided pitch (26 m by 12 m) that fits the
  main lawn, lying along the Green, clear of the railings, the paths and every
  tree but the clump of three in the middle of the lawn;
- the **railings**: low black railings along both roads, open wherever a path
  comes in, and the mint railing round the play area with its two gates;
- the play area's surface, the gravel circle with the flagpole, the benches.

`src/green.js` builds all of that, and `src/football.js` puts the pitch, its
lines and two goals on the surveyed rectangle. The export carries the pitch in
`world.json`, and the Unreal level stands its own goals, ball and both teams on
the same rectangle, so the two games agree about where the Green's pitch is.
Footways also stop at a carriageway now, so a path mapped along a kerb no
longer paves a lane of the road.

```
python tools/green_plan.py --png plan.png    # the survey, and a picture of it
```

## The ball

The ball is a real rigid body: gravity, quadratic air drag, Magnus curl from
side spin, restitution and friction that depend on the surface (grass, astro,
tarmac), impact friction that converts slip into spin, no-slip rolling with
the spin locked to the velocity, rolling resistance, slope roll, swept
collisions against posts, bars, nets, fences, boards and buildings. Dribble by
running into it, cushion it when it comes at you, charge a shot and curl it.

## Graphics

Three presets in Settings. **Ultra** (desktop default): three-cascade shadow
maps, ground-truth ambient occlusion, bloom, SMAA, a carpet of wind-blown
grass around Cam. **High** (phone default): full PBR materials with derived
normal and roughness maps on every surface, image-based lighting from a
Higgsfield sky panorama, bloom and SMAA. **Low**: albedo-only materials and a
gradient sky for older phones. Facades, slate, tarmac, pavement, astroturf,
seats, the foliage, the crowd in the stands, the ball leather and the sky
were all generated with Higgsfield; the terraces get pitched slate roofs with
chimney stacks built from their real footprints.

### The street pass (photoreal push)

- **Streets** (`src/streets.js`): pavements stand 8 cm above the carriageway
  on real kerb stones with a vertical face, cut where a side street joins so
  junctions open properly. Double yellow lines run the main roads and wrap
  the ends of residential streets, give-way dashes mark every T-junction,
  zebra crossings with belisha beacons sit on the long straights, speed humps
  on residential streets, manhole covers and gully drains on everything else.
- **Weathering** (`weather()` in `src/core.js`): grime where every wall meets
  the pavement, worn tyre lanes and puddles that reflect the sky on the
  tarmac, dirt and damp patches on the slabs, moss on the slate. Injected
  into the standard PBR shader so shadows, normal maps and fog still apply.
- **Colour** : AgX tone mapping, a colour grade (contrast, saturation, teal
  shadows / warm highlights, vignette, film grain, a hint of chromatic
  aberration) and aerial perspective so the far end of the street goes hazy.
- **Golden hour**: Settings → Time of day. Low warm sun, long shadows, pink
  haze, a Higgsfield sunset panorama for the sky and lighting, lamps lit.
- **Front gardens**: every modelled terrace gets a low brick wall with gate
  piers, and behind it a privet hedge or a wheelie bin; satellite dishes on
  a third of the houses; twice as many parked cars.

## How it was made

- **Map** — `tools/build_map.py` pulls OpenStreetMap buildings, roads, rail,
  parks, pitches, fences and trees for the area, plus Open-Meteo elevation,
  and writes `public/maps/selondon.json` in local metres. `src/map.js` turns
  that into terrain, textured building blocks with street-level facades,
  roads with pavements and markings, railway, fences, trees, lamps, street
  signs, pubs and shops. Map data © OpenStreetMap contributors (ODbL).
- **Heights and roofs** — `tools/lidar_roofs.py` measures every building from the
  Environment Agency's open 1 m LIDAR (surface model minus terrain model, fetched
  from the Defra coverage service and cached in `tools/.lidar/`). It slides the
  footprints over the survey to line them up, fits each one a flat roof and a
  pitched roof with a ridge along either side, keeps the better fit, and evens
  the answer out along each terrace row. `public/maps/roofs.json` holds the eave
  height, ridge rise, ridge direction and ridge offset per building; the game
  builds walls to the eave and a slate gable or a flat roof behind a parapet
  to match, and sizes the modelled houses to the ridge. Contains public sector
  information licensed under the Open Government Licence v3.0.
- **Ground** — `tools/lidar_ground.py` reads the same survey's bare-earth terrain
  model and writes `public/maps/ground.json`, a 10 m grid of the real ground in
  place of the map's hundred-metre one. The railway's cuttings and embankments
  are left out and filled from the land beside them, and the surface is smoothed
  over a few tens of metres, because roads and rails here lie on the ground with
  no bridges. Roads, pavements, kerbs, rails and fences are cut into 4 m lengths
  so they follow it.
- **Cam** — his likeness comes from a short video, turned into concept art and
  a rigged, animated PBR model with Higgsfield (image generation, image-to-3D,
  rigging). Five outfits live in the Locker.
- **Voice** — "shut up" is his real recording; the other lines (yay, ooh,
  oh yeah, oh no, woohoo) were cloned from it.
- **Art** — facades, slate, tarmac, pavement, astroturf, stadium seats, the
  Bosco FC crest, the opening-page key art and the world postcards were
  generated with Higgsfield.

## Files

```
index.html               opening page, HUD, touch controls
src/core.js              config, audio, renderer, materials, player state
src/map.js               world from map data: terrain, buildings, roads, collision
src/ball.js              football physics
src/football.js          arenas, goals, keepers, bots, matches, penalties
src/player.js            controller, camera, input, outfit loading
src/props.js             Higgsfield/Meshy GLB props instanced across the map (trees, houses, cars, benches)
src/scenery.js           places the props: trees, house modules, parked cars, shelters, playgrounds, flower beds
src/green.js             Nunhead Green from its survey: railings, play area, flagpole, benches
src/life.js              street life: walkers, cars that brake for people, cats, birds, pigeons
src/npc.js               rigged non-player characters, cloned per instance (shopkeepers, players, referee)
src/shops.js             shops: beacons, doorway mats, compass, the counter screen
src/interior.js          the walk-in shop room (enter/exit mats, shopkeeper greeting)
src/cards.js             collectible cards: squad, legends, packs, swaps, album art
src/locker.js            outfits, hats, back bling and auras
src/ui.js                menu, minimap, big map, settings
src/game.js              main loop
tools/build_map.py       OSM + elevation → public/maps/selondon.json
tools/make_trees.py      the trees, built in Blender → public/models/prop_tree_*.glb
tools/green_plan.py      the survey of Nunhead Green → public/maps/green.json (pitch, railings, play area)
public/models            Cam's GLB models (one per outfit)
public/audio             voice lines and music
public/textures, art     Higgsfield-generated textures, key art, postcards
```

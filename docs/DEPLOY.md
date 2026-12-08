# Deploying Steal a Nunhead to Roblox

There are two independent steps: (1) uploading the generated assets so the game can reference them
by id, and (2) publishing the place itself. Both can be done by hand in Studio or automated with
Open Cloud API keys. Nothing here requires anything beyond a Roblox account.

## 0. Create the experience (once)

1. Open Roblox Studio, **New > Baseplate**, then **File > Publish to Roblox As...** and give it the
   name *Steal a Nunhead*. This creates the experience (universe) and its start place.
   In the publish dialog, turn **Team Create** off (see the note under "Automated" below).
2. Note the ids in the Creator Dashboard (https://create.roblox.com/dashboard/creations):
   open the experience, **Overview** shows the **Universe ID**, and **Places** shows the **Place ID**.
3. In the experience's **Settings > Permissions**, keep it private until you have play-tested.

Done on 2026-12-08 under the account MrMetaverse2000:

| | |
|---|---|
| Universe ID | `10782318963` |
| Start Place ID | `121023375799458` |
| Dashboard | https://create.roblox.com/dashboard/creations/experiences/10782318963/overview |

The experience is private (playtesters only).

## 1. Publish the place

### By hand (simplest)

```bash
rojo build -o build/StealANunhead.rbxl
```

Open `build/StealANunhead.rbxl` in Studio, **File > Publish to Roblox As...**, pick the experience
from step 0. Done. Repeat whenever the code changes (or use `rojo serve` + the Rojo plugin to sync
live and publish from Studio).

### Automated (Open Cloud)

1. Creator Dashboard > **Open Cloud > API Keys > Create API Key**.
2. Add the **universe-places** API, operation **Write**, tick *Restrict by Experience* and select
   the experience. Under **Security**, tick *Restrict IPs* and add `0.0.0.0/0` (GitHub runners have
   changing IPs). The key `steal-a-nunhead-ci` already exists with these permissions plus
   **assets** Read + Write; its secret is only shown once, so create a new key if it is lost.
3. Export and run:

```bash
export ROBLOX_API_KEY=...
export ROBLOX_UNIVERSE_ID=...
export ROBLOX_PLACE_ID=...
rojo build -o build/StealANunhead.rbxl
python scripts/publish_place.py          # or --saved to upload without publishing
```

**Team Create must be off.** While the place has Team Create enabled, Open Cloud rejects every
upload with `HTTP 400 InvalidRequest: "Save failed. Server is busy and unable to process your
upload request"`, however long you wait. Studio's publish dialog enables Team Create by default. To
turn it off: open the place in Studio, open the **Live Collaborators** window (click a collaborator
icon in the top-right toolbar; drag the panel out of the dock if its bottom edge is clipped), click
the **⋯** button in its bottom-right corner, choose **Disable Team Create** and confirm. Then close
the place before publishing. Anything that goes through Studio's *Manage Collaborators* dialog turns
Team Create back on, and so does **opening the experience from the tile on Studio's start page**
(the Output then says "joined live editing session"). After any Studio session, check the Live
Collaborators panel: if its ⋯ menu offers *Disable Team Create*, it is on again. Opening the
downloaded `StealANunhead.rbxl` from the CI artifact instead does not touch Team Create.

### From GitHub Actions

`.github/workflows/build.yml` runs the tests and builds the place on every push, and publishes on
pushes to `main` (or when run manually with *publish = true*). Add these repository secrets:
`ROBLOX_API_KEY`, `ROBLOX_UNIVERSE_ID`, `ROBLOX_PLACE_ID`. All three are set on
`BCVRio/Cam_ShutUp`; the first successful CI publish was version 6 of the place
(https://github.com/BCVRio/Cam_ShutUp/actions/runs/48035891741).

## 2. Upload the assets

The game works without any of this (silent, part-built items). Each uploaded asset lights up a
feature.

### Audio and images via Open Cloud (recommended)

1. Create an API key (or extend the one above) with the **Assets** API, **Read** and **Write**.
2. Find your **User ID** (profile URL `roblox.com/users/<id>/profile`) or the **Group ID** if the
   game is group-owned.
3. Run:

```bash
export ROBLOX_API_KEY=...
export ROBLOX_USER_ID=...        # or ROBLOX_GROUP_ID
python scripts/upload_assets.py
```

The script uploads every entry in `assets/manifest.json` that has no id yet, writes the ids back,
and regenerates `src/shared/Assets.luau`. Commit both. Rebuild and republish the place.

Notes:
* Audio uploads require an ID-verified account (Roblox grants verified accounts a free monthly
  audio upload allowance). Audio assets are private to the uploader's experiences by default, which
  is exactly what we want.
* New audio and decals go through moderation; they usually clear within a few minutes.
* The icon and thumbnail for the game *page* are set separately in Creator Dashboard >
  **Experience > Basic Info** (upload `assets/images/game_icon.png` and `thumbnail.png` there).
  The `GameIcon` / `Thumbnail` entries in the manifest are only there so the HUD can show them.

### Audio and images by hand

Creator Dashboard > **Development Items > Audio / Decals > Upload**. After moderation, copy each
asset id into the matching `robloxAssetId` in `assets/manifest.json`, then:

```bash
python scripts/sync_assets.py
```

### 3D meshes (always by hand)

Open Cloud cannot create MeshParts from `.glb`, so these go through Studio's 3D Importer:

1. In Studio: **Avatar tab > 3D Import**, choose a `.glb` from `assets/models/`.
2. Set **Scale Unit** to *Studs* and leave the rest at defaults, then **Import**.
3. Select the imported MeshPart and copy its **MeshId** (Properties panel, a `rbxassetid://` number).
4. Paste the number into that mesh's `robloxAssetId` in `assets/manifest.json` and run
   `python scripts/sync_assets.py`. Delete the imported MeshPart from the place; the game builds its
   own from the id.

Any collectible with a mesh id uses the mesh instead of its part-built body (see
`CollectibleFactory.build`). Entries with `aliases` share one mesh across several collectibles
(all three foxes, both parakeets).

## 3. Play-test checklist

Done on 2026-12-08 with a local server and two clients: everything below passed except
persistence, which Studio can't test without API access. No script errors; the only Output
noise is the DataStore "Studio access to APIs is not allowed" warning when a player joins.

* Open the experience in Studio, **Test > Start Test Session > Server and Clients** (F7). In the
  current Studio this starts the server with *no* clients: in the **Server** window use
  **Test > Add Clients** twice to get Player1 and Player2 (each opens in its own window).
* Buy something, place it, collect, steal it back with the second player (hold E on the
  pedestal, 1.6s), whack them with the bat (press 1, click) so they drop it.
* Lock the base and confirm the second player gets "That base is locked!".
* Leave and rejoin: cash and pedestals should persist (needs *Enable Studio Access to API Services*
  in Game Settings > Security, or a real published server).
* To end: **Test > End Session** in the Server window.

Buying tip: "Buy" prompts only show on items you can afford (BeltClient hides the rest locally),
so the prompt in front of you is always pressable. Belt speed and prompt range are
`Config.Conveyor.Speed` and `Config.Conveyor.BuyRange`.

# Handover: Steal a Nunhead

Read this first if you are a new Claude session picking up this project.

## What exists

A complete Roblox "Steal a..." style game themed on Nunhead, SE London, built
with Rojo and Luau. Everything is code-generated; nothing was hand-placed in
Studio. Branch: `claude/modest-edison-kvw20b` (not merged to `main`).

- `default.project.json` - Rojo tree. `src/shared`, `src/server`, `src/client`.
- `src/shared/Config.luau`, `Collectibles.luau` (33 items), `Rarity.luau`.
- `src/server/*` - map, plots, economy, carry/steal, conveyor, lock, bat, data.
- `src/client/*` - HUD, sounds, plot door handling.
- `tests/` - Lune test runner (`lune run tests/run`), 340 assertions, all pass.
- `assets/` - generated SFX, music, icon, thumbnail, GLB meshes; `manifest.json`
  holds Roblox asset ids (all still 0). `scripts/sync_assets.py` regenerates
  `src/shared/Assets.luau` from the manifest.
- `scripts/upload_assets.py` - uploads audio/images via Open Cloud Assets API.
- `scripts/publish_place.py` - publishes the built place via Open Cloud.
- `.github/workflows/build.yml` - on every push: tests, `rojo build`, uploads
  `StealANunhead.rbxl` as an artifact. Publishes when the three secrets below
  exist and the run is on `main` or started manually with `publish` ticked.
- `docs/DEPLOY.md` - full deployment guide.

Last CI run (passed): https://github.com/BCVRio/Cam_ShutUp/actions/runs/43911508035

## What is NOT done (needs the owner's Roblox + GitHub logins)

1. Create the experience in Roblox (Studio: Baseplate, File > Publish to
   Roblox As, name "Steal a Nunhead").
2. Note the Universe ID (number after `experiences/` in the Creator Dashboard
   URL) and the Place ID (Places tab).
3. Create an Open Cloud API key at https://create.roblox.com/dashboard/credentials
   - Permissions: "Universe Places" (Write) on the experience, "Assets"
     (Read + Write).
   - Accepted IPs: `0.0.0.0/0` (GitHub runners have changing IPs).
4. Add GitHub Actions secrets at
   https://github.com/BCVRio/Cam_ShutUp/settings/secrets/actions/new :
   `ROBLOX_API_KEY`, `ROBLOX_UNIVERSE_ID`, `ROBLOX_PLACE_ID`.
   Never paste the key into chat; type it into GitHub (or set it as an env var
   locally) directly.
5. Run the "Build & Publish" workflow on branch `claude/modest-edison-kvw20b`
   with `publish` ticked, or run `scripts/publish_place.py` locally.
6. Upload audio/images: `python scripts/upload_assets.py` with
   `ROBLOX_API_KEY` and `ROBLOX_USER_ID` set, then
   `python scripts/sync_assets.py`, commit, push.
7. Import `assets/models/*.glb` with Studio's 3D Importer, put the resulting
   mesh asset ids into `assets/manifest.json`, run `sync_assets.py`, commit.
8. Play-test in Studio (checklist in docs/DEPLOY.md). No engine was available
   in the cloud session, so the game has only been statically checked.

## Suggested first message for the local session

"Read docs/HANDOVER.md and docs/DEPLOY.md. Use the Chrome extension to walk
me through steps 1-5: open the Roblox Creator Dashboard, help me create the
API key, then open the GitHub secrets page so I can paste the values in. Then
trigger the publish workflow and confirm the place is live."

## Ideas for after launch

Collection index screen using per-item icons, rebirths, a Nunhead-themed shop,
daily rewards, leaderboards. Merge the branch to `main` when happy.

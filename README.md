# DƏMİR SAHİL

**DƏMİR SAHİL** is a fast-paced, single-player, offline browser FPS set in an original stylized coastal salt factory (**DUZ ZAVODU**, ~70×50 m). Built with strict TypeScript, Vite 8, Three.js, Rapier physics, Recast NavMesh bots, HTML/CSS/SVG HUD, and real-time 5-channel Web Audio API synthesis.

- **Zero servers, zero accounts, zero online multiplayer** — deploys purely as a static site (`dist/`).
- **100% original assets** — procedural geometry, textures, SVG rank badges, 8-point compass stars, weapons, and Web Audio synthesis (see [`ASSETS.md`](./ASSETS.md)).
- **Versioned browser persistence** — settings, XP, rank, career stats, and unlocked weapon finishes are stored locally in `localStorage` inside `try/catch`.

## Quick Start

```bash
npm install
npm run dev        # Start local Vite dev server
npm test           # Run all 12 Vitest unit test suites
npm run typecheck  # Strict TypeScript check
npm run build      # Type-check + optimized static build to dist/
npm run preview    # Preview the built dist/ bundle locally
```

## Gameplay & Features

- **Mode**: Team Deathmatch against bots (default 5v5, first to 40 kills or 8 minutes). Pre-match lobby lets you choose 0–4 allies, 3–8 enemies, 3 difficulty levels (`450 / 280 / 180 ms` bot reactions), primary weapon, callsign/squad tag, and unlocked weapon finish.
- **Map — DUZ ZAVODU (~70×50 m)**:
  - **North**: Open salt yard with ~60 m sniper sightline and 2-entrance sniper perches.
  - **Center**: Two-floor conveyor hall with steel skylight lattice, volumetric sunbeams, and animated conveyor belt.
  - **South**: Tight warehouse corridors for close-quarters combat.
  - 6 cross-lane connectors, sightline-shielded team spawns, and coastal sea/silo/crane backdrop.
- **Match Flow**: 3 s respawn delay with 2 s spawn protection (cancels immediately upon firing), final-kill slow motion (`0.8 s` at `0.35×`), and zero-blood glass-visor shatter feedback on headshots.
- **Performance**: Object pooling for tracers, muzzle smoke, brass shells, impact particles, decals, and dust waves; merged static map geometry; separated vendor chunks (`three`, `rapier`, `recast`); `F3` debug overlay with live draw-call budget (`< 150`).

## Controls

| Action | Default Key | Notes |
| --- | --- | --- |
| Move | `W` `A` `S` `D` | |
| Jump | `Space` | Coyote time & input buffer |
| Crouch | `C` | Never bound to `Ctrl` (prevents `Ctrl+W` tab closure) |
| Quiet Walk / Hold Breath | `Shift` | Quiets footsteps; holds breath for `3 s` in `LEYLƏK` scope |
| Fire / Aim (ADS / Zoom) | `LMB` / `RMB` | `LEYLƏK` cycles `4×` / `8×` |
| Reload | `R` | |
| Weapons | `1` `2` `3` `4` `5` | `QARĞI`, `LEYLƏK`, `ÇAXMAQ`, `QARMAQ`, `BURULĞAN` |
| Last Weapon | `Q` | |
| Grenade (`QUMBARA`) | `G` | 1 per life |
| Inspect Weapon | `F` | |
| Scoreboard | `Tab` | Hold to view |
| Pause / Resume | `Esc` | Releases Pointer Lock; click **Davam et** to resume |
| Debug Telemetry | `F3` | FPS, frame time, draw calls (`< 150`), position, bots |

## Weapons & Hit-Zone Multipliers

Hit zones: **Head ×2.5**, **Body ×1.0**, **Leg ×0.8** (base health: 100 HP).

| Weapon | Role | Damage | RPM | Mag | Reload | Special |
| --- | --- | --- | --- | --- | --- | --- |
| **QARĞI** | Bullpup rifle | 26 | 680 | 30 | 2.4 s | 1.5× holo optic, 5 accurate shots, 30-step learnable recoil, fluted barrel & translucent mag |
| **BURULĞAN** | Rapid SMG | 21 | 1080 | 33 | 1.9 s | 1.25× red-dot, 7 accurate shots, flat counter-recoil system, extended stick mag |
| **LEYLƏK** | Bolt sniper | 120 | 40 | 5 | 3.4 s | 4×/8× zoom, 3 s Shift hold breath, pierces 1 thin wall + 1 enemy (×0.85), baffled brake & double shockwave |
| **ÇAXMAQ** | Pistol | 28 | 360 | 12 | 1.5 s | Fast draw backup |
| **QARMAQ** | Melee hook | 55 (100 backstab) | 92 | – | – | Silent kill bonus |
| **QUMBARA** | Grenade | max 110 (5 m) | – | 1 | – | Fuse 2.2 s, bounce physics |

## Kill System, Stars & Ranks

Every kill feeds an **8-point compass star** row (collapsing into a grand star every 10 stars, shattering on death) and an **angled `+XP` callout banner**:

- Ordinary Kill (`+100 XP`, white star): *"Vuruldu!" / "Hədəf düşdü!" / "Təmiz!"*
- Headshot (`+50 XP`, gold star): *"Headshot!"* (always plays before simultaneous events)
- Multi-kills (4 s window): **İkiqat** (`+50 XP`), **Üçqat** (`+100 XP`), **Fırtına** (`+150 XP`)
- Special kills: **Bir gülləyə iki!** (`+150 XP`), **Nişançı!** (`+150 XP`, 3 consecutive headshots), **Səssiz!** (`+75 XP`), **Partladı!** (`+50 XP`), **Qisas!** (`+50 XP`)
- Streaks: **5** (*"Dayandırılmaz!"*, `+200 XP`), **10** (*"Sahilin sahibi!"*, `+500 XP`)
- Announcer Queue: 1 active clip, max 2 queued, drops clips older than `1.5 s`.

**20 Ranks** across 5 tiers (`Yeni Gələn` → `Siqnalçı` → `Dalğıc` → `Sükançı` → `Kapitan`, grades `I–IV`). XP to advance from rank `n` to `n+1`: `800 + 400 × (n − 1)`. Match bonuses: **+300 XP** win, **+100 XP** loss. Advancing unlocks 8 original weapon finishes.

## Custom Announcer Voice Clips (Optional)

The announcer automatically looks for MP3 recordings under `public/voice/<key>.mp3` and seamlessly falls back to browser `speechSynthesis` when a file is absent:

- `vuruldu.mp3`, `hedef_dusdu.mp3`, `temiz.mp3`
- `headshot.mp3`, `ikiqat.mp3`, `ucqat.mp3`, `firtina.mp3`
- `bir_gulleye_iki.mp3`, `nisanci.mp3`, `sessiz.mp3`, `partladi.mp3`, `qisas.mp3`
- `dayandirilmaz.mp3`, `sahilin_sahibi.mp3`, `yeni_rutbe.mp3`

## Project Structure

```text
demir-sahil/
├── src/
│   ├── config/        # All balance numbers, palette, i18n, ranks, storage
│   ├── core/          # Game loop, InputManager, PhysicsWorld, ObjectPool
│   ├── map/           # ProceduralTextures, DuzZavoduBuilder, MapValidator
│   ├── player/        # PlayerController (movement, coyote/buffer, camera kick)
│   ├── ai/            # NavMeshManager, BotEntity, BotManager
│   ├── combat/        # MatchManager, SpawnSelector, GrenadeSystem, types
│   ├── weapons/       # Ballistics, WeaponModels, ViewmodelRig, TracerPool, WeaponSystem
│   ├── progression/   # KillTracker (stars, multi-kills, streaks, revenge)
│   ├── audio/         # AnnouncerQueue, VoiceAnnouncer, SoundEngine (5 channels)
│   ├── ui/            # HudController, RankBadges (20 SVG ranks & 8-pt stars)
│   └── __tests__/     # 12 Vitest suites (incl. balanceAudit.test.ts)
├── ASSETS.md          # Original asset & dependency license ledger
└── vite.config.ts     # Static base './' + vendor chunk splitting
```

## Static Deployment

`vite.config.ts` uses `base: './'`, so the compiled `dist/` directory can be hosted from any root path or subdirectory on **Netlify**, **Vercel**, **Cloudflare Pages**, or **GitHub Pages** without server configuration:

```bash
npm run build
# Upload or publish the contents of dist/
```

## Palette

- Salt White: `#EDE8DC`
- Rust: `#A8482A`
- Sea Teal: `#1F5C63`
- Signal Yellow: `#F2B632`

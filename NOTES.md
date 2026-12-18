# NOTES — Predator Scope (repo `laser-tag-ar`)

Source of truth for decisions. Update on every change.

## Identity
- Name: **Predator Scope** (nod to the Predator targeting view). Personal APK, not for the Play Store as-is.
- Package name: `com.gnotesamsung7.predatorscope` — do not change (changing it forces an uninstall and deletes saved data).
- Version: one place only, `www/js/config.js` → `VERSION`. Gradle reads it for `versionName`; `versionCode` = Actions run number.
- Download link (QR): `https://github.com/gnotesamsung7-hue/laser-tag-ar/releases/latest/download/laser-tag-ar.apk`

## Build
- GitHub Actions only (`.github/workflows/build.yml`), Gradle 8.9, AGP 8.7.3, JDK 17, compileSdk/targetSdk 35, minSdk 26.
- No Gradle wrapper in the repo; the workflow installs Gradle 8.9.
- `www/` is copied into the APK at build time (`copyWww` task) and served from `https://appassets.androidplatform.net/assets/www/` by `WebViewAssetLoader` (secure origin → camera, mic, WebRTC, ES modules work).
- Secrets (GitHub → Settings → Secrets and variables → Actions): `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`. Keystore backup lives in `Documents\Secrets\laser-tag-ar\` on the personal laptop + USB.

## How the game works
- `js/scene.js`: one WebGL renderer. Menu = infinite grid (fract() lines, offset wraps by one cell) + 3-layer particles (z wraps in shader with fades) + Colossus hologram.
- `js/game.js`: camera feed behind a transparent WebGL canvas. Gyro → camera via DeviceOrientationControls math; recenter sets yaw offset. No gyro → drag to look.
- Bots are procedural (`js/models.js`), 1 unit tall, scaled to real size: Mite 0.06 m, Wasp 0.3, Hound 0.9, Trooper 2, Brute 4.5, Colossus 16 m (5 floor bands). Hits are ray vs. sphere lists (`HIT`), with a small aim assist (~0.75°).
- Waves: 4 + 2n bots; Colossus every 5th wave. Shield 100, +25 per cleared wave.
- Hits: each hit queued and written to IndexedDB `predator-scope/hits` in batches. Totals also in `localStorage['ps.progress']`.
- Co-op: WebRTC data channel, no STUN/TURN. SDP squeezed to `PS1|O|ufrag|pwd|fp|ip,port;…` (~100 chars) for QR. Host is authoritative (AI, HP, shield), sends snapshots at 10 Hz; guest sends hits (`h`), shot-downs (`pd`), beam fx. Shared shield; points per phone.
- Neon theme: hue 15–285 (orange → purple). Accent ink is auto-adjusted for WCAG AA; enemies use the complementary hue.

## People detection + PvP (v1.1.0)
- `js/people.js` lazy-loads `vendor/human/human.esm.js` (Human 3.3.6, MIT, tfjs WebGL inside) with only `blazeface` (faces) and `centernet` (objects → "person") models in `vendor/human/models/` (~6.7 MB total). No network use.
- Solo/co-op: faces only, 4 Hz. Real people → green FRIENDLY box; trigger is blocked while the crosshair is on one; hunter mode skips bots behind a person.
- PvP: faces + person boxes, 8 Hz. Hit area = face ×1.3 plus top 60% of the body box. Shirt color = 24×24 sample under the face (or chest of the body box), hue vote among red 0°, yellow 52°, green 125°, blue 215° (±28°, needs 18% of pixels, saturation ≥ 0.35). Orange reads as red.
- PvP net: host keeps one `Link` per guest (QR pairing per guest, max 3 players). Host is authoritative: health 100, `pvp` damage per weapon (config.js), tag-out → back in 5 s, 5-minute clock, state broadcast at 4 Hz (`pst`), events (`ev`), end (`pend`). Guests send `tag {to,d,w}`. Most tag-outs wins (+200 points).
- PvP hits are stored with `bot: 'player'`, `mode: 'pvp'`, `color`. Progress: `pvpTags`, `pvpOuts`, `pvpWins`, `pvpMatches`.
- Nothing from the camera is stored or sent; only boxes live in memory for the current frame.

## Room mapping with ARCore (v1.2.0)
- Native: `ArLayer.java` (ARCore session, plane finding horizontal + vertical, camera drawn by `BackgroundRenderer.java` on a GLSurfaceView behind the transparent WebView) + ML Kit face detection (bundled model, offline) on the ARCore CPU image at 4 Hz.
- Bridge: `PSAndroid.arStatus()` → supported/unsupported/unknown; `PSAndroid.arStart()` → answer comes back as `PS_AR.status('ok'|'install'|'denied'|'error')`; `PSAndroid.arStop()`. The app calls `PS_AR.frame({tr, v, p, pl})` at ~30 Hz (planes every 0.5 s) and `PS_AR.faces([[x,y,w,h]])` (screen 0..1).
- Web side: `js/ar.js` (bridge) + "room mapping" block in `js/game.js`. Camera = inverse ARCore view matrix + ARCore projection. Game floor stays y = 0: everything is shifted by the lowest big floor plane at least 0.6 m below the phone (`ROOM.ground`); before that, phone height is assumed 1.45 m. Waves wait for the floor (max 8 s).
- Walls: invisible depth-only meshes hide bots behind them; ray-vs-rectangle `rayWall()` stops player shots, enemy shots and enemy line of sight. Colossus draws with depthTest off and ignores walls.
- Cover: 60% of troopers/brutes near a wall hide 0.8 m behind it and step past its edge to shoot. Wall bursts: 35% of hounds/troopers spawn out of a nearby wall with a crack effect.
- PvP never starts ARCore. Co-op: each phone maps its own room; the host's walls decide hiding and spawns.
- Manifest: ARCore "optional" + `android.hardware.camera.ar` not required, so every phone can install.
- CI: a `check` job builds a debug APK on every push without secrets and turns compiler errors into annotations (readable via the public GitHub API).

## v1.3.0: models, printed markers, drones, simulator
- **3D models:** `tools/make_models.py` (bpy 5.x) builds `www/models/{mite,wasp,hound,trooper,brute,colossus,drone,rift}.glb` (2–10k triangles each, 1.1 MB total) plus `.blend` files and previews in `assets/models/`. Bots are 1 unit tall, face +Z; animated parts are named `leg*`, `arm*`, `rotor*`, `eye*`. Materials: Armor/Plate (lit), Neon/Wing/Eye/Core (recolored by the game). If a .glb fails to load, the old block shapes are used. The title hologram uses the Colossus model.
- **Drone model:** Mark's own 3D scan of his own drone, cut from 250k to 8k triangles, real size (153 × 126 × 49 mm), props in the four ducts at (±45, -34/+35) mm, pods `pod_scout`, `pod_guardian`, `pod_striker`. The raw 12.5 MB scan is not in the repo; run `python3 tools/make_models.py <scan.stl>` to rebuild.
- **Markers:** `tools/make_markers.py` → `www/markers/*.png` and `print/*.pdf`. QR version 1 with a full 4-module quiet zone, inside a seeded neon frame (gives ARCore features). Portals 135 mm (QR 70.4 mm), anchor 180 mm (QR 93.8 mm), badges 170 mm (QR 93.8 mm). In-app printing: `www/sheets.html`.
- **Reading markers:** ARCore Augmented Images in the app when mapping (`im` in frame messages). Otherwise `js/markers.js`: BarcodeDetector first (ML Kit via Play services on Android), then jsQR, then ZXing (also on a 1.5× taller copy). Sandbox test: jsQR/ZXing alone read only about half of realistic table views (they fail on strongly tilted markers); the built-in detector is expected to do much better but can't be run here. Camera feed now asks for 1920×1080.
- **Marker pose (web camera):** distance from the QR's angular size, flat-plane assumption for its turn. Needs the gyro to point the camera down at the table for the right height.
- **Portals:** host-only spawning; 60% of non-Colossus spawns come out of a portal (grow from 6% size, rise, drop off tables). Portals sent to the guest in snapshots (`pt`).
- **Co-op anchor:** positions/velocities/beams in snapshots are relative to the anchor (`a:1`) when the host has one; the guest converts with its own anchor. Verified exactly in a two-tab test.
- **PvP badges:** on each shot the game reads a badge inside the targeted person's box (or the middle of the view); badge `P2` = player `p2`. Shirt color is the backup.
- **Drones:** `DRONES` in config.js; `progress.drones[id] = {owned, dmg, rate, range, armor}`; +25% per level. Fixed slots in front of the player, 1.4× real size. They skip targets behind walls or real people; enemy shots passing them hit them (Guardian radius 0.6 m). Down until the next wave. Drone hits are saved as `weapon: 'drone-<id>'` and counted in `progress.droneHits` (not in accuracy).
- **Simulator:** `sim/` MuJoCo files (drone.xml, portal_table.xml, fly_drone.py hover controller, drone.urdf, SIM_STEPS.md). Tested: holds hover height exactly, tilt about 1°, turret sweeps.

## Secret easter egg (not in the user guide)
- Triple-tap the crosshair within 0.9 s → **Hunter mode** for 20 s: three red dots (triangle) around the crosshair, red lock box on the nearest on-screen target (incoming shots first), auto fire at max(weapon rate, 3/s). Then 40 s recharge. Count shows in the Hit Log only after it's found. Hits made in hunter mode are stored with `auto: true`.

## Tested in the sandbox (v1.0.0)
- Headless Chrome with a fake camera: title, game, armory, hit log, theme, studio, share, settings, co-op screens in light and dark; theme survives reload; FX Full/Lite/Off; boot full then quick.
- Hits stored in IndexedDB; easter egg locks and auto-fires; two-tab co-op links via the QR codes and syncs bots, hits and kills.
- QR codes decode to the latest-release URL. Grid loop: frames one loop apart differ by 0.016 (no seam).

## Tested in the sandbox (v1.1.0)
- Human loads offline from the bundle and runs detection on camera frames with no errors (software GPU only, so ~3.6 s per frame there).
- Shirt color classifier on test colors: red, yellow, green, blue correct; gray/white → none; orange → red.
- With made-up detections: solo shots are blocked on a FRIENDLY person and work again when clear.
- Three browser tabs: host paired P2 and P3 by QR, lobby colors synced, match started on all three, tags lowered health on every phone, Titan Breaker tagged out the host, respawn to 100 after 5 s, timer end showed the ranking everywhere, PvP hits saved in the Hit Log.

## Tested in the sandbox (v1.2.0)
- With a stand-in for the app sending a made-up room (floor 1.4 m down, wall 3.5 m ahead): floor locked, wall found, shots blocked behind the wall and landing in front of it, Colossus hit through the wall, wall burst + crack, cover spot behind the wall, enemy line of sight blocked, faces from the app block fire, leaving the hunt turns mapping off, phones without ARCore use the old camera mode.

## Tested in the sandbox (v1.3.0)
- Blender models export, load in the game (lit, recolored), and the hologram uses the Colossus model.
- Web-camera portal: fake camera video of the marker on a table → portal opens; the built-in-detector path (stand-in) opens a portal too.
- Bots crawl out (grow), jump off a 75 cm table to the floor. Drones bought and upgraded in the Armory; in game 14 hits in 3 s; Guardian blocked a shot.
- Co-op anchor: guest saw the bot and portal exactly where expected from a different anchor position and turn.
- PvP badge: with no person or shirt detected, the badge alone identified P2 (3 tags).
- MuJoCo: both scenes hover steadily; URDF opens in MuJoCo and parses with yourdfpy.

## Not tested yet
- How well the phone's built-in QR detector and ARCore track the printed markers in real rooms.
- Anything native on a real phone: ARCore camera drawing, tracking, plane quality, ML Kit face boxes lining up with faces, install prompt. Only the build itself is checked by GitHub Actions.
- Spotting real people (no photos of real people were used), shirt colors under real light, detection speed on a phone, and a possible short stall when detection first starts.
- Real phone, gyro feel, real camera FOV match, two-phone Wi-Fi/hotspot play, mic recording on device, the APK build (until Actions is green).

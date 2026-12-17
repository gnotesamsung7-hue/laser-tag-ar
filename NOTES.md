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

## Not tested yet
- Spotting real people (no photos of real people were used), shirt colors under real light, detection speed on a phone, and a possible short stall when detection first starts.
- Real phone, gyro feel, real camera FOV match, two-phone Wi-Fi/hotspot play, mic recording on device, the APK build (until Actions is green).

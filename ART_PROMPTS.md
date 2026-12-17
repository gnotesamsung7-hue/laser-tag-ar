# Predator Scope – Game Art Prompts

Use these with an outside image generator. Every prompt starts with the same style line so all art matches.

**Style line (paste first in every prompt):**
> Neon holographic sci-fi game art, glowing wireframe edges on dark matte armor, orange-to-purple neon accent light, clean flat background, crisp silhouette, no text, no logos, original design.

After you add images, open `www/js/config.js` and set `ART = { weapons: true, bots: true }`. Until then the game uses its built-in drawings.

## App icon

| File | Size | Prompt |
|---|---|---|
| `android/app/src/main/res/` (replace the vector icon, optional) | 512×512 PNG | Style line + "App icon: a round targeting scope with a thin crosshair, three small red dots in a triangle in the center, deep black background, centered with wide margin." |

## Weapons (Armory cards)

Save in `www/img/weapons/`. Square PNG, 256×256, transparent background, weapon pointing right.

| File | Prompt |
|---|---|
| `pulse.png` | Style line + "Compact futuristic laser pistol, single glowing barrel." |
| `twin.png` | Style line + "Laser pistol with two stacked parallel barrels." |
| `smg.png` | Style line + "Short plasma submachine gun with a glowing ammo cell." |
| `scatter.png` | Style line + "Wide-mouthed energy shotgun with a fan-shaped emitter." |
| `rail.png` | Style line + "Long slim rail rifle with magnetic coil rings along the barrel." |
| `nova.png` | Style line + "Heavy shoulder cannon with a round glowing energy orb at the muzzle." |
| `titan.png` | Style line + "Massive two-handed beam cannon with armored plates, built to break giant robots." |

## Bots (Hit Log icons)

Save in `www/img/bots/`. Square PNG, 128×128, transparent background, front view.

| File | Prompt |
|---|---|
| `mite.png` | Style line + "Tiny spiky spherical robot bug with one glowing eye." |
| `wasp.png` | Style line + "Small flying drone robot with two ring rotors and a visor eye." |
| `hound.png` | Style line + "Four-legged robot hound with a boxy head and glowing eye slit." |
| `trooper.png` | Style line + "Human-sized robot soldier with a visor and an arm blaster." |
| `brute.png` | Style line + "Wide heavy robot with huge fists and two shoulder cannons." |
| `colossus.png` | Style line + "Giant walking mech the height of a 5-story building, torso with five horizontal floor bands, one glowing eye bar, arm cannons." |

## Backgrounds and screens (optional)

| File | Size | Prompt |
|---|---|---|
| `www/img/title-bg.png` | 1080×1920 | Style line + "Endless dark neon grid floor fading into fog at a glowing horizon, a faint giant robot silhouette far away." |
| `www/img/armory-bg.png` | 1080×1920 | Style line + "Dark weapons rack wall with soft neon strip lights, empty center." |
| `www/img/hunter-mode.png` | 1024×1024 | Style line + "Three bright red laser dots in a triangle on a transparent background." |

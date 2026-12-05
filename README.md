# Light Presets

![Foundry Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmikiross87%2Flight-presets%2FHEAD%2Fmodule.json&query=%24.compatibility.verified&prefix=v&label=foundry&color=informational)
![Latest Release](https://img.shields.io/github/v/release/mikiross87/light-presets?label=version)
![Downloads](https://img.shields.io/github/downloads/mikiross87/light-presets/module.zip?label=downloads)
[![CI](https://github.com/mikiross87/light-presets/actions/workflows/ci.yml/badge.svg)](https://github.com/mikiross87/light-presets/actions/workflows/ci.yml)
![License](https://img.shields.io/github/license/mikiross87/light-presets?label=license)

Light presets for the Foundry VTT lighting toolbar — the same workflow the core wall tools give you (solid, terrain, door, …), but for ambient lights.

Pick a preset, then drag on the canvas: every light you draw uses that preset until you pick another. Clicking a preset also switches you to the Light tool if the Select tool was active, so the next drag places a light. The active preset shows an indicator pip, exactly like the wall type buttons, and your choice persists across reloads.

To restyle lights that are already on the scene, select them and Shift-click a preset. Each light takes the preset's whole look: color, animation, intensity, cone angle and darkness activation range, so settings you tuned by hand (luminosity or priority, say) are replaced too. Shift-clicking a darkness preset (Magical Darkness, Smoke Cloud) turns an ordinary light into a darkness source. Each light keeps its position, rotation, size, wall, vision and hidden settings, and elevation. Its size (the larger of its dim and bright radii) becomes the dim radius, as a drag's does, and its bright radius is the preset's ratio of that. Locked lights are skipped, and if no unlocked light is selected you get a warning and nothing changes. Shift-click doesn't change the default for new lights or your active tool, and one Ctrl+Z undoes the whole restyle.

A row per preset would crowd a toolbar column that already holds the core lighting tools, so they sit behind three group buttons — **Flame**, **Atmosphere**, and **Magic** — plus any groups of your own (see [Custom presets](#custom-presets)). Click a group to drill in to its presets; the back arrow at the top collapses it again. A closed group carries the pip when your active preset is one of its members, so you can always see where you are without opening anything.

Requires **Foundry VTT V14** (built on the V14 placeable palette system). System-agnostic.

## Presets

| Preset | Group | Character | Bright core |
|---|---|---|---|
| Candle | Flame | Small warm flame, quick low flicker, fades fast | half of dim |
| Torch | Flame | Classic strong warm flicker | half of dim |
| Lantern | Flame | Warm, steady, gentle flicker | half of dim |
| Bullseye Lantern | Flame | Focused 60° cone — points the way you drag | half of dim |
| Campfire | Flame | Heavy flame animation, deep orange | half of dim |
| Chimney | Flame | Hearth set into a wall — 180° spill that points the way you drag | 25% of dim |
| Lava Glow | Flame | Deep red-orange, slow heavy flame | half of dim |
| Lighthouse | Flame | Warm white beam sweeping around | half of dim |
| Moonlight | Atmosphere | Pale steady blue-white, no animation | dim only |
| Fog Bank | Atmosphere | Grey swirling fog, reads as atmosphere | dim only |
| Fey Lights | Atmosphere | Soft pink fairy shimmer | dim only |
| Ghostly | Atmosphere | Sickly green ghost-light flicker | dim only |
| Starlight | Atmosphere | Single cold star-glint that twinkles | dim only |
| Bioluminescence | Atmosphere | Slow cyan-green glow that swells and fades | dim only |
| Underwater | Atmosphere | Sea-blue rings rippling outward | 25% of dim |
| Swamp Gas | Atmosphere | Drifting yellow-green haze | dim only |
| Magical Glow | Magic | Soft violet pulse | 25% of dim |
| Divine Radiance | Magic | Warm golden sunburst pulse | 25% of dim |
| Arcane Ward | Magic | Cool blue, hexagonal shield pattern | 25% of dim |
| Portal | Magic | Violet inward spiral | 25% of dim |
| Storm | Magic | Blue-white veins of crackling energy | half of dim |
| Alarm Ward | Magic | Red light turning like a warning beacon | half of dim |
| Aura | Magic | Pale golden rings radiating outward from a soft core | 25% of dim |
| Hex | Magic | Sickly green waves | 25% of dim |
| Antimagic Field | Magic | Faint grey-blue lattice | dim only |
| Magical Darkness | Magic | A *darkness source* — carves gloom out of light | half of dim |
| Smoke Cloud | Magic | A *darkness source* — grey haze of thick smoke | half of dim |
| Void | Magic | A *darkness source* — dark rings pulling inward, carving light away | half of dim |

Hover a group for a tooltip listing its presets, or any preset for a tooltip card describing the light and its exact settings (color, animation, intensity, attenuation), using Foundry's own localized animation names.

### Hiding presets

If you only use a few presets, open **Configure Settings → Light Presets → Configure Presets** and untick the ones you don't need. Each group has a toggle for all its presets at once. A group with nothing left disappears from the toolbar, and if only one group is left its presets sit directly in the toolbar, one click away. The choice applies to the whole world, so every GM sees the same toolbar. Lights you've already placed are not affected. If you hide the preset you're currently using, new lights keep using it until you pick another.

### Custom presets

You can save your own lights as presets. Set up a light in the light palette (the window core opens for a light's default settings), then open the ⋮ menu in its header and click **Save as Light Preset**. This is GM only, and it is the only way to author a custom preset (importing a pack brings in presets made elsewhere). Give it a name, a description and an icon, and pick where it goes: Flame, Atmosphere, Magic, or a custom group.

The preset takes the light settings the palette shows, including "constrained by walls" and vision. If exactly one light is selected, it also takes that light's bright-to-dim ratio. Otherwise the bright radius is half of dim, as in core. Saving a copy of an existing preset is allowed, and you get a warning that both will show in the toolbar. Custom presets have the tooltip "Custom preset", and they work like the built-in ones: click to draw, Shift-click to restyle selected lights.

To manage them, open **Configure Settings → Light Presets → Custom Presets**. The window lists your groups and presets:

- **New Group** makes a group of your own, with a name and an icon. It sits in the toolbar next to Flame, Atmosphere and Magic.
- **Edit** changes a preset's name, description, icon, group and bright ratio. Tick the replace option to overwrite its light settings with the light palette's current ones. Edit also renames a group.
- **Delete** removes a preset or group. A group that still has presets can't be deleted: move or delete them first. Lights you've already placed keep their look.

Changes apply right away. Custom presets can be hidden in **Configure Presets** like the built-in ones. The built-in presets can't be edited. To change one, hide it and save your own.

#### Sharing packs

**Export** writes every custom group and preset to `light-presets-<world id>.json`. **Import** reads a file like that into another world. An entry with the same id as one you already have replaces it, so importing an updated pack updates it in place. New entries are added. Entries that aren't valid are skipped and listed in the console (F12). A file that isn't a Light Presets pack changes nothing.

## How it works

- Clicking a preset stores its data in Foundry's core light palette setting (`core.ambientLightPalette`), the V14 mechanism that supplies defaults for newly drawn lights. This is the same pattern core uses for its wall type presets.
- The dim radius always comes from your drag. Core hardcodes bright = ½ × dim during the drag; this module wraps `LightingLayer#_updateDragPreview` so each preset's bright ratio (0, 0.25, or 0.5) applies live in the preview and in the created light. If your palette no longer matches any preset, core behavior is untouched.
- Presets fully specify their light config, so switching presets never inherits leftover values from a previous one.
- A light placed with a preset, or restyled with a Shift-click, records it in `flags["light-presets"].preset`, using the preset's key from the `PRESETS` table (`presetTorch`, `presetFog`, …). Macros and tools like Mass Edit can select by it. The keys are stable across releases; a light changed from its preset before it's placed isn't tagged, and the flag isn't updated if you edit the light in its config sheet afterwards.
- Opening or closing a group rebuilds only the lighting control's own tools and re-renders the toolbar; the other scene controls are never re-prepared. Group buttons resolve their `createData` on read, so core's own pip logic keeps working even when you change the palette from the light config sheet rather than from a preset button.

## Customizing

All presets live in a single table (`PRESETS`) at the top of `scripts/main.js` — color, animation, alpha, attenuation, `brightRatio`, and the `group` the preset belongs to. Add or edit entries and reload. Preset and group names and their tooltip text live in `lang/en.json` under `LIGHTPRESETS.Preset.<key>` and `LIGHTPRESETS.Group.<key>`; add a file for another language and list it under `languages` in `module.json`.

The groups themselves are the `GROUPS` table just above it: a key and a Font Awesome icon, with its name and description in `lang/en.json`. Add a group there and presets can name it; a preset naming a group that doesn't exist is reported in the console and never shown.

## Contributing

Found a problem or want a preset that isn't here? [Open an issue](https://github.com/mikiross87/light-presets/issues/new/choose).
How to add a preset is in [CONTRIBUTING.md](CONTRIBUTING.md); what changed in
each version is in [CHANGELOG.md](CHANGELOG.md), and the release process in
[RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE). This module contains no Foundry VTT source code; it uses the Foundry API under the [Limited License Agreement for Package Development](https://foundryvtt.com/article/license/). Icons are Font Awesome classes bundled with Foundry itself; no icon assets are distributed with this module.

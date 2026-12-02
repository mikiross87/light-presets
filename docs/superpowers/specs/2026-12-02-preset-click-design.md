# Preset click: draw by default, Shift-click to restyle (#74, #52)

## Intent

Two problems with one cause: a preset button does only one thing.

- **#74:** the lighting toolbar opens on the Select tool (core 14.371, `activeTool: "select"`), so "click a preset, then drag" makes a box selection and places nothing.
- **#52:** you can't restyle lights that are already placed with a preset. Core's palette Apply comes close, but it keeps the old bright radius and doesn't update the preset tag.

Success looks like this. A GM who clicks a preset and drags always gets a light. A GM restyling a finished map selects lights, Shift-clicks a preset, and gets exactly what drawing that preset would have produced, at each light's existing size and position. Ctrl+Z reverts it in one step.

## Goals

- Plain click: set the default (as today), and also switch to the Light tool if the Select tool is active.
- Shift-click: restyle every selected, unlocked light with the preset.
- One Ctrl+Z undoes a whole restyle.

## Non-goals

- Changing what a plain click does to selected lights through the open palette. That half-working path goes away, because a plain click now moves to the Light tool.
- Updating the preset tag when a light is edited later through its config sheet.
- Restyling lights on the Tokens or Walls layers, or ambient sounds.

## Anti-goals

- A plain click must never modify lights already placed. Restyling is always an explicit Shift-click.
- Shift-click must not change the default for new lights. It touches only the selected lights.

## Approaches

- **A. The click depends on the moment:** with lights selected, a plain click restyles them; with nothing selected, it switches to drawing. Rejected: selecting lights for another reason and then clicking a preset would silently restyle a finished map.
- **B. Shift-click restyles; a plain click always means "draw with this".** **Chosen** (the user delegated the choice). Predictable, and the cost is discoverability, which the tooltip handles.
- **C. A docs-only fix, with restyling through core's palette Apply.** Rejected: it fixes neither the bright ratio nor the tag, and the trap in #74 stays.

## Design

**Plain click** (`onClickPreset`, `event.shiftKey` false): behaves exactly as today. If `game.activeTool === "select"`, it then activates the `light` tool, so the next drag draws.

**Shift-click** (`event.shiftKey` true):
- Targets: `canvas.lighting.controlled`, minus locked lights (core's palette also leaves those out).
- Per light, one `updateEmbeddedDocuments("AmbientLight", …)` batch:
  - `config`: the preset's full config. `dim` is kept, and `bright = brightRatio × dim`, the same rule as a drag.
  - `angle` comes from the preset, so a cone preset on a 360° light becomes a cone facing the light's current `rotation`, and a 360° preset removes a cone. Rotation is kept.
  - `flags["light-presets"].preset` is set to the preset key.
  - Position, rotation, `walls`, `vision`, `hidden` and elevation/levels are the light's own placement choices and are kept.
- No selection, or only locked lights: a warning notification, and nothing changes.
- The default palette setting and the active tool are left alone.

**Undo:** one update call makes one undo entry (core `storeHistory("update")`, flags included), so Ctrl+Z reverts every light at once.

**Text:** the `PresetHint` tooltip line gains the Shift-click instruction. README "how it works" and a CHANGELOG `[Unreleased]` entry describe both behaviours.

## Left to the builder

- Exact notification and tooltip wording (en.json only).
- Whether the restyle helper reuses `REGISTERED` entries directly (expected) or goes through `createData`.
- Test shape in `tools/presets.test.mjs` against the existing Foundry stubs, plus an in-game check on 14.371.

# Preset Click Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A plain preset click always leads to drawing (#74), and a Shift-click restyles the selected lights with the preset (#52).

**Architecture:** Everything changes in `onClickPreset` in `scripts/main.js`. A plain click keeps today's palette write and switches Select → Light. A Shift-click branches to a new `restyleSelected(name)` that does one `updateEmbeddedDocuments` call. Tests extend the existing Foundry stubs in `tools/presets.test.mjs`.

**Tech Stack:** Foundry VTT V14 (14.371) module, plain ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-preset-click-design.md`

## Global Constraints

- No build step. `scripts/main.js` stays a single ES module, and `npm test` must stay green.
- Every new string goes in `lang/en.json` under `LIGHTPRESETS.`. The test "every module string comes from lang/en.json, and every entry there is used" enforces it.
- Never bump `module.json` `version`. Player-visible changes get a CHANGELOG `[Unreleased]` line in this PR.
- Commit subjects read as prose (no `feat:` prefixes) and end with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` trailer. Use `git -C /Users/miguelross/Developer/light-presets …` for every state-changing git command; a hook blocks bare `git commit`.
- Core APIs, as read in the 14.371 source:
  - `ui.controls.activate({ tool: "light" })` switches tools.
  - A tool's `onChange` receives `(event, active)`.
  - `canvas.scene.updateEmbeddedDocuments("AmbientLight", updates)` stores one undo entry for the batch.
  - Locked lights have `document.locked === true`.

**User decisions (already made):**
- Approach B. "Shift-click restyles; plain click always means 'draw with this'". The user delegated the pick ("you decide") and approved the design ("ok").
- A plain click never modifies placed lights, and a Shift-click never changes the default palette or the active tool.
- A restyle keeps each light's position, rotation, `dim`, `walls`, `vision`, `hidden` and elevation/levels. It sets the full preset config (angle included), `bright = brightRatio × dim`, and `flags["light-presets"].preset`.

## Review Focus

1. A **darkness preset Shift-clicked onto an ordinary light** (or the reverse) should flip `negative` along with the rest of the config. Task 2's darkness test pins this.
2. A **selection that mixes locked and unlocked lights** should restyle only the unlocked ones, with no warning. Task 2's mixed-selection test pins this.
3. A **Shift-click while the Select tool is active** (the normal state for restyling) must not switch to the Light tool, or it would drop the selection. Task 2's "leaves palette and tool alone" test pins this.
4. A **light with `dim` 0** should get bright 0, with no NaN. Task 2's mixed-selection test includes a dim-0 light.
5. **One Ctrl+Z after a restyle** should revert every light. This can't be stubbed, so Task 4 checks it in game.

---

### Task 1: Plain click switches Select → Light (#74)

**Goal:** Clicking a preset while the Select tool is active also activates the Light tool, so the next drag places a light.

**Files:**
- Modify: `scripts/main.js` (`onClickPreset`, ~line 287)
- Test: `tools/presets.test.mjs`

**Acceptance Criteria:**
- [ ] With `game.activeTool === "select"`, a plain preset click writes the palette as before and calls `ui.controls.activate({ tool: "light" })` once.
- [ ] With `game.activeTool === "light"`, a plain click does not call `ui.controls.activate`.
- [ ] All existing tests still pass.

**Verify:** `npm test` → all pass, including the two new tests.

**Steps:**

- [ ] **Step 1: Make the stubs able to drive a click.** In `loadPresetTools`:
  - Change the settings stub's `set` to `registered[key]?.onChange?.(value)` (core keys like `ambientLightPalette` aren't registered by the module).
  - Give `globalThis.ui.controls` a `tools` getter returning `lighting.tools`, and an `activate(options)` that pushes `options` onto a file-level `activations` array.
  - Set `globalThis.game.activeTool = "select"`.
  - Add a helper `clickPreset(lighting, name, { shiftKey = false } = {})` that opens the preset's group, calls `lighting.tools[name].onChange({ shiftKey, target: { closest: () => ({ dataset: { tool: name } }) } }, true)`, and returns its result (await it).

- [ ] **Step 2: Write the failing tests**

```js
test("a preset click on the Select tool switches to the Light tool", async () => {
  const { lighting } = await loadPresetTools();
  activations.length = 0; game.activeTool = "select";
  await clickPreset(lighting, "presetTorch");
  assert.deepEqual(activations, [{ tool: "light" }]);
  assert.deepEqual(game.settings.get("core", "ambientLightPalette"), lighting.tools.presetTorch.createData);
});
```

```js
test("a preset click on the Light tool leaves the tool alone", async () => {
  const { lighting } = await loadPresetTools();
  activations.length = 0; game.activeTool = "light";
  await clickPreset(lighting, "presetTorch");
  assert.deepEqual(activations, []);
});
```

- [ ] **Step 3: Run and see them fail.** `npm test` → the first new test fails (`activations` is empty).

- [ ] **Step 4: Implement.** In `onClickPreset`, after the existing `ui.placeablesPalette?.render(...)` line, add `if ( game.activeTool === "select" ) ui.controls.activate({ tool: "light" });`. Update the function's doc comment: it mirrors core's wall preset click, plus a switch to the Light tool, because the lighting toolbar opens on Select (#74).

- [ ] **Step 5: Run.** `npm test` → all pass.

- [ ] **Step 6: Commit.** `git -C … add scripts/main.js tools/presets.test.mjs` with a commit titled "Switch to the Light tool when a preset is clicked on the Select tool".

---

### Task 2: Shift-click restyles the selected lights (#52)

**Goal:** A Shift-click on a preset applies it to every selected, unlocked light in one update. With nothing to restyle it warns and changes nothing.

**Files:**
- Modify: `scripts/main.js` (`onClickPreset` plus a new `restyleSelected`)
- Modify: `lang/en.json` (add `LIGHTPRESETS.Notify.NoLightsSelected`)
- Test: `tools/presets.test.mjs`

**Acceptance Criteria:**
- [ ] A Shift-click calls `canvas.scene.updateEmbeddedDocuments("AmbientLight", updates)` exactly once. It includes one update per unlocked selected light, and each update has `_id`, `config`, and `flags: { "light-presets": { preset: <key> } }`.
- [ ] Each update's `config` equals the preset's full config, except `dim` is the light's own value and `bright = brightRatio × dim`.
- [ ] No update touches `x`, `y`, `rotation`, `walls`, `vision`, `hidden`, `elevation` or `levels`.
- [ ] With no selection, or only locked lights: `ui.notifications.warn` is called once with the localized `Notify.NoLightsSelected`, and there's no update.
- [ ] A Shift-click doesn't write the palette setting and doesn't call `ui.controls.activate`, even on the Select tool.

**Verify:** `npm test` → all pass.

**Steps:**

- [ ] **Step 1: Extend the stubs.**
  - `globalThis.canvas = { lighting: { controlled: [] }, scene: { updateEmbeddedDocuments: async (type, updates) => { sceneUpdates.push({ type, updates }); } } }`, with `sceneUpdates` a file-level array.
  - `ui.notifications = { warn: msg => warnings.push(msg) }`, with `warnings` a file-level array.
  - A light stub helper: `light(id, dim, { locked = false } = {}) => ({ document: { id, locked, config: { dim } } })`.

- [ ] **Step 2: Write the failing tests**

```js
test("Shift-click restyles every selected unlocked light in one update", async () => {
  const { lighting } = await loadPresetTools();
  sceneUpdates.length = 0; warnings.length = 0;
  canvas.lighting.controlled = [light("a", 20), light("b", 0), light("c", 40, { locked: true })];
  await clickPreset(lighting, "presetChimney", { shiftKey: true });
  assert.equal(sceneUpdates.length, 1);
  const { type, updates } = sceneUpdates[0];
  assert.equal(type, "AmbientLight");
  assert.deepEqual(updates.map(u => u._id), ["a", "b"]);
  assert.equal(updates[0].config.dim, 20);
  assert.equal(updates[0].config.bright, 5);    // Chimney ratio 0.25
  assert.equal(updates[0].config.angle, 180);
  assert.equal(updates[1].config.bright, 0);    // dim 0 → bright 0
  assert.deepEqual(updates[0].flags, { "light-presets": { preset: "presetChimney" } });
  for ( const u of updates ) assert.deepEqual(Object.keys(u).sort(), ["_id", "config", "flags"]);
  assert.deepEqual(warnings, []);
});

test("Shift-click with a dim-only preset gives bright 0", async () => { /* presetFog on dim 30 → bright 0, animation.type "fog" */ });

test("Shift-click a darkness preset turns a light into a darkness source", async () => { /* presetDarkness → config.negative === true */ });

test("Shift-click with nothing to restyle warns and changes nothing", async () => {
  // run twice: controlled = [] and controlled = [light("x", 10, { locked: true })]
  // each: sceneUpdates stays empty, warnings has exactly one entry equal to the en.json Notify.NoLightsSelected text
});

test("Shift-click leaves the palette and the tool alone", async () => {
  // game.activeTool = "select"; a palette value set beforehand stays identical; activations stays []
});
```

The commented tests must be written out with real assertions, as the first one is.

- [ ] **Step 3: Run and see them fail.** `npm test` → the new tests fail (no update is recorded, and the palette gets written).

- [ ] **Step 4: Implement.**
  - `async function restyleSelected(name)` in `scripts/main.js`. It reads `REGISTERED.get(name)` for `config` and `brightRatio`, targets `canvas.lighting.controlled` filtered on `!light.document.locked`, warns with `t("Notify.NoLightsSelected")` and returns when nothing is left, and otherwise makes one `canvas.scene.updateEmbeddedDocuments("AmbientLight", updates)` call. Build each update's `config` with `foundry.utils.mergeObject(config, { dim, bright: dim * brightRatio }, { inplace: false })`.
  - In `onClickPreset`, branch first: `if ( event.shiftKey ) return restyleSelected(tool);`.
  - `lang/en.json`: `"Notify": { "NoLightsSelected": "Select one or more unlocked lights, then Shift-click a preset to restyle them." }` under `LIGHTPRESETS`.

- [ ] **Step 5: Run.** `npm test` → all pass.

- [ ] **Step 6: Commit.** Add `scripts/main.js`, `lang/en.json` and `tools/presets.test.mjs`, with a commit titled "Restyle the selected lights with a preset on Shift-click".

---

### Task 3: Tooltip, README and CHANGELOG

**Goal:** GMs can find out about Shift-click from the tooltip and the README, and the release notes describe both changes.

**Files:**
- Modify: `lang/en.json` (`LIGHTPRESETS.Toolclip.PresetHint`)
- Modify: `tools/toolbar-en.snapshot.json`
- Modify: `README.md` (usage paragraph near line 11, plus "How it works")
- Modify: `CHANGELOG.md` (`[Unreleased]`)

**Acceptance Criteria:**
- [ ] `PresetHint` reads exactly: `Click to make this the default for new lights, then drag on the canvas to place one. Shift-click to restyle the selected lights.`
- [ ] The snapshot test passes against the regenerated snapshot, and the only diff is that string.
- [ ] README says that clicking a preset switches to the Light tool, and describes Shift-click: it keeps each light's size, position and rotation, sets bright from the ratio, tags the light, skips locked lights, and one Ctrl+Z undoes it. The flag bullet no longer says the flag is only set when a light is placed; it says the flag is also set on restyle.
- [ ] CHANGELOG `[Unreleased]` has `### Added` (Shift-click restyle, `(#52)`) and `### Fixed` (clicking a preset on the Select tool now leads to drawing, `(#74)`), written for GMs.

**Verify:** `npm test` → all pass. `git -C … diff --stat` shows only these four files.

**Steps:**

- [ ] **Step 1:** Update `PresetHint` in `lang/en.json`. Then replace every occurrence of the old string in `tools/toolbar-en.snapshot.json` with the new one (one per preset tool).
- [ ] **Step 2:** `npm test` → snapshot passes.
- [ ] **Step 3:** Edit the README and CHANGELOG as the criteria say. Keep the README's existing voice.
- [ ] **Step 4: Commit.** Use a commit titled "Document Shift-click restyling and the switch to the Light tool".

---

### Task 4: In-game check on Foundry 14.371

**Goal:** Confirm both behaviours in a real 14.371 world with dnd5e 6.1.2, including what the stubs can't reach (undo, the real click events).

**Files:** none. This produces evidence only.

**Acceptance Criteria:**
- [ ] Opening lighting (Select active) → open Flame → click Torch → dragging on the canvas creates a light tagged `presetTorch`, and `game.activeTool` is `"light"` after the click.
- [ ] Selecting two placed lights (one locked) → Shift-click Fog → only the unlocked light changes. It ends with animation `fog`, bright 0, its original dim/x/y/rotation, and the flag `presetFog`. The active tool stays `select`, and `core.ambientLightPalette` is unchanged.
- [ ] One `canvas.lighting.undoHistory()` (Ctrl+Z) restores the restyled light's previous config and flag.
- [ ] A Shift-click with nothing selected shows the warning.
- [ ] The browser console has zero errors.

**Verify:** captured Playwright `evaluate` output for each criterion, plus `browser_console_messages` at level error → 0.

**Steps:**

- [ ] **Step 1:** Follow the headless recipe in the user's `foundry-dev-loop` memory: a scratch dataPath under the session scratchpad, port 30001, the module symlinked to the repo, and dnd5e symlinked. This updates the dnd5e compendia on disk, which already happened once this session.
- [ ] **Step 2:** Run the criteria above with real mouse clicks, Shift held through `page.keyboard.down("Shift")` for the Shift-click, and record each result.
- [ ] **Step 3:** Stop the server by PID, and delete the scratch dataPath (it holds the license copy) and the repo's `.playwright-mcp/`.

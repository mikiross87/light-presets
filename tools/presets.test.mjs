import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

// Animation keys of CONFIG.Canvas.lightAnimations and CONFIG.Canvas.darknessAnimations
// in Foundry V14 (build 14.369). Core resolves a source's animation with
// `ANIMATIONS[type] || {}`, so a key missing here places a light that silently never animates.
const LIGHT_ANIMATIONS = [
  "flame", "torch", "revolving", "siren", "pulse", "reactivepulse", "chroma", "wave", "fog",
  "sunburst", "dome", "emanation", "hexa", "ghost", "energy", "vortex", "witchwave",
  "rainbowswirl", "radialrainbow", "fairy", "grid", "starlight", "smokepatch"
];
const DARKNESS_ANIMATIONS = ["magicalGloom", "roiling", "hole", "denseSmoke"];

function mergeObject(base, overrides, { inplace = true } = {}) {
  const out = inplace ? base : structuredClone(base);
  for ( const [key, value] of Object.entries(overrides) ) {
    const isObject = value && (typeof value === "object") && !Array.isArray(value);
    out[key] = isObject && out[key] && (typeof out[key] === "object") ? mergeObject(out[key], value, { inplace }) : value;
  }
  return out;
}

function diffObject(original, other) {
  const diff = {};
  for ( const [key, value] of Object.entries(other) ) {
    const isObject = value && (typeof value === "object") && !Array.isArray(value);
    if ( isObject && original[key] && (typeof original[key] === "object") ) {
      const inner = diffObject(original[key], value);
      if ( Object.keys(inner).length ) diff[key] = inner;
    }
    else if ( original[key] !== value ) diff[key] = value;
  }
  return diff;
}

const EN_PATH = new URL("../lang/en.json", import.meta.url);

/** Flatten nested translation JSON to dotted keys, as Foundry does. */
function flatten(obj, prefix = "") {
  return Object.entries(obj).reduce((out, [k, v]) => (v && typeof v === "object")
    ? Object.assign(out, flatten(v, `${prefix}${k}.`)) : Object.assign(out, { [`${prefix}${k}`]: v }), {});
}

const requestedKeys = new Set();

function i18nStub() {
  const table = existsSync(EN_PATH) ? flatten(JSON.parse(readFileSync(EN_PATH, "utf8"))) : {};
  const localize = key => { requestedKeys.add(key); return table[key] ?? key; };
  // Same substitution rule as Foundry's Localization#format: {name} → data.name.
  const format = (key, data = {}) => localize(key).replace(/{(\w+)}/g, (m, k) => (k in data ? String(data[k]) : m));
  // Foundry's Localization#getListFormatter, in English.
  const getListFormatter = ({ style = "long", type = "conjunction" } = {}) => new Intl.ListFormat("en", { style, type });
  return { localize, format, getListFormatter };
}

// Shared across calls: main.js is imported once per process, so its Hooks.on registrations
// land here on the first call only.
const hooks = {};
// Options of every ui.controls.activate call, and the toolbar of the last load, whose open
// group (module state in main.js) clickPreset may leave behind.
const activations = [];
// Updates sent to the scene and warnings shown, reset on every load.
const sceneUpdates = [];
const warnings = [];
let lastLighting;

/** Load scripts/main.js against minimal Foundry stubs and return every preset tool, group by group. */
async function loadPresetTools() {
  // Close a group a previous test left open (module state), while its stubs are still in place.
  lastLighting?.tools.lightPresetBack?.onChange();
  globalThis.Hooks = { on: (name, fn) => hooks[name] = fn, once: (name, fn) => hooks[name] = fn };
  globalThis.foundry = {
    utils: {
      mergeObject, deepClone: structuredClone, diffObject, isEmpty: obj => !Object.keys(obj).length,
      // Core's escapeHTML handles exactly these five characters.
      escapeHTML: value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#x27;" })[c])
    },
    canvas: { layers: { LightingLayer: class { _updateDragPreview() {} } } },
    applications: {
      api: { ApplicationV2: class {} },
      sheets: { palette: { AmbientLightPalette: { SETTING_KEY: "ambientLightPalette", isActivePreset: () => false } } }
    }
  };
  const labelled = keys => Object.fromEntries(keys.map(key => [key, { label: key }]));
  globalThis.CONFIG = {
    Canvas: { lightAnimations: labelled(LIGHT_ANIMATIONS), darknessAnimations: labelled(DARKNESS_ANIMATIONS) }
  };
  // Foundry's ClientSettings, enough for main.js: register/registerMenu/get/set, with set
  // firing onChange like a world setting does on every client.
  const registered = {};
  const values = new Map();
  const menus = {};
  globalThis.game = {
    i18n: i18nStub(),
    settings: {
      register: (namespace, key, data) => registered[key] = data,
      registerMenu: (namespace, key, data) => {
        // Core's config-category.hbs localizes these when it draws the menu button.
        for ( const field of ["name", "label", "hint"] ) if ( data[field] ) game.i18n.localize(data[field]);
        menus[key] = data;
      },
      get: (namespace, key) => values.has(key) ? values.get(key) : registered[key].default,
      set: async (namespace, key, value) => {
        values.set(key, value);
        registered[key]?.onChange?.(value);
        return value;
      }
    }
  };
  const lighting = { tools: {} };
  globalThis.ui = {
    controls: {
      controls: { lighting },
      // Read at call time: toolbarText() swaps in a fresh lighting object.
      get tools() { return this.controls.lighting.tools; },
      activate: options => activations.push(options),
      render() {}
    }
  };
  globalThis.game.activeTool = "select";
  activations.length = sceneUpdates.length = warnings.length = 0;
  globalThis.canvas = {
    lighting: { controlled: [] },
    scene: { updateEmbeddedDocuments: async (type, updates) => { sceneUpdates.push({ type, updates }); } }
  };
  globalThis.ui.notifications = { warn: message => warnings.push(message) };
  await import("../scripts/main.js");

  lastLighting = lighting;
  hooks.init();
  hooks.getSceneControlButtons({ lighting });
  const groups = Object.values(lighting.tools);
  const presets = [];
  for ( const group of groups ) {
    group.onChange();
    presets.push(...Object.values(lighting.tools).filter(t => t.createData && !groups.includes(t)));
  }
  // Collapse back to the group buttons: main.js keeps the open group in module state, and
  // the next call should start from the top level as a fresh toolbar does.
  lighting.tools.lightPresetBack.onChange();
  return { presets, hooks, lighting, menus };
}

/** Click a preset's button as core does: open its group if needed, then fire the tool's onChange. */
async function clickPreset(lighting, name, { shiftKey = false } = {}) {
  if ( !lighting.tools[name] ) {
    for ( const group of Object.values(lighting.tools) ) {
      group.onChange();
      if ( lighting.tools[name] ) break;
    }
  }
  const target = { closest: () => ({ dataset: { tool: name } }) };
  return await lighting.tools[name].onChange({ shiftKey, target }, true);
}

test("every preset's animation is one V14 defines for its kind of source", async () => {
  const { presets } = await loadPresetTools();
  assert.equal(presets.length, 28);
  for ( const { title, createData: { config } } of presets ) {
    const { type } = config.animation;
    if ( type === null ) continue;
    const known = config.negative ? DARKNESS_ANIMATIONS : LIGHT_ANIMATIONS;
    assert.ok(known.includes(type), `${title}: "${type}" is not a V14 ${config.negative ? "darkness" : "light"} animation`);
  }
});

test("every placed light matching a preset records it in its flags", async () => {
  const { presets, hooks } = await loadPresetTools();
  const createLight = source => {
    const updates = [];
    hooks.preCreateAmbientLight({ _source: source, updateSource: u => updates.push(u) });
    return updates;
  };

  // Each preset must be recognised as itself, which also fails if two presets share createData.
  for ( const { name, createData } of presets ) {
    assert.deepEqual(createLight(structuredClone(createData)), [{ "flags.light-presets.preset": name }], name);
  }

  const torch = presets.find(p => p.name === "presetTorch");
  const placed = structuredClone(torch.createData);
  placed.config = { ...placed.config, dim: 40, bright: 20 };
  assert.deepEqual(createLight({ x: 100, y: 100, ...placed }), [{ "flags.light-presets.preset": "presetTorch" }]);

  placed.config = { ...placed.config, color: "#123456" };
  assert.deepEqual(createLight(placed), []);
});

/** Title and toolclip of every tool the module builds, top level first, then each group opened. */
async function toolbarText() {
  const { hooks } = await loadPresetTools();
  const lighting = { tools: {} };
  globalThis.ui.controls.controls.lighting = lighting;
  hooks.getSceneControlButtons({ lighting });
  const text = tools => Object.values(tools).map(({ name, title, toolclip }) => ({ name, title, toolclip }));
  const out = { top: text(lighting.tools) };
  for ( const group of Object.values(lighting.tools) ) {
    group.onChange();
    out[group.name] = text(lighting.tools);
    lighting.tools.lightPresetBack.onChange();
  }
  return out;
}

test("toolbar text matches the English snapshot", async () => {
  const expected = JSON.parse(readFileSync(new URL("./toolbar-en.snapshot.json", import.meta.url), "utf8"));
  assert.deepEqual(await toolbarText(), expected);
});

test("every module string comes from lang/en.json, and every entry there is used", async () => {
  requestedKeys.clear();
  await toolbarText();
  // The warning is only requested when a Shift-click finds nothing to restyle.
  const { lighting } = await loadPresetTools();
  await clickPreset(lighting, "presetTorch", { shiftKey: true });
  const own = [...requestedKeys].filter(k => k.startsWith("LIGHTPRESETS."));
  assert.ok(own.length, "the module requests no LIGHTPRESETS.* keys");
  const table = existsSync(EN_PATH) ? flatten(JSON.parse(readFileSync(EN_PATH, "utf8"))) : {};
  for ( const key of own ) assert.ok(key in table, `${key} is missing from lang/en.json`);
  for ( const key of Object.keys(table) ) assert.ok(requestedKeys.has(key), `${key} in lang/en.json is never used`);
});

test("cone presets say they aim by drag direction, never by scrolling during the drag", async () => {
  const toolbar = await toolbarText();
  const cones = Object.values(toolbar).flat().filter(t => t.toolclip?.items.some(i => i.heading === "Emission angle"));
  assert.equal(cones.length, 2);
  for ( const { title, toolclip } of cones ) {
    const text = JSON.stringify(toolclip);
    assert.ok(!/scroll while dragging/i.test(text), `${title} still says to scroll while dragging`);
    assert.ok(toolclip.items.some(i => i.heading === "Aim"), `${title} has no Aim line`);
  }
});

test("the presets added for #51 exist with their animations", async () => {
  const { presets } = await loadPresetTools();
  const expected = {
    presetStarlight: "starlight", presetBioluminescence: "pulse", presetUnderwater: "wave",
    presetArcaneWard: "hexa", presetPortal: "vortex", presetStorm: "energy", presetSmoke: "denseSmoke"
  };
  for ( const [name, type] of Object.entries(expected) ) {
    const preset = presets.find(p => p.name === name);
    assert.ok(preset, `${name} is missing`);
    assert.equal(preset.createData.config.animation.type, type, name);
  }
  assert.equal(presets.find(p => p.name === "presetSmoke").createData.config.negative, true);
});

test("the presets added for #71 exist with their animations", async () => {
  const { presets } = await loadPresetTools();
  const expected = {
    presetLighthouse: "revolving", presetSwampGas: "smokepatch", presetAlarmWard: "siren", presetAura: "emanation",
    presetHex: "witchwave", presetAntimagic: "grid", presetVoid: "hole"
  };
  for ( const [name, type] of Object.entries(expected) ) {
    const preset = presets.find(p => p.name === name);
    assert.ok(preset, `${name} is missing`);
    assert.equal(preset.createData.config.animation.type, type, name);
  }
  assert.equal(presets.find(p => p.name === "presetVoid").createData.config.negative, true);

  // Bright radius at dim 40 through the drag-preview wrap. Ratio 1/2 is left to core: no updateSource call at all.
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  const ratios = { presetLighthouse: null, presetSwampGas: 0, presetAntimagic: 0, presetAura: 10, presetHex: 10 };
  try {
    for ( const [name, expectedBright] of Object.entries(ratios) ) {
      const { createData } = presets.find(p => p.name === name);
      let matched = 0;
      Palette.isActivePreset = data => data === createData && ++matched > 0;
      const brights = [];
      const preview = {
        document: { config: { dim: 40 }, updateSource: ({ config }) => brights.push(config.bright) },
        renderFlags: { set() {} },
        initializeLightSource() {}
      };
      foundry.canvas.layers.LightingLayer.prototype._updateDragPreview({ interactionData: { preview } });
      assert.ok(matched > 0, `${name} was never matched as the active preset`);
      assert.deepEqual(brights, expectedBright === null ? [] : [expectedBright], name);
    }
  } finally {
    Palette.isActivePreset = () => false;
  }
});

const FLAME = ["presetCandle", "presetTorch", "presetLantern", "presetBullseye", "presetCampfire", "presetChimney", "presetLava", "presetLighthouse"];
const ATMOSPHERE = ["presetMoonlight", "presetFog", "presetFey", "presetGhostly", "presetStarlight", "presetBioluminescence", "presetUnderwater", "presetSwampGas"];
const MAGIC = ["presetMagical", "presetDivine", "presetArcaneWard", "presetPortal", "presetStorm", "presetAlarmWard", "presetAura", "presetHex", "presetAntimagic", "presetDarkness", "presetSmoke", "presetVoid"];

/** Load the module, then hide presets the way the Configure Presets dialog does. */
async function withHidden(hidden) {
  const env = await loadPresetTools();
  await game.settings.set("light-presets", "hiddenPresets", hidden);
  return env;
}

test("a hidden preset has no button and drops out of its group's list", async () => {
  const { lighting } = await withHidden(["presetTorch"]);
  assert.ok(!lighting.tools.lightPresetGroup_flame.toolclip.items[1].content.includes("Torch"));
  lighting.tools.lightPresetGroup_flame.onChange();
  assert.ok(!("presetTorch" in lighting.tools));
  assert.ok("presetCandle" in lighting.tools);
  lighting.tools.lightPresetBack.onChange();
});

test("a group with every preset hidden has no button", async () => {
  const { lighting } = await withHidden(ATMOSPHERE);
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetGroup_flame", "lightPresetGroup_magic"]);
});

test("with one visible group, its presets sit directly in the column", async () => {
  const { lighting } = await withHidden([...ATMOSPHERE, ...MAGIC]);
  assert.deepEqual(Object.keys(lighting.tools), FLAME);
});

test("with every preset hidden, the module adds no tools", async () => {
  const { lighting } = await withHidden([...FLAME, ...ATMOSPHERE, ...MAGIC]);
  assert.deepEqual(Object.keys(lighting.tools), []);
});

test("an open group whose presets all become hidden collapses to the group buttons", async () => {
  const { lighting } = await loadPresetTools();
  lighting.tools.lightPresetGroup_magic.onChange();
  await game.settings.set("light-presets", "hiddenPresets", MAGIC);
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetGroup_flame", "lightPresetGroup_atmosphere"]);
});

test("a hidden key that matches no preset changes nothing", async () => {
  const expected = JSON.parse(readFileSync(new URL("./toolbar-en.snapshot.json", import.meta.url), "utf8"));
  const { lighting } = await withHidden(["presetGone"]);
  const text = Object.values(lighting.tools).map(({ name, title, toolclip }) => ({ name, title, toolclip }));
  assert.deepEqual(text, expected.top);
});

test("a hidden active preset keeps its bright ratio while dragging", async () => {
  // Take Chimney's createData from its tool before hiding it: the palette match is by identity.
  const { lighting } = await loadPresetTools();
  lighting.tools.lightPresetGroup_flame.onChange();
  const { createData } = lighting.tools.presetChimney;
  lighting.tools.lightPresetBack.onChange();
  await game.settings.set("light-presets", "hiddenPresets", ["presetChimney"]);

  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  Palette.isActivePreset = data => data === createData;
  try {
    let bright;
    const preview = {
      document: { config: { dim: 40 }, updateSource: ({ config }) => bright = config.bright },
      renderFlags: { set() {} },
      initializeLightSource() {}
    };
    foundry.canvas.layers.LightingLayer.prototype._updateDragPreview({ interactionData: { preview } });
    assert.equal(bright, 10);
  } finally {
    Palette.isActivePreset = () => false;
  }
});

test("Configure Presets is a GM-only settings menu", async () => {
  const { menus } = await loadPresetTools();
  assert.equal(menus.presetVisibility?.restricted, true);
  assert.equal(typeof menus.presetVisibility.type, "function");
});

test("saving Configure Presets hides exactly the unchecked presets", async () => {
  const { menus } = await loadPresetTools();
  const { handler } = menus.presetVisibility.type.DEFAULT_OPTIONS.form;
  const inputs = [
    { name: "presetCandle", checked: true },
    { name: "presetTorch", checked: false },
    { name: "presetFog", checked: false }
  ];
  const form = { querySelectorAll: selector => (selector === "input[name]" ? inputs : []) };
  await handler.call({}, new Event("submit"), form, {});
  assert.deepEqual(game.settings.get("light-presets", "hiddenPresets"), ["presetTorch", "presetFog"]);
});

test("the Configure Presets dialog renders one checkbox per preset, unticking only hidden ones", async () => {
  const { menus } = await withHidden(["presetTorch"]);
  const html = await new (menus.presetVisibility.type)()._renderHTML();
  const names = [...html.matchAll(/name="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(names, [...FLAME, ...ATMOSPHERE, ...MAGIC]);
  const unchecked = [...html.matchAll(/<input type="checkbox" name="([^"]+)"([^>]*)>/g)]
    .filter(m => !m[2].includes(" checked")).map(m => m[1]);
  assert.deepEqual(unchecked, ["presetTorch"]);
});

test("a hidden-presets change before the toolbar exists does not throw", async () => {
  // Another GM can save while this client is still loading, before ui.controls is built.
  await loadPresetTools();
  const controls = globalThis.ui.controls;
  globalThis.ui.controls = undefined;
  try {
    await game.settings.set("light-presets", "hiddenPresets", ["presetTorch"]);
  } finally {
    globalThis.ui.controls = controls;
  }
});

test("the Configure Presets dialog escapes translated names", async () => {
  const { menus } = await loadPresetTools();
  const { localize } = game.i18n;
  game.i18n.localize = key => {
    if ( key === "LIGHTPRESETS.Preset.presetTorch.Name" ) return "Torch <b>";
    if ( key === "LIGHTPRESETS.Group.flame.Name" ) return "Flame & Co";
    return localize(key);
  };
  const html = await new (menus.presetVisibility.type)()._renderHTML();
  assert.ok(html.includes("Torch &lt;b&gt;"), "preset name is escaped");
  assert.ok(html.includes("Flame &amp; Co"), "group name is escaped");
  assert.ok(!html.includes("<b>"));
});

test("a preset click on the Select tool switches to the Light tool", async () => {
  const { lighting } = await loadPresetTools();
  activations.length = 0; game.activeTool = "select";
  await clickPreset(lighting, "presetTorch");
  assert.deepEqual(activations, [{ tool: "light" }]);
  assert.deepEqual(game.settings.get("core", "ambientLightPalette"), lighting.tools.presetTorch.createData);
});

test("a preset click on the Light tool leaves the tool alone", async () => {
  const { lighting } = await loadPresetTools();
  activations.length = 0; game.activeTool = "light";
  await clickPreset(lighting, "presetTorch");
  assert.deepEqual(activations, []);
});

/** A selected light as the lighting layer holds it: a placeable with its document. */
const light = (id, dim, { locked = false, bright = 0 } = {}) => ({ document: { id, locked, config: { dim, bright } } });

test("Shift-click keeps a light's size when its bright radius is the larger one", async () => {
  // Core sizes a light by max(dim, bright); a restyle must not shrink or erase it.
  const { lighting } = await loadPresetTools();
  canvas.lighting.controlled = [light("brightOnly", 0, { bright: 30 }), light("brightLarger", 20, { bright: 40 })];
  await clickPreset(lighting, "presetTorch", { shiftKey: true });
  const [brightOnly, brightLarger] = sceneUpdates[0].updates;
  assert.deepEqual([brightOnly.config.dim, brightOnly.config.bright], [30, 15]);
  assert.deepEqual([brightLarger.config.dim, brightLarger.config.bright], [40, 20]);
});

test("Shift-click restyles every selected unlocked light in one update", async () => {
  const { lighting } = await loadPresetTools();
  canvas.lighting.controlled = [light("a", 20), light("b", 0), light("c", 40, { locked: true })];
  lighting.tools.lightPresetGroup_flame.onChange();
  const createDataBefore = structuredClone(lighting.tools.presetChimney.createData);
  await clickPreset(lighting, "presetChimney", { shiftKey: true });
  assert.equal(sceneUpdates.length, 1);
  const { type, updates } = sceneUpdates[0];
  assert.equal(type, "AmbientLight");
  assert.deepEqual(updates.map(u => u._id), ["a", "b"]);
  assert.equal(updates[0].config.dim, 20);
  assert.equal(updates[0].config.bright, 5);    // Chimney ratio 0.25
  assert.equal(updates[0].config.angle, 180);
  assert.equal(updates[1].config.bright, 0);    // dim 0 -> bright 0
  assert.deepEqual(updates[0].config, { ...createDataBefore.config, dim: 20, bright: 5 });
  assert.deepEqual(lighting.tools.presetChimney.createData, createDataBefore);   // the preset is never mutated
  assert.deepEqual(updates[0].flags, { "light-presets": { preset: "presetChimney" } });
  for ( const u of updates ) assert.deepEqual(Object.keys(u).sort(), ["_id", "config", "flags"]);
  assert.deepEqual(warnings, []);
});

test("Shift-click with a dim-only preset gives bright 0", async () => {
  const { lighting } = await loadPresetTools();
  canvas.lighting.controlled = [light("a", 30)];
  await clickPreset(lighting, "presetFog", { shiftKey: true });
  const [update] = sceneUpdates[0].updates;
  assert.equal(update.config.dim, 30);
  assert.equal(update.config.bright, 0);
  assert.equal(update.config.animation.type, "fog");
});

test("Shift-click a darkness preset turns a light into a darkness source", async () => {
  const { lighting } = await loadPresetTools();
  canvas.lighting.controlled = [light("a", 30)];
  await clickPreset(lighting, "presetDarkness", { shiftKey: true });
  const [update] = sceneUpdates[0].updates;
  assert.equal(update.config.negative, true);
  assert.equal(update.config.dim, 30);
  assert.deepEqual(update.flags, { "light-presets": { preset: "presetDarkness" } });
});

test("Shift-click with nothing to restyle warns and changes nothing", async () => {
  const { lighting } = await loadPresetTools();
  const expected = JSON.parse(readFileSync(EN_PATH, "utf8")).LIGHTPRESETS.Notify.NoLightsSelected;
  for ( const controlled of [[], [light("x", 10, { locked: true })]] ) {
    canvas.lighting.controlled = controlled;
    warnings.length = 0;
    await clickPreset(lighting, "presetTorch", { shiftKey: true });
    assert.deepEqual(sceneUpdates, []);
    assert.deepEqual(warnings, [expected]);
  }
});

test("Shift-click leaves the palette and the tool alone", async () => {
  const { lighting } = await loadPresetTools();
  const before = { marker: "before" };
  await game.settings.set("core", "ambientLightPalette", before);
  game.activeTool = "select";
  canvas.lighting.controlled = [light("a", 20)];
  await clickPreset(lighting, "presetTorch", { shiftKey: true });
  assert.equal(game.settings.get("core", "ambientLightPalette"), before);
  assert.deepEqual(activations, []);
});

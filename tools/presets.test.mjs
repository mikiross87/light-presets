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

// How core's LightData casts each field before validating (DataField#clean): ColorField is
// Color.from(value).css, whose parseInt(…, 16) stops at the first non-hex character; numbers go
// through Number(); BooleanField is `value === "true"` for strings. Unknown keys are pruned.
const castNumber = Number;
const castBoolean = value => (typeof value === "string" ? value === "true" : (typeof value === "object" ? false : Boolean(value)));
const castColor = value => {
  if ( (value === null) || (value === undefined) ) return value;
  const hex = parseInt(String(value).replace(/^#/, ""), 16);
  if ( Number.isNaN(hex) ) throw new Error("bad colour");
  return `#${hex.toString(16).padStart(6, "0")}`;
};
const LIGHT_FIELDS = {
  negative: castBoolean, priority: castNumber, alpha: castNumber, angle: castNumber, bright: castNumber,
  color: castColor, coloration: castNumber, dim: castNumber, attenuation: castNumber, luminosity: castNumber,
  saturation: castNumber, contrast: castNumber, shadows: castNumber,
  animation: { type: value => value, speed: castNumber, intensity: castNumber, reverse: castBoolean },
  darkness: { min: castNumber, max: castNumber }
};
function cleanLight(data, fields = LIGHT_FIELDS) {
  const out = {};
  for ( const [key, field] of Object.entries(fields) ) {
    const value = data?.[key];
    if ( typeof field === "object" ) out[key] = cleanLight((value && (typeof value === "object")) ? value : {}, field);
    else if ( value !== undefined ) out[key] = field(value);
  }
  return out;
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
// Custom Presets window: answers DialogV2.wait/confirm give in order, the dialogs opened,
// notifications shown, files offered for download and every setting write. Reset on every load.
const dialogAnswers = [];
const dialogs = [];
const infos = [];
const errorsShown = [];
const savedFiles = [];
const settingWrites = [];

/** Load scripts/main.js against minimal Foundry stubs and return every preset tool, group by group. */
async function loadPresetTools() {
  // Close a group a previous test left open (module state), while its stubs are still in place.
  lastLighting?.tools.lightPresetBack?.onChange();
  globalThis.Hooks = { on: (name, fn) => hooks[name] = fn, once: (name, fn) => hooks[name] = fn };
  globalThis.foundry = {
    utils: {
      mergeObject, deepClone: structuredClone, diffObject, isEmpty: obj => !Object.keys(obj).length,
      // Core's escapeHTML handles exactly these five characters.
      escapeHTML: value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#x27;" })[c]),
      randomID: () => "AbCdEfGh12345678",
      saveDataToFile: (...args) => savedFiles.push(args),
      readTextFromFile: async file => file.text
    },
    canvas: { layers: { LightingLayer: class { _updateDragPreview() {} } } },
    // Core's LightData, cleaning its source like core does for the fields these tests use.
    data: {
      LightData: class {
        constructor(data) { this._source = cleanLight(data); }
        toObject() { return structuredClone(this._source); }
      }
    },
    applications: {
      // Core's registry of open ApplicationV2 windows, by id.
      instances: new Map(),
      api: {
        ApplicationV2: class {},
        // Resolves to the next answer a test queued, as if the GM filled in and submitted the dialog.
        DialogV2: {
          wait: async config => { dialogs.push(config); return dialogAnswers.shift() ?? null; },
          confirm: async config => { dialogs.push(config); return dialogAnswers.shift() ?? null; }
        }
      },
      sheets: {
        palette: {
          AmbientLightPalette: class { static SETTING_KEY = "ambientLightPalette"; static isActivePreset() { return false; } }
        }
      }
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
      get: (namespace, key) => values.has(key) ? values.get(key) : registered[key]?.default,
      set: async (namespace, key, value) => {
        settingWrites.push(key);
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
  globalThis.game.world = { id: "test-world" };
  globalThis.game.user = { isGM: true };
  activations.length = sceneUpdates.length = warnings.length = 0;
  dialogAnswers.length = dialogs.length = infos.length = errorsShown.length = savedFiles.length = 0;
  globalThis.canvas = {
    lighting: { controlled: [] },
    scene: { updateEmbeddedDocuments: async (type, updates) => { sceneUpdates.push({ type, updates }); } }
  };
  globalThis.ui.notifications = {
    warn: message => warnings.push(message),
    info: message => infos.push(message),
    error: message => errorsShown.push(message)
  };
  await import("../scripts/main.js");

  lastLighting = lighting;
  hooks.init();
  // Optional while the setup hook did not exist yet; it also drops a previous test's custom presets.
  hooks.setup?.();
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
async function toolbarText(custom) {
  const { hooks } = custom ? await withCustom(custom) : await loadPresetTools();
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
  // One custom preset, so its "Custom preset" toolclip line is requested too.
  await toolbarText({ groups: [], presets: [customPreset()] });
  // The warning is only requested when a Shift-click finds nothing to restyle.
  const { lighting } = await loadPresetTools();
  await clickPreset(lighting, "presetTorch", { shiftKey: true });
  await driveCustomWindow();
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

/** The custom-data validators, reached through main.js's exports once loadPresetTools() has stubbed Foundry. */
async function customTools() {
  await loadPresetTools();
  return await import("../scripts/main.js");
}

// Stands in for core's LightData check, which these tests do not load: cleans like core, and
// rejects a colour with no leading hex digit.
const stubSchema = config => {
  try {
    return { config: cleanLight({ ...config, dim: 0, bright: 0 }) };
  } catch(err) {
    return { error: err.message };
  }
};
const CUSTOM_GROUP = "custom-k3Jd9aQ2k3Jd9aQ2";
const CUSTOM_ID = "custom-Zp81fLq0Zp81fLq0";
const presetEntry = (overrides = {}) => ({ id: CUSTOM_ID, name: "Neon Sign", group: "flame", brightRatio: 0.25, config: {}, ...overrides });

test("custom data: a valid group round-trips and bad names or ids are rejected", async () => {
  const { validateCustomGroup } = await customTools();
  const group = { id: "custom-k3Jd9aQ2k3Jd9aQ2", name: "Sci-fi", icon: "fa-solid fa-rocket" };
  assert.deepEqual(validateCustomGroup(group), { group });
  for ( const bad of [{ ...group, name: undefined }, { ...group, name: "   " }, { ...group, name: "x".repeat(65) }, { ...group, id: "presetTorch" }] ) {
    assert.ok(validateCustomGroup(bad).errors.length > 0, JSON.stringify(bad));
  }
});

test("custom data: an invalid icon is replaced by the default and the entry is kept", async () => {
  const { validateCustomGroup, validateCustomPreset } = await customTools();
  const icon = 'fa-x" onclick="y';
  assert.equal(validateCustomGroup({ id: "custom-k3Jd9aQ2k3Jd9aQ2", name: "G", icon }).group.icon, "fa-solid fa-layer-group");
  assert.equal(validateCustomPreset(presetEntry({ icon }), new Set(["flame"]), stubSchema).preset.icon, "fa-solid fa-lightbulb");
});

test("custom data: a preset's group must be built-in or a known custom group", async () => {
  const { validateCustomPreset } = await customTools();
  const keys = new Set(["flame", CUSTOM_GROUP]);
  assert.ok(validateCustomPreset(presetEntry(), keys, stubSchema).preset);
  assert.ok(validateCustomPreset(presetEntry({ group: CUSTOM_GROUP }), keys, stubSchema).preset);
  assert.ok(validateCustomPreset(presetEntry({ group: "nope" }), keys, stubSchema).errors.length > 0);
});

test("custom data: brightRatio is a number from 0 to 1", async () => {
  const { validateCustomPreset } = await customTools();
  const keys = new Set(["flame"]);
  for ( const brightRatio of [-0.1, 1.5, NaN, "0.5"] ) {
    assert.ok(validateCustomPreset(presetEntry({ brightRatio }), keys, stubSchema).errors.length > 0, String(brightRatio));
  }
  for ( const brightRatio of [0, 1] ) {
    assert.ok(validateCustomPreset(presetEntry({ brightRatio }), keys, stubSchema).preset, String(brightRatio));
  }
});

test("custom data: animation type must exist for the kind of source", async () => {
  const { validateCustomPreset } = await customTools();
  const keys = new Set(["flame"]);
  const check = (type, negative) => validateCustomPreset(presetEntry({ config: { negative, animation: { type } } }), keys, stubSchema);
  assert.ok(check("torch", false).preset);
  assert.ok(check("magicalGloom", false).errors.length > 0);
  assert.ok(check("magicalGloom", true).preset);
  assert.ok(check("nonsense", false).errors.length > 0);
  assert.ok(check(null, false).preset);
  assert.ok(validateCustomPreset(presetEntry({ config: { color: "#ffffff" } }), keys, stubSchema).preset);
});

test("custom data: the core schema check's message is reported", async () => {
  const { validateCustomPreset } = await customTools();
  const { errors } = validateCustomPreset(presetEntry({ config: { color: "not-a-colour" } }), new Set(["flame"]), stubSchema);
  assert.ok(errors.includes("bad colour"));
});

test("custom data: dim and bright are dropped from the stored config", async () => {
  const { validateCustomPreset } = await customTools();
  const { preset } = validateCustomPreset(presetEntry({ config: { dim: 30, bright: 15, color: "#ffffff" } }), new Set(["flame"]), stubSchema);
  assert.deepEqual(preset.config, { color: "#ffffff" });
  assert.equal(preset.description, "");
});

test("custom data: the config is stored as core cleans it, for only the keys the entry gave", async () => {
  const { validateCustomPreset } = await customTools();
  const config = {
    color: "FF3FA4", alpha: "0.5", negative: "yes", glow: 3, dim: 30,
    animation: { type: "pulse", speed: "6", bogus: 1 }
  };
  const { preset } = validateCustomPreset(presetEntry({ config }), new Set(["flame"]), stubSchema);
  assert.deepEqual(preset.config, { color: "#ff3fa4", alpha: 0.5, negative: false, animation: { type: "pulse", speed: 6 } });
});

test("custom data: markup after a colour's hex digits is not stored", async () => {
  // Core casts before it validates: parseInt stops at "<", so the schema sees a valid #ff3fa4.
  const { validateCustomPreset } = await customTools();
  const color = "#ff3fa4<img src=x onerror=alert(1)>";
  const { preset } = validateCustomPreset(presetEntry({ config: { color } }), new Set(["flame"]), stubSchema);
  assert.equal(preset.config.color, "#ff3fa4");
});

test("custom data: walls and vision default to true and false and must be booleans", async () => {
  const { validateCustomPreset } = await customTools();
  const keys = new Set(["flame"]);
  const { preset } = validateCustomPreset(presetEntry(), keys, stubSchema);
  assert.equal(preset.walls, true);
  assert.equal(preset.vision, false);
  assert.ok(validateCustomPreset(presetEntry({ walls: "yes" }), keys, stubSchema).errors.length > 0);
  assert.ok(validateCustomPreset(presetEntry({ vision: 1 }), keys, stubSchema).errors.length > 0);
});

test("custom data: loading never throws and skips what it cannot use", async () => {
  const { loadCustomData } = await customTools();
  for ( const raw of [null, "x", {}] ) assert.deepEqual(loadCustomData(raw, stubSchema), { groups: [], presets: [], skipped: [] });
  const ok = { id: "custom-k3Jd9aQ2k3Jd9aQ2", name: "Sci-fi" };
  const bad = { id: "nope", name: "Bad" };
  const inBadGroup = presetEntry({ group: "nope" });
  const loaded = loadCustomData({ groups: [ok, bad], presets: [inBadGroup] }, stubSchema);
  assert.equal(loaded.groups.length, 1);
  assert.deepEqual(loaded.presets, []);
  assert.equal(loaded.skipped.length, 2);
  assert.deepEqual(loadCustomData({ groups: "x", presets: [null, 5] }, stubSchema).presets, []);
});

test("custom data: duplicate ids keep the first entry", async () => {
  const { loadCustomData } = await customTools();
  const { presets } = loadCustomData({ presets: [presetEntry({ name: "First" }), presetEntry({ name: "Second" })] }, stubSchema);
  assert.deepEqual(presets.map(p => p.name), ["First"]);
});

test("custom data: the setting is registered with an empty default", async () => {
  await loadPresetTools();
  assert.deepEqual(game.settings.get("light-presets", "customPresets"), { groups: [], presets: [] });
});

test("custom data: an id given as an array is rejected, for groups and presets", async () => {
  const { validateCustomGroup, validateCustomPreset } = await customTools();
  assert.ok(validateCustomGroup({ id: [CUSTOM_GROUP], name: "G" }).errors.length > 0);
  assert.ok(validateCustomPreset(presetEntry({ id: [CUSTOM_ID] }), new Set(["flame"]), stubSchema).errors.length > 0);
});

const PACK_GROUP = { id: CUSTOM_GROUP, name: "Sci-fi", icon: "fa-solid fa-rocket" };
const packText = (overrides = {}) => JSON.stringify({ format: "light-presets-pack", version: 1, groups: [], presets: [], ...overrides });
const EMPTY = { groups: [], presets: [] };
const storedPreset = (overrides = {}) => ({
  id: CUSTOM_ID, name: "Neon Sign", description: "", icon: "fa-solid fa-lightbulb", group: "flame",
  brightRatio: 0.25, walls: true, vision: false, config: {}, ...overrides
});

test("custom pack: buildPack wraps only the valid stored entries", async () => {
  const { buildPack } = await customTools();
  const good = storedPreset();
  assert.deepEqual(buildPack({ groups: [PACK_GROUP, { id: "nope", name: "Bad" }], presets: [good, { id: "x" }] }),
    { format: "light-presets-pack", version: 1, groups: [PACK_GROUP], presets: [good] });
  assert.deepEqual(buildPack("garbage"), { format: "light-presets-pack", version: 1, groups: [], presets: [] });
});

test("custom pack: unparseable text, a wrong format or a wrong version is a no-op error", async () => {
  const { mergePack } = await customTools();
  assert.deepEqual(mergePack(EMPTY, "{not json", stubSchema), { ok: false, error: "parse" });
  assert.deepEqual(mergePack(EMPTY, "null", stubSchema), { ok: false, error: "format" });
  assert.deepEqual(mergePack(EMPTY, packText({ format: "other" }), stubSchema), { ok: false, error: "format" });
  assert.deepEqual(mergePack(EMPTY, packText({ version: 2 }), stubSchema), { ok: false, error: "version" });
  assert.deepEqual(mergePack(EMPTY, packText({ version: undefined }), stubSchema), { ok: false, error: "version" });
});

test("custom pack: new ids are appended and existing ids are replaced in place", async () => {
  const { mergePack } = await customTools();
  const a = storedPreset({ id: "custom-AAAAAAAAAAAAAAAA", name: "A" });
  const b = storedPreset({ id: "custom-BBBBBBBBBBBBBBBB", name: "B" });
  const c = storedPreset({ id: "custom-CCCCCCCCCCCCCCCC", name: "C" });
  const current = { groups: [PACK_GROUP], presets: [a, b] };
  const result = mergePack(current, packText({
    groups: [{ ...PACK_GROUP, name: "Renamed" }], presets: [{ ...a, name: "A2" }, c]
  }), stubSchema);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.groups, [{ ...PACK_GROUP, name: "Renamed" }]);
  assert.deepEqual(result.data.presets.map(p => p.name), ["A2", "B", "C"]);
  assert.deepEqual(result.summary, { addedPresets: 1, addedGroups: 0, updated: 2, skipped: 0 });
  assert.equal(current.presets[0].name, "A", "the input is not mutated");
});

test("custom pack: invalid entries are skipped with their reasons", async () => {
  const { mergePack } = await customTools();
  const bad = { id: "nope", name: "Bad" };
  const badPreset = storedPreset({ brightRatio: 5 });
  const dup = storedPreset({ name: "Second" });
  const result = mergePack(EMPTY, packText({ groups: [bad], presets: [storedPreset(), badPreset, dup, null] }), stubSchema);
  assert.deepEqual(result.data.presets.map(p => p.name), ["Neon Sign"]);
  assert.deepEqual(result.summary, { addedPresets: 1, addedGroups: 0, updated: 0, skipped: 4 });
  assert.deepEqual(result.skipped.map(s => s.entry), [bad, badPreset, dup, null]);
  assert.ok(result.skipped.every(s => s.errors.length > 0));
});

test("custom pack: a preset in a skipped group is skipped, one in an existing world group is kept", async () => {
  const { mergePack } = await customTools();
  const badGroup = { ...PACK_GROUP, name: "" };
  const orphan = storedPreset({ group: CUSTOM_GROUP });
  const skippedResult = mergePack(EMPTY, packText({ groups: [badGroup], presets: [orphan] }), stubSchema);
  assert.deepEqual(skippedResult.data, EMPTY);
  assert.equal(skippedResult.summary.skipped, 2);
  const kept = mergePack({ groups: [PACK_GROUP], presets: [] }, packText({ presets: [orphan] }), stubSchema);
  assert.deepEqual(kept.data.presets, [orphan]);
  assert.equal(kept.summary.addedPresets, 1);
  const together = mergePack(EMPTY, packText({ groups: [PACK_GROUP], presets: [orphan] }), stubSchema);
  assert.deepEqual(together.summary, { addedPresets: 1, addedGroups: 1, updated: 0, skipped: 0 });
});

test("custom pack: a schema rejection skips the preset", async () => {
  const { mergePack } = await customTools();
  const result = mergePack(EMPTY, packText({ presets: [storedPreset({ config: { color: "not-a-colour" } })] }), stubSchema);
  assert.equal(result.summary.skipped, 1);
  assert.deepEqual(result.skipped[0].errors, ["bad colour"]);
});

test("custom pack: export then import round-trips, and importing again changes nothing", async () => {
  const { buildPack, mergePack } = await customTools();
  const data = { groups: [PACK_GROUP], presets: [storedPreset({ group: CUSTOM_GROUP }), storedPreset({ id: "custom-DDDDDDDDDDDDDDDD" })] };
  const text = JSON.stringify(buildPack(data));
  const first = mergePack(EMPTY, text, stubSchema);
  assert.deepEqual(first.data, data);
  assert.deepEqual(first.summary, { addedPresets: 2, addedGroups: 1, updated: 0, skipped: 0 });
  const again = mergePack(first.data, text, stubSchema);
  assert.deepEqual(again.data, data);
  assert.deepEqual(again.summary, { addedPresets: 0, addedGroups: 0, updated: 3, skipped: 0 });
});

/** Load the module, then store custom data the way the Custom Presets window does, and start up as Foundry does. */
async function withCustom(data) {
  const env = await loadPresetTools();
  await game.settings.set("light-presets", "customPresets", data);
  env.hooks.setup();
  env.hooks.getSceneControlButtons({ lighting: env.lighting });
  return env;
}

const SCIFI = { id: CUSTOM_GROUP, name: "Sci-fi", icon: "fa-solid fa-rocket" };
const BRAZIER_ID = "custom-Br4zierBr4zier00";
const customPreset = (overrides = {}) => ({
  id: BRAZIER_ID, name: "Brazier", description: "", icon: "fa-solid fa-fire-burner", group: "flame",
  brightRatio: 0.25, config: { color: "#ff8800", animation: { type: "torch", speed: 3, intensity: 3 } }, ...overrides
});
const neon = (overrides = {}) => presetEntry({
  group: CUSTOM_GROUP, description: "Buzzing pink tube light.", icon: "fa-solid fa-sign-hanging",
  config: { color: "#ff3fa4", alpha: 0.5, animation: { type: "pulse", speed: 6, intensity: 3 } }, ...overrides
});
const SCIFI_TOOL = `lightPresetGroup_${CUSTOM_GROUP}`;
const EN = flatten(JSON.parse(readFileSync(EN_PATH, "utf8")));

test("custom toolbar: with no custom data the toolbar matches the English snapshot", async () => {
  const expected = JSON.parse(readFileSync(new URL("./toolbar-en.snapshot.json", import.meta.url), "utf8"));
  assert.deepEqual(await toolbarText({ groups: [], presets: [] }), expected);
});

test("custom toolbar: a custom group follows the built-ins and opens to its presets", async () => {
  const { lighting } = await withCustom({ groups: [SCIFI], presets: [neon()] });
  assert.deepEqual(Object.keys(lighting.tools),
    ["lightPresetGroup_flame", "lightPresetGroup_atmosphere", "lightPresetGroup_magic", SCIFI_TOOL]);
  const group = lighting.tools[SCIFI_TOOL];
  assert.equal(group.icon, "fa-solid fa-rocket");
  assert.equal(group.title, "Light Presets: Sci-fi");
  assert.deepEqual(group.toolclip.items.map(i => i.paragraph ?? i.content), ["Neon Sign", EN["LIGHTPRESETS.Toolclip.GroupHint"]]);
  group.onChange();
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetBack", CUSTOM_ID]);
  assert.equal(lighting.tools[CUSTOM_ID].icon, "fa-solid fa-sign-hanging");
  assert.ok(lighting.tools.lightPresetBack.toolclip.items[0].paragraph.includes("Sci-fi"));
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: a custom preset in a built-in group comes last, with its own toolclip", async () => {
  const { lighting } = await withCustom({ groups: [], presets: [customPreset({ description: "An iron fire basket." })] });
  assert.ok(lighting.tools.lightPresetGroup_flame.toolclip.items[1].content.endsWith("Brazier"));
  lighting.tools.lightPresetGroup_flame.onChange();
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetBack", ...FLAME, BRAZIER_ID]);
  const tool = lighting.tools[BRAZIER_ID];
  assert.equal(tool.title, "Preset: Brazier");
  assert.equal(tool.toolclip.heading, "Preset: Brazier");
  const { items } = tool.toolclip;
  assert.deepEqual(items[0], { paragraph: "An iron fire basket." });
  assert.deepEqual(items[1], { heading: "Color", content: "#ff8800" });
  assert.deepEqual(items.slice(-3), [
    { heading: "Dim/bright radius", content: EN["LIGHTPRESETS.Toolclip.RadiusPercent"].replace("{percent}", "25") },
    { paragraph: "Custom preset" },
    { paragraph: EN["LIGHTPRESETS.Toolclip.PresetHint"] }
  ]);
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: an empty description adds no empty paragraph", async () => {
  const { lighting } = await withCustom({ groups: [], presets: [customPreset()] });
  lighting.tools.lightPresetGroup_flame.onChange();
  const { items } = lighting.tools[BRAZIER_ID].toolclip;
  assert.ok(!items.some(i => i.paragraph === ""));
  assert.deepEqual(items[0], { heading: "Color", content: "#ff8800" });
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: GM text in toolclips is escaped, since core renders them as HTML", async () => {
  const { lighting } = await withCustom({
    groups: [{ ...SCIFI, name: "Sci & fi" }],
    presets: [neon({ name: "Neon <b>", description: "Buzz <i>loud</i>" })]
  });
  const group = lighting.tools[SCIFI_TOOL];
  assert.equal(group.title, "Light Presets: Sci & fi");
  assert.equal(group.toolclip.items[0].content, "Neon &lt;b&gt;");
  group.onChange();
  const tool = lighting.tools[CUSTOM_ID];
  assert.equal(tool.title, "Preset: Neon <b>");
  assert.equal(tool.toolclip.items[0].paragraph, "Buzz &lt;i&gt;loud&lt;/i&gt;");
  assert.ok(lighting.tools.lightPresetBack.toolclip.items[0].paragraph.includes("Sci &amp; fi"));
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: a light matching a custom preset is tagged with its id, built-ins win ties", async () => {
  const { presets, hooks } = await loadPresetTools();
  const torch = presets.find(p => p.name === "presetTorch");
  // Same light settings as Torch: the built-in is registered first, so it keeps the tag.
  const torchCopy = customPreset({ id: "custom-T0rchT0rchT0rch0", config: structuredClone(torch.createData.config) });
  const { lighting } = await withCustom({ groups: [], presets: [customPreset({ walls: false, vision: true }), torchCopy] });
  lighting.tools.lightPresetGroup_flame.onChange();
  const { createData } = lighting.tools[BRAZIER_ID];
  assert.deepEqual(Object.keys(createData), ["walls", "vision", "hidden", "config"]);
  assert.deepEqual([createData.walls, createData.vision, createData.hidden], [false, true, false]);
  assert.equal(createData.config.attenuation, 0.5);    // lightConfig() defaults fill the stored config
  const createLight = source => {
    const updates = [];
    hooks.preCreateAmbientLight({ _source: source, updateSource: u => updates.push(u) });
    return updates;
  };
  assert.deepEqual(createLight({ ...structuredClone(createData), x: 5 }), [{ "flags.light-presets.preset": BRAZIER_ID }]);
  assert.deepEqual(createLight(structuredClone(lighting.tools["custom-T0rchT0rchT0rch0"].createData)),
    [{ "flags.light-presets.preset": "presetTorch" }]);
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: an imported colour carrying markup reaches the toolclip as its hex value only", async () => {
  const { mergePack } = await customTools();
  const color = "#ff3fa4<img src=x onerror=alert(1)>";
  const { data } = mergePack(EMPTY, packText({ groups: [SCIFI], presets: [neon({ config: { ...neon().config, color } })] }));
  const { lighting } = await withCustom(data);
  lighting.tools[SCIFI_TOOL].onChange();
  const { items } = lighting.tools[CUSTOM_ID].toolclip;
  assert.ok(items.some(i => i.content === "#ff3fa4"));
  assert.ok(!JSON.stringify(items).includes("<img"), JSON.stringify(items));
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: a colour that slips past the schema is still escaped in the toolclip", async () => {
  const env = await loadPresetTools();
  // A LightData that keeps whatever it is given, standing in for a future core cast that lets markup through.
  foundry.data.LightData = class {
    constructor(data) { this._source = structuredClone(data); }
    toObject() { return structuredClone(this._source); }
  };
  const color = "#ff3fa4<img src=x onerror=alert(1)>";
  await game.settings.set("light-presets", "customPresets", { groups: [SCIFI], presets: [neon({ config: { ...neon().config, color } })] });
  env.hooks.getSceneControlButtons({ lighting: env.lighting });
  env.lighting.tools[SCIFI_TOOL].onChange();
  const { items } = env.lighting.tools[CUSTOM_ID].toolclip;
  assert.ok(items.some(i => i.content === "#ff3fa4&lt;img src=x onerror=alert(1)&gt;"), JSON.stringify(items));
  env.lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: an imported preset with an uppercase or #-less colour still tags the lights it draws", async () => {
  // Core keeps the palette and placed lights cleaned: the colour lowercase with "#".
  const reference = await withCustom({ groups: [SCIFI], presets: [neon()] });
  reference.lighting.tools[SCIFI_TOOL].onChange();
  const source = structuredClone(reference.lighting.tools[CUSTOM_ID].createData);
  reference.lighting.tools.lightPresetBack.onChange();
  const { mergePack } = await import("../scripts/main.js");
  for ( const color of ["#FF3FA4", "ff3fa4"] ) {
    const { data } = mergePack(EMPTY, packText({ groups: [SCIFI], presets: [neon({ config: { ...neon().config, color } })] }));
    const { hooks } = await withCustom(data);
    const updates = [];
    hooks.preCreateAmbientLight({ _source: source, updateSource: u => updates.push(u) });
    assert.deepEqual(updates, [{ "flags.light-presets.preset": CUSTOM_ID }], color);
  }
});

test("custom toolbar: Shift-click and the drag preview use a custom preset's ratio", async () => {
  const { lighting } = await withCustom({ groups: [], presets: [customPreset()] });
  canvas.lighting.controlled = [light("a", 40)];
  await clickPreset(lighting, BRAZIER_ID, { shiftKey: true });
  const [update] = sceneUpdates[0].updates;
  assert.deepEqual([update.config.dim, update.config.bright, update.config.color], [40, 10, "#ff8800"]);
  assert.deepEqual(update.flags, { "light-presets": { preset: BRAZIER_ID } });

  const { createData } = lighting.tools[BRAZIER_ID];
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

test("custom toolbar: a hidden custom preset loses its button, and so does a group left empty", async () => {
  const { lighting } = await withCustom({ groups: [SCIFI], presets: [neon(), customPreset()] });
  await game.settings.set("light-presets", "hiddenPresets", [CUSTOM_ID, BRAZIER_ID]);
  assert.ok(!(SCIFI_TOOL in lighting.tools));
  lighting.tools.lightPresetGroup_flame.onChange();
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetBack", ...FLAME]);
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: changing the setting rebuilds the toolbar", async () => {
  const { lighting } = await loadPresetTools();
  await game.settings.set("light-presets", "customPresets", { groups: [SCIFI], presets: [neon()] });
  assert.ok(SCIFI_TOOL in lighting.tools);
});

test("custom toolbar: an open custom group that disappears collapses to the group buttons", async () => {
  const { lighting } = await withCustom({ groups: [SCIFI], presets: [neon()] });
  lighting.tools[SCIFI_TOOL].onChange();
  await game.settings.set("light-presets", "customPresets", { groups: [], presets: [] });
  assert.deepEqual(Object.keys(lighting.tools),
    ["lightPresetGroup_flame", "lightPresetGroup_atmosphere", "lightPresetGroup_magic"]);
});

test("custom toolbar: a removed custom preset loses its button in an open group", async () => {
  const { lighting } = await withCustom({ groups: [], presets: [customPreset()] });
  lighting.tools.lightPresetGroup_flame.onChange();
  await game.settings.set("light-presets", "customPresets", { groups: [], presets: [] });
  assert.deepEqual(Object.keys(lighting.tools), ["lightPresetBack", ...FLAME]);
  lighting.tools.lightPresetBack.onChange();
});

test("custom toolbar: a custom-data change before the toolbar exists does not throw", async () => {
  await loadPresetTools();
  const controls = globalThis.ui.controls;
  globalThis.ui.controls = undefined;
  try {
    await game.settings.set("light-presets", "customPresets", { groups: [SCIFI], presets: [neon()] });
  } finally {
    globalThis.ui.controls = controls;
  }
});

test("custom toolbar: a garbage setting is ignored and leaves the built-in toolbar", async () => {
  const expected = JSON.parse(readFileSync(new URL("./toolbar-en.snapshot.json", import.meta.url), "utf8"));
  const { lighting } = await withCustom("garbage");
  const text = Object.values(lighting.tools).map(({ name, title, toolclip }) => ({ name, title, toolclip }));
  assert.deepEqual(text, expected.top);
});

test("custom toolbar: invalid stored entries are skipped with a console warning", async () => {
  const { warn } = console;
  const logged = [];
  console.warn = (...args) => logged.push(args);
  try {
    const bad = { id: "nope", name: "Bad" };
    const { lighting } = await withCustom({ groups: [bad], presets: [] });
    assert.ok(!Object.keys(lighting.tools).some(k => k.includes("nope")));
    assert.ok(logged.some(([message, entry, errors]) =>
      (message === "Light Presets | skipped custom entry") && (entry === bad) && errors.length));
  } finally {
    console.warn = warn;
  }
});

test("custom toolbar: Configure Presets lists custom groups and presets with escaped names", async () => {
  const { menus } = await withCustom({
    groups: [{ ...SCIFI, name: "Sci & <fi>" }],
    presets: [neon({ name: "Neon <b>" }), customPreset()]
  });
  const html = await new (menus.presetVisibility.type)()._renderHTML();
  const names = [...html.matchAll(/name="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(names, [...FLAME, BRAZIER_ID, ...ATMOSPHERE, ...MAGIC, CUSTOM_ID]);
  assert.ok(html.includes(`data-group="${CUSTOM_GROUP}"`));
  assert.ok(html.includes("Sci &amp; &lt;fi&gt;"));
  assert.ok(html.includes("Neon &lt;b&gt;"));
  assert.ok(!html.includes("<b>") && !html.includes("<fi>"));
});

/** Call one of the Custom Presets window's actions as core does: `this` is the window, target the button. */
async function runAction(menus, action, id, app = { render() {} }) {
  return await menus.customPresets.type.DEFAULT_OPTIONS.actions[action].call(app, new Event("click"), { dataset: { id } });
}

/** A form answer for presetForm, as FormDataExtended would read it. */
const presetAnswer = (overrides = {}) => ({
  name: "Brazier", description: "", icon: "fa-solid fa-fire-burner", group: "flame", brightRatio: 0.25, ...overrides
});

/** Every Custom Presets path that requests a string, for the coverage test. */
async function driveCustomWindow() {
  // Empty window, then one with a group and a preset; registerMenu requests the menu strings.
  const empty = await loadPresetTools();
  await new (empty.menus.customPresets.type)()._renderHTML();
  const { menus } = await withCustom({ groups: [SCIFI], presets: [neon()] });
  await new (menus.customPresets.type)()._renderHTML();
  const { presetForm, importPack } = await import("../scripts/main.js");
  // New preset (title), and edit with a capture (the Replace checkbox).
  dialogAnswers.push(null, null);
  await presetForm({ capture: { walls: true, vision: false, config: {} } });
  await presetForm({ preset: storedPreset(), capture: { walls: true, vision: false, config: {} } });
  // New group saved, edit group cancelled, invalid group refused (its reasons go to the console).
  dialogAnswers.push({ name: "Ruins", icon: "" }, null, { name: "  ", icon: "" });
  await runAction(menus, "newGroup");
  await runAction(menus, "editGroup", CUSTOM_GROUP);
  const { warn } = console;
  console.warn = () => {};
  try {
    await runAction(menus, "newGroup");
  } finally {
    console.warn = warn;
  }
  // A group still holding presets, then a confirmed preset delete.
  await runAction(menus, "deleteGroup", CUSTOM_GROUP);
  dialogAnswers.push(true);
  await runAction(menus, "deletePreset", CUSTOM_ID);
  // Save as Light Preset, once as a duplicate of Torch (the warning) and once cancelled.
  const torch = empty.presets.find(p => p.name === "presetTorch").createData;
  dialogAnswers.push(presetAnswer({ name: "Torch copy" }), null);
  await clickSave(empty.hooks, torch);
  await clickSave(empty.hooks, torch);
  // Every import outcome.
  for ( const text of ["{", packText({ format: "x" }), packText({ version: 2 }), packText()] ) await importPack({ text });
}

test("custom window: Custom Presets is a GM-only settings menu", async () => {
  const { menus } = await loadPresetTools();
  assert.equal(menus.customPresets?.restricted, true);
  assert.equal(typeof menus.customPresets.type, "function");
});

test("custom window: lists custom groups and presets under their groups, built-ins included", async () => {
  const { menus } = await withCustom({ groups: [SCIFI], presets: [neon(), customPreset()] });
  const html = await new (menus.customPresets.type)()._renderHTML();
  const actions = [...html.matchAll(/data-action="(\w+)"(?: data-id="([^"]+)")?/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(actions, [
    ["editPreset", BRAZIER_ID], ["deletePreset", BRAZIER_ID],
    ["editGroup", CUSTOM_GROUP], ["deleteGroup", CUSTOM_GROUP],
    ["editPreset", CUSTOM_ID], ["deletePreset", CUSTOM_ID],
    ["newGroup", undefined], ["import", undefined], ["export", undefined]
  ]);
  // Brazier sits under Flame, Neon Sign under Sci-fi; built-in groups without custom presets are left out.
  assert.ok(html.indexOf("Flame") < html.indexOf("Brazier"));
  assert.ok(html.indexOf("Sci-fi") < html.indexOf("Neon Sign"));
  assert.ok(!html.includes("Atmosphere"));
  assert.ok(html.includes('<input type="file" accept=".json,application/json"'));
});

test("custom window: names are escaped and only valid icon classes reach the HTML", async () => {
  const name = '"><img src=x onerror=alert(1)>';
  const icon = 'fa-x" onclick="y';
  const { menus } = await withCustom({ groups: [{ ...SCIFI, name, icon }], presets: [neon({ name, icon, description: name })] });
  const html = await new (menus.customPresets.type)()._renderHTML();
  assert.ok(!html.includes(name), "raw name in the HTML");
  assert.ok(!html.includes(icon), "raw icon in the HTML");
  assert.ok(html.includes("&quot;&gt;&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(html.includes('class="fa-solid fa-layer-group"'));
  assert.ok(html.includes('class="fa-solid fa-lightbulb"'));
});

test("custom window: with nothing custom it says so", async () => {
  const { menus } = await loadPresetTools();
  const html = await new (menus.customPresets.type)()._renderHTML();
  assert.ok(html.includes(EN["LIGHTPRESETS.Custom.Empty"]));
});

test("custom window: deleting a group that still has presets changes nothing and warns with the count", async () => {
  const { menus } = await withCustom({ groups: [SCIFI], presets: [neon(), neon({ id: "custom-NNNNNNNNNNNNNNNN" })] });
  settingWrites.length = 0;
  await runAction(menus, "deleteGroup", CUSTOM_GROUP);
  assert.deepEqual(settingWrites, []);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("2") && warnings[0].includes("Sci-fi"), warnings[0]);
  assert.deepEqual(dialogs, [], "no confirmation is asked for a refused delete");
});

test("custom window: deleting an empty group removes it", async () => {
  const { menus } = await withCustom({ groups: [SCIFI, { ...SCIFI, id: "custom-OOOOOOOOOOOOOOOO", name: "Other" }], presets: [] });
  dialogAnswers.push(true);
  let rendered = 0;
  await runAction(menus, "deleteGroup", CUSTOM_GROUP, { render: () => rendered++ });
  assert.deepEqual(game.settings.get("light-presets", "customPresets").groups.map(g => g.name), ["Other"]);
  assert.equal(rendered, 1);
  assert.equal(infos.length, 1);
});

test("custom window: deleting a preset asks first, then removes it from the setting", async () => {
  const { menus } = await withCustom({ groups: [], presets: [customPreset(), neon({ group: "flame" })] });
  settingWrites.length = 0;
  dialogAnswers.push(false);
  await runAction(menus, "deletePreset", BRAZIER_ID);
  assert.deepEqual(settingWrites, [], "a declined confirmation changes nothing");
  dialogAnswers.push(true);
  await runAction(menus, "deletePreset", BRAZIER_ID);
  assert.deepEqual(settingWrites, ["customPresets"]);
  assert.deepEqual(game.settings.get("light-presets", "customPresets").presets.map(p => p.id), [CUSTOM_ID]);
  assert.equal(dialogs.length, 2);
});

test("custom window: New Group stores a group with a fresh id, and an invalid one is refused", async () => {
  const { menus } = await loadPresetTools();
  dialogAnswers.push({ name: " Ruins ", icon: "fa-solid fa-dungeon" });
  await runAction(menus, "newGroup");
  assert.deepEqual(game.settings.get("light-presets", "customPresets").groups,
    [{ id: "custom-AbCdEfGh12345678", name: "Ruins", icon: "fa-solid fa-dungeon" }]);
  assert.equal(infos.length, 1);
  settingWrites.length = 0;
  const { warn } = console;
  const logged = [];
  console.warn = (...args) => logged.push(args);
  try {
    dialogAnswers.push({ name: "", icon: "" });
    await runAction(menus, "newGroup");
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(settingWrites, []);
  assert.equal(errorsShown.length, 1);
  assert.ok(logged.length > 0, "the reasons are logged");
});

test("custom window: Edit Group keeps the id and renames in place; cancelling changes nothing", async () => {
  const { menus } = await withCustom({ groups: [SCIFI], presets: [] });
  settingWrites.length = 0;
  dialogAnswers.push(null);
  await runAction(menus, "editGroup", CUSTOM_GROUP);
  assert.deepEqual(settingWrites, []);
  dialogAnswers.push({ name: "Space", icon: "fa-solid fa-user-astronaut" });
  await runAction(menus, "editGroup", CUSTOM_GROUP);
  assert.deepEqual(game.settings.get("light-presets", "customPresets").groups,
    [{ id: CUSTOM_GROUP, name: "Space", icon: "fa-solid fa-user-astronaut" }]);
});

test("custom window: Edit Preset changes the form fields and keeps the light settings", async () => {
  const stored = storedPreset({ id: BRAZIER_ID, config: { color: "#ff8800" }, walls: false });
  const { menus } = await withCustom({ groups: [SCIFI], presets: [stored] });
  dialogAnswers.push(presetAnswer({ name: "Iron Brazier", description: "Hot.", group: CUSTOM_GROUP, brightRatio: 0.5 }));
  await runAction(menus, "editPreset", BRAZIER_ID);
  const [preset] = game.settings.get("light-presets", "customPresets").presets;
  assert.deepEqual(preset, {
    ...stored, name: "Iron Brazier", description: "Hot.", icon: "fa-solid fa-fire-burner", group: CUSTOM_GROUP, brightRatio: 0.5
  });
  // The light palette's settings are always at hand, so the form offers Replace.
  assert.ok(dialogs[0].content.includes('name="replace"'));
});

test("custom window: presetForm builds a stored preset from the capture, or keeps the stored config", async () => {
  const { presetForm } = await customTools();
  const capture = { walls: true, vision: true, config: { color: "#00ff00" } };
  dialogAnswers.push(presetAnswer());
  assert.deepEqual(await presetForm({ capture }), {
    id: "custom-AbCdEfGh12345678", name: "Brazier", description: "", icon: "fa-solid fa-fire-burner", group: "flame",
    brightRatio: 0.25, walls: true, vision: true, config: { color: "#00ff00" }
  });
  const preset = storedPreset({ config: { color: "#123456" } });
  dialogAnswers.push(presetAnswer({ replace: false }));
  assert.deepEqual((await presetForm({ preset, capture })).config, { color: "#123456" });
  assert.ok(dialogs[1].content.includes('name="replace"'));
  dialogAnswers.push(presetAnswer({ replace: true }));
  const replaced = await presetForm({ preset, capture });
  assert.deepEqual([replaced.id, replaced.vision, replaced.config], [CUSTOM_ID, true, { color: "#00ff00" }]);
  assert.equal(await presetForm({ preset, capture }), null, "cancel resolves to null");
});

test("custom window: the preset form lists every group and escapes the stored text", async () => {
  const { presetForm } = await customTools();
  await withCustom({ groups: [{ ...SCIFI, name: "<Sci>" }], presets: [] });
  await presetForm({ preset: storedPreset({ name: '"><b>', description: "</textarea><b>", icon: 'fa-x" onclick="y' }) });
  const { content } = dialogs[0];
  const groups = [...content.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(groups, ["flame", "atmosphere", "magic", CUSTOM_GROUP]);
  assert.ok(content.includes("&lt;Sci&gt;"));
  assert.ok(!content.includes("<b>") && !content.includes('onclick="y'));
});

test("custom window: Import merges the file, writes once and notifies the summary", async () => {
  const { importPack } = await customTools();
  await game.settings.set("light-presets", "customPresets", { groups: [], presets: [storedPreset()] });
  settingWrites.length = 0;
  const { warn } = console;
  const logged = [];
  console.warn = (...args) => logged.push(args);
  try {
    const bad = { id: "nope", name: "Bad" };
    await importPack({ text: packText({ groups: [PACK_GROUP, bad], presets: [storedPreset({ name: "Updated" })] }) });
    assert.deepEqual(settingWrites, ["customPresets"]);
    const stored = game.settings.get("light-presets", "customPresets");
    assert.deepEqual([stored.groups.length, stored.presets[0].name], [1, "Updated"]);
    assert.deepEqual(infos, [EN["LIGHTPRESETS.Custom.Notify.Imported"]
      .replace("{presets}", 0).replace("{groups}", 1).replace("{updated}", 1).replace("{skipped}", 1)]);
    // The file is parsed, so the skipped entry is an equal copy, not the same object.
    assert.ok(logged.some(([message, entry, errors]) =>
      (message === "Light Presets | skipped custom entry") && (JSON.stringify(entry) === JSON.stringify(bad)) && errors.length));
  } finally {
    console.warn = warn;
  }
});

test("custom window: an unusable import file notifies the error and writes nothing", async () => {
  const { importPack } = await customTools();
  settingWrites.length = 0;
  const cases = { "{": "ImportParse", [packText({ format: "x" })]: "ImportFormat", [packText({ version: 2 })]: "ImportVersion" };
  for ( const [text, key] of Object.entries(cases) ) {
    errorsShown.length = 0;
    await importPack({ text });
    assert.deepEqual(errorsShown, [EN[`LIGHTPRESETS.Custom.Notify.${key}`]], key);
  }
  assert.deepEqual(settingWrites, []);
});

test("custom window: the Import button opens the file picker", async () => {
  const { menus } = await loadPresetTools();
  let clicked = 0;
  const app = { element: { querySelector: selector => (selector === 'input[type="file"]' ? { click: () => clicked++ } : null) } };
  await runAction(menus, "import", undefined, app);
  assert.equal(clicked, 1);
});

test("custom window: Export saves every custom entry as a pack named after the world", async () => {
  const data = { groups: [SCIFI], presets: [storedPreset({ group: CUSTOM_GROUP })] };
  const { menus } = await withCustom(data);
  await runAction(menus, "export");
  assert.deepEqual(savedFiles, [[
    JSON.stringify({ format: "light-presets-pack", version: 1, ...data }, null, 2), "application/json", "light-presets-test-world.json"
  ]]);
});

test("custom window: GM names are escaped in notifications, which core renders as HTML", async () => {
  // Core's notify only escapes `format` values; a finished message is merely cleanHTML'd, which keeps <img src>.
  const name = '<img src="https://host/pixel">';
  const escaped = "&lt;img src=&quot;https://host/pixel&quot;&gt;";
  const { menus } = await withCustom({ groups: [{ ...SCIFI, name }], presets: [neon({ name })] });
  await runAction(menus, "deleteGroup", CUSTOM_GROUP);
  dialogAnswers.push(presetAnswer({ name, group: CUSTOM_GROUP }), true);
  await runAction(menus, "editPreset", CUSTOM_ID);
  await runAction(menus, "deletePreset", CUSTOM_ID);
  const shown = [...warnings, ...infos];
  assert.equal(shown.length, 3);
  for ( const message of shown ) {
    assert.ok(message.includes(escaped), message);
    assert.ok(!message.includes("<img"), message);
  }
});

test("custom window: the bright ratio accepts any value from 0 to 1, such as an imported 0.33", async () => {
  const { presetForm } = await customTools();
  await presetForm({ preset: storedPreset({ brightRatio: 0.33 }) });
  assert.match(dialogs[0].content, /<input type="number" name="brightRatio" value="0.33" min="0" max="1" step="any" required>/);
});

/**
 * Open a light palette as core shapes it: `createData` is the stored setting, the form lives in
 * `document._source`, and `controlled` holds the selected light documents. Then click its
 * Save as Light Preset control.
 */
async function clickSave(hooks, form, { open = true, select = [], stale = {} } = {}) {
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  const controls = [];
  const palette = Object.assign(new Palette(), {
    get createData() { return game.settings.get("core", "ambientLightPalette"); },
    document: { _source: { ...form, config: { ...stale, ...form.config } } },
    isSelect: select.length > 0,
    controlled: select.map(config => ({ _source: { config } }))
  });
  hooks.getHeaderControlsAmbientLightPalette(palette, controls);
  ui.placeablesPalette = open ? palette : null;
  assert.equal(controls.length, 1);
  game.i18n.localize(controls[0].label);
  return await controls[0].onClick(new Event("click"));
}

test("custom save: the palette gets one GM-only Save as Light Preset control", async () => {
  const { hooks } = await loadPresetTools();
  const controls = [];
  hooks.getHeaderControlsAmbientLightPalette({}, controls);
  assert.equal(controls.length, 1);
  const [control] = controls;
  assert.equal(control.icon, "fa-solid fa-floppy-disk");
  assert.equal(control.label, "LIGHTPRESETS.Custom.SaveAsPreset");
  assert.equal(typeof control.action, "string");
  assert.equal(typeof control.onClick, "function");
  assert.equal(control.visible(), true);
  game.user.isGM = false;
  assert.equal(control.visible(), false);
});

test("custom save: capturePalette keeps walls, vision and config, and reads the bright ratio from dim and bright", async () => {
  const { capturePalette } = await customTools();
  const placement = { x: 1, y: 2, rotation: 3, elevation: 4, levels: ["a"], hidden: true };
  const capture = capturePalette({ ...placement, walls: false, vision: true, config: { color: "#112233", dim: 40, bright: 10 } });
  assert.deepEqual(capture, { walls: false, vision: true, config: { color: "#112233" }, brightRatio: 0.25 });
  assert.equal(capturePalette({ config: { dim: 0 } }).brightRatio, 0.5);
  assert.equal(capturePalette({ config: {} }).brightRatio, 0.5);
  assert.equal(capturePalette({ config: { dim: 30, bright: 10 } }).brightRatio, 0.35, "rounded to 0.05");
  assert.equal(capturePalette({ config: { dim: 10, bright: 30 } }).brightRatio, 1, "never above 1");
  assert.deepEqual(Object.keys(capturePalette({ config: {} })).sort(), ["brightRatio", "config", "vision", "walls"]);
  assert.deepEqual(capturePalette({ config: {} }), { walls: true, vision: false, config: {}, brightRatio: 0.5 });
});

test("custom save: the control saves a new preset from the open palette's live data", async () => {
  const { hooks } = await loadPresetTools();
  game.settings.set("core", "ambientLightPalette", { walls: true, vision: false, config: { color: "#stored0" } });
  dialogAnswers.push(presetAnswer());
  // Draw mode: the form in document._source, whatever stale dim/bright it carries.
  await clickSave(hooks, { walls: false, vision: true, config: { color: "#00ff00" } }, { stale: { dim: 20, bright: 10 } });
  const [preset] = game.settings.get("light-presets", "customPresets").presets;
  assert.deepEqual(preset, {
    id: "custom-AbCdEfGh12345678", name: "Brazier", description: "", icon: "fa-solid fa-fire-burner", group: "flame",
    brightRatio: 0.25, walls: false, vision: true, config: { color: "#00ff00" }
  });
  assert.match(dialogs[0].content, /name="brightRatio" value="0.5"/, "draw mode ignores the stale dim 20 / bright 10 on the document");
  assert.equal(infos.length, 1);
  assert.equal(warnings.length, 0);
});

test("custom save: with no palette open it captures the stored palette setting", async () => {
  const { hooks } = await loadPresetTools();
  game.settings.set("core", "ambientLightPalette", { walls: true, vision: true, config: { color: "#ab12cd" } });
  dialogAnswers.push(presetAnswer());
  await clickSave(hooks, { walls: false, vision: false, config: { color: "#live00" } }, { open: false });
  const [preset] = game.settings.get("light-presets", "customPresets").presets;
  assert.deepEqual([preset.vision, preset.config], [true, { color: "#ab12cd" }]);
});

test("custom save: select mode takes the bright ratio from exactly one selected light", async () => {
  const { hooks } = await loadPresetTools();
  const form = { walls: true, vision: false, config: { color: "#00ff00" } };
  dialogAnswers.push(presetAnswer({ name: "One" }), presetAnswer({ name: "Two" }));
  await clickSave(hooks, form, { select: [{ dim: 40, bright: 10 }] });
  await clickSave(hooks, form, { select: [{ dim: 40, bright: 10 }, { dim: 20, bright: 20 }] });
  // The stubbed randomID is constant, so the second save replaces the first; the forms show each ratio.
  assert.deepEqual(game.settings.get("light-presets", "customPresets").presets.map(p => p.config), [{ color: "#00ff00" }]);
  assert.match(dialogs[0].content, /name="brightRatio" value="0.25"/);
  assert.match(dialogs[1].content, /name="brightRatio" value="0.5"/);
});

test("custom save: a cancelled form saves nothing", async () => {
  const { hooks } = await loadPresetTools();
  settingWrites.length = 0;
  dialogAnswers.push(null);
  await clickSave(hooks, { walls: true, vision: false, config: {} });
  assert.deepEqual(settingWrites, []);
});

test("custom save: a capture equal to an existing preset still saves, with a warning naming it", async () => {
  const { hooks, presets } = await loadPresetTools();
  const torch = presets.find(p => p.name === "presetTorch").createData;
  dialogAnswers.push(presetAnswer());
  await clickSave(hooks, torch);
  assert.equal(game.settings.get("light-presets", "customPresets").presets.length, 1);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes(EN["LIGHTPRESETS.Preset.presetTorch.Name"]), warnings[0]);
  // A light that differs from every preset warns about nothing.
  warnings.length = 0;
  dialogAnswers.push(presetAnswer({ name: "Other" }));
  await clickSave(hooks, { ...torch, config: { ...torch.config, color: "#010203" } });
  assert.equal(warnings.length, 0);
});

test("custom save: the duplicate warning escapes a custom preset's name", async () => {
  const name = '<img src="https://host/pixel">';
  const { hooks } = await withCustom({ groups: [SCIFI], presets: [neon({ name })] });
  dialogAnswers.push(presetAnswer());
  await clickSave(hooks, { walls: true, vision: false, config: neon().config });
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("&lt;img src=&quot;https://host/pixel&quot;&gt;"), warnings[0]);
  assert.ok(!warnings[0].includes("<img"), warnings[0]);
});

test("custom window: Edit Preset offers Replace, which takes the light palette's settings", async () => {
  const stored = storedPreset({ id: BRAZIER_ID, config: { color: "#ff8800" }, walls: true, vision: false });
  const { menus } = await withCustom({ groups: [], presets: [stored] });
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  ui.placeablesPalette = Object.assign(new Palette(), {
    createData: { walls: true, vision: false, config: {} },
    document: { _source: { walls: false, vision: true, config: { color: "#00ff00" } } }, isSelect: false, controlled: []
  });
  dialogAnswers.push(presetAnswer({ replace: true }));
  await runAction(menus, "editPreset", BRAZIER_ID);
  assert.ok(dialogs[0].content.includes('name="replace"'));
  let [preset] = game.settings.get("light-presets", "customPresets").presets;
  assert.deepEqual([preset.walls, preset.vision, preset.config], [false, true, { color: "#00ff00" }]);
  dialogAnswers.push(presetAnswer({ replace: false }));
  await runAction(menus, "editPreset", BRAZIER_ID);
  [preset] = game.settings.get("light-presets", "customPresets").presets;
  assert.deepEqual([preset.walls, preset.vision, preset.config], [false, true, { color: "#00ff00" }], "unticked keeps what is stored");
});

test("custom window: an open Custom Presets window re-renders when the setting changes elsewhere", async () => {
  await loadPresetTools();
  let renders = 0;
  foundry.applications.instances.set("light-presets-custom", { render: () => renders++ });
  // Another GM's change, or a save from the palette header, arrives through the setting's onChange.
  await game.settings.set("light-presets", "customPresets", { groups: [SCIFI], presets: [] });
  assert.equal(renders, 1);
});

test("custom window: a custom group's Edit and Delete say they act on the group", async () => {
  const { menus } = await withCustom({ groups: [SCIFI], presets: [neon()] });
  const html = await new (menus.customPresets.type)()._renderHTML();
  const label = action => html.match(new RegExp(`data-action="${action}" data-id="[^"]+" data-tooltip="([^"]+)" aria-label="([^"]+)"`)).slice(1);
  assert.deepEqual(label("editGroup"), [EN["LIGHTPRESETS.Custom.GroupEdit"], EN["LIGHTPRESETS.Custom.GroupEdit"]]);
  assert.deepEqual(label("deleteGroup"), [EN["LIGHTPRESETS.Custom.GroupDelete"], EN["LIGHTPRESETS.Custom.GroupDelete"]]);
  assert.deepEqual(label("editPreset"), [EN["LIGHTPRESETS.Custom.Edit"], EN["LIGHTPRESETS.Custom.Edit"]]);
  assert.equal(EN["LIGHTPRESETS.Custom.GroupEdit"], "Edit group");
  assert.equal(EN["LIGHTPRESETS.Custom.GroupDelete"], "Delete group");
});

test("custom window: a custom group's legend holds only its icon and name, its buttons sit on a row below", async () => {
  // Buttons inside the <legend> stack under the name and push the fieldset border down.
  const { menus } = await withCustom({ groups: [SCIFI], presets: [neon()] });
  const html = await new (menus.customPresets.type)()._renderHTML();
  const fieldset = html.match(new RegExp(`<fieldset data-group="${CUSTOM_GROUP}">([\\s\\S]*?)</fieldset>`))[1];
  const legend = fieldset.match(/<legend>([\s\S]*?)<\/legend>/)[1];
  assert.ok(!legend.includes("<button"), legend);
  const afterLegend = fieldset.slice(fieldset.indexOf("</legend>"));
  assert.ok(afterLegend.includes(`data-action="editGroup" data-id="${CUSTOM_GROUP}"`));
  assert.ok(afterLegend.includes(`data-action="deleteGroup" data-id="${CUSTOM_GROUP}"`));
  // The group's row comes before the first preset row.
  assert.ok(afterLegend.indexOf("deleteGroup") < afterLegend.indexOf("editPreset"));
});

test("custom pack: an id already used by the world's other list is skipped, not lost on reload", async () => {
  const { mergePack, loadCustomData } = await customTools();
  // A preset reusing a world group's id, and a group reusing a world preset's id.
  const world = { groups: [PACK_GROUP], presets: [storedPreset({ id: "custom-AAAAAAAAAAAAAAAA", group: "flame" })] };
  const result = mergePack(world, packText({
    groups: [{ id: "custom-AAAAAAAAAAAAAAAA", name: "Clash", icon: "fa-solid fa-rocket" }],
    presets: [storedPreset({ id: CUSTOM_GROUP, group: "flame", name: "Clash too" })]
  }), stubSchema);
  assert.equal(result.ok, true);
  assert.deepEqual(result.summary, { addedPresets: 0, addedGroups: 0, updated: 0, skipped: 2 });
  assert.deepEqual(result.skipped.map(s => s.errors), [["duplicate id"], ["duplicate id"]]);
  // Whatever was written survives a reload intact.
  const reloaded = loadCustomData(result.data, stubSchema);
  assert.deepEqual(reloaded.skipped, []);
  assert.equal(reloaded.groups.length + reloaded.presets.length, 2);
});

test("custom window: deleting a hidden preset also unhides its id, so a re-import shows it", async () => {
  const { menus } = await withCustom({ groups: [], presets: [customPreset(), neon({ group: "flame" })] });
  await game.settings.set("light-presets", "hiddenPresets", ["presetTorch", BRAZIER_ID]);
  dialogAnswers.push(true);
  await runAction(menus, "deletePreset", BRAZIER_ID);
  assert.deepEqual(game.settings.get("light-presets", "hiddenPresets"), ["presetTorch"]);
});

test("custom window: an open Configure Presets window re-renders when custom presets change", async () => {
  await loadPresetTools();
  let renders = 0;
  foundry.applications.instances.set("light-presets-visibility", { render: () => renders++ });
  try {
    await game.settings.set("light-presets", "customPresets", { groups: [SCIFI], presets: [] });
  } finally {
    foundry.applications.instances.delete("light-presets-visibility");
  }
  assert.equal(renders, 1);
});

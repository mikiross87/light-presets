/**
 * Light Presets
 * Adds preset buttons to the lighting scene controls, mirroring how core V14
 * implements wall type presets (see WallPalette.onClickPreset). Clicking a
 * preset stores its data in the core "ambientLightPalette" client setting, so
 * every subsequently drawn ambient light uses it. The active preset shows a
 * pip on its button, exactly like the core wall presets. Each light placed with
 * a preset records it in flags["light-presets"].preset.
 *
 * A row per preset would be too many rows in a toolbar column that already
 * holds the core lighting tools, so they are collapsed into three groups
 * (GROUPS below). The toolbar shows one button per group; clicking one drills
 * in to its presets plus a back button (when only one group has visible
 * presets, they are shown directly with no group button). A group button
 * carries the pip when the active preset is one of its members.
 *
 * The GM can hide presets they never use (Configure Settings → Configure Presets).
 * Hidden presets keep working if already active; they only lose their button, and a
 * group with nothing left to show loses its button too.
 *
 * Dim radius always comes from the drag gesture; presets control color,
 * animation, attenuation, etc. A preset with angle < 360 drags out a cone.
 * Each preset also carries a brightRatio (bright = ratio * dim, default 0.5
 * matching core): 0 for atmospheric dim-only sources, 0.25 for soft radiant
 * ones. Applied by wrapping LightingLayer#_updateDragPreview below.
 */

/** Build a complete LightData config so switching presets never inherits leftover values. */
function lightConfig(overrides) {
  return foundry.utils.mergeObject({
    negative: false,
    priority: 0,
    alpha: 0.5,
    angle: 360,
    coloration: 1,
    attenuation: 0.5,
    luminosity: 0.5,
    saturation: 0,
    contrast: 0,
    shadows: 0,
    animation: { type: null, speed: 5, intensity: 5, reverse: false },
    darkness: { min: 0, max: 1 },
    color: null
  }, overrides, { inplace: false });
}

/** Look up one of this module's strings; `data` fills {placeholders}. */
function t(key, data) {
  return data ? game.i18n.format(`LIGHTPRESETS.${key}`, data) : game.i18n.localize(`LIGHTPRESETS.${key}`);
}

/**
 * The preset groups, in toolbar order. Every preset names one of these keys;
 * a preset whose group is unknown is reported at init and never shown.
 * @type {Record<string, {icon: string}>}
 */
const GROUPS = {
  flame: {
    icon: "fa-solid fa-fire"
  },
  atmosphere: {
    icon: "fa-solid fa-cloud-moon"
  },
  magic: {
    icon: "fa-solid fa-wand-magic-sparkles"
  }
};

const PRESETS = {
  presetCandle: {
    group: "flame",
    icon: "fa-solid fa-candle-holder",
    config: {
      color: "#d78b3d",
      alpha: 0.4,
      attenuation: 0.75,
      animation: { type: "torch", speed: 4, intensity: 3 }
    }
  },
  presetTorch: {
    group: "flame",
    icon: "fa-solid fa-fire-flame-curved",
    config: {
      color: "#e69a50",
      attenuation: 0.6,
      animation: { type: "torch", speed: 5, intensity: 5 }
    }
  },
  presetLantern: {
    group: "flame",
    icon: "fa-solid fa-lamp",
    config: {
      color: "#f0b46a",
      attenuation: 0.45,
      animation: { type: "torch", speed: 2, intensity: 2 }
    }
  },
  presetBullseye: {
    group: "flame",
    icon: "fa-solid fa-flashlight",
    config: {
      color: "#f0b46a",
      angle: 60,
      attenuation: 0.4,
      animation: { type: "torch", speed: 2, intensity: 2 }
    }
  },
  presetCampfire: {
    group: "flame",
    icon: "fa-solid fa-campfire",
    config: {
      color: "#e2723f",
      attenuation: 0.55,
      animation: { type: "flame", speed: 4, intensity: 6 }
    }
  },
  presetChimney: {
    group: "flame",
    brightRatio: 0.25,
    icon: "fa-solid fa-fireplace",
    config: {
      color: "#d8663a",
      angle: 180,
      attenuation: 0.65,
      animation: { type: "flame", speed: 3, intensity: 4 }
    }
  },
  presetMagical: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-sparkles",
    config: {
      color: "#8f7fe8",
      attenuation: 0.4,
      animation: { type: "pulse", speed: 3, intensity: 4 }
    }
  },
  presetMoonlight: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-moon",
    config: {
      color: "#8fb4d9",
      alpha: 0.35,
      luminosity: 0.4,
      attenuation: 0.65
    }
  },
  presetFog: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-fog",
    config: {
      color: "#c0c0c0",
      alpha: 0.45,
      luminosity: 0.35,
      attenuation: 0.7,
      animation: { type: "fog", speed: 1, intensity: 5 }
    }
  },
  presetFey: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-butterfly",
    config: {
      color: "#d98ae8",
      alpha: 0.45,
      attenuation: 0.55,
      animation: { type: "fairy", speed: 3, intensity: 4 }
    }
  },
  presetGhostly: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-ghost",
    config: {
      color: "#59b389",
      alpha: 0.4,
      attenuation: 0.7,
      animation: { type: "ghost", speed: 3, intensity: 4 }
    }
  },
  presetStarlight: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-stars",
    config: {
      color: "#b8c8f0",
      alpha: 0.3,
      luminosity: 0.35,
      attenuation: 0.7,
      animation: { type: "starlight", speed: 2, intensity: 4 }
    }
  },
  presetBioluminescence: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-mushroom",
    config: {
      color: "#3fd6b0",
      alpha: 0.45,
      attenuation: 0.6,
      animation: { type: "pulse", speed: 2, intensity: 3 }
    }
  },
  presetUnderwater: {
    group: "atmosphere",
    brightRatio: 0.25,
    icon: "fa-solid fa-water",
    config: {
      color: "#3a8fb7",
      alpha: 0.5,
      attenuation: 0.5,
      animation: { type: "wave", speed: 1, intensity: 2 }
    }
  },
  presetSwampGas: {
    group: "atmosphere",
    brightRatio: 0,
    icon: "fa-solid fa-smog",
    config: {
      color: "#a6c24a",
      alpha: 0.45,
      luminosity: 0.35,
      attenuation: 0.7,
      animation: { type: "smokepatch", speed: 1, intensity: 5 }
    }
  },
  presetLava: {
    group: "flame",
    icon: "fa-solid fa-volcano",
    config: {
      color: "#d9541e",
      alpha: 0.55,
      luminosity: 0.6,
      attenuation: 0.4,
      animation: { type: "flame", speed: 2, intensity: 7 }
    }
  },
  presetLighthouse: {
    group: "flame",
    icon: "fa-solid fa-lighthouse",
    config: {
      color: "#fff2c8",
      attenuation: 0.4,
      animation: { type: "revolving", speed: 2, intensity: 5 }
    }
  },
  presetDivine: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-sun-bright",
    config: {
      color: "#f5dea0",
      attenuation: 0.5,
      animation: { type: "sunburst", speed: 2, intensity: 4 }
    }
  },
  presetArcaneWard: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-shield-halved",
    config: {
      color: "#6fa8ff",
      attenuation: 0.4,
      animation: { type: "hexa", speed: 2, intensity: 4 }
    }
  },
  presetPortal: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-hurricane",
    config: {
      color: "#a05ce8",
      attenuation: 0.45,
      animation: { type: "vortex", speed: 3, intensity: 5 }
    }
  },
  presetStorm: {
    group: "magic",
    icon: "fa-solid fa-bolt-lightning",
    config: {
      color: "#7fc4ff",
      attenuation: 0.35,
      animation: { type: "energy", speed: 5, intensity: 6 }
    }
  },
  presetAlarmWard: {
    group: "magic",
    icon: "fa-solid fa-siren-on",
    config: {
      color: "#e0412f",
      attenuation: 0.45,
      animation: { type: "siren", speed: 5, intensity: 5 }
    }
  },
  presetAura: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-person-rays",
    config: {
      color: "#f2e6b3",
      attenuation: 0.5,
      animation: { type: "emanation", speed: 2, intensity: 4 }
    }
  },
  presetHex: {
    group: "magic",
    brightRatio: 0.25,
    icon: "fa-solid fa-hat-witch",
    config: {
      color: "#7cc24a",
      attenuation: 0.5,
      animation: { type: "witchwave", speed: 2, intensity: 5 }
    }
  },
  presetAntimagic: {
    group: "magic",
    brightRatio: 0,
    icon: "fa-solid fa-shield-slash",
    config: {
      color: "#8aa3b8",
      alpha: 0.35,
      luminosity: 0.35,
      attenuation: 0.6,
      animation: { type: "grid", speed: 1, intensity: 3 }
    }
  },
  presetDarkness: {
    group: "magic",
    icon: "fa-solid fa-eclipse",
    config: {
      negative: true,
      animation: { type: "magicalGloom", speed: 3, intensity: 4 }
    }
  },
  presetSmoke: {
    group: "magic",
    icon: "fa-solid fa-smoke",
    config: {
      negative: true,
      color: "#5a5a5a",
      animation: { type: "denseSmoke", speed: 2, intensity: 5 }
    }
  },
  presetVoid: {
    group: "magic",
    icon: "fa-solid fa-empty-set",
    config: {
      negative: true,
      animation: { type: "hole", speed: 2, intensity: 5 }
    }
  }
};

/**
 * Apply a preset to every selected, unlocked light in one update. Each light keeps its size
 * (the larger of its dim and bright radii, as core measures it), position and rotation: the
 * size becomes the dim radius, as a drag's does, and the bright radius follows the preset's
 * ratio (#52).
 */
async function restyleSelected(name) {
  const { config, brightRatio } = REGISTERED.get(name);
  const lights = canvas.lighting.controlled.filter(light => !light.document.locked);
  if ( !lights.length ) {
    ui.notifications.warn(t("Notify.NoLightsSelected"));
    return;
  }
  const updates = lights.map(({ document }) => {
    const dim = Math.max(document.config.dim, document.config.bright);
    return {
      _id: document.id,
      config: foundry.utils.mergeObject(config, { dim, bright: dim * brightRatio }, { inplace: false }),
      flags: { [MODULE_ID]: { preset: name } }
    };
  });
  await canvas.scene.updateEmbeddedDocuments("AmbientLight", updates);
}

/**
 * Mirror of core WallPalette.onClickPreset, targeting the ambient light palette, plus a
 * switch to the Light tool: the lighting toolbar opens on Select, where a drag draws nothing (#74).
 * Shift-click restyles the selected lights instead (#52).
 */
function onClickPreset(event) {
  const { tool } = event.target.closest("[data-tool]")?.dataset ?? {};
  if ( !tool ) return;
  if ( event.shiftKey ) return restyleSelected(tool);
  const preset = foundry.utils.deepClone(ui.controls.tools[tool].createData);
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  game.settings.set("core", Palette.SETTING_KEY, preset);
  ui.controls.render({ parts: ["tools"] });
  ui.placeablesPalette?.render({ preset, preservePlacement: true });
  if ( game.activeTool === "select" ) ui.controls.activate({ tool: "light" });
}

/** Describe how the bright core relates to the dragged dim radius. */
function describeBrightRatio(ratio) {
  if ( ratio === 0 ) return t("Toolclip.RadiusDimOnly");
  if ( ratio === 0.5 ) return t("Toolclip.RadiusHalf");
  return t("Toolclip.RadiusPercent", { percent: Math.round(ratio * 100) });
}

/**
 * Build toolclip spec lines from the preset's full light config. A custom preset's colour is
 * escaped as well, though its validation already stores core's cleaned hex value.
 */
function describeConfig(config, brightRatio, custom = false) {
  const items = [];
  const anim = config.animation;
  if ( config.negative ) items.push({ heading: t("Toolclip.Type"), content: t("Toolclip.TypeDarkness") });
  if ( config.color ) items.push({ heading: t("Toolclip.Color"), content: toolclipText(config.color, custom) });
  const animConfig = CONFIG.Canvas.lightAnimations[anim.type] ?? CONFIG.Canvas.darknessAnimations[anim.type];
  items.push({
    heading: t("Toolclip.Animation"),
    content: animConfig
      ? t("Toolclip.AnimationValue", { label: game.i18n.localize(animConfig.label), speed: anim.speed, intensity: anim.intensity })
      : t("Toolclip.AnimationNone")
  });
  if ( config.angle < 360 ) items.push(
    { heading: t("Toolclip.Angle"), content: t("Toolclip.AngleValue", { angle: config.angle }) },
    { heading: t("Toolclip.Aim"), content: t("Toolclip.AimValue") }
  );
  items.push({ heading: t("Toolclip.Intensity"), content: t("Toolclip.IntensityValue", { alpha: config.alpha, luminosity: config.luminosity }) });
  items.push({ heading: t("Toolclip.Attenuation"), content: t("Toolclip.AttenuationValue", { attenuation: config.attenuation }) });
  items.push({ heading: t("Toolclip.Radius"), content: describeBrightRatio(brightRatio) });
  return items;
}

/**
 * Every preset, resolved into the form the toolbar and the drag preview need.
 * Populated at init from PRESETS, and holds every preset regardless of which
 * group is open: the drag-preview patch has to find the active preset's bright
 * ratio even when that preset's group is collapsed and it has no button.
 * Custom presets from the customPresets setting follow the built-ins (registerCustom), so a
 * custom preset whose createData equals a built-in's never takes the built-in's tag. Their
 * `label` and `description` are the GM's own text; built-ins resolve theirs from i18n.
 * @type {Map<string, {name: string, icon: string, group: string, config: object,
 *                     createData: object, brightRatio: number, custom: boolean,
 *                     label?: string, description?: string}>}
 */
const REGISTERED = new Map();

/** The valid custom groups from the customPresets setting, in setting order. */
let customGroups = [];

/** The group currently drilled into, or null when the group buttons are shown. */
let openGroup = null;

/** Tool-name markers, used to strip our own entries before rebuilding them. */
const GROUP_TOOL_PREFIX = "lightPresetGroup_";
const BACK_TOOL = "lightPresetBack";

const MODULE_ID = "light-presets";

/** World setting holding the PRESETS keys the GM hid from the toolbar. */
const HIDDEN_SETTING = "hiddenPresets";

/** The keys of the presets currently hidden. Unknown keys are harmless: nothing matches them. */
function hiddenPresets() {
  return new Set(game.settings.get(MODULE_ID, HIDDEN_SETTING));
}

/** Every preset belonging to a group, hidden or not, in declaration order. */
function groupPresets(group) {
  return [...REGISTERED.values()].filter(p => p.group === group);
}

/** The presets of a group that the toolbar shows, in declaration order. */
function groupMembers(group) {
  const hidden = hiddenPresets();
  return groupPresets(group).filter(p => !hidden.has(p.name));
}

/**
 * Every group in toolbar order: the built-ins, then the custom groups in setting order.
 * @returns {{key: string, icon: string, label: string, description: string, custom: boolean}[]}
 */
function allGroups() {
  return [
    ...Object.entries(GROUPS).map(([key, { icon }]) => ({
      key, icon, label: t(`Group.${key}.Name`), description: t(`Group.${key}.Description`), custom: false
    })),
    ...customGroups.map(({ id, name, icon }) => ({ key: id, icon, label: name, description: "", custom: true }))
  ];
}

/** The groups with at least one visible preset, in toolbar order. */
function visibleGroups() {
  return allGroups().filter(group => groupMembers(group.key).length);
}

/** A preset's display name: the GM's own for a custom preset, else localized. */
function presetLabel(preset) {
  return preset.custom ? preset.label : t(`Preset.${preset.name}.Name`);
}

/**
 * Core renders toolclip paragraphs and content as HTML. Built-in text comes from the
 * translation files and goes in as it is; the GM's own text is escaped.
 */
function toolclipText(text, custom) {
  return custom ? foundry.utils.escapeHTML(text) : text;
}

/** The bright ratio of the currently active preset, or null if the palette doesn't match any preset. */
function activeBrightRatio() {
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  for ( const { createData, brightRatio } of REGISTERED.values() ) {
    if ( Palette.isActivePreset(createData) ) return brightRatio;
  }
  return null;
}

/** A toolbar entry for one preset: click it, then drag on the canvas. */
function presetTool(preset, order) {
  const title = t("PresetTitle", { name: presetLabel(preset) });
  return {
    name: preset.name,
    order,
    title,
    icon: preset.icon,
    button: true,
    createData: preset.createData,
    onChange: onClickPreset,
    toolclip: {
      heading: title,
      items: preset.custom ? [
        // A custom preset may sit in a built-in group, so its last spec line says it is custom.
        ...(preset.description ? [{ paragraph: toolclipText(preset.description, true) }] : []),
        ...describeConfig(preset.config, preset.brightRatio, true),
        { paragraph: t("Toolclip.CustomPreset") },
        { paragraph: t("Toolclip.PresetHint") }
      ] : [
        { paragraph: t(`Preset.${preset.name}.Description`) },
        ...describeConfig(preset.config, preset.brightRatio),
        { paragraph: t("Toolclip.PresetHint") }
      ]
    }
  };
}

/** A toolbar entry that drills in to one group's presets. */
function groupTool({ key, icon, label, description, custom }, order) {
  const title = t("GroupTitle", { name: label });
  const members = groupMembers(key);
  return {
    name: `${GROUP_TOOL_PREFIX}${key}`,
    order,
    title,
    icon,
    button: true,
    // A getter rather than a fixed value: core reads createData to decide whether to
    // draw the active-preset pip, both when rendering tools and from the palette
    // setting's onChange (SceneControls#_updatePresetPips). Resolving the active
    // member on every read keeps the pip honest even when the palette is changed
    // from the config sheet rather than from one of our buttons.
    get createData() {
      const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
      const active = members.find(p => Palette.isActivePreset(p.createData));
      return (active ?? members[0])?.createData;
    },
    onChange: () => showGroup(key),
    toolclip: {
      heading: title,
      items: [
        ...(description ? [{ paragraph: toolclipText(description, custom) }] : []),
        { heading: t("Toolclip.GroupPresets"), content: game.i18n.getListFormatter({ type: "unit" }).format(
          members.map(p => toolclipText(presetLabel(p), p.custom))) },
        { paragraph: t("Toolclip.GroupHint") }
      ]
    }
  };
}

/** A toolbar entry that collapses the open group back to the group buttons. */
function backTool(order) {
  return {
    name: BACK_TOOL,
    order,
    title: t("Back.Title"),
    icon: "fa-solid fa-chevron-left",
    button: true,
    onChange: () => showGroup(null),
    toolclip: {
      heading: t("Back.Title"),
      items: [{ paragraph: t("Back.Hint", {
        groups: game.i18n.getListFormatter().format(
          visibleGroups().map(g => toolclipText(g.label, g.custom)))
      }) }]
    }
  };
}

/**
 * Rebuild this module's entries in a lighting control to match the open group,
 * slotting them between the draw tool (order 2) and the day toggle (order 3).
 * Clears our previous entries first, so it is safe to call repeatedly.
 * One visible group is shown flat, without a group button or back button.
 */
function buildPresetTools(lighting) {
  for ( const name of Object.keys(lighting.tools) ) {
    // A custom preset removed from REGISTERED since the last build is still ours to strip.
    if ( REGISTERED.has(name) || CUSTOM_ID_PATTERN.test(name) || name.startsWith(GROUP_TOOL_PREFIX) || (name === BACK_TOOL) ) {
      delete lighting.tools[name];
    }
  }
  let order = 2;
  const add = tool => lighting.tools[tool.name] = tool;
  const groups = visibleGroups();
  // A lone group needs no drill-in: its presets go straight into the column.
  if ( groups.length === 1 ) {
    for ( const preset of groupMembers(groups[0].key) ) add(presetTool(preset, order += 0.05));
  }
  else if ( openGroup ) {
    add(backTool(order += 0.05));
    for ( const preset of groupMembers(openGroup) ) add(presetTool(preset, order += 0.05));
  }
  else for ( const group of groups ) add(groupTool(group, order += 0.05));
}

/** Open a group, or collapse to the group buttons when passed null, and redraw the toolbar. */
function showGroup(key) {
  openGroup = key;
  const lighting = ui.controls?.controls.lighting;
  if ( !lighting ) return;
  buildPresetTools(lighting);
  // Deliberately not { reset: true }, which would re-prepare every layer's controls.
  // Rebuilding this one control in place is enough, and core resizes the column
  // itself when the tool count changes (SceneControls#_prepareContext).
  ui.controls.render({ parts: ["tools"] });
}

/** Rebuild the toolbar after the GM changes which presets are hidden, on every client. */
function onHiddenPresetsChange() {
  showGroup(openGroup && groupMembers(openGroup).length ? openGroup : null);
}

/**
 * Configure Presets: a checkbox per preset under a toggle per group. Built as plain
 * HTML so the module stays a single file; Save writes the unchecked presets to the
 * hiddenPresets world setting, whose onChange redraws every GM's toolbar.
 */
class PresetVisibilityConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "light-presets-visibility",
    tag: "form",
    window: { title: "LIGHTPRESETS.Visibility.Name", icon: "fa-solid fa-eye-slash", contentClasses: ["standard-form"] },
    position: { width: 420 },
    form: { handler: PresetVisibilityConfig.#onSubmit, closeOnSubmit: true }
  };

  /** @override */
  async _renderHTML() {
    const hidden = hiddenPresets();
    // Names come from translation files or the GM, so escape them like core's templates would.
    const { escapeHTML } = foundry.utils;
    const fieldsets = allGroups().map(({ key, label }) => {
      const presets = groupPresets(key);
      if ( !presets.length ) return "";
      const rows = presets.map(p => `
        <label class="checkbox">
          <input type="checkbox" name="${p.name}"${hidden.has(p.name) ? "" : " checked"}>
          <i class="${p.icon}" inert></i> ${escapeHTML(presetLabel(p))}
        </label>`).join("");
      return `
        <fieldset data-group="${key}">
          <legend><label class="checkbox"><input type="checkbox" data-group-toggle> ${escapeHTML(label)}</label></legend>
          ${rows}
        </fieldset>`;
    }).join("");
    return `<div class="standard-form scrollable">${fieldsets}</div>
      <footer class="form-footer">
        <button type="submit"><i class="fa-solid fa-floppy-disk" inert></i> ${game.i18n.localize("SETTINGS.Save")}</button>
      </footer>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  /** Keep each group toggle in step with its presets: checked, unchecked, or indeterminate. */
  _onRender(context, options) {
    for ( const fieldset of this.element.querySelectorAll("fieldset[data-group]") ) {
      const toggle = fieldset.querySelector("[data-group-toggle]");
      const boxes = [...fieldset.querySelectorAll("input[name]")];
      const sync = () => {
        const shown = boxes.filter(b => b.checked).length;
        toggle.checked = shown === boxes.length;
        toggle.indeterminate = (shown > 0) && (shown < boxes.length);
      };
      toggle.addEventListener("change", () => {
        for ( const box of boxes ) box.checked = toggle.checked;
        sync();
      });
      for ( const box of boxes ) box.addEventListener("change", sync);
      sync();
    }
  }

  /** Save the unchecked presets as hidden. */
  static async #onSubmit(event, form) {
    const hidden = [...form.querySelectorAll("input[name]")].filter(i => !i.checked).map(i => i.name);
    await game.settings.set(MODULE_ID, HIDDEN_SETTING, hidden);
  }
}

Hooks.on("getSceneControlButtons", controls => {
  if ( controls.lighting ) buildPresetTools(controls.lighting);
});

/**
 * Record which preset a new light was made with, so macros and tools like Mass
 * Edit can find every light of a preset. Core can't carry this through the
 * palette: the palette setting's schema strips flags. Matching the document
 * itself, rather than the palette, also tags pasted or scripted lights only
 * when they really are that preset.
 */
Hooks.on("preCreateAmbientLight", document => {
  for ( const { name, createData } of REGISTERED.values() ) {
    if ( !foundry.utils.isEmpty(foundry.utils.diffObject(document._source, createData)) ) continue;
    document.updateSource({ "flags.light-presets.preset": name });
    return;
  }
});

/** World setting holding the GM's own presets and groups: `{ groups: [], presets: [] }`. */
const CUSTOM_SETTING = "customPresets";

const CUSTOM_ID_PATTERN = /^custom-[A-Za-z0-9]{16}$/;
const ICON_PATTERN = /^fa-[a-z-]+( fa-[a-z0-9-]+)+$/;
const DEFAULT_PRESET_ICON = "fa-solid fa-lightbulb";
const DEFAULT_GROUP_ICON = "fa-solid fa-layer-group";

const isPlainObject = value => !!value && (typeof value === "object") && !Array.isArray(value);

/** Shared by groups and presets: a trimmed 1-64 character name and a Font Awesome icon (default when invalid). */
function validateCustomCommon(entry, defaultIcon, errors) {
  if ( (typeof entry.id !== "string") || !CUSTOM_ID_PATTERN.test(entry.id) ) errors.push("id must be \"custom-\" followed by 16 letters or digits");
  const name = (typeof entry.name === "string") ? entry.name.trim() : "";
  if ( !name || (name.length > 64) ) errors.push("name must be 1 to 64 characters");
  const icon = ((typeof entry.icon === "string") && ICON_PATTERN.test(entry.icon)) ? entry.icon : defaultIcon;
  return { id: entry.id, name, icon };
}

/**
 * Validate one custom group.
 * @returns {{group: {id: string, name: string, icon: string}}|{errors: string[]}}
 */
function validateCustomGroup(entry) {
  if ( !isPlainObject(entry) ) return { errors: ["group must be an object"] };
  const errors = [];
  const group = validateCustomCommon(entry, DEFAULT_GROUP_ICON, errors);
  return errors.length ? { errors } : { group };
}

/**
 * Check a full light config against core's LightData schema in strict mode. dim and bright are
 * required there but dropped from presets (the drag supplies them), so they are filled in first.
 * Core casts before it validates (a colour keeps only its leading hex digits, "0.5" becomes 0.5,
 * unknown keys are pruned), so the cleaned config is what passed, not the one given.
 * @returns {{config: object}|{error: string}} Core's cleaned config, or its error message.
 */
function coreSchemaCheck(fullConfig) {
  try {
    const model = new foundry.data.LightData({ ...fullConfig, dim: 0, bright: 0 }, { strict: true });
    return { config: model.toObject() };
  } catch(err) {
    return { error: err.message };
  }
}

/** The values of `cleaned` at only the paths `given` has, nested objects included; paths core pruned are dropped. */
function pickGiven(given, cleaned) {
  const out = {};
  for ( const [key, value] of Object.entries(given) ) {
    if ( !Object.hasOwn(cleaned, key) ) continue;
    out[key] = (isPlainObject(value) && isPlainObject(cleaned[key])) ? pickGiven(value, cleaned[key]) : cleaned[key];
  }
  return out;
}

/**
 * Validate one custom preset.
 * @param {object} entry                 The raw stored or imported preset.
 * @param {Set<string>} groupKeys        Built-in group keys plus valid custom group ids.
 * @param {Function} [checkSchema]       Returns `{config}` (core-cleaned) or `{error}` for a full config.
 * @returns {{preset: object}|{errors: string[]}}
 */
function validateCustomPreset(entry, groupKeys, checkSchema = coreSchemaCheck) {
  if ( !isPlainObject(entry) ) return { errors: ["preset must be an object"] };
  const errors = [];
  const { id, name, icon } = validateCustomCommon(entry, DEFAULT_PRESET_ICON, errors);
  if ( !groupKeys.has(entry.group) ) errors.push(`group "${entry.group}" does not exist`);
  const { brightRatio } = entry;
  if ( (typeof brightRatio !== "number") || !Number.isFinite(brightRatio) || (brightRatio < 0) || (brightRatio > 1) ) {
    errors.push("brightRatio must be a number from 0 to 1");
  }
  const { walls = true, vision = false } = entry;
  if ( typeof walls !== "boolean" ) errors.push("walls must be true or false");
  if ( typeof vision !== "boolean" ) errors.push("vision must be true or false");
  if ( (entry.description !== undefined) && (typeof entry.description !== "string") ) errors.push("description must be text");

  // Stored as core cleans it, for only the keys the entry gave: it then matches the palette
  // setting and placed lights, which core keeps cleaned, and no raw string survives the cast.
  let config = {};
  if ( !isPlainObject(entry.config) ) errors.push("config must be an object");
  else {
    const given = foundry.utils.deepClone(entry.config);
    delete given.dim;
    delete given.bright;
    const result = checkSchema(lightConfig(given));
    if ( result.error ) errors.push(result.error);
    else {
      const cleaned = result.config;
      const type = cleaned.animation?.type ?? null;
      const animations = cleaned.negative ? CONFIG.Canvas.darknessAnimations : CONFIG.Canvas.lightAnimations;
      if ( (type !== null) && !Object.hasOwn(animations ?? {}, type) ) {
        errors.push(`animation type "${type}" is not a ${cleaned.negative ? "darkness" : "light"} animation`);
      }
      config = pickGiven(given, cleaned);
    }
  }
  if ( errors.length ) return { errors };
  return { preset: { id, name, description: entry.description ?? "", icon, group: entry.group, brightRatio, walls, vision, config } };
}

/**
 * Turn the raw customPresets setting into clean groups and presets, plus what was skipped and why.
 * Never throws: anything that is not the expected shape is skipped or ignored.
 * @returns {{groups: object[], presets: object[], skipped: {entry: *, errors: string[]}[]}}
 */
function loadCustomData(raw, checkSchema = coreSchemaCheck) {
  const out = { groups: [], presets: [], skipped: [] };
  if ( !isPlainObject(raw) ) return out;
  const seen = new Set();
  for ( const entry of Array.isArray(raw.groups) ? raw.groups : [] ) {
    const result = validateCustomGroup(entry);
    if ( result.errors ) out.skipped.push({ entry, errors: result.errors });
    else if ( seen.has(result.group.id) ) out.skipped.push({ entry, errors: ["duplicate id"] });
    else {
      seen.add(result.group.id);
      out.groups.push(result.group);
    }
  }
  const groupKeys = new Set([...Object.keys(GROUPS), ...out.groups.map(g => g.id)]);
  for ( const entry of Array.isArray(raw.presets) ? raw.presets : [] ) {
    const result = validateCustomPreset(entry, groupKeys, checkSchema);
    if ( result.errors ) out.skipped.push({ entry, errors: result.errors });
    else if ( seen.has(result.preset.id) ) out.skipped.push({ entry, errors: ["duplicate id"] });
    else {
      seen.add(result.preset.id);
      out.presets.push(result.preset);
    }
  }
  return out;
}

const PACK_FORMAT = "light-presets-pack";
const PACK_VERSION = 1;

/** The export file's content: every valid stored group and preset. */
function buildPack(raw) {
  const { groups, presets } = loadCustomData(raw);
  return { format: PACK_FORMAT, version: PACK_VERSION, groups, presets };
}

/**
 * Merge a pack's text into the stored custom data by id: an existing id is replaced in place,
 * a new one is appended. Each file entry is validated on its own and invalid ones are skipped.
 * @param {*} currentRaw                 The current customPresets setting value.
 * @param {string} text                  The pack file's content.
 * @param {Function} [checkSchema]       Returns `{config}` (core-cleaned) or `{error}` for a full config.
 * @returns {{ok: true, data: object, summary: object, skipped: {entry: *, errors: string[]}[]}
 *   |{ok: false, error: "parse"|"format"|"version"}} `data` is the new setting value in stored form.
 */
function mergePack(currentRaw, text, checkSchema = coreSchemaCheck) {
  let pack;
  try {
    pack = JSON.parse(text);
  } catch(err) {
    return { ok: false, error: "parse" };
  }
  if ( !isPlainObject(pack) || (pack.format !== PACK_FORMAT) ) return { ok: false, error: "format" };
  if ( pack.version !== PACK_VERSION ) return { ok: false, error: "version" };

  const current = isPlainObject(currentRaw) ? currentRaw : {};
  const data = {
    groups: Array.isArray(current.groups) ? [...current.groups] : [],
    presets: Array.isArray(current.presets) ? [...current.presets] : []
  };
  const summary = { addedPresets: 0, addedGroups: 0, updated: 0, skipped: 0 };
  const skipped = [];
  const seen = new Set();
  // Groups and presets share one id space on load, so an id the other list already holds would be dropped there.
  const inList = (list, id) => list.some(existing => existing?.id === id);
  const skip = (entry, errors) => {
    skipped.push({ entry, errors });
    summary.skipped++;
  };
  const place = (list, item, added) => {
    const index = list.findIndex(existing => existing?.id === item.id);
    if ( index === -1 ) {
      list.push(item);
      summary[added]++;
    } else {
      list[index] = item;
      summary.updated++;
    }
  };

  const groupKeys = new Set([...Object.keys(GROUPS), ...loadCustomData(currentRaw, checkSchema).groups.map(g => g.id)]);
  for ( const entry of Array.isArray(pack.groups) ? pack.groups : [] ) {
    const result = validateCustomGroup(entry);
    if ( result.errors ) skip(entry, result.errors);
    else if ( seen.has(result.group.id) || inList(data.presets, result.group.id) ) skip(entry, ["duplicate id"]);
    else {
      seen.add(result.group.id);
      groupKeys.add(result.group.id);
      place(data.groups, result.group, "addedGroups");
    }
  }
  for ( const entry of Array.isArray(pack.presets) ? pack.presets : [] ) {
    const result = validateCustomPreset(entry, groupKeys, checkSchema);
    if ( result.errors ) skip(entry, result.errors);
    else if ( seen.has(result.preset.id) || inList(data.groups, result.preset.id) ) skip(entry, ["duplicate id"]);
    else {
      seen.add(result.preset.id);
      place(data.presets, result.preset, "addedPresets");
    }
  }
  return { ok: true, data, summary, skipped };
}

/**
 * Replace the custom entries in REGISTERED and customGroups with the valid ones from the
 * customPresets setting. Invalid stored entries are reported and left in the setting.
 */
function registerCustom() {
  for ( const [name, preset] of REGISTERED ) if ( preset.custom ) REGISTERED.delete(name);
  const { groups, presets, skipped } = loadCustomData(game.settings.get(MODULE_ID, CUSTOM_SETTING));
  for ( const { entry, errors } of skipped ) console.warn("Light Presets | skipped custom entry", entry, errors);
  customGroups = groups;
  for ( const { id, name, description, icon, group, brightRatio, walls, vision, config } of presets ) {
    const fullConfig = lightConfig(config);
    REGISTERED.set(id, {
      name: id, icon, group,
      config: fullConfig,
      createData: { walls, vision, hidden: false, config: fullConfig },
      brightRatio,
      custom: true, label: name, description
    });
  }
}

/** The stored customPresets value as plain arrays, ready to copy, change and write back. */
function customRaw() {
  const raw = game.settings.get(MODULE_ID, CUSTOM_SETTING);
  return {
    groups: Array.isArray(raw?.groups) ? [...raw.groups] : [],
    presets: Array.isArray(raw?.presets) ? [...raw.presets] : []
  };
}

/** Report an entry that failed validation: a translated notice, the reasons in the console. */
function notifyInvalid(entry, errors) {
  console.warn("Light Presets | skipped custom entry", entry, errors);
  ui.notifications.error(t("Custom.Notify.Invalid"));
}

/** Store a validated entry in a list, replacing the one with its id or appending it. */
async function writeCustom(list, item) {
  const raw = customRaw();
  const index = raw[list].findIndex(existing => existing?.id === item.id);
  if ( index === -1 ) raw[list].push(item);
  else raw[list][index] = item;
  await game.settings.set(MODULE_ID, CUSTOM_SETTING, raw);
  // Core renders a finished notification as HTML and only escapes `format` values, so escape names here.
  ui.notifications.info(t("Custom.Notify.Saved", { name: foundry.utils.escapeHTML(item.name) }));
  return true;
}

/** Validate and store a custom preset (stored form), notifying the outcome. */
async function saveCustomPreset(preset) {
  const groupKeys = new Set(allGroups().map(g => g.key));
  const result = validateCustomPreset(preset, groupKeys);
  if ( result.errors ) {
    notifyInvalid(preset, result.errors);
    return false;
  }
  return writeCustom("presets", result.preset);
}

/** Validate and store a custom group, notifying the outcome. */
async function saveCustomGroup(group) {
  const result = validateCustomGroup(group);
  if ( result.errors ) {
    notifyInvalid(group, result.errors);
    return false;
  }
  return writeCustom("groups", result.group);
}

/**
 * Delete a custom group or preset after the GM confirms. A group still holding presets is
 * refused with their count: no cascade.
 * @param {"group"|"preset"} kind
 */
async function deleteCustom(kind, id) {
  const { groups, presets } = loadCustomData(game.settings.get(MODULE_ID, CUSTOM_SETTING));
  const entry = (kind === "group" ? groups : presets).find(e => e.id === id);
  if ( !entry ) return false;
  const name = foundry.utils.escapeHTML(entry.name);
  if ( kind === "group" ) {
    const count = presets.filter(p => p.group === id).length;
    if ( count ) {
      ui.notifications.warn(t("Custom.Notify.GroupNotEmpty", { name, count }));
      return false;
    }
  }
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: t("Custom.DeleteTitle", { name: entry.name }) },
    content: `<p>${t("Custom.DeleteContent", { name })}</p>`
  });
  if ( !confirmed ) return false;
  const raw = customRaw();
  const list = kind === "group" ? "groups" : "presets";
  raw[list] = raw[list].filter(e => e?.id !== id);
  await game.settings.set(MODULE_ID, CUSTOM_SETTING, raw);
  // A hidden id would otherwise outlive its preset and hide it again when a pack brings it back.
  const hidden = game.settings.get(MODULE_ID, HIDDEN_SETTING);
  if ( hidden.includes(id) ) await game.settings.set(MODULE_ID, HIDDEN_SETTING, hidden.filter(h => h !== id));
  ui.notifications.info(t("Custom.Notify.Deleted", { name }));
  return true;
}

/** An icon class safe for class="…": the given one when it is a Font Awesome class list, else the default. */
const safeIcon = (icon, fallback) => (ICON_PATTERN.test(icon ?? "") ? icon : fallback);

/** The shared name and icon fields of both forms. The icon preview follows the text as it is typed. */
function nameIconFields(name, icon, defaultIcon) {
  const { escapeHTML } = foundry.utils;
  return `
    <div class="form-group">
      <label>${t("Custom.Field.Name")}</label>
      <div class="form-fields"><input type="text" name="name" value="${escapeHTML(name)}" required autofocus></div>
    </div>
    <div class="form-group">
      <label>${t("Custom.Field.Icon")}</label>
      <div class="form-fields">
        <i class="${safeIcon(icon, defaultIcon)}" data-icon-preview inert></i>
        <input type="text" name="icon" value="${escapeHTML(icon)}" placeholder="${defaultIcon}">
      </div>
      <p class="hint">${t("Custom.Field.IconHint")}</p>
    </div>`;
}

/** Show a form dialog and resolve to its values, or null when dismissed. */
function formDialog(title, content, defaultIcon) {
  return foundry.applications.api.DialogV2.wait({
    window: { title },
    position: { width: 480 },
    content,
    buttons: [{
      action: "save", label: "SETTINGS.Save", icon: "fa-solid fa-floppy-disk", default: true,
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    }],
    render: (event, dialog) => {
      const input = dialog.element.querySelector('input[name="icon"]');
      const preview = dialog.element.querySelector("[data-icon-preview]");
      input.addEventListener("input", () => preview.className = safeIcon(input.value.trim(), defaultIcon));
    }
  });
}

/**
 * The preset form, for a new preset or an edit. Light settings come from `capture`
 * (`{ walls, vision, config }`, the light palette's current settings) for a new preset, or
 * when editing with "Replace light settings" ticked; otherwise the stored ones are kept. The
 * Replace checkbox is only offered when a capture is given.
 * @returns {Promise<object|null>} A stored-form preset for validateCustomPreset, or null on cancel.
 */
async function presetForm({ preset = null, capture = null } = {}) {
  const { escapeHTML } = foundry.utils;
  const current = preset?.group ?? allGroups()[0].key;
  const options = allGroups().map(({ key, label }) =>
    `<option value="${key}"${key === current ? " selected" : ""}>${escapeHTML(label)}</option>`).join("");
  const content = `
    ${nameIconFields(preset?.name ?? "", preset?.icon ?? "", DEFAULT_PRESET_ICON)}
    <div class="form-group stacked">
      <label>${t("Custom.Field.Description")}</label>
      <textarea name="description" rows="3">${escapeHTML(preset?.description ?? "")}</textarea>
    </div>
    <div class="form-group">
      <label>${t("Custom.Field.Group")}</label>
      <div class="form-fields"><select name="group">${options}</select></div>
    </div>
    <div class="form-group">
      <label>${t("Custom.Field.BrightRatio")}</label>
      <div class="form-fields"><input type="number" name="brightRatio" value="${preset?.brightRatio ?? capture?.brightRatio ?? 0.5}" min="0" max="1" step="any" required></div>
      <p class="hint">${t("Custom.Field.BrightRatioHint")}</p>
    </div>
    ${(preset && capture) ? `
    <div class="form-group">
      <label class="checkbox"><input type="checkbox" name="replace"> ${t("Custom.Field.Replace")}</label>
    </div>` : ""}`;
  const title = preset ? t("Custom.EditPreset") : t("Custom.SaveAsPreset");
  const data = await formDialog(title, content, DEFAULT_PRESET_ICON);
  if ( !data ) return null;
  const light = (preset && !data.replace) ? preset : capture;
  return {
    id: preset?.id ?? `custom-${foundry.utils.randomID(16)}`,
    name: data.name,
    description: data.description ?? "",
    icon: data.icon?.trim() || DEFAULT_PRESET_ICON,
    group: data.group,
    brightRatio: data.brightRatio,
    walls: light.walls,
    vision: light.vision,
    config: light.config
  };
}

/**
 * The group form: name and icon.
 * @returns {Promise<{id: string, name: string, icon: string}|null>} Null on cancel.
 */
async function groupForm(group = null) {
  const content = nameIconFields(group?.name ?? "", group?.icon ?? "", DEFAULT_GROUP_ICON);
  const data = await formDialog(group ? t("Custom.EditGroup") : t("Custom.NewGroup"), content, DEFAULT_GROUP_ICON);
  if ( !data ) return null;
  return { id: group?.id ?? `custom-${foundry.utils.randomID(16)}`, name: data.name, icon: data.icon?.trim() || DEFAULT_GROUP_ICON };
}

/** Merge a pack file into the setting in one write, then notify the summary, or the error and write nothing. */
async function importPack(file) {
  const text = await foundry.utils.readTextFromFile(file);
  const result = mergePack(game.settings.get(MODULE_ID, CUSTOM_SETTING), text);
  if ( !result.ok ) {
    const key = { parse: "ImportParse", format: "ImportFormat", version: "ImportVersion" }[result.error];
    ui.notifications.error(t(`Custom.Notify.${key}`));
    return false;
  }
  for ( const { entry, errors } of result.skipped ) console.warn("Light Presets | skipped custom entry", entry, errors);
  await game.settings.set(MODULE_ID, CUSTOM_SETTING, result.data);
  const { addedPresets, addedGroups, updated, skipped } = result.summary;
  ui.notifications.info(t("Custom.Notify.Imported", { presets: addedPresets, groups: addedGroups, updated, skipped }));
  return true;
}

/** Offer every valid custom group and preset as a pack file named after the world. */
function exportPack() {
  const pack = buildPack(game.settings.get(MODULE_ID, CUSTOM_SETTING));
  foundry.utils.saveDataToFile(JSON.stringify(pack, null, 2), "application/json", `light-presets-${game.world.id}.json`);
}

/**
 * The light palette's current data. An open palette window shows its form in `document`
 * (core's `createData` is only the stored setting, stale while the form is edited). Its dim and
 * bright count only when exactly one light is selected, since `document` keeps stale values
 * from earlier selections; otherwise the bright ratio falls back to the default. With no
 * palette open, the stored setting.
 */
function paletteSource() {
  const Palette = foundry.applications.sheets.palette.AmbientLightPalette;
  const palette = ui.placeablesPalette;
  if ( !(palette instanceof Palette) ) return game.settings.get("core", Palette.SETTING_KEY);
  const { walls, vision, config } = foundry.utils.deepClone(palette.document._source);
  delete config?.dim;
  delete config?.bright;
  const [light, ...more] = palette.isSelect ? palette.controlled : [];
  const { dim, bright } = (light && !more.length) ? (light._source?.config ?? light.document?._source?.config ?? {}) : {};
  return { walls, vision, config: { ...config, dim, bright } };
}

/**
 * What a preset takes from the light palette: walls, vision and light config, never placement
 * (hidden, position, rotation, elevation, levels). The palette has no dim or bright, so the
 * bright ratio is bright/dim when a light supplies both, rounded to 0.05, else core's 0.5.
 * @param {object} source        Palette data from paletteSource(): an open palette's
 *                               `document._source` (with a selected light's dim and bright),
 *                               or the stored palette setting when no palette is open.
 * @returns {{walls: boolean, vision: boolean, config: object, brightRatio: number}}
 */
function capturePalette(source) {
  const { dim = 0, bright = 0, ...config } = foundry.utils.deepClone(source?.config ?? {});
  const ratio = (dim > 0) ? Math.min(1, Math.max(0, Math.round(bright / dim * 20) / 20)) : 0.5;
  return { walls: source?.walls ?? true, vision: source?.vision ?? false, config, brightRatio: ratio };
}

/** Save as Light Preset: the form prefilled from the palette, then stored, warning when it duplicates an existing preset. */
async function saveFromPalette() {
  const capture = capturePalette(paletteSource());
  const preset = await presetForm({ capture });
  if ( !preset ) return;
  const createData = { walls: preset.walls, vision: preset.vision, hidden: false, config: lightConfig(preset.config) };
  const same = [...REGISTERED.values()].find(p => foundry.utils.isEmpty(foundry.utils.diffObject(createData, p.createData)));
  if ( !await saveCustomPreset(preset) || !same ) return;
  const name = foundry.utils.escapeHTML(presetLabel(same));
  ui.notifications.warn(t("Custom.DuplicateWarning", { name }));
}

Hooks.on("getHeaderControlsAmbientLightPalette", (app, controls) => {
  controls.push({
    icon: "fa-solid fa-floppy-disk",
    label: "LIGHTPRESETS.Custom.SaveAsPreset",
    action: "lightPresetsSaveAsPreset",
    visible: () => game.user.isGM,
    onClick: () => saveFromPalette()
  });
});

/**
 * Custom Presets: the GM's own groups and presets, listed by group, with Edit and Delete on each
 * and New Group, Import and Export in the footer. Every action writes the customPresets setting
 * at once (its onChange rebuilds the toolbar) and re-renders this window, so there is no Save.
 * New presets come from the light palette's Save as Light Preset button.
 */
class CustomPresetsConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "light-presets-custom",
    window: { title: "LIGHTPRESETS.Custom.Name", icon: "fa-solid fa-palette", contentClasses: ["standard-form"] },
    position: { width: 460 },
    actions: {
      newGroup: CustomPresetsConfig.#onNewGroup,
      editGroup: CustomPresetsConfig.#onEditGroup,
      deleteGroup: CustomPresetsConfig.#onDeleteGroup,
      editPreset: CustomPresetsConfig.#onEditPreset,
      deletePreset: CustomPresetsConfig.#onDeletePreset,
      import: CustomPresetsConfig.#onImport,
      export: CustomPresetsConfig.#onExport
    }
  };

  /** @override */
  async _renderHTML() {
    // Names come from the GM or an imported file, icons only once they pass ICON_PATTERN,
    // and every data-id is a validated custom id.
    const { escapeHTML } = foundry.utils;
    const { presets } = loadCustomData(game.settings.get(MODULE_ID, CUSTOM_SETTING));
    const button = (action, id, icon, label) =>
      `<button type="button" class="icon" data-action="${action}" data-id="${id}" data-tooltip="${escapeHTML(label)}" aria-label="${escapeHTML(label)}"><i class="${icon}" inert></i></button>`;
    const edit = t("Custom.Edit");
    const remove = t("Custom.Delete");
    const fieldsets = allGroups().map(({ key, icon, label, custom }) => {
      const members = presets.filter(p => p.group === key);
      if ( !custom && !members.length ) return "";
      const rows = members.map(p => `
        <div class="form-group">
          <label><i class="${safeIcon(p.icon, DEFAULT_PRESET_ICON)}" inert></i> ${escapeHTML(p.name)}</label>
          <div class="form-fields">
            ${button("editPreset", p.id, "fa-solid fa-pen-to-square", edit)}
            ${button("deletePreset", p.id, "fa-solid fa-trash", remove)}
          </div>
        </div>`).join("");
      // A custom group's buttons get their own row, laid out like a preset row so they line up:
      // inside the <legend> they would stack under the name and push the border down.
      const groupRow = custom ? `
        <div class="form-group">
          <label></label>
          <div class="form-fields">
            ${button("editGroup", key, "fa-solid fa-pen-to-square", t("Custom.GroupEdit"))}
            ${button("deleteGroup", key, "fa-solid fa-trash", t("Custom.GroupDelete"))}
          </div>
        </div>` : "";
      return `
        <fieldset data-group="${key}">
          <legend><i class="${safeIcon(icon, DEFAULT_GROUP_ICON)}" inert></i> ${escapeHTML(label)}</legend>
          ${groupRow}
          ${rows}
        </fieldset>`;
    }).join("");
    return `<div class="standard-form scrollable">${fieldsets || `<p class="hint">${t("Custom.Empty")}</p>`}</div>
      <footer class="form-footer">
        <button type="button" data-action="newGroup"><i class="fa-solid fa-folder-plus" inert></i> ${t("Custom.NewGroup")}</button>
        <button type="button" data-action="import"><i class="fa-solid fa-file-import" inert></i> ${t("Custom.Import")}</button>
        <button type="button" data-action="export"><i class="fa-solid fa-file-export" inert></i> ${t("Custom.Export")}</button>
      </footer>
      <input type="file" accept=".json,application/json" hidden>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  /** The Import button clicks the hidden file input; picking a file imports it. */
  _onRender(context, options) {
    const input = this.element.querySelector('input[type="file"]');
    input.addEventListener("change", async () => {
      const [file] = input.files;
      input.value = "";
      if ( file && await importPack(file) ) this.render();
    });
  }

  static async #onNewGroup() {
    const group = await groupForm();
    if ( group && await saveCustomGroup(group) ) this.render();
  }

  static async #onEditGroup(event, target) {
    const group = customGroups.find(g => g.id === target.dataset.id);
    if ( !group ) return;
    const edited = await groupForm(group);
    if ( edited && await saveCustomGroup(edited) ) this.render();
  }

  static async #onDeleteGroup(event, target) {
    if ( await deleteCustom("group", target.dataset.id) ) this.render();
  }

  static async #onEditPreset(event, target) {
    const { presets } = loadCustomData(game.settings.get(MODULE_ID, CUSTOM_SETTING));
    const preset = presets.find(p => p.id === target.dataset.id);
    if ( !preset ) return;
    const edited = await presetForm({ preset, capture: capturePalette(paletteSource()) });
    if ( edited && await saveCustomPreset(edited) ) this.render();
  }

  static async #onDeletePreset(event, target) {
    if ( await deleteCustom("preset", target.dataset.id) ) this.render();
  }

  static #onImport() {
    this.element.querySelector('input[type="file"]').click();
  }

  static #onExport() {
    exportPack();
  }
}

/** Custom presets load once world settings are readable, after the built-ins registered at init. */
Hooks.once("setup", registerCustom);

/**
 * Resolve the preset table once, and patch the drag preview.
 *
 * Core hardcodes bright = 0.5 * dim when dragging out a new light
 * (LightingLayer#_updateDragPreview). Wrap it so the active preset's
 * brightRatio applies instead — the drag preview stays honest, and if the
 * palette no longer matches any preset the core behavior is untouched.
 */
Hooks.once("init", () => {
  game.settings.register(MODULE_ID, HIDDEN_SETTING, {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: onHiddenPresetsChange
  });
  game.settings.register(MODULE_ID, CUSTOM_SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: { groups: [], presets: [] },
    onChange: () => {
      registerCustom();
      onHiddenPresetsChange();
      // Another GM's change, or a save from the palette header, also reaches an open window.
      foundry.applications.instances.get(CustomPresetsConfig.DEFAULT_OPTIONS.id)?.render();
      // Configure Presets lists custom presets too; a stale form would save a stale hidden list.
      foundry.applications.instances.get(PresetVisibilityConfig.DEFAULT_OPTIONS.id)?.render();
    }
  });
  game.settings.registerMenu(MODULE_ID, "presetVisibility", {
    name: "LIGHTPRESETS.Visibility.Name",
    label: "LIGHTPRESETS.Visibility.Name",
    hint: "LIGHTPRESETS.Visibility.Hint",
    icon: "fa-solid fa-eye-slash",
    type: PresetVisibilityConfig,
    restricted: true
  });
  game.settings.registerMenu(MODULE_ID, CUSTOM_SETTING, {
    name: "LIGHTPRESETS.Custom.Name",
    label: "LIGHTPRESETS.Custom.Name",
    hint: "LIGHTPRESETS.Custom.Hint",
    icon: "fa-solid fa-palette",
    type: CustomPresetsConfig,
    restricted: true
  });
  for ( const [name, { icon, group, config, brightRatio = 0.5 }] of Object.entries(PRESETS) ) {
    if ( !(group in GROUPS) ) {
      console.warn(`Light Presets | preset "${name}" names unknown group "${group}" and will not be shown.`);
    }
    const fullConfig = lightConfig(config);
    REGISTERED.set(name, {
      name, icon, group,
      config: fullConfig,
      createData: { walls: true, vision: false, hidden: false, config: fullConfig },
      brightRatio,
      custom: false
    });
  }

  const proto = foundry.canvas.layers.LightingLayer.prototype;
  const original = proto._updateDragPreview;
  proto._updateDragPreview = function(event) {
    original.call(this, event);
    const ratio = activeBrightRatio();
    if ( (ratio === null) || (ratio === 0.5) ) return;
    const { preview } = event.interactionData;
    const bright = preview.document.config.dim * ratio;
    preview.document.updateSource({ config: { bright } });
    preview.renderFlags.set({ refreshField: true });
    preview.initializeLightSource();
  };
});

export { capturePalette, validateCustomGroup, validateCustomPreset, loadCustomData, buildPack, mergePack, presetForm, importPack };

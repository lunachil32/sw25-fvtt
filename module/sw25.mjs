// Import document classes.
import { SW25Actor } from "./documents/actor.mjs";
import { SW25Item } from "./documents/item.mjs";
import { SW25ActiveEffect } from "./documents/active-effect.mjs";
import { SW25Combat } from "./documents/combat.mjs";
// Import sheet classes. Load before init so registration cannot miss initializeSheets.
import { SW25ActorSheetV2 } from "./presentation/sheets/actor-sheet-v2.mjs";
import { SW25NpcSheetV2 } from "./presentation/sheets/npc-sheet-v2.mjs";
import { SW25MonsterSheetV2 } from "./presentation/sheets/monster-sheet-v2.mjs";
import { SW25ItemSheetV2 } from "./presentation/sheets/item-sheet-v2.mjs";
import { supportedItemTypesV2 } from "./presentation/sheets/item-sheet-types-v2.mjs";
import { SW25ActorSheet } from "./presentation/sheets/actor-sheet.mjs";
import { SW25ItemSheet } from "./presentation/sheets/item-sheet.mjs";
import { SW25ActiveEffectConfigV1 } from "./presentation/sheets/active-effect-config-V1.mjs";
import { SW25ActiveEffectConfigV2 } from "./presentation/sheets/active-effect-config-V2.mjs";
let SW25ActiveEffectConfig;

// Import helper/utility classes and constants.
import { preloadHandlebarsTemplates } from "./helpers/templates.mjs";
import { SW25 } from "./helpers/config.mjs";
import { registerChatMessageEvents } from "./presentation/chat/message-events.mjs";
import { customCommand } from "./helpers/customcommand.mjs";
import { powerRoll } from "./helpers/powerroll.mjs";
import { lootRoll } from "./helpers/lootroll.mjs";
import { growthCheck } from "./helpers/growthcheck.mjs";
import { actionRoll } from "./helpers/actionroll.mjs";
import { rollreq } from "./helpers/rollrequest.mjs";
import { targetRollDialog, targetSelectDialog } from "./helpers/dialogs.mjs";
import { preparePolyglot } from "./helpers/sw25languageprovider.mjs";
import { Migrator } from "./helpers/migrator.mjs";
import { registerGMRequestGateway } from "./services/gm-request-gateway.mjs";

// Export variable.
export const rpt = {};
export let effectVitResPC,
  effectMndResPC,
  effectInitPC,
  effectMKnowPC,
  effectVitResMon,
  effectMndResMon,
  effectHitMon,
  effectDmgMon,
  effectDodgeMon,
  effectScpMon,
  effectCnpMon,
  effectWzpMon,
  effectPrpMon,
  effectMtpMon,
  effectFrpMon,
  effectDrpMon,
  effectDmpMon,
  effectAbpMon,
  effectBmpMon;

/* -------------------------------------------- */
/*  Init Hook                                   */
/* -------------------------------------------- */

Hooks.once("init", async function () {
  registerDocumentHooks();
  registerGMRequestGateway();
  registerChatMessageEvents();
  // Add utility classes to the global game object so that they're more easily
  // accessible in global contexts.
  game.sw25 = {
    SW25Actor,
    SW25Item,
    SW25ActiveEffect,
    SW25Combat,
    rollItemMacro,
    powerRoll,
    lootRoll,
    growthCheck,
    actionRoll,
    targetRollDialog,
    targetSelectDialog,
  };

  // Add custom constants for configuration.
  CONFIG.SW25 = SW25;

  // Define custom Document classes
  CONFIG.Actor.documentClass = SW25Actor;
  CONFIG.Item.documentClass = SW25Item;
  CONFIG.ActiveEffect.documentClass = SW25ActiveEffect;
  CONFIG.Combat.documentClass = SW25Combat;

  // Active Effects are never copied to the Actor,
  // but will still apply to the Actor from within the Item
  // if the transfer property on the Active Effect is true.
  CONFIG.ActiveEffect.legacyTransferral = false;

  // Register sheet application classes
  Actors.unregisterSheet("core", ActorSheet);
  Actors.registerSheet(game.system.id, SW25ActorSheet, {
    makeDefault: true,
    label: "SW25.SheetLabels.Actor",
  });
  // ActorSheetV2 is available in V13; V12 keeps the existing sheet registration.
  if (game.release.generation >= 13) {
    DocumentSheetConfig.registerSheet(Item, game.system.id, SW25ItemSheetV2, {
      types: supportedItemTypesV2, makeDefault: false, label: "SW25.V2.ItemLabel",
    });
    DocumentSheetConfig.registerSheet(Actor, game.system.id, SW25MonsterSheetV2, {
      types: ["monster"], makeDefault: false, label: "SW25.V2.MonsterLabel",
    });
    DocumentSheetConfig.registerSheet(Actor, game.system.id, SW25NpcSheetV2, {
      types: ["npc"], makeDefault: false, label: "SW25.V2.NpcLabel",
    });
    DocumentSheetConfig.registerSheet(Actor, game.system.id, SW25ActorSheetV2, {
      types: ["character"], makeDefault: false, label: "SW25.V2.Label",
    });
  }
  Items.unregisterSheet("core", ItemSheet);
  Items.registerSheet(game.system.id, SW25ItemSheet, {
    makeDefault: true,
    label: "SW25.SheetLabels.Item",
  });

  // Register Active effect sheet Class
  DocumentSheetConfig.unregisterSheet(ActiveEffect, "core", ActiveEffectConfig);

  if (foundry.utils.isNewerVersion(game.version, "13")) {
    // v13 or newer
    SW25ActiveEffectConfig = SW25ActiveEffectConfigV2;
  } else {
    // v12 or older
    SW25ActiveEffectConfig = SW25ActiveEffectConfigV1;
  }

  DocumentSheetConfig.registerSheet(
    ActiveEffect,
    game.system.id,
    SW25ActiveEffectConfig,
    {
      makeDefault: true,
      label: "SW25.SheetLabels.ActiveEffect",
    }
  );

  // migration setting.
  game.settings.register(game.system.id, "systemMigrationVersion", {
    name: "System Migration Version",
    scope: "world",
    config: false,
    type: String,
    default: "0.0.0",
  });

  Actor.prototype.migrateSystemData = function (currentVersion, storedVersion) {
    return Migrator.migrateActor(this, currentVersion, storedVersion);
  };
  Item.prototype.migrateSystemData = function (currentVersion, storedVersion) {
    return Migrator.migrateItem(this, currentVersion, storedVersion);
  };

  // Preload Handlebars templates.
  return preloadHandlebarsTemplates();
});

Hooks.once("i18nInit", registerSystemSettings);

/**
 * migration hook.
 */
Hooks.once("ready", async () => {
  if (game.user.isGM) {
    // multiple GM treatment
    const isActiveGM =
      game.user.isGM && game.user.id === game.users.activeGM?.id;
    if (!isActiveGM) return;

    const currentVersion = game.system.version;
    const storedVersion = game.settings.get(game.system.id, "systemMigrationVersion");

    if (Migrator.isVersionBefore(storedVersion, currentVersion)) {
      ui.notifications.info(game.i18n.localize("SW25.StartMigration"));
      await Migrator.migrateWorld(storedVersion, currentVersion);
      await game.settings.set(game.system.id, "systemMigrationVersion", currentVersion);
      ui.notifications.info(game.i18n.localize("SW25.CompleteMigration"));
    }
  }
});

Hooks.once("ready", async () => {
  if (game.user.id !== game.users.activeGM?.id) return;
  for (const actor of game.actors) {
    const initialItems = getInitialItemData(actor);
    if (initialItems.length) {
      await Item.create(initialItems, { parent: actor });
    }
  }
});

Hooks.once("ready", async () => {
  if (game.user.id !== game.users.activeGM?.id) return;
  for (const actor of game.actors) {
    for (const item of actor.items) {
      await syncItemEffects(item);
    }
  }
});

/**
 * combat hook.
 */
Hooks.on("updateCombat", async (combat, changes, options, userId) => {
  if (!game.user.isGM) return;

  // multiple GM treatment
  const isActiveGM = game.user.isGM && game.user.id === game.users.activeGM?.id;
  if (!isActiveGM) return;

  const combatant = combat.previous;
  if (!combatant) return;

  let actor = combatant.actor || game.actors.get(combatant.actorId);

  if (!actor && combatant.tokenId) {
    const token = canvas.tokens.get(combatant.tokenId);
    if (token) {
      actor = token.actor;
    }
  }

  if (!actor) return;

  const turnEndEffect = actor.system.attributes?.turnend;
  if (changes.turn !== undefined || changes.round !== undefined) {
    if (turnEndEffect?.hpregenmod || turnEndEffect?.mpregenmod) {
      const hpregen = turnEndEffect.hpregenmod || 0;
      const mpregen = turnEndEffect.mpregenmod || 0;

      const targetHP = actor.system.hp.value || 0;
      const resultHP = targetHP + hpregen;
      const targetMP = actor.system.mp.value || 0;
      const resultMP = targetMP + mpregen;
      let isView = false;
      if (Number(hpregen) != 0 || Number(mpregen) != 0) {
        if (CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER <= actor.ownership.default)
          isView = true;

        // Apply regen
        const updates = {
          "system.hp.value": resultHP,
          "system.mp.value": resultMP,
        };

        actor.update(updates);
      }

      // Chat message
      const speaker = ChatMessage.getSpeaker({ actor: actor });
      const rollMode = game.settings.get("core", "rollMode");
      let label =
        actor.name + "(" + game.i18n.localize("SW25.TurnendEffect") + ")";

      let chatData = {
        speaker: speaker,
        flavor: label,
        rollMode: rollMode,
      };

      chatData.content = await renderTemplate(
        "systems/sw25-lunachil-maintained/templates/roll/hpmp-apply.hbs",
        {
          targetHP: targetHP,
          resultHP: resultHP,
          targetMP: targetMP,
          resultMP: resultMP,
          hpregen: 0 < hpregen ? `+${hpregen}` : hpregen,
          mpregen: 0 < mpregen ? `+${mpregen}` : mpregen,
          isView: isView,
        }
      );

      ChatMessage.create(chatData);
    }
  }
});

/* -------------------------------------------- */
/*  Handlebars Helpers                          */
/* -------------------------------------------- */

// If you need to add Handlebars helpers, here is a useful example:
Handlebars.registerHelper("toLowerCase", function (str) {
  return str.toLowerCase();
});

Handlebars.registerHelper("isEven", function (num) {
  return num % 2 === 0;
});

Handlebars.registerHelper("growth", function (idx) {
  switch (idx) {
    case 0:
      return "⚀";
    case 1:
      return "⚁";
    case 2:
      return "⚂";
    case 3:
      return "⚃";
    case 4:
      return "⚄";
    case 5:
      return "⚅";
  }
});

Handlebars.registerHelper("localizeAbility", function (ability) {
  switch (ability) {
    case "dex":
      return game.i18n.localize("SW25.Ability.Technique");
    case "str":
      return game.i18n.localize("SW25.Ability.Body");
    case "int":
      return game.i18n.localize("SW25.Ability.Heart");
  }
});

Handlebars.registerHelper("localizeResist", function (resist) {
  switch (resist) {
    case "decide":
      return game.i18n.localize("SW25.Item.Decide");
    case "any":
      return game.i18n.localize("SW25.Item.Any");
    case "none":
      return game.i18n.localize("SW25.Item.None");
    case "disappear":
      return game.i18n.localize("SW25.Item.Disappear");
    case "halving":
      return game.i18n.localize("SW25.Item.Halving");
    case "shortening":
      return game.i18n.localize("SW25.Item.Shortening");
  }
  return "-";
});

Handlebars.registerHelper("localizeProp", function (prop) {
  switch (prop) {
    case "earth":
      return game.i18n.localize("SW25.Item.Earth");
    case "ice":
      return game.i18n.localize("SW25.Item.Ice");
    case "fire":
      return game.i18n.localize("SW25.Item.Fire");
    case "wind":
      return game.i18n.localize("SW25.Item.Wind");
    case "thunder":
      return game.i18n.localize("SW25.Item.Thunder");
    case "energy":
      return game.i18n.localize("SW25.Item.Energy");
    case "cut":
      return game.i18n.localize("SW25.Item.Cut");
    case "impact":
      return game.i18n.localize("SW25.Item.Impact");
    case "poison":
      return game.i18n.localize("SW25.Item.Poison");
    case "disease":
      return game.i18n.localize("SW25.Item.Disease");
    case "mental":
      return game.i18n.localize("SW25.Item.Mental");
    case "mentalw":
      return game.i18n.localize("SW25.Item.Mentalw");
    case "curse":
      return game.i18n.localize("SW25.Item.Curse");
    case "curseMental":
      return game.i18n.localize("SW25.Item.CurseMental");
    case "mentalPoison":
      return game.i18n.localize("SW25.Item.MentalPoison");
    case "other":
      return game.i18n.localize("SW25.Item.Other");
    case "fandw":
      return game.i18n.localize("SW25.Item.Fandw");
    case "iandt":
      return game.i18n.localize("SW25.Item.Iandt");
  }
  return "-";
});

Handlebars.registerHelper("localizeFairyProp", function (fairyprop) {
  switch (fairyprop) {
    case "fairyearth":
      return game.i18n.localize("SW25.Item.Spell.Fairyearth");
    case "fairyice":
      return game.i18n.localize("SW25.Item.Spell.Fairyice");
    case "fairyfire":
      return game.i18n.localize("SW25.Item.Spell.Fairyfire");
    case "fairywind":
      return game.i18n.localize("SW25.Item.Spell.Fairywind");
    case "fairylight":
      return game.i18n.localize("SW25.Item.Spell.Fairylight");
    case "fairydark":
      return game.i18n.localize("SW25.Item.Spell.Fairydark");
  }
  return "-";
});

Handlebars.registerHelper("localizePhasetype", function (phasetype) {
  switch (phasetype) {
    case "ten":
      return game.i18n.localize("SW25.Item.Phasearea.Ten");
    case "chi":
      return game.i18n.localize("SW25.Item.Phasearea.Chi");
    case "jin":
      return game.i18n.localize("SW25.Item.Phasearea.Jin");
  }
  return "-";
});

Handlebars.registerHelper("localizeStatus", function (ability) {
  switch (ability) {
    case "dex":
      return game.i18n.localize("SW25.Ability.Dex.long");
    case "agi":
      return game.i18n.localize("SW25.Ability.Agi.long");
    case "str":
      return game.i18n.localize("SW25.Ability.Str.long");
    case "vit":
      return game.i18n.localize("SW25.Ability.Vit.long");
    case "int":
      return game.i18n.localize("SW25.Ability.Int.long");
    case "mnd":
      return game.i18n.localize("SW25.Ability.Mnd.long");
  }
  return "-";
});

Handlebars.registerHelper("localizeResistType", function (type, input) {
  switch (type) {
    case "Dodge":
      return game.i18n.localize("SW25.Resist.Check.Dodge");
    case "Vitres":
      return game.i18n.localize("SW25.Resist.Check.Vitres");
    case "Mndres":
      return game.i18n.localize("SW25.Resist.Check.Mndres");
    case "input":
      return input;
  }
  return "-";
});

Handlebars.registerHelper("localizeResourceType", function (type) {
  switch (type) {
    case "none":
      return game.i18n.localize("SW25.Item.Resource.Types.None");
    case "note":
      return game.i18n.localize("SW25.Item.Resource.Types.Note");
    case "material":
      return game.i18n.localize("SW25.Item.Resource.Types.Material");
    case "lifeline":
      return game.i18n.localize("SW25.Item.Resource.Types.Lifeline");
    case "tacspower":
      return game.i18n.localize("SW25.Item.Resource.Types.Tacspower");
    case "magitech":
      return game.i18n.localize("SW25.Item.Resource.Types.Magitech");
    case "abyssex":
      return game.i18n.localize("SW25.Item.Resource.Types.AbyssEx");
  }
  return "-";
});

Handlebars.registerHelper(
  "backgroundStyleFromMaterialcards",
  function (system) {
    const map = {
      green: "rgb(var(--material-green-color))",
      red: "rgb(var(--material-red-color))",
      gold: "rgb(var(--material-gold-color))",
      black: "rgb(var(--material-black-color))",
      white: "rgb(var(--material-white-color))",
    };

    const colors = Object.entries(map)
      .filter(([key]) => system[key])
      .map(([, color]) => color);

    if (colors.length === 1) {
      return `background-color: ${colors[0]};`;
    } else if (colors.length > 1) {
      return `background: linear-gradient(90deg, ${colors.join(",")});`;
    } else {
      return "";
    }
  }
);

Handlebars.registerHelper(
  "resistAttributes",
  function (type, resistinfo, hpresist) {
    const info = resistinfo || {};
    const resistHp = hpresist ?? false;

    let resist = "";
    let result = "";

    if (info?.type) {
      if (info.type === "input") {
        resist = info.input ?? "";
      } else {
        resist = game.i18n.localize(`SW25.Resist.Check.${info.type}`);
      }
    } else {
      if (type === "weapon") {
        resist = game.i18n.localize("SW25.Resist.Check.Dodge");
      } else if (type === "spell") {
        resist = resistHp
          ? game.i18n.localize("SW25.Resist.Check.Vitres")
          : game.i18n.localize("SW25.Resist.Check.Mndres");
      }
    }

    if (info.result) {
      result = info.result;
    }

    let html = `data-resist="${resist}"`;
    if (result) {
      html += ` data-resistresult="${result}"`;
    }

    return new Handlebars.SafeString(html);
  }
);

/* -------------------------------------------- */
/*  Ready Hook                                  */
/* -------------------------------------------- */

Hooks.once("ready", async function () {
  // Wait to register hotbar drop hook on ready so that modules could register earlier if they want to
  Hooks.on("hotbarDrop", (bar, data, slot) => createItemMacro(data, slot));

  // Prepare reference data from journal or compendium
  const entryName = "Reference Data";

  async function findEntryInCompendium(entryName) {
    const packs = game.packs
      .filter((p) => p.documentClass.documentName === "JournalEntry")
      .sort((a, b) => a.metadata.label.localeCompare(b.metadata.label));
    for (const pack of packs) {
      const index = await pack.getIndex();
      const entryIndex = index.find((e) => e.name === entryName);
      if (entryIndex) {
        const compEntry = await pack.getDocument(entryIndex._id);
        return compEntry;
      }
    }
    return null;
  }

  let entry = game.journal.getName(entryName);
  if (!entry) {
    entry = await findEntryInCompendium(entryName);
  }
  if (!entry) return;

  // Find power table journal
  const ptPageTitle = "Reference Power Table";
  let ptPage = entry.pages.contents.find((p) => p.name === ptPageTitle);
  if (!ptPage) {
    entry = await findEntryInCompendium(entryName);
    if (entry) {
      ptPage = entry.pages.contents.find((p) => p.name === ptPageTitle);
    }
  }
  if (!ptPage) return;

  // Prepare reference power table
  const ptParser = new DOMParser();
  const ptHtmlString = ptPage.text.content;
  const ptDoc = ptParser.parseFromString(ptHtmlString, "text/html");
  const ptDivs = ptDoc.querySelectorAll("div.pt-item");
  let power = "";

  ptDivs.forEach((div, index) => {
    const ptText = div.querySelector("p").textContent;
    const ptValue = Number(ptText);

    if (index % 11 === 0) {
      power = ptText;
      rpt[power] = [];
    } else {
      rpt[power].push(ptValue);
    }
  });

  // Custom chat command
  let customCommandModule = "_chatcommands";
  let chatcommands =
    game.modules.has(customCommandModule) &&
    game.modules.get(customCommandModule).active;
  if (chatcommands) {
    console.log("Enable custom chat commands");
    game.chatCommands.register({
      name: "/powerroll",
      aliases: [
        "/powroll",
        "/powr",
        "/rollpower",
        "/rollpow",
        "/rpow",
        "/rp",
        "/pow",
      ],
      module: "_chatcommands",
      description: "Roll power table.",
      icon: "<i class='fas fa-dice-d6'></i>",
      callback: async (chat, parameters, messageData) => {
        let command = "/powerroll";
        await customCommand(command, messageData, parameters);
        return;
      },
    });
  } else {
    console.log("Disable custom chat commands");
  }

  // Load language from Compendium for Polyglot
  let polyglotmodule = "polyglot";
  let polyglot =
    game.modules.has(polyglotmodule) && game.modules.get(polyglotmodule).active;
  if (polyglot) {
    let fromCompendium = game.settings.get(game.system.id, "fromCompendium");
    if (fromCompendium) {
      await game.polyglot.languageProvider.getLanguages(fromCompendium);
    }
  }
});

// SceneControl Hook
Hooks.on("getSceneControlButtons", function (controls) {
  const rollRequestBtn = {
    name: "rollRequest(Skill)",
    title: game.i18n.localize("SETTING.rollRequest"),
    icon: "fas fa-dice-d6",
    visible: game.user.isGM,
    onClick: () => {
      rollreq();
    },
    button: true,
  };
  const isV13Plus = foundry.utils.isNewerVersion(game.version, "13");
  // v13 or newer
  if (isV13Plus) {
    if (!controls.tokens.tools) controls.tokens.tools = {};
    controls.tokens.tools[rollRequestBtn.name] = rollRequestBtn;
  }
  // v12 or older
  else {
    if (controls[0] && controls[0].tools) {
      const existingButton = controls[0].tools.find(
        (tool) => tool.name === rollRequestBtn.name
      );
      if (!existingButton) {
        controls[0].tools.push(rollRequestBtn);
      }
    }
  }
});

// textarea edit hook
Hooks.on("renderSW25ActorSheet", (app, html, data) => {
  html.find(".textarea-editor").on("blur", async (event) => {
    const textarea = $(event.currentTarget);
    const path = "system." + textarea.data("path");
    const displaypath = "system.display" + textarea.data("path");
    const content = textarea.val();
    const displaycontent = content.replace(/\n/g, "<br>");
    const updateData = {};
    updateData[path] = content;
    updateData[displaypath] = displaycontent;
    await app.object.update(updateData);
  });
});
Hooks.on("renderSW25ItemSheet", (app, html, data) => {
  html.find(".textarea-editor").on("blur", async (event) => {
    const textarea = $(event.currentTarget);
    const path = "system." + textarea.data("path");
    const displaypath = "system.display" + textarea.data("path");
    const content = textarea.val();
    const displaycontent = content.replace(/\n/g, "<br>");
    const updateData = {};
    updateData[path] = content;
    updateData[displaypath] = displaycontent;
    await app.object.update(updateData);
  });
});

// Polyglot support
Hooks.once("polyglot.init", (LanguageProvider) => {
  const SW25LanguageProvider = preparePolyglot(LanguageProvider);
  game.polyglot.api.registerSystem(SW25LanguageProvider);
});

/* -------------------------------------------- */
/*  Hotbar Macros                               */
/* -------------------------------------------- */

/**
 * Create a Macro from an Item drop.
 * Get an existing item macro if one exists, otherwise create a new one.
 * @param {Object} data     The dropped data
 * @param {number} slot     The hotbar slot to use
 * @returns {Promise}
 */
function getInitialItemData(actor) {
  // Default item data
  let itemData = [];
  let resvit = false;
  let resmnd = false;
  let init = false;
  let mknow = false;
  let monres = false;
  let monwp = false;
  if (actor.type == "character") {
    actor.items.forEach((item) => {
      if (item.name == (effectVitResPC || game.i18n.localize("SW25.Config.ResVit")))
        resvit = true;
      if (item.name == (effectMndResPC || game.i18n.localize("SW25.Config.ResMnd")))
        resmnd = true;
      if (item.name == (effectInitPC || game.i18n.localize("SW25.Config.Init"))) init = true;
      if (item.name == (effectMKnowPC || game.i18n.localize("SW25.Config.MKnow"))) mknow = true;
    });
    if (!resvit) {
      itemData.push({
        name: effectVitResPC || game.i18n.localize("SW25.Config.ResVit"),
        type: "check",
        system: {
          description: "",
          checkskill: "adv",
          checkabi: "vit",
          showbtcheck: true,
        },
      });
    }
    if (!resmnd) {
      itemData.push({
        name: effectMndResPC || game.i18n.localize("SW25.Config.ResMnd"),
        type: "check",
        system: {
          description: "",
          checkskill: "adv",
          checkabi: "mnd",
          showbtcheck: true,
        },
      });
    }
    if (!init) {
      itemData.push({
        name: effectInitPC || game.i18n.localize("SW25.Config.Init"),
        type: "check",
        system: {
          description: "",
          checkskill: "",
          checkabi: "",
          showbtcheck: true,
        },
      });
    }
    if (!mknow) {
      itemData.push({
        name: effectMKnowPC || game.i18n.localize("SW25.Config.MKnow"),
        type: "check",
        system: {
          description: "",
          checkskill: "",
          checkabi: "",
          showbtcheck: true,
        },
      });
    }
  }
  if (actor.type == "monster") {
    actor.items.forEach((item) => {
      if (item.name == game.i18n.localize("SW25.Config.MonRes"))
        monres = true;
      if (
        item.system.label1 == game.i18n.localize("SW25.Config.MonHit") &&
        item.system.label2 == game.i18n.localize("SW25.Config.MonDmg") &&
        item.system.label3 == game.i18n.localize("SW25.Config.MonDge")
      )
        monwp = true;
    });
    if (!monres) {
      itemData.push({
        name: game.i18n.localize("SW25.Config.MonRes"),
        type: "monsterability",
        system: {
          description: "",
          usedice1: true,
          label1: effectVitResMon || game.i18n.localize("SW25.Config.MonResVit"),
          usefix1: true,
          applycheck1: "-",
          usedice2: true,
          label2: effectMndResMon || game.i18n.localize("SW25.Config.MonResMnd"),
          usefix2: true,
          applycheck2: "-",
        },
      });
    }
    if (!monwp) {
      itemData.push({
        name: game.i18n.localize("SW25.Config.MonWp"),
        type: "monsterability",
        system: {
          description: "",
          usedice1: true,
          label1: effectHitMon || game.i18n.localize("SW25.Config.MonHit"),
          usefix1: true,
          applycheck1: "-",
          usedice2: true,
          label2: effectDmgMon || game.i18n.localize("SW25.Config.MonDmg"),
          usefix2: false,
          applycheck2: "on",
          usedice3: true,
          label3: effectDodgeMon || game.i18n.localize("SW25.Config.MonDge"),
          usefix3: true,
          applycheck3: "-",
        },
      });
    }
  }

    return itemData;
}

function registerDocumentHooks() {
  // preCreateActor hook
  Hooks.on("preCreateActor", (actor, options, userId) => {
    // Set default token
    let displayName,
      actorLink,
      appendNumber,
      prependAdjective,
      disposition,
      displayBars;
    /*
    let displayName = 0;
    let actorLink = false;
    let appendNumber = false;
    let prependAdjective = false;
    let disposition = 0;
    let displayBars = 0;
    */
    switch (actor.type) {
      case "character":
        displayName = 50;
        actorLink = true;
        appendNumber = false;
        prependAdjective = false;
        disposition = 1;
        displayBars = 50;
        break;
      case "npc":
        displayName = 30;
        actorLink = true;
        appendNumber = false;
        prependAdjective = false;
        disposition = 0;
        displayBars = 0;
        break;
      case "monster":
        //displayName = 30;
        actorLink = false;
        //appendNumber = true;
        //prependAdjective = true;
        //disposition = -1;
        //displayBars = 40;
        break;
      default:
      /*
        displayName = 0;
        actorLink = false;
        appendNumber = false;
        prependAdjective = false;
        disposition = 0;
        displayBars = 0;
      */
    }
    if (
      actor._stats?.compendiumSource ||
      options._stats?.compendiumSource ||
      actor.folder ||
      options.folder
    ) {
      displayName = actor.prototypeToken.hasOwnProperty("displayName")
        ? actor.prototypeToken.displayName
        : displayName;
      actorLink = actor.prototypeToken.hasOwnProperty("actorLink")
        ? actor.prototypeToken.actorLink
        : actorLink;
      appendNumber = actor.prototypeToken.hasOwnProperty("appendNumber")
        ? actor.prototypeToken.appendNumber
        : appendNumber;
      prependAdjective = actor.prototypeToken.hasOwnProperty("prependAdjective")
        ? actor.prototypeToken.prependAdjective
        : prependAdjective;
      disposition = actor.prototypeToken.hasOwnProperty("disposition")
        ? actor.prototypeToken.disposition
        : disposition;
      displayBars = actor.prototypeToken.hasOwnProperty("displayBars")
        ? actor.prototypeToken.displayBars
        : displayBars;
    }

    const initialItems = getInitialItemData(actor);
    if (initialItems.length) {
      actor.updateSource({
        items: [...actor.toObject().items, ...initialItems],
      });
    }

    // Update actor
    actor.updateSource({
      "prototypeToken.displayName": displayName,
      "prototypeToken.actorLink": actorLink,
      "prototypeToken.appendNumber": appendNumber,
      "prototypeToken.prependAdjective": prependAdjective,
      "prototypeToken.disposition": disposition,
      "prototypeToken.displayBars": displayBars,
    });
  });

  Hooks.on("createItem", async (item, options, userId) => {
    if (userId !== game.user.id) return;
    await syncItemEffects(item);
  });

  Hooks.on("updateActiveEffect", async (effect, updateData, options, userId) => {
    if (userId !== game.user.id) return;
    if (!Object.hasOwn(updateData, "disabled")) return;
    if (effect.parent?.documentName !== "Item") return;
    await syncItemEffects(effect.parent);
  });

  // Item update hook
  Hooks.on("updateItem", async (item, updateData, options, userId) => {
    if (userId !== game.user.id) return;

    if (updateData.system && updateData.system.hasOwnProperty("equip")) {
      await syncItemEffects(item);
    }
  });

}

async function syncItemEffects(item) {
    if (!item.system || !Object.hasOwn(item.system, "equip")) return;
    for (const activeEffect of item.effects) {
      const disabled = !item.system.equip;
      if (activeEffect.disabled !== disabled) {
        await activeEffect.update({ disabled });
      }
    }
}

function refreshPreparedDocuments() {
  game.actors?.forEach((actor) => {
    actor.reset();
    actor.sheet?.render(false);
  });
  game.items?.forEach((item) => item.reset());
}

function registerSystemSettings() {
  // Prepare gamesystem settings.
  const effectNameSettings = [
    ["effectVitResPC", (value) => (effectVitResPC = value)],
    ["effectMndResPC", (value) => (effectMndResPC = value)],
    ["effectInitPC", (value) => (effectInitPC = value)],
    ["effectMKnowPC", (value) => (effectMKnowPC = value)],
    ["effectVitResMon", (value) => (effectVitResMon = value)],
    ["effectMndResMon", (value) => (effectMndResMon = value)],
    ["effectHitMon", (value) => (effectHitMon = value)],
    ["effectDmgMon", (value) => (effectDmgMon = value)],
    ["effectDodgeMon", (value) => (effectDodgeMon = value)],
    ["effectScpMon", (value) => (effectScpMon = value)],
    ["effectCnpMon", (value) => (effectCnpMon = value)],
    ["effectWzpMon", (value) => (effectWzpMon = value)],
    ["effectPrpMon", (value) => (effectPrpMon = value)],
    ["effectMtpMon", (value) => (effectMtpMon = value)],
    ["effectFrpMon", (value) => (effectFrpMon = value)],
    ["effectDrpMon", (value) => (effectDrpMon = value)],
    ["effectDmpMon", (value) => (effectDmpMon = value)],
    ["effectAbpMon", (value) => (effectAbpMon = value)],
    ["effectBmpMon", (value) => (effectBmpMon = value)],
  ];
  for (const [key, setValue] of effectNameSettings) {
    game.settings.register(game.system.id, key, {
      name: game.i18n.localize(`SETTING.${key}.name`),
      hint:
        game.i18n.localize(`SETTING.${key}.hint`) +
        game.i18n.localize(`SETTING.${key}.default`),
      scope: "world",
      config: true,
      type: String,
      default: game.i18n.localize(`SETTING.${key}.default`),
      onChange: (value) => {
        setValue(value);
        refreshPreparedDocuments();
      },
    });
    setValue(game.settings.get(game.system.id, key));
  }
  game.settings.register(game.system.id, "fromCompendium", {
    name: game.i18n.localize("SETTING.fromCompendium.name"),
    hint: game.i18n.localize("SETTING.fromCompendium.hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    requiresReload: true,
  });
  game.settings.register(game.system.id, "defaultCharaAction", {
    name: game.i18n.localize("SETTING.defaultCharaAction.name"),
    hint: game.i18n.localize("SETTING.defaultCharaAction.hint"),
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });

}

async function createItemMacro(data, slot) {
  // First, determine if this is a valid owned item.
  if (data.type !== "Item") return;
  if (!data.uuid.includes("Actor.") && !data.uuid.includes("Token.")) {
    return ui.notifications.warn(
      "You can only create macro buttons for owned Items"
    );
  }
  // If it is, retrieve it based on the uuid.
  const item = await Item.fromDropData(data);

  // Create the macro command using the uuid.
  const command = `game.sw25.rollItemMacro("${data.uuid}");`;
  let macro = game.macros.find(
    (m) => m.name === item.name && m.command === command
  );
  if (!macro) {
    macro = await Macro.create({
      name: item.name,
      type: "script",
      img: item.img,
      command: command,
      flags: { "sw25.itemMacro": true },
    });
  }
  game.user.assignHotbarMacro(macro, slot);
  return false;
}

/**
 * Create a Macro from an Item drop.
 * Get an existing item macro if one exists, otherwise create a new one.
 * @param {string} itemUuid
 */
function rollItemMacro(itemUuid) {
  // Reconstruct the drop data so that we can load the item.
  const dropData = {
    type: "Item",
    uuid: itemUuid,
  };
  // Load the item from the uuid.
  Item.fromDropData(dropData).then((item) => {
    // Determine if the item loaded and if it's an owned item.
    if (!item || !item.parent) {
      const itemName = item?.name ?? itemUuid;
      return ui.notifications.warn(
        `Could not find item ${itemName}. You may need to delete and recreate this macro.`
      );
    }

    // Trigger the item roll
    item.roll();
  });
}

const processedRequests = new Map();
const REQUEST_TTL_MS = 10 * 60 * 1000;

function queryName() {
  return `${game.system.id}.gmRequest`;
}

function requestId() {
  return foundry.utils.randomID(32);
}

function fail(error) {
  return { ok: false, error };
}

function finiteNumber(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function resolveTokenActor(reference) {
  if (!reference || typeof reference !== "object") return null;

  if (typeof reference.tokenUuid === "string" && reference.tokenUuid) {
    const token = await fromUuid(reference.tokenUuid);
    return token?.actor ?? null;
  }

  // Chat messages created before this gateway stored only the token ID.
  if (typeof reference.tokenId === "string" && reference.tokenId) {
    return canvas.tokens.get(reference.tokenId)?.actor ?? null;
  }

  return null;
}

function clampResource(value, actor, resource) {
  const number = finiteNumber(value);
  if (number === null) return null;
  const max = finiteNumber(actor.system?.[resource]?.max);
  return max === null ? number : Math.min(number, max);
}

async function applyRoll(payload) {
  const actor = await resolveTokenActor(payload);
  if (!actor) return fail("target-not-found");

  const resultHP = clampResource(payload.resultHP, actor, "hp");
  const resultMP = clampResource(payload.resultMP, actor, "mp");
  if (resultHP === null || resultMP === null) return fail("invalid-value");

  await actor.update({
    "system.hp.value": resultHP,
    "system.mp.value": resultMP,
  });
  return { ok: true };
}

async function applyResource(payload, resource, valueKey) {
  const actor = await resolveTokenActor(payload);
  if (!actor) return fail("target-not-found");

  const value = clampResource(payload[valueKey], actor, resource);
  if (value === null) return fail("invalid-value");

  await actor.update({ [`system.${resource}.value`]: value });
  return { ok: true };
}

function validEffect(effect) {
  if (!effect || typeof effect !== "object" || Array.isArray(effect)) return false;
  if (typeof effect.name !== "string" || !effect.name) return false;
  if (!Array.isArray(effect.changes)) return false;
  return effect.changes.every((change) =>
    change &&
    typeof change === "object" &&
    typeof change.key === "string" &&
    change.key.startsWith("system.") &&
    Number.isInteger(finiteNumber(change.mode)) &&
    finiteNumber(change.mode) >= 0 &&
    finiteNumber(change.mode) <= 5 &&
    ["string", "number", "boolean"].includes(typeof change.value)
  );
}

async function applyEffect(payload) {
  if (!Array.isArray(payload.targets) || payload.targets.length === 0) {
    return fail("target-not-found");
  }
  if (!Array.isArray(payload.effects) || payload.effects.length === 0) {
    return fail("invalid-effect");
  }
  if (!payload.effects.every(validEffect)) return fail("invalid-effect");
  if (typeof payload.sourceName !== "string" || typeof payload.sourceId !== "string") {
    return fail("invalid-source");
  }
  if (!game.actors.get(payload.sourceId)) return fail("source-not-found");

  const actors = [];
  for (const target of payload.targets) {
    const actor = await resolveTokenActor(target);
    if (!actor) return fail("target-not-found");
    actors.push(actor);
  }

  for (const actor of actors) {
    const effects = payload.effects.map((effect) => {
      const transferred = foundry.utils.duplicate(effect);
      delete transferred._id;
      transferred.disabled = false;
      transferred.sourceName = payload.sourceName;
      transferred.flags = {
        sw25: {
          sourceName: payload.sourceName,
          sourceId: `Actor.${payload.sourceId}`,
        },
      };
      return transferred;
    });
    await actor.createEmbeddedDocuments("ActiveEffect", effects);
  }
  return { ok: true };
}

async function updateLootChat(payload) {
  if (typeof payload.messageId !== "string") return fail("message-not-found");
  const lootCount = finiteNumber(payload.lootCount);
  if (lootCount === null || lootCount < 1) return fail("invalid-value");

  const message = game.messages.get(payload.messageId);
  if (!message?.flags?.sw25?.lootlist) return fail("message-not-found");

  const content = await renderTemplate(
    "systems/sw25-lunachil-maintained/templates/roll/lootlist.hbs",
    {
      flavor: message.flags.sw25.name,
      lootlist: message.flags.sw25.lootlist,
      lootCount,
    }
  );
  await message.update({
    content,
    "flags.sw25.lootCount": lootCount,
  });
  return { ok: true };
}

const handlers = {
  applyRoll,
  applyHp: (payload) => applyResource(payload, "hp", "resultHP"),
  applyMp: (payload) => applyResource(payload, "mp", "resultMP"),
  applyEffect,
  updateLootChat,
};

async function executeGMRequest(request) {
  if (!game.user.isGM) return fail("gm-required");
  if (!request || typeof request !== "object") return fail("invalid-request");

  const handler = handlers[request.method];
  if (!handler) return fail("unknown-method");
  if (typeof request.idempotencyKey !== "string" || !request.idempotencyKey) {
    return fail("invalid-request");
  }
  if (!request.payload || typeof request.payload !== "object") {
    return fail("invalid-request");
  }

  const now = Date.now();
  for (const [key, entry] of processedRequests) {
    if (now - entry.createdAt > REQUEST_TTL_MS) processedRequests.delete(key);
  }

  const existing = processedRequests.get(request.idempotencyKey);
  if (existing) {
    const result = await existing.promise;
    return { ...result, duplicate: true };
  }

  const promise = Promise.resolve()
    .then(() => handler(request.payload))
    .catch((error) => {
      console.error("SW25 GM request failed", error);
      return fail("execution-failed");
    });
  processedRequests.set(request.idempotencyKey, { createdAt: now, promise });
  return promise;
}

/** Register the single GM-request query handler. Call during init. */
export function registerGMRequestGateway() {
  CONFIG.queries[queryName()] = executeGMRequest;
}

/**
 * Send a request to the active GM, or execute it locally when already GM.
 * Callers provide a deterministic idempotency key for user actions that must
 * not be applied twice; otherwise a transport-level key is generated.
 */
export async function requestGM(method, payload, { idempotencyKey } = {}) {
  const request = {
    method,
    payload,
    idempotencyKey: idempotencyKey ?? requestId(),
  };

  if (game.user.isGM) return executeGMRequest(request);

  const gm = game.users.activeGM;
  if (!gm) return fail("gm-not-found");
  try {
    return await gm.query(queryName(), request, { timeout: 30000 });
  } catch (error) {
    console.error("SW25 GM request query failed", error);
    return fail("query-failed");
  }
}

/** Build a token reference that remains valid outside the current scene. */
export function tokenReference(token) {
  return { tokenUuid: token.document.uuid };
}

/** Build a reference from a token ID stored by older chat messages. */
export function legacyTokenReference(tokenId) {
  const token = canvas.tokens.get(tokenId);
  return token ? tokenReference(token) : { tokenId };
}

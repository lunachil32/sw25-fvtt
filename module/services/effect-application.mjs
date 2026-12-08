import { requestGM, tokenReference } from "./gm-request-gateway.mjs";

function effectData(effects) {
  return Array.from(effects, (effect) =>
    typeof effect?.toObject === "function" ? effect.toObject() : effect
  );
}

/** Apply effects to explicitly selected tokens, independent of selection dialogs. */
export async function applyEffectsToTokens(tokens, effects, sourceName, sourceId) {
  return requestGM("applyEffect", {
    targets: Array.from(tokens, (token) => tokenReference(token)),
    effects: effectData(effects),
    sourceName,
    sourceId,
  });
}

/** Create already prepared effects as a batch, or request GM application. */
export async function applyPreparedEffectsToTokens(tokens, effects, sourceName, sourceId) {
  return applyEffectsToTokens(tokens, effects, sourceName, sourceId);
}

/** Dispatch effects through the GM request gateway. */
export async function dispatchEffects(actors, targetIds, effects, sourceName, sourceId) {
  const tokens = targetIds
    .map((tokenId) => canvas.tokens.get(tokenId))
    .filter(Boolean);
  return applyEffectsToTokens(tokens, effects, sourceName, sourceId);
}

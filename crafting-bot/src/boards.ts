/**
 * The two public boards (#recipes and #enchanter-board).
 * Rendering is pure (data in, message payloads out); syncing edits the stored
 * board messages in place and only touches messages whose content changed.
 */
import { GameData, RecipeInfo, recipeLabel } from "./data";
import { Character, Db } from "./db";
import { ButtonStyle, DiscordError, Embed, MessagePayload, Rest, button, row, select, truncate } from "./discord";
import { linesToEmbeds, packEmbeds } from "./embeds";

export const BOARDS = ["recipes", "enchanter"] as const;
export type BoardName = (typeof BOARDS)[number];

const COLOR_RECIPES = 0x3b82f6;
const COLOR_ENCHANTER = 0xa855f7;
const HOT_THRESHOLD = 3;

export interface Snapshot {
  characters: Character[];
  crafters: Map<string, Character[]>;
  have: Map<number, Map<string, string>>;
}

export async function loadSnapshot(db: Db): Promise<Snapshot> {
  const [characters, crafters, have] = await Promise.all([db.allCharacters(), db.craftersByRecipe(), db.allBisHave()]);
  return { characters, crafters, have };
}

export function names(chars: Character[]): string {
  return [...new Set(chars.map((c) => c.name))].join(", ");
}

// ---------- recipes board ----------

export function renderRecipesBoard(data: GameData, snap: Snapshot): MessagePayload[] {
  const embeds: Embed[] = [];
  for (const prof of data.professions) {
    const lines: string[] = [];
    let lastCategory = "";
    for (const r of data.byProfession.get(prof) ?? []) {
      if (r.category !== lastCategory) {
        if (lines.length) lines.push("");
        lines.push(`__**${r.category}**__`);
        lastCategory = r.category;
      }
      const who = snap.crafters.get(r.id) ?? [];
      lines.push(`• ${r.name} — ${who.length ? names(who) : "*nobody yet*"}`);
    }
    embeds.push(...linesToEmbeds(`${data.emoji.get(prof)} ${prof}`, lines, COLOR_RECIPES));
  }
  const messages = packEmbeds(embeds);
  if (messages.length) {
    messages[0].content = "📜 **NAVTOK recipe book** — who can craft what. Updates automatically.\nNeed something? Press **🔍 Find a crafter** on the crafting panel, or type `/who`.";
  }
  return messages;
}

// ---------- enchanter board ----------

export interface Need {
  recipe: RecipeInfo;
  needers: { character: Character; slots: string[] }[];
  crafters: Character[];
}

/** Which enchanter formulas are still needed, by whom, sorted by number of members who need them. */
export function computeNeeds(data: GameData, snap: Snapshot): Need[] {
  const needs = new Map<string, Need>();
  for (const c of snap.characters) {
    const have = snap.have.get(c.id) ?? new Map<string, string>();
    for (const { slot, enchant } of data.bisFor(c.class, c.spec)) {
      if (!enchant.recipeId) continue; // not an enchanter formula (arcanum, signet, ...)
      if (have.get(slot) === enchant.recipeId) continue;
      const recipe = data.recipes.get(enchant.recipeId);
      if (!recipe) continue;
      let need = needs.get(recipe.id);
      if (!need) needs.set(recipe.id, (need = { recipe, needers: [], crafters: snap.crafters.get(recipe.id) ?? [] }));
      const existing = need.needers.find((n) => n.character.id === c.id);
      if (existing) existing.slots.push(slot);
      else need.needers.push({ character: c, slots: [slot] });
    }
  }
  return [...needs.values()].sort(
    (a, b) => b.needers.length - a.needers.length || a.crafters.length - b.crafters.length || a.recipe.name.localeCompare(b.recipe.name),
  );
}

export function needLine(n: Need): string {
  const icon = n.needers.length >= HOT_THRESHOLD ? "🔥" : "▫️";
  const can = n.crafters.length ? `✅ ${names(n.crafters)}` : "❌ **NOBODY HAS THE FORMULA**";
  return `${icon} **${recipeLabel(n.recipe)}** — ${n.needers.length} need it · ${can}`;
}

export function neederText(n: Need): string {
  return n.needers
    .map((x) => `${x.character.name}${x.slots.length > 1 ? ` (×${x.slots.length}: ${x.slots.join(", ")})` : ""}`)
    .join(", ");
}

export function renderEnchanterBoard(data: GameData, snap: Snapshot): MessagePayload[] {
  const needs = computeNeeds(data, snap);
  const withSpec = snap.characters.filter((c) => data.bisFor(c.class, c.spec).length > 0);
  const missingFormula = needs.filter((n) => n.crafters.length === 0).length;
  const totalMissing = needs.reduce((s, n) => s + n.needers.reduce((t, x) => t + x.slots.length, 0), 0);

  const summary =
    `📊 **${withSpec.length}** characters registered · **${totalMissing}** enchants still missing · ` +
    `**${missingFormula}** formula${missingFormula === 1 ? "" : "s"} nobody has`;
  const lines = needs.length ? needs.map(needLine) : ["🎉 Nobody is missing a BiS enchant right now."];
  const embeds = linesToEmbeds("✨ Enchanter board — BiS enchants still needed", lines, COLOR_ENCHANTER);
  embeds[embeds.length - 1].footer = { text: "🔥 = 3+ members need it · Use the menu below to see exactly who needs what." };
  const messages = packEmbeds(embeds);
  messages[0].content = summary;

  // Detail: "who needs ..." select menus (25 enchants each, max 4) + full list button.
  const components = [];
  const top = needs.slice(0, 100);
  for (let i = 0; i < top.length; i += 25) {
    const slice = top.slice(i, i + 25);
    components.push(
      row(
        select(
          `eb:who:${i / 25}`,
          i === 0 ? "🔎 Who needs…? Pick an enchant" : `🔎 Who needs…? (more, ${i + 1}–${i + slice.length})`,
          slice.map((n) => ({ label: recipeLabel(n.recipe), value: n.recipe.id, description: `${n.needers.length} need it` })),
        ),
      ),
    );
  }
  components.push(row(button("eb:all", "Full list: who needs what", ButtonStyle.SECONDARY, { emoji: "📋" })));
  messages[messages.length - 1].components = components;
  return messages;
}

/** Ephemeral detail answers for the enchanter board menus. */
export function needDetail(data: GameData, snap: Snapshot, recipeId: string): MessagePayload {
  const n = computeNeeds(data, snap).find((x) => x.recipe.id === recipeId);
  if (!n) return { content: "Nobody needs that enchant any more. 🎉" };
  const r = n.recipe;
  const embed: Embed = {
    title: truncate(`${r.emoji} ${recipeLabel(r)}`, 256),
    color: COLOR_ENCHANTER,
    fields: [
      { name: `Needs it (${n.needers.length})`, value: truncate(neederText(n), 1024) },
      { name: "Can enchant it", value: n.crafters.length ? truncate(names(n.crafters), 1024) : "❌ Nobody has the formula yet" },
      { name: "Formula source", value: truncate(r.source || "unknown", 1024) },
    ],
  };
  if (r.mats.length) embed.fields!.push({ name: "Mats", value: truncate(r.mats.map((m) => `${m.qty}× ${m.name}`).join("\n"), 1024) });
  return { embeds: [embed] };
}

export function fullNeedList(data: GameData, snap: Snapshot): MessagePayload {
  const needs = computeNeeds(data, snap);
  if (!needs.length) return { content: "Nobody is missing a BiS enchant right now. 🎉" };
  const lines = needs.map((n) => `**${recipeLabel(n.recipe)}** (${n.needers.length}): ${neederText(n)}`);
  const embeds = linesToEmbeds("📋 Who needs what", lines, COLOR_ENCHANTER);
  // ephemeral replies are one message: keep within 10 embeds / 6000 chars
  const packed = packEmbeds(embeds);
  const first = packed[0];
  if (packed.length > 1) first.content = "List truncated — the board menus show every enchant.";
  return first;
}

// ---------- syncing ----------

export async function hashPayload(p: MessagePayload): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(p)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function renderBoard(board: BoardName, data: GameData, snap: Snapshot): MessagePayload[] {
  return board === "recipes" ? renderRecipesBoard(data, snap) : renderEnchanterBoard(data, snap);
}

/** Make the stored messages of one board match `payloads`. Returns how many messages were edited/posted/deleted. */
export async function syncBoard(db: Db, rest: Rest, board: BoardName, payloads: MessagePayload[]): Promise<number> {
  const existing = await db.boardMessages(board);
  if (!existing.length) return 0; // board not set up
  const channelId = existing[0].channel_id;
  let calls = 0;
  for (let i = 0; i < payloads.length; i++) {
    const payload = { content: "", embeds: [], components: [], ...payloads[i] };
    const hash = await hashPayload(payload);
    const cur = existing.find((m) => m.idx === i);
    if (cur && cur.hash === hash) continue;
    let messageId = cur?.message_id;
    if (messageId) {
      try {
        await rest.editMessage(channelId, messageId, payload);
      } catch (e) {
        if (!(e instanceof DiscordError && e.status === 404)) throw e;
        messageId = undefined; // someone deleted it: post a new one
      }
    }
    if (!messageId) messageId = (await rest.postMessage(channelId, payload)).id;
    calls++;
    await db.upsertBoardMessage({ board, idx: i, channel_id: channelId, message_id: messageId, hash });
  }
  for (const extra of existing.filter((m) => m.idx >= payloads.length)) {
    try {
      await rest.deleteMessage(channelId, extra.message_id);
    } catch (e) {
      if (!(e instanceof DiscordError && e.status === 404)) throw e;
    }
    calls++;
    await db.deleteBoardMessage(board, extra.idx);
  }
  return calls;
}

const LOCK = "boards";
const DIRTY = "boards_dirty";

/**
 * Re-render and sync both boards. If another rebuild is running, leave a
 * "dirty" note so that rebuild runs once more when it finishes.
 */
export async function refreshBoards(db: Db, rest: Rest, data: GameData, opts: { force?: boolean } = {}): Promise<boolean> {
  if (!(await db.tryLock(LOCK, 60))) {
    await db.setSetting(DIRTY, "1");
    return false;
  }
  try {
    if (opts.force) await db.resetBoardHashes();
    for (let round = 0; round < 3; round++) {
      await db.deleteSetting(DIRTY);
      const snap = await loadSnapshot(db);
      for (const board of BOARDS) await syncBoard(db, rest, board, renderBoard(board, data, snap));
      if (!(await db.getSetting(DIRTY))) break;
    }
  } finally {
    await db.unlock(LOCK);
  }
  return true;
}


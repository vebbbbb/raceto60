/** Adding / removing characters (main + alts), shared by both personal flows. */
import { Character } from "../db";
import { ButtonStyle, InteractionResponse, button, row } from "../discord";
import { H, UserError, boardsChanged, modal, modalValue, reply, update } from "../context";
import { renderProfHome } from "./professions";
import { renderBisHome } from "./bis";

export type Flow = "prof" | "bis";
export const MAX_CHARACTERS = 10;

/** WoW character names: 2–12 letters (accents allowed). Returns the capitalised name or null. */
export function cleanCharacterName(raw: string): string | null {
  const s = raw.trim();
  if (!/^\p{L}{2,12}$/u.test(s)) return null;
  return s[0].toLocaleUpperCase() + s.slice(1).toLocaleLowerCase();
}

/** Best guess of a character name from a Discord display name ("Kari | healer" -> "Kari"). */
export function guessName(displayName: string): string {
  const m = displayName.match(/\p{L}{2,12}/u);
  return m ? cleanCharacterName(m[0]) ?? "" : "";
}

export function addCharacterModal(h: H, flow: Flow, mode: "new" | "upd", first: boolean): InteractionResponse {
  return modal(`char:add:${flow}:${mode}`, first ? "Your character" : "Add an alt", [
    {
      id: "name",
      label: first ? "Your main character's name" : "Character name",
      placeholder: "e.g. Kari",
      value: first ? guessName(h.displayName) : undefined,
      min: 2,
      max: 12,
    },
  ]);
}

export async function ownedCharacter(h: H, id: number | string): Promise<Character> {
  const c = await h.db.character(Number(id));
  if (!c || c.user_id !== h.userId) throw new UserError("That character isn't yours (or was removed). Open the panel again.");
  return c;
}

export async function renderHome(h: H, flow: Flow, charId?: number, notice?: string) {
  const chars = await h.db.characters(h.userId);
  return flow === "prof" ? renderProfHome(h, chars, charId, notice) : renderBisHome(h, chars, charId, notice);
}

/** Open a personal flow from the public panel (new ephemeral message), asking for a name first if needed. */
export async function openFlow(h: H, flow: Flow): Promise<InteractionResponse> {
  const chars = await h.db.characters(h.userId);
  if (!chars.length) return addCharacterModal(h, flow, "new", true);
  await h.db.touchOwnerName(h.userId, h.displayName);
  return reply(await renderHome(h, flow));
}

/** custom_id handlers: char:add:<flow>:<mode> (button or modal submit), char:del:<flow>:<id>, char:delok:<flow>:<id> */
export async function handleCharacter(h: H, action: string, args: string[]): Promise<InteractionResponse> {
  const flow = (args[0] === "bis" ? "bis" : "prof") as Flow;
  if (action === "add") {
    const mode = args[1] === "new" ? "new" : "upd";
    if (h.i.type !== 5) return addCharacterModal(h, flow, mode, false); // button -> show modal
    const name = cleanCharacterName(modalValue(h, "name"));
    if (!name) throw new UserError("Character names are 2–12 letters, no spaces or numbers. Try again.");
    const existing = await h.db.characters(h.userId);
    if (existing.length >= MAX_CHARACTERS && !existing.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      throw new UserError(`You already have ${MAX_CHARACTERS} characters registered. Remove one first.`);
    }
    const c = await h.db.addCharacter(h.userId, h.displayName, name);
    const payload = await renderHome(h, flow, c.id, `✅ Added **${c.name}**.`);
    return mode === "new" ? reply(payload) : update(payload);
  }
  if (action === "del") {
    const c = await ownedCharacter(h, args[1]);
    return update({
      content: `🗑️ Remove **${c.name}** and all of their recipes and BiS data? This can't be undone.`,
      components: [
        row(
          button(`char:delok:${flow}:${c.id}`, `Yes, remove ${c.name}`, ButtonStyle.DANGER),
          button(`${flow}:home:${c.id}`, "Cancel", ButtonStyle.SECONDARY),
        ),
      ],
    });
  }
  if (action === "delok") {
    const c = await ownedCharacter(h, args[1]);
    await h.db.deleteCharacter(c.id);
    boardsChanged(h);
    const chars = await h.db.characters(h.userId);
    if (!chars.length) {
      return update({
        content: `Removed **${c.name}**. You have no characters registered now.`,
        components: [row(button(`char:add:${flow}:upd`, "Add a character", ButtonStyle.PRIMARY, { emoji: "➕" }))],
      });
    }
    return update(await renderHome(h, flow, undefined, `Removed **${c.name}**.`));
  }
  throw new Error(`unknown char action ${action}`);
}

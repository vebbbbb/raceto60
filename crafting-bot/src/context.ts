/** Per-interaction context shared by all handlers, plus response helpers. */
import { GameData } from "./data";
import { Db } from "./db";
import { EPHEMERAL, Interaction, InteractionResponse, MessagePayload, ResponseType, Rest, ComponentType } from "./discord";
import { Ctx, Env } from "./env";
import { refreshBoards } from "./boards";

/** Thrown for problems the user should see (as an ephemeral message), not log. */
export class UserError extends Error {}

export interface H {
  env: Env;
  ctx: Ctx;
  db: Db;
  rest: Rest;
  data: GameData;
  i: Interaction;
  userId: string;
  displayName: string;
}

export function makeH(env: Env, ctx: Ctx, i: Interaction, data: GameData, db: Db, rest: Rest): H {
  const user = i.member?.user ?? i.user;
  if (!user) throw new Error("interaction without user");
  return {
    env, ctx, db, rest, data, i,
    userId: user.id,
    displayName: i.member?.nick || user.global_name || user.username,
  };
}

const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;

export function isOfficer(h: H): boolean {
  const m = h.i.member;
  if (!m) return false;
  if (h.env.OFFICER_ROLE_ID && m.roles.includes(h.env.OFFICER_ROLE_ID)) return true;
  try {
    const perms = BigInt(m.permissions ?? "0");
    return (perms & ADMINISTRATOR) !== 0n || (perms & MANAGE_GUILD) !== 0n;
  } catch {
    return false;
  }
}

export function requireOfficer(h: H): void {
  if (!isOfficer(h)) throw new UserError("Only officers can do that.");
}

// ---------- responses ----------

export const reply = (p: MessagePayload, ephemeral = true): InteractionResponse => ({
  type: ResponseType.CHANNEL_MESSAGE,
  data: { allowed_mentions: { parse: [] }, ...p, ...(ephemeral ? { flags: EPHEMERAL } : {}) },
});
export const update = (p: MessagePayload): InteractionResponse => ({
  type: ResponseType.UPDATE_MESSAGE,
  data: { content: "", embeds: [], components: [], allowed_mentions: { parse: [] }, ...p },
});
export const deferUpdate = (): InteractionResponse => ({ type: ResponseType.DEFERRED_UPDATE_MESSAGE });
export const deferEphemeral = (): InteractionResponse => ({ type: ResponseType.DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });

export function modal(customId: string, title: string, inputs: { id: string; label: string; placeholder?: string; value?: string; min?: number; max?: number }[]): InteractionResponse {
  return {
    type: ResponseType.MODAL,
    data: {
      custom_id: customId,
      title,
      components: inputs.map((x) => ({
        type: ComponentType.ACTION_ROW,
        components: [{
          type: ComponentType.TEXT_INPUT,
          custom_id: x.id,
          label: x.label,
          style: 1,
          required: true,
          ...(x.placeholder ? { placeholder: x.placeholder } : {}),
          ...(x.value ? { value: x.value } : {}),
          ...(x.min ? { min_length: x.min } : {}),
          ...(x.max ? { max_length: x.max } : {}),
        }],
      })),
    },
  };
}

export function modalValue(h: H, id: string): string {
  for (const r of h.i.data?.components ?? []) for (const c of r.components) if (c.custom_id === id) return c.value ?? "";
  return "";
}

/** Run slow work after responding; log instead of crashing. */
export function background(h: H, work: () => Promise<unknown>): void {
  h.ctx.waitUntil(work().catch((e) => console.error("background task failed:", e)));
}

/** Rebuild boards after a data change (in the background, after the response is sent). */
export function boardsChanged(h: H): void {
  background(h, () => refreshBoards(h.db, h.rest, h.data));
}

/** Edit the interaction's original message after a deferred response. */
export function editOriginal(h: H, p: MessagePayload): Promise<unknown> {
  return h.rest.editOriginal(h.env.DISCORD_APPLICATION_ID, h.i.token, { allowed_mentions: { parse: [] }, ...p });
}

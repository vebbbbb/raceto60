import { Db } from "../src/db";
import { gameData, GameData } from "../src/data";
import { makeH } from "../src/context";
import { route } from "../src/router";
import { Interaction } from "../src/discord";
import { Env } from "../src/env";
import { FakeCtx, FakeDiscord, makeD1 } from "./fakes";

export const ENV_BASE = { DISCORD_APPLICATION_ID: "app1", DISCORD_PUBLIC_KEY: "", DISCORD_BOT_TOKEN: "t", OFFICER_ROLE_ID: "999" };

export function world(data: GameData = gameData()) {
  const d1 = makeD1();
  const env: Env = { ...ENV_BASE, DB: d1 };
  const db = new Db(d1);
  const discord = new FakeDiscord();
  const ctx = new FakeCtx();
  let seq = 0;

  function member(userId: string, opts: { officer?: boolean; nick?: string } = {}) {
    return { user: { id: userId, username: `user${userId}`, global_name: null }, nick: opts.nick ?? null, roles: opts.officer ? ["999"] : [], permissions: "0" };
  }

  async function send(userId: string, partial: Partial<Interaction> & { data?: Interaction["data"] }, opts: { officer?: boolean; nick?: string } = {}) {
    const i: Interaction = {
      id: String(++seq), application_id: "app1", token: `tok${seq}`, guild_id: "g1", channel_id: "c1", type: 3,
      member: member(userId, opts), ...partial,
    } as Interaction;
    const h = makeH(env, ctx, i, data, db, discord.rest());
    const res = await route(h);
    await ctx.flush();
    return res as { type: number; data?: any };
  }

  const click = (userId: string, customId: string, opts = {}) => send(userId, { type: 3, data: { custom_id: customId, component_type: 2 } }, opts);
  const choose = (userId: string, customId: string, values: string[], opts = {}) => send(userId, { type: 3, data: { custom_id: customId, component_type: 3, values } }, opts);
  const submit = (userId: string, customId: string, fields: Record<string, string>, opts = {}) =>
    send(userId, { type: 5, data: { custom_id: customId, components: Object.entries(fields).map(([k, v]) => ({ components: [{ custom_id: k, value: v }] })) } }, opts);
  const command = (userId: string, name: string, options: { name: string; value: string }[] = [], opts = {}) =>
    send(userId, { type: 2, data: { name, options: options.map((o) => ({ ...o, type: 3 })) } }, opts);

  return { env, db, discord, ctx, data, send, click, choose, submit, command };
}

/** All string-select components in a response payload. */
export function selects(payload: any): any[] {
  return (payload?.components ?? []).flatMap((r: any) => r.components).filter((c: any) => c.type === 3);
}
export function buttons(payload: any): any[] {
  return (payload?.components ?? []).flatMap((r: any) => r.components).filter((c: any) => c.type === 2);
}

/** Request flow: a public thread per request with Claim / Done / Cancel buttons. */
import { ButtonStyle, Component, Embed, InteractionResponse, MessagePayload, button, row, select, truncate } from "../discord";
import { H, UserError, background, deferUpdate, editOriginal, isOfficer, update } from "../context";
import { Character, RequestRow } from "../db";
import { GameData, RecipeInfo, recipeLabel, enchantKey } from "../data";
import { names, refreshBoards } from "../boards";

export function threadName(r: RecipeInfo, characterName: string): string {
  return truncate(`${r.name} — ${characterName}`, 100);
}

export function requestMessage(req: RequestRow, r: RecipeInfo, crafters: Character[], extra?: string): MessagePayload {
  const pingIds = [...new Set(crafters.map((c) => c.user_id))].filter((id) => id !== req.requester_user_id);
  const statusText = {
    open: "🟡 Open — waiting for a crafter",
    claimed: `🔨 Claimed by <@${req.claimed_by}>`,
    done: "✅ Done",
    cancelled: "✖️ Cancelled",
  }[req.status];
  const embed: Embed = {
    title: truncate(`${r.emoji} ${recipeLabel(r)}`, 256),
    color: req.status === "done" ? 0x22c55e : req.status === "cancelled" ? 0x6b7280 : 0xf59e0b,
    fields: [
      { name: "For", value: `${req.character_name} (<@${req.requester_user_id}>)`, inline: true },
      { name: "Status", value: statusText, inline: true },
      { name: "Mats", value: r.mats.length ? truncate(r.mats.map((m) => `${m.qty}× ${m.name}`).join("\n"), 1024) : "—" },
      { name: "Can craft it", value: crafters.length ? truncate(names(crafters), 1024) : "*Nobody registered yet*" },
    ],
  };
  const components: Component[] = [];
  if (req.status === "open" || req.status === "claimed") {
    components.push(
      row(
        req.status === "open"
          ? button(`req:claim:${req.id}`, "Claim", ButtonStyle.PRIMARY, { emoji: "✋" })
          : button(`req:claimed:${req.id}`, "Claimed", ButtonStyle.SECONDARY, { emoji: "🔨", disabled: true }),
        button(`req:done:${req.id}`, "Done", ButtonStyle.SUCCESS, { emoji: "✅" }),
        button(`req:cancel:${req.id}`, "Cancel", ButtonStyle.DANGER, { emoji: "✖️" }),
      ),
    );
  }
  const who = pingIds.length ? pingIds.map((id) => `<@${id}>`).join(" ") : "Nobody has registered this recipe yet — if you can make it, press **Claim**!";
  return {
    content: truncate(`${who}\n**${req.character_name}** needs **${r.name}**. Bring the mats and arrange a time here.${extra ? `\n${extra}` : ""}`, 2000),
    embeds: [embed],
    components,
    allowed_mentions: { users: pingIds.slice(0, 100) },
  };
}

/**
 * When a request is done and the recipe is a BiS enchant the requester's character
 * still needs, tick it as "have". Returns the slot that was ticked, if any.
 */
export async function tickBisOnDone(h: { db: H["db"]; data: GameData }, req: RequestRow): Promise<string | null> {
  if (!req.character_id) return null;
  const c = await h.db.character(req.character_id);
  if (!c) return null;
  const have = await h.db.bisHave(c.id);
  for (const { slot, enchant } of h.data.bisFor(c.class, c.spec)) {
    if (enchant.recipeId === req.recipe_id && have.get(slot) !== enchantKey(enchant)) {
      await h.db.addBisHave(c.id, slot, enchantKey(enchant));
      return slot;
    }
  }
  return null;
}

async function createRequest(h: H, r: RecipeInfo, character: Character | null): Promise<InteractionResponse> {
  const channelId = await h.db.getSetting("requests_channel");
  if (!channelId) throw new UserError("The requests channel isn't set up yet — ask an officer to run /setup-boards.");
  const characterName = character?.name ?? h.displayName;
  background(h, async () => {
    try {
      const crafters = await h.db.craftersOf(r.id);
      const id = await h.db.createRequest({ recipe_id: r.id, requester_user_id: h.userId, character_id: character?.id ?? null, character_name: characterName });
      const req = (await h.db.request(id))!;
      const thread = await h.rest.createThread(channelId, threadName(r, characterName));
      const msg = await h.rest.postMessage(thread.id, requestMessage(req, r, crafters));
      await h.db.setRequestThread(id, thread.id, msg.id);
      await editOriginal(h, { content: `📨 Request posted: <#${thread.id}> — the crafters have been pinged.`, embeds: [], components: [] });
    } catch (e) {
      console.error("request failed", e);
      await editOriginal(h, { content: "⚠️ Couldn't create the request thread. Ask an officer to check the bot's permissions in the requests channel.", embeds: [], components: [] });
    }
  });
  return deferUpdate();
}

async function loadRequest(h: H, id: string) {
  const req = await h.db.request(Number(id));
  if (!req) throw new UserError("Request not found.");
  const r = h.data.recipes.get(req.recipe_id);
  if (!r) throw new UserError("That recipe is no longer tracked.");
  return { req, r };
}

/** custom_id handlers under "req:". */
export async function handleRequest(h: H, action: string, args: string[]): Promise<InteractionResponse> {
  switch (action) {
    case "new": {
      const r = h.data.recipes.get(args[0]);
      if (!r) throw new UserError("That recipe no longer exists.");
      const chars = await h.db.characters(h.userId);
      if (chars.length > 1) {
        return update({
          content: `Who is **${r.name}** for?`,
          components: [row(select(`req:char:${r.id}`, "Pick your character…", chars.map((c) => ({ label: c.name, value: String(c.id) }))))],
        });
      }
      return createRequest(h, r, chars[0] ?? null);
    }
    case "char": {
      const r = h.data.recipes.get(args[0]);
      if (!r) throw new UserError("That recipe no longer exists.");
      const c = await h.db.character(Number(h.i.data?.values?.[0]));
      if (!c || c.user_id !== h.userId) throw new UserError("That character isn't yours.");
      return createRequest(h, r, c);
    }
    case "claim": {
      const { req, r } = await loadRequest(h, args[0]);
      const crafters = await h.db.craftersOf(r.id);
      const isCrafter = crafters.some((c) => c.user_id === h.userId);
      if (!isCrafter && !isOfficer(h)) {
        throw new UserError(`Only members who can craft **${r.name}** can claim this. Tick it under 🧪 My professions first.`);
      }
      if (!(await h.db.claimRequest(req.id, h.userId))) throw new UserError("This request was already claimed or closed.");
      const updated = (await h.db.request(req.id))!;
      return update(requestMessage(updated, r, crafters));
    }
    case "done":
    case "cancel": {
      const { req, r } = await loadRequest(h, args[0]);
      const crafters = await h.db.craftersOf(r.id);
      const isRequester = req.requester_user_id === h.userId;
      const allowed =
        action === "cancel"
          ? isRequester || isOfficer(h)
          : isRequester || req.claimed_by === h.userId || crafters.some((c) => c.user_id === h.userId) || isOfficer(h);
      if (!allowed) {
        throw new UserError(action === "cancel" ? "Only the requester or an officer can cancel." : "Only the requester, a crafter or an officer can mark this done.");
      }
      if (!(await h.db.closeRequest(req.id, action === "done" ? "done" : "cancelled"))) throw new UserError("This request is already closed.");
      const closed = (await h.db.request(req.id))!;
      let extra = action === "done" ? `✅ Marked done by <@${h.userId}>.` : `✖️ Cancelled by <@${h.userId}>.`;
      let changed = false;
      if (action === "done") {
        const slot = await tickBisOnDone(h, closed);
        if (slot) {
          extra += ` Ticked **${r.name}** (${slot}) on ${closed.character_name}'s BiS list.`;
          changed = true;
        }
      }
      background(h, async () => {
        const payload = { ...requestMessage(closed, r, crafters, extra), allowed_mentions: { parse: [] } };
        // The bot owns the thread message, so edit it directly (more reliable than @original inside threads).
        if (closed.thread_id && closed.message_id) await h.rest.editMessage(closed.thread_id, closed.message_id, payload);
        else await editOriginal(h, payload);
        if (closed.thread_id) {
          try { await h.rest.archiveThread(closed.thread_id); } catch (e) { console.error("archive failed", e); }
        }
        if (changed) await refreshBoards(h.db, h.rest, h.data);
      });
      return deferUpdate();
    }
  }
  throw new Error(`unknown req action ${action}`);
}

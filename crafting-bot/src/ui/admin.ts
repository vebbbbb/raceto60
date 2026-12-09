/** Officer commands: setup-panel, setup-boards, refresh-boards, remove-member, remove-character. */
import { ButtonStyle, DiscordError, InteractionResponse, MessagePayload, button, row, truncate } from "../discord";
import { H, UserError, background, boardsChanged, deferEphemeral, editOriginal, reply, requireOfficer } from "../context";
import { BOARDS, refreshBoards } from "../boards";
import { normalize } from "../data";

export function panelPayload(): MessagePayload {
  return {
    content:
      "## ⚒️ NAVTOK Crafting\n" +
      "Tell us what you can craft, track your BiS enchants, and find someone to make things for you.\n" +
      "Everything you click here is private — only you see it. The boards update by themselves.",
    components: [
      row(
        button("panel:prof", "My professions", ButtonStyle.PRIMARY, { emoji: "🧪" }),
        button("panel:bis", "My BiS enchants", ButtonStyle.PRIMARY, { emoji: "✨" }),
        button("panel:find", "Find a crafter", ButtonStyle.SUCCESS, { emoji: "🔍" }),
      ),
    ],
  };
}

function option(h: H, name: string): string | undefined {
  const o = h.i.data?.options?.find((x) => x.name === name);
  return o?.value === undefined ? undefined : String(o.value);
}

function explain(e: unknown): string {
  if (e instanceof DiscordError && (e.status === 403 || e.status === 50013)) {
    return "the bot is missing permissions there (View Channel, Send Messages, Embed Links, Read Message History)";
  }
  return e instanceof Error ? truncate(e.message, 300) : String(e);
}

export async function handleAdminCommand(h: H, name: string): Promise<InteractionResponse> {
  requireOfficer(h);
  switch (name) {
    case "setup-panel": {
      const channelId = h.i.channel_id!;
      background(h, async () => {
        try {
          const msg = await h.rest.postMessage(channelId, panelPayload());
          let pinned = "and pinned it";
          try { await h.rest.pinMessage(channelId, msg.id); } catch { pinned = "(couldn't pin it — pin it yourself, or give the bot Manage Messages)"; }
          await editOriginal(h, { content: `✅ Posted the crafting panel ${pinned}.` });
        } catch (e) {
          await editOriginal(h, { content: `⚠️ Couldn't post the panel: ${explain(e)}.` });
        }
      });
      return deferEphemeral();
    }
    case "setup-boards": {
      const channels = { recipes: option(h, "recipes")!, enchanter: option(h, "enchanter")! };
      const requests = option(h, "requests")!;
      background(h, async () => {
        try {
          await h.db.setSetting("requests_channel", requests);
          for (const board of BOARDS) {
            // Remove the old board messages (best effort), then post a placeholder to anchor the board.
            for (const m of await h.db.boardMessages(board)) {
              try { await h.rest.deleteMessage(m.channel_id, m.message_id); } catch { /* already gone */ }
            }
            await h.db.clearBoard(board);
            const msg = await h.rest.postMessage(channels[board], { content: "⏳ Building board…" });
            await h.db.upsertBoardMessage({ board, idx: 0, channel_id: channels[board], message_id: msg.id, hash: "" });
          }
          await refreshBoards(h.db, h.rest, h.data, { force: true });
          await editOriginal(h, {
            content: `✅ Boards posted in <#${channels.recipes}> and <#${channels.enchanter}>. Requests will open threads in <#${requests}>.`,
          });
        } catch (e) {
          await editOriginal(h, { content: `⚠️ Setup failed: ${explain(e)}.` });
        }
      });
      return deferEphemeral();
    }
    case "refresh-boards": {
      background(h, async () => {
        try {
          const ran = await refreshBoards(h.db, h.rest, h.data, { force: true });
          await editOriginal(h, { content: ran ? "✅ Boards rebuilt." : "⏳ A rebuild was already running — it will pick up the latest data." });
        } catch (e) {
          await editOriginal(h, { content: `⚠️ Refresh failed: ${explain(e)}.` });
        }
      });
      return deferEphemeral();
    }
    case "remove-member": {
      const userId = option(h, "member") ?? "";
      if (!/^\d{5,25}$/.test(userId)) throw new UserError("Pick a member from the list while typing.");
      const n = await h.db.deleteUser(userId);
      if (!n) throw new UserError("That member has no characters registered.");
      boardsChanged(h);
      return reply({ content: `🗑️ Removed ${n} character${n === 1 ? "" : "s"} of <@${userId}>. The boards will update in a moment.` });
    }
    case "remove-character": {
      const c = await h.db.character(Number(option(h, "character")));
      if (!c) throw new UserError("Pick a character from the list while typing.");
      await h.db.deleteCharacter(c.id);
      boardsChanged(h);
      return reply({ content: `🗑️ Removed **${c.name}** (<@${c.user_id}>). The boards will update in a moment.` });
    }
  }
  throw new Error(`unknown admin command ${name}`);
}

/** Autocomplete for remove-member (one choice per Discord member) and remove-character. */
export async function adminAutocomplete(h: H, command: string, query: string) {
  const q = normalize(query);
  const chars = await h.db.allCharacters();
  if (command === "remove-character") {
    return chars
      .filter((c) => !q || normalize(`${c.name} ${c.owner_name}`).includes(q))
      .slice(0, 25)
      .map((c) => ({ name: truncate(`${c.name} (${c.owner_name || "unknown"})`, 100), value: String(c.id) }));
  }
  const byUser = new Map<string, { owner: string; names: string[] }>();
  for (const c of chars) {
    const u = byUser.get(c.user_id) ?? { owner: c.owner_name, names: [] };
    u.names.push(c.name);
    byUser.set(c.user_id, u);
  }
  return [...byUser.entries()]
    .filter(([, u]) => !q || normalize(`${u.owner} ${u.names.join(" ")}`).includes(q))
    .slice(0, 25)
    .map(([id, u]) => ({ name: truncate(`${u.owner || "unknown"}: ${u.names.join(", ")}`, 100), value: id }));
}

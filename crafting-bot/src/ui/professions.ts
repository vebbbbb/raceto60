/** 🧪 My professions: tick the tracked recipes each character can craft. */
import { Character } from "../db";
import { ButtonStyle, InteractionResponse, MessagePayload, button, row, select, Component } from "../discord";
import { H, UserError, background, deferUpdate, editOriginal, update } from "../context";
import { refreshBoards } from "../boards";
import { CHUNKS_PER_PAGE } from "../data";
import { ownedCharacter } from "./characters";

export async function renderProfHome(h: H, chars: Character[], charId?: number, notice?: string): Promise<MessagePayload> {
  const current = chars.find((c) => c.id === charId) ?? chars[0];
  const counts = await h.db.knownCountsByProfession(current.id, (id) => h.data.recipes.get(id)?.profession);
  const has = [...counts.entries()].map(([p, n]) => `${h.data.emoji.get(p)} ${p} (${n})`).join(", ");
  const components: Component[] = [];
  if (chars.length > 1) {
    components.push(row(select("prof:char", "Character", chars.map((c) => ({ label: c.name, value: String(c.id), default: c.id === current.id })))));
  }
  components.push(
    row(
      select(
        `prof:open:${current.id}`,
        `Pick a profession for ${current.name}…`,
        h.data.professions.map((p) => ({
          label: p,
          value: p,
          emoji: { name: h.data.emoji.get(p)! },
          description: counts.get(p) ? `${counts.get(p)} recipes ticked` : `${h.data.byProfession.get(p)?.length ?? 0} tracked recipes`,
        })),
      ),
    ),
    row(
      button("char:add:prof:upd", "Add alt", ButtonStyle.SECONDARY, { emoji: "➕" }),
      button(`char:del:prof:${current.id}`, `Remove ${current.name}`, ButtonStyle.SECONDARY, { emoji: "🗑️" }),
    ),
  );
  return {
    content:
      (notice ? `${notice}\n` : "") +
      `**🧪 My professions — ${current.name}**\n` +
      `Only special recipes are tracked (drops, reputation, rare vendor formulas, BiS enchants), so this takes a minute.\n` +
      (has ? `Ticked so far: ${has}` : "Nothing ticked yet — pick a profession below."),
    components,
  };
}

export async function renderProfPage(h: H, char: Character, profIdx: number, page: number, notice?: string): Promise<MessagePayload> {
  const prof = h.data.professions[profIdx];
  if (!prof) throw new UserError("That profession no longer exists. Open the panel again.");
  const pages = h.data.pages(prof);
  page = Math.min(Math.max(0, page), pages - 1);
  const known = await h.db.knownRecipes(char.id);
  const all = h.data.byProfession.get(prof) ?? [];
  const ticked = all.filter((r) => known.has(r.id)).length;
  const components: Component[] = [];
  h.data.pageChunks(prof, page).forEach((chunk, k) => {
    const chunkIdx = page * CHUNKS_PER_PAGE + k;
    components.push(
      row(
        select(
          `prof:sel:${char.id}:${profIdx}:${chunkIdx}`,
          `${chunk.category}${chunk.parts > 1 ? ` (${chunk.part}/${chunk.parts})` : ""} — none ticked (${chunk.recipes.length} recipes)`,
          chunk.recipes.map((r) => ({
            label: r.name,
            value: r.id,
            description: r.source,
            default: known.has(r.id),
          })),
          { min: 0, max: chunk.recipes.length },
        ),
      ),
    );
  });
  const buttons = [button(`prof:save:${char.id}:${profIdx}`, "Save", ButtonStyle.SUCCESS, { emoji: "💾" })];
  if (pages > 1) {
    buttons.push(
      page > 0
        ? button(`prof:page:${char.id}:${profIdx}:${page - 1}`, "Previous", ButtonStyle.SECONDARY, { emoji: "◀️" })
        : button(`prof:noop:prev`, "Previous", ButtonStyle.SECONDARY, { emoji: "◀️", disabled: true }),
      page < pages - 1
        ? button(`prof:page:${char.id}:${profIdx}:${page + 1}`, "Next", ButtonStyle.SECONDARY, { emoji: "▶️" })
        : button(`prof:noop:next`, "Next", ButtonStyle.SECONDARY, { emoji: "▶️", disabled: true }),
    );
  }
  buttons.push(button(`prof:home:${char.id}`, "Back", ButtonStyle.SECONDARY, { emoji: "↩️" }));
  components.push(row(...buttons));
  return {
    content:
      (notice ? `${notice}\n` : "") +
      `**${h.data.emoji.get(prof)} ${prof} — ${char.name}** · ${ticked}/${all.length} ticked` +
      (pages > 1 ? ` · page ${page + 1}/${pages}` : "") +
      `\nOpen each menu and tick what you can craft. Your ticks are kept as you go — press **💾 Save** when done to update the boards.`,
    components,
  };
}

/** custom_id handlers under "prof:". */
export async function handleProf(h: H, action: string, args: string[]): Promise<InteractionResponse> {
  const values = h.i.data?.values ?? [];
  switch (action) {
    case "home": {
      const chars = await h.db.characters(h.userId);
      return update(await renderProfHome(h, chars, Number(args[0])));
    }
    case "char": {
      const chars = await h.db.characters(h.userId);
      return update(await renderProfHome(h, chars, Number(values[0])));
    }
    case "open": {
      const char = await ownedCharacter(h, args[0]);
      return update(await renderProfPage(h, char, h.data.professions.indexOf(values[0]), 0));
    }
    case "page": {
      const char = await ownedCharacter(h, args[0]);
      return update(await renderProfPage(h, char, Number(args[1]), Number(args[2])));
    }
    case "sel": {
      const char = await ownedCharacter(h, args[0]);
      const profIdx = Number(args[1]);
      const chunkIdx = Number(args[2]);
      const prof = h.data.professions[profIdx];
      const chunk = prof ? h.data.chunks.get(prof)?.[chunkIdx] : undefined;
      if (!chunk) throw new UserError("The recipe list changed since you opened this. Open the panel again.");
      await h.db.setKnownWithin(char.id, chunk.recipes.map((r) => r.id), values);
      return update(await renderProfPage(h, char, profIdx, Math.floor(chunkIdx / CHUNKS_PER_PAGE)));
    }
    case "save": {
      const char = await ownedCharacter(h, args[0]);
      const profIdx = Number(args[1]);
      background(h, async () => {
        await refreshBoards(h.db, h.rest, h.data);
        const chars = await h.db.characters(h.userId);
        await editOriginal(h, await renderProfHome(h, chars, char.id, `✅ Saved ${h.data.professions[profIdx] ?? ""} for **${char.name}** — the boards are updated.`));
      });
      return deferUpdate();
    }
    case "noop":
      return deferUpdate();
  }
  throw new Error(`unknown prof action ${action}`);
}

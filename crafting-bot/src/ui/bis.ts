/** ✨ My BiS enchants: class + spec fill the list, the user ticks what they already have. */
import { Character } from "../db";
import { ButtonStyle, Embed, InteractionResponse, MessagePayload, button, row, select, Component } from "../discord";
import { H, UserError, background, deferUpdate, editOriginal, update } from "../context";
import { names, refreshBoards } from "../boards";
import { enchantKey } from "../data";
import { ownedCharacter } from "./characters";

export async function renderBisHome(h: H, chars: Character[], charId?: number, notice?: string): Promise<MessagePayload> {
  const c = chars.find((x) => x.id === charId) ?? chars[0];
  const components: Component[] = [];
  const embeds: Embed[] = [];
  if (chars.length > 1) {
    components.push(row(select("bis:char", "Character", chars.map((x) => ({ label: x.name, value: String(x.id), default: x.id === c.id })))));
  }
  components.push(row(select(`bis:class:${c.id}`, "Pick your class…", h.data.classes.map((cls) => ({ label: cls, value: cls, default: cls === c.class })))));
  const specs = c.class ? h.data.specs(c.class) : [];
  if (specs.length) {
    components.push(row(select(`bis:spec:${c.id}`, "Pick your spec…", specs.map((s) => ({ label: s, value: s, default: s === c.spec })))));
  }
  const list = h.data.bisFor(c.class, c.spec);
  if (list.length) {
    const have = await h.db.bisHave(c.id);
    const crafters = await h.db.craftersByRecipe();
    const lines = list.map(({ slot, enchant }) => {
      const got = have.get(slot) === enchantKey(enchant);
      let who = "";
      if (!got) {
        if (!enchant.recipeId) who = enchant.note ? ` · *${enchant.note}*` : " · *not an enchanter formula*";
        else {
          const cs = crafters.get(enchant.recipeId) ?? [];
          who = cs.length ? ` · can do: ${names(cs)}` : " · *nobody has the formula yet*";
        }
      }
      return `${got ? "✅" : "❌"} **${slot}** — ${enchant.name}${who}`;
    });
    const missing = list.filter(({ slot, enchant }) => have.get(slot) !== enchantKey(enchant)).length;
    embeds.push({
      title: `${c.class} — ${c.spec}: BiS enchants`,
      description: lines.join("\n"),
      color: 0xa855f7,
      footer: { text: missing ? `${missing} missing · tick the ones you already have in the menu below` : "All done! 🎉" },
    });
    components.push(
      row(
        select(
          `bis:have:${c.id}`,
          "Which of these do you already have? (none ticked)",
          list.map(({ slot, enchant }) => ({ label: `${slot}: ${enchant.name}`, value: slot, default: have.get(slot) === enchantKey(enchant) })),
          { min: 0, max: list.length },
        ),
      ),
    );
  }
  const buttons = [];
  if (list.length) buttons.push(button(`bis:save:${c.id}`, "Save", ButtonStyle.SUCCESS, { emoji: "💾" }));
  buttons.push(
    button("char:add:bis:upd", "Add alt", ButtonStyle.SECONDARY, { emoji: "➕" }),
    button(`char:del:bis:${c.id}`, `Remove ${c.name}`, ButtonStyle.SECONDARY, { emoji: "🗑️" }),
  );
  components.push(row(...buttons));
  return {
    content:
      (notice ? `${notice}\n` : "") +
      `**✨ My BiS enchants — ${c.name}**\n` +
      (list.length ? "Tick what you already have, then press **💾 Save** to update the enchanter board." : "Pick your class and spec to see your BiS enchants."),
    embeds,
    components,
  };
}

/** Keep only "have" flags whose slot still wants the same enchant. */
export function pruneHave(have: Map<string, string>, list: { slot: string; enchant: { recipeId: string | null; name: string } }[]) {
  const keep: { slot: string; key: string }[] = [];
  for (const { slot, enchant } of list) {
    const key = enchantKey(enchant);
    if (have.get(slot) === key) keep.push({ slot, key });
  }
  return keep;
}

/** custom_id handlers under "bis:". */
export async function handleBis(h: H, action: string, args: string[]): Promise<InteractionResponse> {
  const values = h.i.data?.values ?? [];
  const home = async (id: number, notice?: string) => update(await renderBisHome(h, await h.db.characters(h.userId), id, notice));
  switch (action) {
    case "home":
      return home(Number(args[0]));
    case "char":
      return home(Number(values[0]));
    case "class": {
      const c = await ownedCharacter(h, args[0]);
      const cls = values[0];
      if (!h.data.classes.includes(cls)) throw new UserError("Unknown class.");
      const specs = h.data.specs(cls);
      // Keep the spec if it exists for the new class; auto-pick when there's only one.
      const spec = cls === c.class && c.spec ? c.spec : specs.length === 1 ? specs[0] : null;
      await h.db.setClassSpec(c.id, cls, spec);
      if (spec) await h.db.setBisHave(c.id, pruneHave(await h.db.bisHave(c.id), h.data.bisFor(cls, spec)));
      return home(c.id);
    }
    case "spec": {
      const c = await ownedCharacter(h, args[0]);
      const spec = values[0];
      if (!c.class || !h.data.specs(c.class).includes(spec)) throw new UserError("Unknown spec — pick your class again.");
      await h.db.setClassSpec(c.id, c.class, spec);
      await h.db.setBisHave(c.id, pruneHave(await h.db.bisHave(c.id), h.data.bisFor(c.class, spec)));
      return home(c.id);
    }
    case "have": {
      const c = await ownedCharacter(h, args[0]);
      const list = h.data.bisFor(c.class, c.spec);
      const chosen = new Set(values);
      await h.db.setBisHave(c.id, list.filter((x) => chosen.has(x.slot)).map((x) => ({ slot: x.slot, key: enchantKey(x.enchant) })));
      return home(c.id);
    }
    case "save": {
      const c = await ownedCharacter(h, args[0]);
      background(h, async () => {
        await refreshBoards(h.db, h.rest, h.data);
        await editOriginal(h, await renderBisHome(h, await h.db.characters(h.userId), c.id, "✅ Saved — the enchanter board is updated."));
      });
      return deferUpdate();
    }
  }
  throw new Error(`unknown bis action ${action}`);
}

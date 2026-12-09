/** 🔍 Find a crafter: modal search, /who with autocomplete, and the recipe card. */
import { ButtonStyle, Embed, InteractionResponse, MessagePayload, ResponseType, button, row, select, truncate, LIMITS } from "../discord";
import { H, UserError, modal, modalValue, reply, update } from "../context";
import { RecipeInfo, normalize } from "../data";

export function findModal(): InteractionResponse {
  return modal("find:modal", "Find a crafter", [{ id: "q", label: "Recipe or enchant name", placeholder: "e.g. Crusader", min: 2, max: 60 }]);
}

export function autocompleteChoices(h: H, query: string) {
  return h.data.search(query, LIMITS.AUTOCOMPLETE_CHOICES).map((r) => ({
    name: truncate(`${r.name} — ${r.profession} · ${r.category}`, 100),
    value: r.id,
  }));
}

export async function recipeCard(h: H, r: RecipeInfo): Promise<MessagePayload> {
  const crafters = await h.db.craftersOf(r.id);
  const embed: Embed = {
    title: truncate(`${r.emoji} ${r.name}`, 256),
    color: 0x22c55e,
    fields: [
      {
        name: `Can craft it (${crafters.length})`,
        value: crafters.length ? truncate(crafters.map((c) => `${c.name} (<@${c.user_id}>)`).join("\n"), 1024) : "*Nobody has registered it yet.*",
      },
      { name: "Mats", value: r.mats.length ? truncate(r.mats.map((m) => `${m.qty}× ${m.name}`).join("\n"), 1024) : "—", inline: true },
      { name: "Recipe source", value: truncate(r.source || "—", 1024), inline: true },
    ],
    footer: { text: `${r.profession} · ${r.category}${r.unverified ? " · ⚠️ data not yet verified for Forever" : ""}` },
  };
  if (r.wowheadUrl) embed.url = r.wowheadUrl;
  const requestsReady = !!(await h.db.getSetting("requests_channel"));
  const label = !requestsReady ? "Request (not set up yet)" : crafters.length ? "Request" : "Request anyway";
  return {
    embeds: [embed],
    components: [row(button(`req:new:${r.id}`, label, ButtonStyle.PRIMARY, { emoji: "📨", disabled: !requestsReady }))],
  };
}

/** Show the card if the query clearly means one recipe, otherwise a pick list. */
export async function answerQuery(h: H, query: string): Promise<MessagePayload> {
  const exact = h.data.recipes.get(query);
  if (exact) return recipeCard(h, exact);
  const results = h.data.search(query, 25);
  if (!results.length) {
    return { content: `No tracked recipe matches **${truncate(query, 60)}**.\nOnly special recipes are tracked (drops, reputation, rare formulas, BiS enchants) — common trainer recipes are left out.` };
  }
  const q = normalize(query);
  const exactNames = results.filter((r) => normalize(r.name) === q);
  if (results.length === 1) return recipeCard(h, results[0]);
  if (exactNames.length === 1) return recipeCard(h, exactNames[0]);
  return {
    content: `Several recipes match **${truncate(query, 60)}** — pick one:`,
    components: [row(select("find:pick", "Pick a recipe…", results.map((r) => ({ label: r.name, value: r.id, description: `${r.profession} · ${r.category}` }))))],
  };
}

export async function handleFind(h: H, action: string): Promise<InteractionResponse> {
  if (action === "modal") return reply(await answerQuery(h, modalValue(h, "q")));
  if (action === "pick") {
    const r = h.data.recipes.get(h.i.data?.values?.[0] ?? "");
    if (!r) throw new UserError("That recipe no longer exists.");
    return update(await recipeCard(h, r));
  }
  throw new Error(`unknown find action ${action}`);
}

export function autocompleteResponse(choices: { name: string; value: string }[]): InteractionResponse {
  return { type: ResponseType.AUTOCOMPLETE_RESULT, data: { choices } };
}

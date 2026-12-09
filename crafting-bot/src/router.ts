/** Routes a verified interaction to the right handler. */
import { InteractionResponse, InteractionType, ResponseType } from "./discord";
import { H, UserError, isOfficer, reply } from "./context";
import { openFlow, handleCharacter } from "./ui/characters";
import { handleProf } from "./ui/professions";
import { handleBis } from "./ui/bis";
import { answerQuery, autocompleteChoices, autocompleteResponse, findModal, handleFind } from "./ui/find";
import { handleRequest } from "./ui/requests";
import { adminAutocomplete, handleAdminCommand, panelPayload } from "./ui/admin";
import { fullNeedList, loadSnapshot, needDetail } from "./boards";

const ADMIN_COMMANDS = new Set(["setup-panel", "setup-boards", "refresh-boards", "remove-member", "remove-character"]);

export async function route(h: H): Promise<InteractionResponse> {
  try {
    return await dispatch(h);
  } catch (e) {
    if (e instanceof UserError) return reply({ content: `⚠️ ${e.message}` });
    console.error("interaction failed", h.i.data?.custom_id ?? h.i.data?.name, e);
    return reply({ content: "⚠️ Something went wrong. Try again, and tell an officer if it keeps happening." });
  }
}

async function dispatch(h: H): Promise<InteractionResponse> {
  const { i } = h;
  if (i.type === InteractionType.PING) return { type: ResponseType.PONG };

  if (i.type === InteractionType.AUTOCOMPLETE) {
    const focused = i.data?.options?.find((o) => o.focused);
    const query = String(focused?.value ?? "");
    if (i.data?.name === "who") return autocompleteResponse(autocompleteChoices(h, query));
    if (ADMIN_COMMANDS.has(i.data?.name ?? "") && isOfficer(h)) return autocompleteResponse(await adminAutocomplete(h, i.data!.name!, query));
    return autocompleteResponse([]);
  }

  if (i.type === InteractionType.APPLICATION_COMMAND) {
    const name = i.data?.name ?? "";
    if (name === "ping") return reply({ content: "🏓 Pong! The crafting bot is alive." });
    if (name === "crafting") return reply(panelPayload());
    if (name === "who") {
      const value = String(i.data?.options?.find((o) => o.name === "recipe")?.value ?? "");
      return reply(await answerQuery(h, value));
    }
    if (ADMIN_COMMANDS.has(name)) return handleAdminCommand(h, name);
    throw new Error(`unknown command ${name}`);
  }

  if (i.type === InteractionType.MESSAGE_COMPONENT || i.type === InteractionType.MODAL_SUBMIT) {
    const [prefix, action = "", ...args] = (i.data?.custom_id ?? "").split(":");
    switch (prefix) {
      case "panel":
        if (action === "prof") return openFlow(h, "prof");
        if (action === "bis") return openFlow(h, "bis");
        if (action === "find") return findModal();
        break;
      case "char":
        return handleCharacter(h, action, args);
      case "prof":
        return handleProf(h, action, args);
      case "bis":
        return handleBis(h, action, args);
      case "find":
        return handleFind(h, action);
      case "req":
        return handleRequest(h, action, args);
      case "eb": {
        const snap = await loadSnapshot(h.db);
        if (action === "who") return reply(needDetail(h.data, snap, i.data?.values?.[0] ?? ""));
        if (action === "all") return reply(fullNeedList(h.data, snap));
        break;
      }
    }
    throw new Error(`unknown custom_id ${i.data?.custom_id}`);
  }

  throw new Error(`unknown interaction type ${i.type}`);
}

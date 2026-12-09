import { describe, expect, it } from "vitest";
import { buttons, selects, world } from "./helpers";
import { validatePayload } from "../src/embeds";

const CRUSADER = "ench-weapon-crusader";

async function setup() {
  const w = world();
  await w.command("off", "setup-boards", [{ name: "recipes", value: "100" }, { name: "enchanter", value: "200" }, { name: "requests", value: "300" }], { officer: true });
  return w;
}

function enchanterBoardText(w: ReturnType<typeof world>) {
  return [...w.discord.messages.values()].filter((m) => m.channel === "200").map((m) => JSON.stringify(m.body)).join("\n");
}

describe("first visit", () => {
  it("panel button asks for a character name first (prefilled from nickname), then opens the flow", async () => {
    const w = world();
    const modal = await w.click("u1", "panel:bis", { nick: "Kari | healer" });
    expect(modal.type).toBe(9);
    expect(modal.data.components[0].components[0].value).toBe("Kari");
    const bad = await w.submit("u1", "char:add:bis:new", { name: "K4ri" });
    expect(bad.data.content).toContain("2–12 letters");
    const ok = await w.submit("u1", "char:add:bis:new", { name: "røykepause" });
    expect(ok.type).toBe(4);
    expect(ok.data.flags).toBe(64);
    expect(ok.data.content).toContain("Røykepause");
    // second visit goes straight in
    const again = await w.click("u1", "panel:prof");
    expect(again.type).toBe(4);
    expect(again.data.content).toContain("My professions");
  });

  it("cannot edit someone else's character", async () => {
    const w = world();
    await w.submit("u1", "char:add:prof:new", { name: "Kari" });
    const c = (await w.db.characters("u1"))[0];
    const r = await w.choose("u2", `prof:sel:${c.id}:0:0`, [CRUSADER]);
    expect(r.data.content).toContain("isn't yours");
    expect((await w.db.knownRecipes(c.id)).size).toBe(0);
  });
});

describe("BiS spec change", () => {
  it("keeps 'have' flags only for enchants still in the new spec's list", async () => {
    const w = world();
    await w.submit("u1", "char:add:bis:new", { name: "Kari" });
    const c = (await w.db.characters("u1"))[0];
    await w.choose("u1", `bis:class:${c.id}`, ["Warrior"]);
    await w.choose("u1", `bis:spec:${c.id}`, ["Fury"]);
    const res = await w.choose("u1", `bis:have:${c.id}`, ["Chest", "Main Hand", "Off Hand", "Wrist"]);
    expect(selects(res.data).find((s) => s.custom_id === `bis:have:${c.id}`).options.filter((o: any) => o.default).length).toBe(4);
    // Arms: Chest + Wrist identical, Crusader moves to Two-Hand -> MH/OH flags dropped
    await w.choose("u1", `bis:spec:${c.id}`, ["Arms"]);
    expect([...(await w.db.bisHave(c.id)).keys()].sort()).toEqual(["Chest", "Wrist"]);
    // Protection: different chest/wrist enchants -> both dropped
    await w.choose("u1", `bis:spec:${c.id}`, ["Protection"]);
    expect((await w.db.bisHave(c.id)).size).toBe(0);
  });
});

describe("request loop", () => {
  it("find → request thread pings crafters → claim → Done ticks the BiS enchant and updates the enchanter board", async () => {
    const w = await setup();

    // Ola the enchanter registers Crusader
    await w.submit("ola", "char:add:prof:new", { name: "Ola" });
    const ola = (await w.db.characters("ola"))[0];
    const page = await w.choose("ola", `prof:open:${ola.id}`, ["Enchanting"]);
    const weaponSelect = selects(page.data).find((s) => s.options.some((o: any) => o.value === CRUSADER));
    await w.choose("ola", weaponSelect.custom_id, [CRUSADER]);
    const saved = await w.click("ola", `prof:save:${ola.id}:0`);
    expect(saved.type).toBe(6);
    expect(w.discord.calls.some((c) => c.method === "PATCH" && c.path.includes("/webhooks/app1/") && c.body.content.includes("Saved"))).toBe(true);
    expect([...w.discord.messages.values()].filter((m) => m.channel === "100").map((m) => JSON.stringify(m.body)).join()).toContain("Crusader — Ola");

    // Kari (Fury warrior) needs Crusader on both weapons
    await w.submit("kari", "char:add:bis:new", { name: "Kari" });
    const kari = (await w.db.characters("kari"))[0];
    await w.choose("kari", `bis:class:${kari.id}`, ["Warrior"]);
    await w.choose("kari", `bis:spec:${kari.id}`, ["Fury"]);
    await w.click("kari", `bis:save:${kari.id}`);
    expect(enchanterBoardText(w)).toContain("Crusader (Weapon)** — 1 need it · ✅ Ola");

    // Kari finds a crafter
    const card = await w.command("kari", "who", [{ name: "recipe", value: "crusader" }]);
    expect(card.data.embeds[0].fields[0].value).toContain("Ola (<@ola>)");
    expect(card.data.embeds[0].fields[1].value).toContain("4× Large Brilliant Shard");
    const reqBtn = buttons(card.data)[0];
    expect(reqBtn.disabled).toBeFalsy();

    // Request -> thread named "Crusader — Kari", crafter pinged
    w.discord.reset();
    expect((await w.click("kari", reqBtn.custom_id)).type).toBe(6);
    const thread = w.discord.calls.find((c) => c.path === "/channels/300/threads")!;
    expect(thread.body.name).toBe("Crusader — Kari");
    const threadMsg = w.discord.calls.find((c) => c.method === "POST" && /\/channels\/\d+\/messages$/.test(c.path) && c.path !== "/channels/300/messages")!;
    expect(threadMsg.body.content).toContain("<@ola>");
    expect(threadMsg.body.allowed_mentions.users).toEqual(["ola"]);
    expect(threadMsg.body.embeds[0].fields.find((f: any) => f.name === "Mats").value).toContain("Righteous Orb");
    expect(validatePayload(threadMsg.body)).toEqual([]);
    const reqId = buttons(threadMsg.body).find((b) => b.custom_id.startsWith("req:claim:")).custom_id.split(":")[2];

    // Random member can't claim; Ola can
    expect((await w.click("rando", `req:claim:${reqId}`)).data.content).toContain("Only members who can craft");
    const claimed = await w.click("ola", `req:claim:${reqId}`);
    expect(claimed.type).toBe(7);
    expect(JSON.stringify(claimed.data)).toContain("Claimed by <@ola>");
    expect((await w.click("ola", `req:claim:${reqId}`)).data.content).toContain("already claimed");

    // Done -> BiS ticked, thread archived, board updated (1 slot left: still needs it for the other weapon)
    w.discord.reset();
    expect((await w.click("ola", `req:done:${reqId}`)).type).toBe(6);
    expect([...(await w.db.bisHave(kari.id)).keys()]).toEqual(["Main Hand"]);
    expect(w.discord.calls.some((c) => c.method === "PATCH" && c.body?.archived === true)).toBe(true);
    const edit = w.discord.calls.find((c) => c.method === "PATCH" && c.body?.content?.includes("Ticked"))!;
    expect(edit.body.components).toEqual([]);
    expect(edit.body.allowed_mentions).toEqual({ parse: [] });

    // Second request + Done ticks the off hand; Kari drops off the board
    await w.click("kari", reqBtn.custom_id);
    const req2 = (await w.db.request(Number(reqId) + 1))!;
    await w.click("kari", `req:done:${req2.id}`); // requester can mark done too
    expect([...(await w.db.bisHave(kari.id)).keys()].sort()).toEqual(["Main Hand", "Off Hand"]);
    expect(enchanterBoardText(w)).not.toContain("Crusader (Weapon)** —");

    // Closed requests can't be closed again
    expect((await w.click("kari", `req:cancel:${req2.id}`)).data.content).toContain("already closed");
  });

  it("enchanter board detail menus answer ephemerally", async () => {
    const w = await setup();
    await w.submit("kari", "char:add:bis:new", { name: "Kari" });
    const kari = (await w.db.characters("kari"))[0];
    await w.choose("kari", `bis:class:${kari.id}`, ["Rogue"]);
    await w.choose("kari", `bis:spec:${kari.id}`, ["Combat"]);
    const detail = await w.choose("x", "eb:who:0", [CRUSADER]);
    expect(detail.data.flags).toBe(64);
    expect(detail.data.embeds[0].fields[0].value).toContain("Kari (×2: Main Hand, Off Hand)");
    expect(detail.data.embeds[0].fields[1].value).toContain("Nobody has the formula");
    const all = await w.click("x", "eb:all");
    expect(all.data.embeds[0].description).toContain("Kari");
  });
});

describe("find & autocomplete", () => {
  it("/who autocomplete returns at most 25 choices", async () => {
    const w = world();
    const r = await w.send("u", { type: 4, data: { name: "who", options: [{ name: "recipe", type: 3, value: "", focused: true }] } });
    expect(r.type).toBe(8);
    expect(r.data.choices.length).toBe(25);
    const r2 = await w.send("u", { type: 4, data: { name: "who", options: [{ name: "recipe", type: 3, value: "crus", focused: true }] } });
    expect(r2.data.choices[0].value).toBe(CRUSADER);
  });

  it("modal search shows a pick list for ambiguous names and the card for exact ones", async () => {
    const w = world();
    const many = await w.submit("u", "find:modal", { q: "healing power" });
    expect(selects(many.data)[0].options.length).toBeGreaterThan(1);
    const picked = await w.choose("u", "find:pick", [selects(many.data)[0].options[0].value]);
    expect(picked.type).toBe(7);
    expect(picked.data.embeds.length).toBe(1);
    const exact = await w.submit("u", "find:modal", { q: "crusader" });
    expect(exact.data.embeds[0].title).toContain("Crusader");
    const none = await w.submit("u", "find:modal", { q: "zzzz" });
    expect(none.data.content).toContain("No tracked recipe");
  });

  it("request button is disabled until /setup-boards set the requests channel", async () => {
    const w = world();
    const card = await w.command("u", "who", [{ name: "recipe", value: CRUSADER }]);
    expect(buttons(card.data)[0].disabled).toBe(true);
  });
});

describe("admin removal", () => {
  it("remove-member deletes every character of a member", async () => {
    const w = await setup();
    const gone = "123456789";
    await w.submit(gone, "char:add:prof:new", { name: "Leaver" });
    expect((await w.click(gone, "char:add:prof:upd")).type).toBe(9); // opens modal
    await w.submit(gone, "char:add:prof:upd", { name: "Leaveralt" });
    expect((await w.db.characters(gone)).length).toBe(2);
    const ac = await w.send("off", { type: 4, data: { name: "remove-member", options: [{ name: "member", type: 3, value: "leav", focused: true }] } }, { officer: true });
    expect(ac.data.choices[0]).toEqual({ name: "user123456789: Leaver, Leaveralt", value: gone });
    const r = await w.command("off", "remove-member", [{ name: "member", value: gone }], { officer: true });
    expect(r.data.content).toContain("Removed 2 characters");
    expect((await w.db.characters(gone)).length).toBe(0);
  });
});

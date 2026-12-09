import { describe, expect, it } from "vitest";
import { GameData } from "../src/data";
import { Db } from "../src/db";
import { computeNeeds, loadSnapshot, refreshBoards, renderEnchanterBoard, renderRecipesBoard, syncBoard } from "../src/boards";
import { linesToEmbeds, packEmbeds, splitLines, validatePayload } from "../src/embeds";
import { FakeDiscord, makeD1 } from "./fakes";
import { world } from "./helpers";

function data(nRecipes: number, nProfs = 3) {
  const recipes: any = {};
  for (let p = 0; p < nProfs; p++) {
    recipes[`Prof${p}`] = { emoji: "🛠️", categories: { A: Array.from({ length: nRecipes }, (_, i) => ({ id: `p${p}-r${i}`, name: `A rather long recipe name number ${i}`, mats: [], source: "" })) } };
  }
  const bis = { Warrior: { Arms: { Back: { name: "R0", recipeId: "p0-r0" }, Chest: { name: "R1", recipeId: "p0-r1" }, Head: { name: "Arcanum", recipeId: null } } } };
  return new GameData(recipes, bis);
}

async function seed(db: Db, d: GameData, members: number) {
  for (let m = 0; m < members; m++) {
    const c = await db.addCharacter(`u${m}`, `Owner${m}`, `Charactername${String.fromCharCode(97 + (m % 26))}${String.fromCharCode(97 + Math.floor(m / 26))}`);
    await db.setClassSpec(c.id, "Warrior", "Arms");
    for (const r of d.recipes.values()) await db.setKnownWithin(c.id, [r.id], [r.id]);
  }
}

describe("embed splitting", () => {
  it("splitLines never exceeds the limit and keeps every line", () => {
    const lines = Array.from({ length: 500 }, (_, i) => `line ${i} `.repeat(5));
    const blocks = splitLines(lines, 4096);
    expect(blocks.every((b) => b.length <= 4096)).toBe(true);
    expect(blocks.join("\n").split("\n")).toEqual(lines);
  });

  it("packEmbeds respects 10 embeds and 6000 chars per message", () => {
    const embeds = linesToEmbeds("T", Array.from({ length: 2000 }, (_, i) => `entry ${i} ${"x".repeat(40)}`));
    const msgs = packEmbeds(embeds);
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(validatePayload(m)).toEqual([]);
    expect(msgs.flatMap((m) => m.embeds!).length).toBe(embeds.length);
  });

  it("a big recipes board (40 members, 3×40 recipes) is split into valid messages", async () => {
    const d = data(40);
    const db = new Db(makeD1());
    await seed(db, d, 40);
    const msgs = renderRecipesBoard(d, await loadSnapshot(db));
    expect(msgs.length).toBeGreaterThan(3);
    for (const m of msgs) expect(validatePayload(m)).toEqual([]);
    const text = msgs.flatMap((m) => m.embeds!).map((e) => e.description).join("\n");
    for (let i = 0; i < 40; i++) expect(text).toContain(`number ${i} —`);
  });

  it("enchanter board: sorted by need, NOBODY flag, select menus for detail", async () => {
    const d = data(5, 1);
    const db = new Db(makeD1());
    for (let m = 0; m < 4; m++) {
      const c = await db.addCharacter(`u${m}`, "o", `Char${"abcd"[m]}`);
      await db.setClassSpec(c.id, "Warrior", "Arms");
      if (m === 0) await db.addBisHave(c.id, "Chest", "p0-r1");
    }
    const crafter = await db.addCharacter("u9", "o", "Ola");
    await db.setKnownWithin(crafter.id, ["p0-r0"], ["p0-r0"]);
    const snap = await loadSnapshot(db);
    const needs = computeNeeds(d, snap);
    expect(needs.map((n) => [n.recipe.id, n.needers.length])).toEqual([["p0-r0", 4], ["p0-r1", 3]]); // Ola has no class/spec, so is not counted
    const [msg] = renderEnchanterBoard(d, snap);
    const desc = msg.embeds![0].description!;
    expect(desc.split("\n")[0]).toContain("🔥 **A rather long recipe name number 0 (A)** — 4 need it · ✅ Ola");
    expect(desc).toContain("❌ **NOBODY HAS THE FORMULA**");
    expect(validatePayload(msg)).toEqual([]);
    const sel = (msg.components as any[])[0].components[0];
    expect(sel.custom_id).toBe("eb:who:0");
    expect(sel.options.map((o: any) => o.value)).toEqual(["p0-r0", "p0-r1"]);
  });
});

describe("board syncing", () => {
  it("edits only changed messages, grows and shrinks the board, survives deleted messages", async () => {
    const db = new Db(makeD1());
    const discord = new FakeDiscord();
    const rest = discord.rest();
    const first = await rest.postMessage("50", { content: "placeholder" });
    await db.upsertBoardMessage({ board: "recipes", idx: 0, channel_id: "50", message_id: first.id, hash: "" });

    const a = { content: "A" }, b = { content: "B" }, c = { content: "C" };
    discord.reset();
    expect(await syncBoard(db, rest, "recipes", [a, b])).toBe(2); // edit #0, post #1
    expect(discord.count("PATCH", /messages/)).toBe(1);
    expect(discord.count("POST", /messages/)).toBe(1);

    discord.reset();
    expect(await syncBoard(db, rest, "recipes", [a, b])).toBe(0); // nothing changed -> no API calls
    expect(discord.calls.length).toBe(0);

    expect(await syncBoard(db, rest, "recipes", [a, c])).toBe(1); // only #1 edited

    discord.reset();
    expect(await syncBoard(db, rest, "recipes", [b])).toBe(2); // edit #0, delete #1
    expect(discord.count("DELETE", /messages/)).toBe(1);
    expect((await db.boardMessages("recipes")).length).toBe(1);

    // someone deleted the board message by hand -> it is re-posted
    discord.messages.clear();
    discord.reset();
    expect(await syncBoard(db, rest, "recipes", [a])).toBe(1);
    expect(discord.count("POST", /messages/)).toBe(1);
    const [row] = await db.boardMessages("recipes");
    expect(discord.messages.has(row.message_id)).toBe(true);
  });

  it("does nothing for boards that were never set up", async () => {
    const db = new Db(makeD1());
    const discord = new FakeDiscord();
    expect(await syncBoard(db, discord.rest(), "enchanter", [{ content: "x" }])).toBe(0);
    expect(discord.calls.length).toBe(0);
  });

  it("a second rebuild while one is running only marks the boards dirty", async () => {
    const db = new Db(makeD1());
    const discord = new FakeDiscord();
    expect(await db.tryLock("boards", 60)).toBe(true);
    expect(await refreshBoards(db, discord.rest(), data(1, 1))).toBe(false);
    expect(await db.getSetting("boards_dirty")).toBe("1");
    await db.unlock("boards");
    expect(await refreshBoards(db, discord.rest(), data(1, 1))).toBe(true);
    expect(await db.getSetting("boards_dirty")).toBe(null);
  });

  it("an expired lock can be taken over", async () => {
    const db = new Db(makeD1());
    expect(await db.tryLock("boards", 60, 1000)).toBe(true);
    expect(await db.tryLock("boards", 60, 1030)).toBe(false);
    expect(await db.tryLock("boards", 60, 1061)).toBe(true);
  });

  it("/setup-boards posts both boards and the cron refresh keeps them in sync", async () => {
    const w = world();
    const r = await w.command("u1", "setup-boards", [{ name: "recipes", value: "100" }, { name: "enchanter", value: "200" }, { name: "requests", value: "300" }], { officer: true });
    expect(r.type).toBe(5);
    expect((await w.db.boardMessages("recipes")).length).toBeGreaterThan(0);
    expect((await w.db.boardMessages("enchanter")).length).toBe(1);
    expect(await w.db.getSetting("requests_channel")).toBe("300");
    for (const m of w.discord.messages.values()) expect(validatePayload(m.body)).toEqual([]);
    w.discord.reset();
    await refreshBoards(w.db, w.discord.rest(), w.data);
    expect(w.discord.calls.length).toBe(0); // nothing changed
  });

  it("admin commands are refused for non-officers", async () => {
    const w = world();
    const r = await w.command("u1", "refresh-boards");
    expect(r.data.content).toContain("Only officers");
  });
});

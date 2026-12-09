import { describe, expect, it } from "vitest";
import { GameData, CHUNKS_PER_PAGE } from "../src/data";
import { select } from "../src/discord";
import { validatePayload } from "../src/embeds";
import { buttons, selects, world } from "./helpers";

function bigData(perCategory: number, categories = 6) {
  const cats: Record<string, any[]> = {};
  for (let c = 0; c < categories; c++) {
    cats[`Cat${c}`] = Array.from({ length: perCategory }, (_, i) => ({ id: `r-${c}-${i}`, name: `Recipe ${c}-${i} with a fairly long descriptive name`, mats: [], source: "x".repeat(150) }));
  }
  return new GameData({ Big: { emoji: "🧪", categories: cats } }, { Warrior: { Arms: { Back: { name: "Thing", recipeId: "r-0-0" } } } });
}

describe("select menu limits", () => {
  it("builder refuses more than 25 options or zero options", () => {
    const opts = Array.from({ length: 26 }, (_, i) => ({ label: `o${i}`, value: `v${i}` }));
    expect(() => select("x", "p", opts)).toThrow();
    expect(() => select("x", "p", [])).toThrow();
    expect(() => select("x", "p", opts.slice(0, 25), { max: 99 })).not.toThrow();
    expect((select("x", "p", opts.slice(0, 3), { max: 99 }) as any).max_values).toBe(3);
  });

  it("splits a 60-recipe category into 25/25/10 menus and pages 4 menus at a time", () => {
    const d = bigData(60, 3);
    const chunks = d.chunks.get("Big")!;
    expect(chunks.map((c) => c.recipes.length)).toEqual([25, 25, 10, 25, 25, 10, 25, 25, 10]);
    expect(chunks[1]).toMatchObject({ category: "Cat0", part: 2, parts: 3 });
    expect(d.pages("Big")).toBe(Math.ceil(9 / CHUNKS_PER_PAGE));
  });

  it("every 'My professions' page for big data stays within Discord limits", async () => {
    const w = world(bigData(60, 5));
    const r = await w.submit("u1", "char:add:prof:new", { name: "kari" });
    expect(r.data.content).toContain("Kari");
    const charId = (await w.db.characters("u1"))[0].id;
    // tick everything on every page, then check each page
    for (let page = 0; page < w.data.pages("Big"); page++) {
      const res = await w.click("u1", `prof:page:${charId}:0:${page}`);
      expect(validatePayload(res.data)).toEqual([]);
      expect(res.data.components.length).toBeLessThanOrEqual(5);
      for (const s of selects(res.data)) {
        expect(s.options.length).toBeLessThanOrEqual(25);
        await w.choose("u1", s.custom_id, s.options.map((o: any) => o.value));
      }
      const after = await w.click("u1", `prof:page:${charId}:0:${page}`);
      for (const s of selects(after.data)) expect(s.options.every((o: any) => o.default)).toBe(true);
      for (const b of buttons(after.data)) expect(b.custom_id.length).toBeLessThanOrEqual(100);
      const ids = [...selects(after.data), ...buttons(after.data)].map((c) => c.custom_id);
      expect(new Set(ids).size).toBe(ids.length); // custom_ids unique within a message
    }
    expect((await w.db.knownRecipes(charId)).size).toBe(300);
  });

  it("real data: every profession page and every class/spec BiS screen is valid", async () => {
    const w = world();
    await w.submit("u1", "char:add:bis:new", { name: "Ola" });
    const c = (await w.db.characters("u1"))[0];
    for (let p = 0; p < w.data.professions.length; p++) {
      for (let page = 0; page < w.data.pages(w.data.professions[p]); page++) {
        const res = await w.click("u1", `prof:page:${c.id}:${p}:${page}`);
        expect(res.type).toBe(7);
        expect(validatePayload(res.data)).toEqual([]);
      }
    }
    for (const cls of w.data.classes) {
      await w.choose("u1", `bis:class:${c.id}`, [cls]);
      for (const spec of w.data.specs(cls)) {
        const res = await w.choose("u1", `bis:spec:${c.id}`, [spec]);
        expect(res.type).toBe(7);
        expect(validatePayload(res.data)).toEqual([]);
        expect(selects(res.data).some((s) => s.custom_id === `bis:have:${c.id}`)).toBe(true);
      }
    }
  });
});

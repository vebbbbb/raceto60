/** Test doubles: D1 on top of node:sqlite, a fake Discord REST API, and request signing. */
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { Rest } from "../src/discord";

class Stmt {
  constructor(private db: DatabaseSync, public sql: string, public params: unknown[] = []) {}
  bind(...params: unknown[]) { return new Stmt(this.db, this.sql, params); }
  private p() { return this.params.map((x) => (x === undefined ? null : x)) as never[]; }
  async all<T>() { return { results: this.db.prepare(this.sql).all(...this.p()) as T[], success: true, meta: {} }; }
  async first<T>() { return (this.db.prepare(this.sql).get(...this.p()) as T | undefined) ?? null; }
  async run() { const r = this.db.prepare(this.sql).run(...this.p()); return { success: true, meta: { changes: Number(r.changes) } }; }
}

export function makeD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    exec: async (sql: string) => { db.exec(sql); return { count: 1, duration: 0 }; },
  };
  return d1 as unknown as D1Database;
}

export interface Call { method: string; path: string; body: any }

/** Fake Discord: records calls, stores messages, hands out ids. */
export class FakeDiscord {
  calls: Call[] = [];
  messages = new Map<string, { channel: string; body: any }>();
  nextId = 1000;
  failNext: { status: number; body?: string } | null = null;

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = url.replace("https://discord.com/api/v10", "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    this.calls.push({ method, path, body });
    if (this.failNext) {
      const f = this.failNext;
      this.failNext = null;
      return new Response(f.body ?? "{}", { status: f.status });
    }
    let m: RegExpMatchArray | null;
    if (method === "POST" && (m = path.match(/^\/channels\/(\d+)\/messages$/))) {
      const id = String(this.nextId++);
      this.messages.set(id, { channel: m[1], body });
      return Response.json({ id, channel_id: m[1] });
    }
    if (method === "PATCH" && (m = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/))) {
      if (!this.messages.has(m[2])) return new Response('{"message":"Unknown Message"}', { status: 404 });
      this.messages.set(m[2], { channel: m[1], body });
      return Response.json({ id: m[2] });
    }
    if (method === "DELETE" && (m = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/))) {
      this.messages.delete(m[2]);
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && /^\/channels\/\d+\/threads$/.test(path)) {
      return Response.json({ id: String(this.nextId++) });
    }
    return Response.json({});
  };

  rest() { return new Rest("test-token", this.fetch); }
  count(method: string, re: RegExp) { return this.calls.filter((c) => c.method === method && re.test(c.path)).length; }
  reset() { this.calls = []; }
}

export async function makeKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const publicKeyHex = [...raw].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sign = async (timestamp: string, body: string) => {
    const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, new TextEncoder().encode(timestamp + body)));
    return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  return { publicKeyHex, sign };
}

/** Collects waitUntil promises so tests can await background work. */
export class FakeCtx {
  pending: Promise<unknown>[] = [];
  waitUntil(p: Promise<unknown>) { this.pending.push(p); }
  async flush() { while (this.pending.length) await Promise.all(this.pending.splice(0)); }
}

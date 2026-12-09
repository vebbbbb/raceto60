import { describe, expect, it } from "vitest";
import { verifyDiscordRequest } from "../src/verify";
import { handleRequest } from "../src/index";
import { FakeCtx, makeD1, makeKeys } from "./fakes";
import { ENV_BASE } from "./helpers";

describe("signature verification", () => {
  it("accepts a correctly signed body and rejects tampering", async () => {
    const { publicKeyHex, sign } = await makeKeys();
    const body = JSON.stringify({ type: 1 });
    const sig = await sign("1700000000", body);
    expect(await verifyDiscordRequest(publicKeyHex, sig, "1700000000", body)).toBe(true);
    expect(await verifyDiscordRequest(publicKeyHex, sig, "1700000001", body)).toBe(false);
    expect(await verifyDiscordRequest(publicKeyHex, sig, "1700000000", body + " ")).toBe(false);
    expect(await verifyDiscordRequest(publicKeyHex, null, "1700000000", body)).toBe(false);
    expect(await verifyDiscordRequest(publicKeyHex, sig, null, body)).toBe(false);
    expect(await verifyDiscordRequest(publicKeyHex, "zz" + sig.slice(2), "1700000000", body)).toBe(false);
    expect(await verifyDiscordRequest(publicKeyHex, sig.slice(0, 64), "1700000000", body)).toBe(false);
  });

  it("rejects a signature made with another key", async () => {
    const a = await makeKeys();
    const b = await makeKeys();
    const body = "{}";
    expect(await verifyDiscordRequest(a.publicKeyHex, await b.sign("1", body), "1", body)).toBe(false);
  });

  it("worker returns 401 on bad signatures and PONG on a signed PING", async () => {
    const { publicKeyHex, sign } = await makeKeys();
    const env = { ...ENV_BASE, DISCORD_PUBLIC_KEY: publicKeyHex, DB: makeD1() };
    const body = JSON.stringify({ type: 1, id: "1", application_id: "app1", token: "x" });
    const bad = new Request("https://x/", { method: "POST", body, headers: { "X-Signature-Ed25519": "00".repeat(64), "X-Signature-Timestamp": "1" } });
    expect((await handleRequest(bad, env, new FakeCtx())).status).toBe(401);
    const unsigned = new Request("https://x/", { method: "POST", body });
    expect((await handleRequest(unsigned, env, new FakeCtx())).status).toBe(401);
    const sig = await sign("123", body);
    const good = new Request("https://x/", { method: "POST", body, headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": "123" } });
    const res = await handleRequest(good, env, new FakeCtx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ type: 1 });
  });

  it("answers /ping through the full worker path", async () => {
    const { publicKeyHex, sign } = await makeKeys();
    const env = { ...ENV_BASE, DISCORD_PUBLIC_KEY: publicKeyHex, DB: makeD1() };
    const body = JSON.stringify({ type: 2, id: "2", application_id: "app1", token: "x", data: { name: "ping" }, member: { user: { id: "1", username: "a" }, roles: [] } });
    const sig = await sign("5", body);
    const res = await handleRequest(new Request("https://x/", { method: "POST", body, headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": "5" } }), env, new FakeCtx());
    const json = (await res.json()) as any;
    expect(json.type).toBe(4);
    expect(json.data.content).toContain("Pong");
    expect(json.data.flags).toBe(64);
  });
});

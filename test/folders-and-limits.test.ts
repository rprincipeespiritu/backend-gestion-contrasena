import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { signToken } from "../src/session.js";

// Exercise real HTTP routes and authentication with isolated in-memory DB doubles.
test("folder ownership, hierarchy and free-plan create/restore boundaries", async (t) => {
  const unexpectedQuery = async () => { throw new Error("Unexpected database query in isolated test"); };
  const prisma = {
    folder: { findFirst: unexpectedQuery, findMany: unexpectedQuery, create: unexpectedQuery, update: unexpectedQuery, delete: unexpectedQuery },
    user: { findUnique: unexpectedQuery },
    vaultItem: { findFirst: unexpectedQuery, count: unexpectedQuery, create: unexpectedQuery, update: unexpectedQuery },
  };
  const globals = globalThis as unknown as { prisma?: unknown };
  const previousPrisma = globals.prisma;
  globals.prisma = prisma;
  t.after(() => { globals.prisma = previousPrisma; });
  const { foldersRouter } = await import("../src/routes/folders.js");
  const { itemsRouter } = await import("../src/routes/items.js");
  const previousSecret = process.env.JWT_SECRET;
  const previousLimit = process.env.FREE_ITEM_LIMIT;
  process.env.JWT_SECRET = "isolated-route-test-secret";
  delete process.env.FREE_ITEM_LIMIT;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    if (previousLimit === undefined) delete process.env.FREE_ITEM_LIMIT; else process.env.FREE_ITEM_LIMIT = previousLimit;
  });
  const app = express();
  app.use(express.json());
  app.use("/folders", foldersRouter);
  app.use("/items", itemsRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const token = await signToken("owner", "test@example.test");
  const request = (path: string, method = "GET", body?: unknown) => fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  await t.test("unauthenticated requests are rejected", async () => {
    assert.equal((await fetch(base + "/folders")).status, 401);
  });

  await t.test("creating a child requires an existing parent owned by the session user", async (t) => {
    t.mock.method(prisma.folder, "findFirst", async (args: { where: { id: string; userId: string } }) => {
      assert.equal(args.where.userId, "owner");
      return args.where.id === "own-parent" ? { id: "own-parent" } : null;
    });
    const create = t.mock.method(prisma.folder, "create", async (args: { data: object }) => ({ id: "child", ...args.data }));
    for (const parentId of ["other-user-parent", "missing", "", 42, {}]) {
      const response = await request("/folders", "POST", { nameCipher: "encrypted", parentId });
      assert.equal(response.status, 400);
    }
    assert.equal(create.mock.callCount(), 0);
    const child = await request("/folders", "POST", { nameCipher: "encrypted", parentId: "own-parent" });
    assert.equal(child.status, 200);
    assert.equal((await child.json()).folder.parentId, "own-parent");
    const root = await request("/folders", "POST", { nameCipher: "encrypted" });
    assert.equal((await root.json()).folder.parentId, null);
  });

  await t.test("list and rename retain the parent relationship", async (t) => {
    const child = { id: "child", parentId: "parent", nameCipher: "encrypted" };
    t.mock.method(prisma.folder, "findMany", async (args: { where: { userId: string }; select: { parentId: boolean } }) => {
      assert.equal(args.where.userId, "owner");
      assert.equal(args.select.parentId, true);
      return [child];
    });
    assert.equal((await (await request("/folders")).json()).folders[0].parentId, "parent");
    t.mock.method(prisma.folder, "findFirst", async () => child);
    t.mock.method(prisma.folder, "update", async (args: { data: object; select: { parentId: boolean } }) => {
      assert.equal(args.select.parentId, true);
      return { ...child, ...args.data };
    });
    const renamed = await request("/folders/child", "PATCH", { nameCipher: "renamed" });
    assert.equal((await renamed.json()).folder.parentId, "parent");
  });

  await t.test("a foreign folder cannot be deleted", async (t) => {
    t.mock.method(prisma.folder, "findFirst", async (args: { where: { userId: string } }) => {
      assert.equal(args.where.userId, "owner");
      return null;
    });
    const remove = t.mock.method(prisma.folder, "delete", async () => { throw new Error("Must not delete"); });
    assert.equal((await request("/folders/foreign", "DELETE")).status, 404);
    assert.equal(remove.mock.callCount(), 0);
  });

  await t.test("creation accepts item 100, rejects item 101, and permits premium", async (t) => {
    let count = 99;
    let plan = "free";
    t.mock.method(prisma.user, "findUnique", async () => ({ plan, trialEndsAt: null, planExpiresAt: null }));
    t.mock.method(prisma.vaultItem, "count", async (args: { where: { userId: string; deletedAt: null } }) => {
      assert.deepEqual(args.where, { userId: "owner", deletedAt: null });
      return count;
    });
    const create = t.mock.method(prisma.vaultItem, "create", async () => {
      count++;
      return { id: `item-${count}`, type: "note", folderId: null, cipherBlob: "encrypted", favorite: false, lastUsedAt: null, deletedAt: null, updatedAt: new Date() };
    });
    assert.equal((await request("/items", "POST", { type: "note", cipherBlob: "encrypted" })).status, 200);
    const rejected = await request("/items", "POST", { type: "note", cipherBlob: "encrypted" });
    assert.equal(rejected.status, 403);
    assert.match((await rejected.json()).error, /100 elementos/);
    assert.equal(create.mock.callCount(), 1);
    plan = "premium";
    assert.equal((await request("/items", "POST", { type: "note", cipherBlob: "encrypted" })).status, 200);
  });

  await t.test("both restore endpoints enforce the same 100-item limit", async (t) => {
    let count = 100;
    const trashed = { id: "trashed", type: "note", folderId: null, cipherBlob: "encrypted", favorite: false, lastUsedAt: null, deletedAt: new Date(), updatedAt: new Date() };
    t.mock.method(prisma.user, "findUnique", async () => ({ plan: "free", trialEndsAt: null, planExpiresAt: null }));
    t.mock.method(prisma.vaultItem, "findFirst", async () => trashed);
    t.mock.method(prisma.vaultItem, "count", async () => count);
    const update = t.mock.method(prisma.vaultItem, "update", async () => ({ ...trashed, deletedAt: null }));
    assert.equal((await request("/items/trashed/restore", "POST")).status, 403);
    assert.equal((await request("/items/trashed", "PATCH", { deletedAt: null })).status, 403);
    assert.equal(update.mock.callCount(), 0);
    count = 99;
    assert.equal((await request("/items/trashed/restore", "POST")).status, 200);
    assert.equal((await request("/items/trashed", "PATCH", { deletedAt: null })).status, 200);
  });
});

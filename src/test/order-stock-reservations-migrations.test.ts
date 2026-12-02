import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (relativePath: string) =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");

const editOrder = read("../../drizzle/migrations/0002_edit_order.sql");
const revokeEditOrder = read("../../drizzle/migrations/0003_revoke_public_edit_order.sql");
const reservations = read("../../drizzle/migrations/0004_order_stock_reservations.sql");
const journal = JSON.parse(read("../../drizzle/migrations/meta/_journal.json")) as {
  entries: Array<{ idx: number; tag: string }>;
};

describe("order stock reservation migrations", () => {
  it("keeps migrations 0002 and 0003 re-runnable without destructive schema changes", () => {
    expect(editOrder).toMatch(/create\s+or\s+replace\s+function\s+public\.edit_order/i);
    expect(revokeEditOrder).toMatch(/revoke\s+all\s+on\s+function\s+public\.edit_order/i);
    expect(revokeEditOrder).toMatch(/from\s+public\s*,\s*anon/i);
    expect(revokeEditOrder).toMatch(/to\s+authenticated/i);
    expect(editOrder).not.toMatch(/\bdrop\s+(table|column|function)\b/i);
    expect(revokeEditOrder).not.toMatch(/\bdrop\s+(table|column|function)\b/i);
  });

  it("registers all five SQL migrations exactly once and in execution order", () => {
    expect(journal.entries.map(({ idx, tag }) => [idx, tag])).toEqual([
      [0, "0000_gestock_core_schema"],
      [1, "0001_gestock_business_operations"],
      [2, "0002_edit_order"],
      [3, "0003_revoke_public_edit_order"],
      [4, "0004_order_stock_reservations"],
    ]);
  });

  it("serializes stock checks and counts only confirmed or prepared reservations", () => {
    expect(reservations).toMatch(/create\s+or\s+replace\s+function\s+public\._assert_order_stock_available/i);
    expect(reservations).toMatch(/for\s+update\s+of\s+ar/i);
    expect(reservations).toMatch(/group\s+by\s+\(item\.value->>'article_id'\)::uuid/i);
    expect(reservations).toMatch(/o\.status\s+in\s*\('confirmee'\s*,\s*'preparee'\)/i);
    expect(reservations).toMatch(/_exclude_order\s+is\s+null\s+or\s+o\.id\s*<>\s*_exclude_order/i);
    expect(reservations).toMatch(/revoke\s+all\s+on\s+function\s+public\._assert_order_stock_available/i);
  });

  it("checks stock at confirmation and excludes the delivered order from its own reservation", () => {
    const setStatus = reservations.slice(reservations.indexOf("create or replace function public.set_order_status"));
    const insertSale = reservations.slice(
      reservations.indexOf("create or replace function public._insert_sale"),
      reservations.indexOf("-- Draft orders remain unreserved"),
    );
    expect(setStatus).toMatch(/if\s+_status\s*=\s*'confirmee'\s+then/i);
    expect(setStatus).toMatch(/perform\s+public\._assert_order_stock_available\(_shop,\s*v_lines,\s*_order\)/i);
    expect(insertSale).toMatch(/perform\s+public\._assert_order_stock_available\(_shop,\s*_resolved,\s*_order\)/i);
  });
});

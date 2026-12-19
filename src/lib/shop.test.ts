import { describe, expect, it } from "vitest";
import { computeAccess } from "@/lib/shop";

const NOW = new Date("2026-12-19T12:00:00.000Z");
const BEFORE = "2026-12-18T12:00:00.000Z";
const AFTER = "2026-12-20T12:00:00.000Z";

function shop(plan: string, trial_ends_at: string, subscription_ends_at: string | null) {
  return { plan, trial_ends_at, subscription_ends_at } as Parameters<typeof computeAccess>[0];
}

describe("Accès à l’espace boutique", () => {
  it("autorise un abonnement actif sans date de fin", () => {
    expect(computeAccess(shop("active", BEFORE, null), NOW)).toEqual({
      writable: true,
      status: "active",
      daysLeft: null,
    });
  });

  it("autorise un abonnement dont l’échéance est future", () => {
    expect(computeAccess(shop("active", BEFORE, AFTER), NOW)).toEqual({
      writable: true,
      status: "active",
      daysLeft: 1,
    });
  });

  it("bloque un abonnement expiré", () => {
    expect(computeAccess(shop("active", AFTER, BEFORE), NOW)).toEqual({
      writable: false,
      status: "expired",
      daysLeft: 0,
    });
  });

  it("bloque une échéance d’abonnement illisible", () => {
    expect(computeAccess(shop("active", AFTER, "date-invalide"), NOW)).toEqual({
      writable: false,
      status: "expired",
      daysLeft: 0,
    });
  });

  it("autorise un essai en cours et calcule les jours restants", () => {
    expect(computeAccess(shop("trial", AFTER, null), NOW)).toEqual({
      writable: true,
      status: "trial",
      daysLeft: 1,
    });
  });

  it("bloque un essai expiré", () => {
    expect(computeAccess(shop("trial", BEFORE, null), NOW)).toEqual({
      writable: false,
      status: "expired",
      daysLeft: 0,
    });
  });

  it("bloque une boutique suspendue, même avec une échéance future", () => {
    expect(computeAccess(shop("suspended", AFTER, AFTER), NOW)).toEqual({
      writable: false,
      status: "suspended",
      daysLeft: null,
    });
  });
});

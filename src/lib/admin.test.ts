import { describe, expect, it } from "vitest";
import { adminShopStatus } from "@/lib/admin";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const BEFORE = "2026-12-10T12:00:00.000Z";
const AFTER = "2026-12-12T12:00:00.000Z";

describe("État d’accès affiché par l’administration", () => {
  it("garde une boutique suspendue même si son abonnement est encore valide", () => {
    expect(adminShopStatus({ plan: "suspended", trial_ends_at: AFTER, subscription_ends_at: AFTER }, NOW)).toEqual({ label: "Suspendue", tone: "danger" });
  });

  it("reconnaît un abonnement actif non expiré", () => {
    expect(adminShopStatus({ plan: "active", trial_ends_at: BEFORE, subscription_ends_at: AFTER }, NOW)).toEqual({ label: "Active", tone: "success" });
  });

  it("reconnaît un abonnement actif sans échéance comme accessible, conformément à la règle de l’application", () => {
    expect(adminShopStatus({ plan: "active", trial_ends_at: BEFORE, subscription_ends_at: null }, NOW)).toEqual({ label: "Active · sans échéance", tone: "success" });
  });

  it("signale une échéance d'abonnement illisible comme expirée", () => {
    expect(adminShopStatus({ plan: "active", trial_ends_at: BEFORE, subscription_ends_at: "date-invalide" }, NOW)).toEqual({ label: "Expirée", tone: "warning" });
  });

  it("marque un abonnement dépassé comme expiré", () => {
    expect(adminShopStatus({ plan: "active", trial_ends_at: BEFORE, subscription_ends_at: BEFORE }, NOW)).toEqual({ label: "Expirée", tone: "warning" });
  });

  it("reconnaît un essai encore valide", () => {
    expect(adminShopStatus({ plan: "trial", trial_ends_at: AFTER, subscription_ends_at: null }, NOW)).toEqual({ label: "Essai en cours", tone: "info" });
  });

  it("marque un essai dépassé comme expiré", () => {
    expect(adminShopStatus({ plan: "trial", trial_ends_at: BEFORE, subscription_ends_at: null }, NOW)).toEqual({ label: "Expirée", tone: "warning" });
  });

  it("signale une date d'essai illisible comme expirée", () => {
    expect(adminShopStatus({ plan: "trial", trial_ends_at: "date-invalide", subscription_ends_at: null }, NOW)).toEqual({ label: "Expirée", tone: "warning" });
  });
});

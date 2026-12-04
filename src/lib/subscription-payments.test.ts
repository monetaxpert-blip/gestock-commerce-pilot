import { describe, expect, it } from "vitest";
import {
  MAX_PROOF_SIZE,
  detectProofMime,
  normalizePaymentRecipient,
  validateProofContent,
} from "@/lib/subscription-payments";

describe("subscription payment proof validation", () => {
  it.each([
    ["receipt.jpg", "image/jpeg", [0xff, 0xd8, 0xff, 0x00]],
    ["receipt.png", "image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ["receipt.webp", "image/webp", [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]],
    ["receipt.pdf", "application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ] as const)("accepts a correctly identified %s", (fileName, mime, signature) => {
    const bytes = new Uint8Array(signature);
    expect(detectProofMime(bytes)).toBe(mime);
    expect(validateProofContent({ fileName, declaredMime: mime, size: bytes.length, bytes })).toEqual({
      ok: true,
      mime,
      extension: fileName.split(".").at(-1),
    });
  });

  it("rejects empty and unsupported files", () => {
    expect(validateProofContent({ fileName: "empty.pdf", declaredMime: "application/pdf", size: 0, bytes: new Uint8Array() }).ok).toBe(false);
    expect(validateProofContent({ fileName: "receipt.exe", declaredMime: "application/octet-stream", size: 4, bytes: new Uint8Array([1, 2, 3, 4]) }).ok).toBe(false);
  });

  it("rejects a declared MIME type that differs from the file signature", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
    expect(validateProofContent({ fileName: "receipt.jpg", declaredMime: "image/png", size: bytes.length, bytes })).toMatchObject({ ok: false });
  });

  it("rejects a filename extension that differs from the file signature", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
    expect(validateProofContent({ fileName: "receipt.png", declaredMime: "image/jpeg", size: bytes.length, bytes })).toMatchObject({ ok: false });
  });

  it("rejects truncated files and files above the 5 MB limit", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
    expect(validateProofContent({ fileName: "receipt.jpg", declaredMime: "image/jpeg", size: bytes.length + 1, bytes })).toMatchObject({ ok: false });
    const oversized = new Uint8Array(MAX_PROOF_SIZE + 1);
    oversized.set([0xff, 0xd8, 0xff]);
    expect(validateProofContent({ fileName: "receipt.jpg", declaredMime: "image/jpeg", size: oversized.length, bytes: oversized })).toMatchObject({ ok: false });
  });
});


describe("subscription payment recipient configuration", () => {
  it("normalizes a configured local or international phone number", () => {
    expect(normalizePaymentRecipient(" +221 78 734 73 45 ")).toEqual({
      value: "221787347345",
      label: "+221 78 734 73 45",
      configured: true,
    });
  });

  it("blocks missing or invalid recipient numbers", () => {
    expect(normalizePaymentRecipient(undefined)).toEqual({
      value: "",
      label: "À configurer",
      configured: false,
    });
    expect(normalizePaymentRecipient("123")).toMatchObject({ configured: false, label: "À configurer" });
  });
});

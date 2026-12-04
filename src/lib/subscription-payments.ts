export const SUBSCRIPTION_PRICE = 9900;
export const SUBSCRIPTION_DURATION_DAYS = 30;
export const SUBSCRIPTION_CURRENCY = "XOF";
export type PaymentRecipient = { value: string; label: string; configured: boolean };

export function normalizePaymentRecipient(raw: string | undefined | null): PaymentRecipient {
  const label = (raw ?? "").trim();
  const value = label.replace(/\D/g, "");
  const configured = /^\d{8,15}$/.test(value);
  return { value, label: configured ? label : "À configurer", configured };
}

export function getPaymentRecipient(method: PaymentMethod): PaymentRecipient {
  const raw = method === "wave"
    ? import.meta.env["VITE_WAVE_PAYMENT_RECIPIENT"]
    : import.meta.env["VITE_ORANGE_MONEY_PAYMENT_RECIPIENT"];
  return normalizePaymentRecipient(raw);
}
export const PROOF_BUCKET = "subscription-proofs";
export const MAX_PROOF_SIZE = 5 * 1024 * 1024;

export const PAYMENT_METHODS = [
  { value: "wave", label: "Wave" },
  { value: "orange_money", label: "Orange Money" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];
export type RequestStatus = "pending" | "approved" | "rejected";
export type ProofMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export type AdminSubscriptionRequest = {
  id: string;
  shop_id: string;
  shop_name: string;
  shop_phone: string | null;
  requested_by: string;
  requester_name: string | null;
  requester_email: string | null;
  contact_phone: string;
  payment_method: PaymentMethod | null;
  transaction_reference: string | null;
  amount: number;
  currency: string;
  duration_days: number;
  proof_path: string | null;
  proof_mime: string | null;
  proof_size: number | null;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
  decided_by: string | null;
  decider_email: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  subscription_ends_at: string | null;
};

export type ReviewResult = {
  id: string;
  status: RequestStatus;
  decided_at: string;
  subscription_ends_at: string | null;
  idempotent: boolean;
};

export function paymentMethodLabel(method: string | null): string {
  if (method === "wave") return "Wave";
  if (method === "orange_money") return "Orange Money";
  return "Non renseigné";
}

export function requestStatusLabel(status: string): string {
  if (status === "pending") return "En attente";
  if (status === "approved") return "Validée";
  if (status === "rejected") return "Refusée";
  return status;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end));
}

/** Identifie le format à partir des octets, pas du nom ou du type déclaré par le navigateur. */
export function detectProofMime(bytes: Uint8Array): ProofMime | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return null;
}

export function proofExtension(mime: ProofMime, fileName: string): "jpg" | "jpeg" | "png" | "webp" | "pdf" | null {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const extension = match?.[1];
  if (mime === "image/jpeg" && (extension === "jpg" || extension === "jpeg")) return extension;
  if (mime === "image/png" && extension === "png") return "png";
  if (mime === "image/webp" && extension === "webp") return "webp";
  if (mime === "application/pdf" && extension === "pdf") return "pdf";
  return null;
}

export type ProofValidation =
  | { ok: true; mime: ProofMime; extension: "jpg" | "jpeg" | "png" | "webp" | "pdf" }
  | { ok: false; error: string };

export function validateProofContent(input: {
  fileName: string;
  declaredMime: string;
  size: number;
  bytes: Uint8Array;
}): ProofValidation {
  if (input.size <= 0) return { ok: false, error: "Le fichier est vide." };
  if (input.size > MAX_PROOF_SIZE || input.bytes.length > MAX_PROOF_SIZE) {
    return { ok: false, error: "La preuve ne doit pas dépasser 5 Mo." };
  }
  if (input.size !== input.bytes.length) return { ok: false, error: "Le fichier est incomplet. Recommencez le téléversement." };
  const mime = detectProofMime(input.bytes);
  if (!mime) return { ok: false, error: "Format non reconnu. Utilisez une image JPEG, PNG, WebP ou un PDF." };
  if (input.declaredMime && input.declaredMime !== mime) {
    return { ok: false, error: "Le type déclaré du fichier ne correspond pas à son contenu." };
  }
  const extension = proofExtension(mime, input.fileName);
  if (!extension) return { ok: false, error: "L’extension du fichier ne correspond pas à son contenu." };
  return { ok: true, mime, extension };
}


export type SubscriptionReviewHistoryEntry = {
  id: string;
  request_id: string;
  shop_id: string;
  shop_name: string;
  decision: "approved" | "rejected";
  reviewed_at: string;
  amount: number;
  currency: string;
  payment_method: PaymentMethod | null;
  transaction_reference: string | null;
  reason: string | null;
  previous_plan: string;
  previous_subscription_ends_at: string | null;
  resulting_plan: string;
  resulting_subscription_ends_at: string | null;
};

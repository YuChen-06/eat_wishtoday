import { createHash } from "node:crypto";

export const adminPasswordMinLength = 16;
export const adminPasswordMaxLength = 128;

export function normalizeAdminUsername(input: string) {
  const username = input.normalize("NFKC").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,63}$/.test(username) ? username : null;
}

export function adminIdentityEmail(username: string) {
  return `admin-${createHash("sha256").update(username).digest("hex")}@identity.invalid`;
}

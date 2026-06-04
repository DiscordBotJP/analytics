import { createHash, randomBytes } from "node:crypto";

export function createPlainApiToken() {
  const prefix = randomBytes(4).toString("hex");
  const secret = randomBytes(24).toString("base64url");
  const token = `djpa_${prefix}_${secret}`;
  return { prefix, token, hash: hashApiToken(token) };
}

export function hashApiToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function maskToken(prefix: string) {
  return `djpa_${prefix}_...`;
}

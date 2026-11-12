import crypto from "crypto";

/**
 * Encryption for third-party tokens at rest (Strava access/refresh tokens,
 * the intervals.icu API key). Pure — no database — so the formats can be
 * fixture-tested (scripts/dev-check-token-crypto.ts).
 *
 * Two formats exist in the database:
 *
 *   legacy  "<ivHex>:<cipherHex>"               AES-256-CBC, no integrity check
 *   v2      "v2:<ivHex>:<tagHex>:<cipherHex>"   AES-256-GCM, authenticated
 *
 * CBC without a MAC lets anyone who can write the column flip plaintext bits
 * undetected, and a wrong key is only caught by the padding check (which
 * passes by chance about 1 time in 256, returning garbage). New writes are
 * always v2; legacy rows stay readable and are reported as `legacy` so the
 * callers' existing lazy-migration path rewrites them on next use.
 */
const LEGACY_ALGO = "aes-256-cbc";
const GCM_ALGO = "aes-256-gcm";
const V2_PREFIX = "v2";
const GCM_IV_BYTES = 12;

/**
 * Keys in order of preference. New tokens are always written with the first;
 * reads try each in turn, so tokens written before TOKEN_ENCRYPTION_KEY was
 * introduced (encrypted with SESSION_SECRET) stay readable and get migrated
 * on first use — setting the new variable used to break every existing
 * Strava connection with "bad decrypt".
 */
function encryptionKeys(): Buffer[] {
  const secrets = [process.env.TOKEN_ENCRYPTION_KEY, process.env.SESSION_SECRET].filter(
    (v, i, arr): v is string => !!v && arr.indexOf(v) === i
  );
  if (secrets.length === 0) throw new Error("No token encryption key configured");
  return secrets.map((sec) => crypto.createHash("sha256").update(sec).digest());
}

export function encryptToken(token: string): string {
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv(GCM_ALGO, encryptionKeys()[0], iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [V2_PREFIX, iv.toString("hex"), tag.toString("hex"), encrypted.toString("hex")].join(":");
}

/**
 * The pre-GCM writer. Kept ONLY so the fixture check can produce a
 * legacy-format value and prove it still decrypts — never call it from app code.
 */
export function encryptTokenLegacyForTest(
  token: string,
  key: Buffer = encryptionKeys()[0],
  iv: Buffer = crypto.randomBytes(16)
): string {
  const cipher = crypto.createCipheriv(LEGACY_ALGO, key, iv);
  let encrypted = cipher.update(token, "utf8", "hex");
  encrypted += cipher.final("hex");
  return iv.toString("hex") + ":" + encrypted;
}

function decryptWithKey(encrypted: string, key: Buffer): string {
  const parts = encrypted.split(":");
  if (parts[0] === V2_PREFIX) {
    if (parts.length !== 4) throw new Error("Malformed v2 token");
    const [, ivHex, tagHex, data] = parts;
    const decipher = crypto.createDecipheriv(GCM_ALGO, key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(data, "hex")), decipher.final()]).toString("utf8");
  }
  const [ivHex, data] = parts;
  const decipher = crypto.createDecipheriv(LEGACY_ALGO, key, Buffer.from(ivHex, "hex"));
  let decrypted = decipher.update(data, "hex", "utf8");
  decrypted += decipher.final("utf8");
  // CBC has no integrity check: the WRONG key gets past the padding check
  // about 1 time in 256 and yields bytes that are not a token. Tokens are
  // printable text, so treat anything else as "this key does not fit" and
  // let the caller try the next one instead of returning garbage.
  if (/[\u0000-\u001f\ufffd]/.test(decrypted)) throw new Error("Legacy token did not decrypt to text");
  return decrypted;
}

export function isLegacyTokenFormat(encrypted: string): boolean {
  return !encrypted.startsWith(`${V2_PREFIX}:`);
}

/**
 * Decrypts with whichever configured key fits. `legacy` = not what a fresh
 * write would produce (an older key, or the pre-GCM format), so re-encrypt
 * when convenient.
 */
export function decryptTokenDetailed(encrypted: string): { value: string; legacy: boolean } {
  const keys = encryptionKeys();
  const oldFormat = isLegacyTokenFormat(encrypted);
  let lastErr: unknown = null;
  for (let i = 0; i < keys.length; i++) {
    try {
      return { value: decryptWithKey(encrypted, keys[i]), legacy: i > 0 || oldFormat };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Token could not be decrypted with any configured key");
}

export function decryptToken(encrypted: string): string {
  return decryptTokenDetailed(encrypted).value;
}

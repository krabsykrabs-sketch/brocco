/**
 * Fixture check for token encryption at rest (src/lib/token-crypto.ts).
 *   npx tsx scripts/dev-check-token-crypto.ts
 *
 * No database, no network. Proves that new writes are authenticated (GCM),
 * that every value written before the switch (CBC, with either the current
 * or the fallback key) still decrypts, and that those are flagged `legacy`
 * so the callers' lazy migration rewrites them.
 *
 * Exits non-zero on any failure.
 */
import crypto from "crypto";

// Fixed secrets so the run never depends on the developer's .env.
process.env.TOKEN_ENCRYPTION_KEY = "fixture-token-key";
process.env.SESSION_SECRET = "fixture-session-secret";

import {
  encryptToken,
  decryptToken,
  decryptTokenDetailed,
  encryptTokenLegacyForTest,
  isLegacyTokenFormat,
} from "../src/lib/token-crypto";

let failures = 0;
function expect(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ✓ ${name}`);
  else { console.error(`  ✗ ${name}\n    expected ${e}\n    got      ${a}`); failures++; }
}
function throws(fn: () => unknown): boolean {
  try { fn(); return false; } catch { return true; }
}
const keyOf = (secret: string) => crypto.createHash("sha256").update(secret).digest();

const TOKEN = "a1b2c3d4e5f6-strava-refresh-token-äöü";

console.log("New writes (v2 / AES-256-GCM)");
const sealed = encryptToken(TOKEN);
expect("format is v2:<iv>:<tag>:<data>", [sealed.split(":")[0], sealed.split(":").length], ["v2", 4]);
expect("12-byte IV, 16-byte tag", [sealed.split(":")[1].length, sealed.split(":")[2].length], [24, 32]);
expect("round-trips", decryptToken(sealed), TOKEN);
expect("current key + current format is not legacy", decryptTokenDetailed(sealed), { value: TOKEN, legacy: false });
expect("two encryptions of the same token differ (random IV)", encryptToken(TOKEN) === sealed, false);
expect("empty string round-trips", decryptToken(encryptToken("")), "");

console.log("Tampering is detected");
const parts = sealed.split(":");
const flip = (hex: string) => (hex[0] === "0" ? "1" : "0") + hex.slice(1);
expect("flipped ciphertext bit is rejected", throws(() => decryptToken([parts[0], parts[1], parts[2], flip(parts[3])].join(":"))), true);
expect("flipped auth tag is rejected", throws(() => decryptToken([parts[0], parts[1], flip(parts[2]), parts[3]].join(":"))), true);
expect("truncated v2 value is rejected", throws(() => decryptToken(parts.slice(0, 3).join(":"))), true);

console.log("Legacy rows (AES-256-CBC, '<iv>:<data>') stay readable");
// Fixed IVs: with a random one, the wrong-key attempt that precedes the
// fallback would behave differently from run to run.
const IV_A = Buffer.from("101112131415161718191a1b1c1d1e1f", "hex");
const IV_B = Buffer.from("202122232425262728292a2b2c2d2e2f", "hex");
const legacyCurrentKey = encryptTokenLegacyForTest(TOKEN, keyOf("fixture-token-key"), IV_A);
expect("legacy value is recognised as legacy format", isLegacyTokenFormat(legacyCurrentKey), true);
expect("v2 value is not legacy format", isLegacyTokenFormat(sealed), false);
expect(
  "CBC + current key decrypts and is flagged for re-encryption",
  decryptTokenDetailed(legacyCurrentKey),
  { value: TOKEN, legacy: true }
);
const legacyFallbackKey = encryptTokenLegacyForTest(TOKEN, keyOf("fixture-session-secret"), IV_B);
expect(
  "CBC + SESSION_SECRET (pre-TOKEN_ENCRYPTION_KEY rows) decrypts, flagged legacy",
  decryptTokenDetailed(legacyFallbackKey),
  { value: TOKEN, legacy: true }
);
// A value produced by the exact code that ran in production before the
// change (aes-256-cbc, sha256("fixture-session-secret"), fixed IV).
{
  const iv = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
  const c = crypto.createCipheriv("aes-256-cbc", keyOf("fixture-session-secret"), iv);
  const frozen = iv.toString("hex") + ":" + c.update("frozen-token", "utf8", "hex") + c.final("hex");
  expect("independently built CBC value decrypts", decryptToken(frozen), "frozen-token");
}

{
  // The CBC weakness the text check papers over: sweep IVs until the wrong
  // (first) key happens to pass the padding check, and make sure the right
  // (second) key still wins instead of garbage being returned.
  let sawFalsePadding = false;
  let allCorrect = true;
  const nodeCrypto = crypto;
  for (let i = 0; i < 2000; i++) {
    const iv = nodeCrypto.createHash("md5").update(`iv-${i}`).digest();
    const v = encryptTokenLegacyForTest("tok-" + i, keyOf("fixture-session-secret"), iv);
    try {
      const d = nodeCrypto.createDecipheriv("aes-256-cbc", keyOf("fixture-token-key"), iv);
      d.update(v.split(":")[1], "hex"); d.final();
      sawFalsePadding = true; // wrong key, padding accepted
    } catch { /* the usual case */ }
    if (decryptToken(v) !== "tok-" + i) allCorrect = false;
  }
  expect("sweep hit at least one wrong-key padding pass", sawFalsePadding, true);
  expect("…and every value still decrypted to the right token", allCorrect, true);
}

console.log("Key fallback");
{
  // Written while only SESSION_SECRET existed, then TOKEN_ENCRYPTION_KEY was added.
  delete process.env.TOKEN_ENCRYPTION_KEY;
  const writtenWithSessionSecret = encryptToken(TOKEN);
  expect("SESSION_SECRET alone still encrypts/decrypts", decryptTokenDetailed(writtenWithSessionSecret), { value: TOKEN, legacy: false });
  process.env.TOKEN_ENCRYPTION_KEY = "fixture-token-key";
  expect(
    "v2 value sealed with the fallback key decrypts and is flagged legacy",
    decryptTokenDetailed(writtenWithSessionSecret),
    { value: TOKEN, legacy: true }
  );
  // Same secret in both variables must not be tried (or flagged) twice.
  process.env.TOKEN_ENCRYPTION_KEY = "fixture-session-secret";
  expect("identical key in both variables: not legacy", decryptTokenDetailed(writtenWithSessionSecret).legacy, false);
  process.env.TOKEN_ENCRYPTION_KEY = "fixture-token-key";
}
{
  const savedA = process.env.TOKEN_ENCRYPTION_KEY, savedB = process.env.SESSION_SECRET;
  process.env.TOKEN_ENCRYPTION_KEY = "some-other-key";
  process.env.SESSION_SECRET = "another-unrelated-secret";
  expect("unknown key: v2 value is rejected, never garbage", throws(() => decryptToken(sealed)), true);
  delete process.env.TOKEN_ENCRYPTION_KEY;
  delete process.env.SESSION_SECRET;
  expect("no key configured throws", throws(() => encryptToken("x")), true);
  process.env.TOKEN_ENCRYPTION_KEY = savedA;
  process.env.SESSION_SECRET = savedB;
}

if (failures > 0) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nAll token-crypto checks passed");

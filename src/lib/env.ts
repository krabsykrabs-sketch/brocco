/**
 * Fail at boot, not per request. With SESSION_SECRET unset the container
 * used to start "healthy" and then throw inside every request. Called once
 * from instrumentation.ts.
 */
const REQUIRED = ["DATABASE_URL", "SESSION_SECRET", "BASE_URL", "ANTHROPIC_API_KEY"] as const;

const RECOMMENDED: Array<[string, string]> = [
  ["TOKEN_ENCRYPTION_KEY", "Strava/intervals tokens are encrypted with SESSION_SECRET instead; set this BEFORE ever rotating SESSION_SECRET"],
  ["STRAVA_WEBHOOK_SUBSCRIPTION_ID", "webhook events are NOT authenticated — run scripts/register-strava-webhook.ts and set the printed id"],
];

/** Only ever used outside production — it is committed, so it gates nothing. */
const DEV_SIGNUP_ACCESS_CODE = "brocco2026";

/**
 * The shared signup code, or null when signup is closed. The fallback used
 * to apply everywhere, which meant a production deploy without the variable
 * accepted a code anyone can read in the repository. Now: production with
 * SIGNUP_ACCESS_CODE unset = no signups at all; development keeps the
 * convenience default.
 */
export function signupAccessCode(
  env: { SIGNUP_ACCESS_CODE?: string; NODE_ENV?: string } = process.env
): string | null {
  const configured = env.SIGNUP_ACCESS_CODE?.trim();
  if (configured) return configured;
  return env.NODE_ENV === "production" ? null : DEV_SIGNUP_ACCESS_CODE;
}

export function assertEnv(): void {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  for (const [key, why] of RECOMMENDED) {
    if (!process.env[key]) console.warn(`[env] ${key} is not set — ${why}`);
  }
  if (signupAccessCode() === null) {
    console.error(
      "\n[env] ==================================================================\n" +
        "[env] SIGNUP_ACCESS_CODE is not set: SIGNUP IS CLOSED.\n" +
        "[env] Nobody can create an account until it is set (existing users are\n" +
        "[env] unaffected). Set it in the deployment environment and restart.\n" +
        "[env] ==================================================================\n"
    );
  } else if (!process.env.SIGNUP_ACCESS_CODE?.trim()) {
    console.warn("[env] SIGNUP_ACCESS_CODE is not set — development is using the default code from the repo");
  }
}

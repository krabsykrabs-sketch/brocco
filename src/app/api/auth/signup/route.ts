import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { getSession } from "@/lib/session";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { requestTranslator } from "@/lib/i18n-server";
import { signupAccessCode } from "@/lib/env";

// Shared access code gate. brocco.run isn't indexed or advertised anywhere,
// so a simple code handed to friends is deliberate — this is a bouncer for
// drive-by bots, not a security boundary. Set in env (Coolify:
// SIGNUP_ACCESS_CODE) and change it there if it ever leaks. There is no
// production fallback: the old default was committed to the repo, so with
// the variable unset signup is closed rather than open to anyone who read it.

export async function POST(request: NextRequest) {
  const t = requestTranslator(request);
  try {
    // The only auth route that had no rate limit — and the one behind a
    // guessable shared code.
    const ip = clientIp(request);
    if (!rateLimit(`signup:${ip}`, 5, 60 * 60 * 1000)) {
      return NextResponse.json({ error: t("api.auth.tooManyAttemptsLater") }, { status: 429 });
    }

    const expectedCode = signupAccessCode();
    if (expectedCode === null) {
      return NextResponse.json(
        { error: "Sign-up is currently closed. Ask the person who invited you to get in touch with the operator." },
        { status: 403 }
      );
    }

    const { email, name, password, accessCode } = await request.json();

    if (!email || !name || !password || !accessCode) {
      return NextResponse.json(
        { error: t("api.auth.allFieldsRequired") },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: t("api.auth.passwordMin") },
        { status: 400 }
      );
    }

    if (String(accessCode).trim().toLowerCase() !== expectedCode.toLowerCase()) {
      return NextResponse.json(
        { error: t("api.auth.wrongAccessCode") },
        { status: 400 }
      );
    }

    // Check if email already exists
    const existing = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
    });

    if (existing) {
      return NextResponse.json(
        { error: t("api.auth.emailRegistered") },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);

    const user = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: email.toLowerCase().trim(),
          name,
          passwordHash,
          inviteCode: "access-code",
        },
      });

      await tx.userProfile.create({
        data: {
          userId: newUser.id,
          // False until the first-run sheet on Today has asked language,
          // sport and timezone; existing accounts were created with true.
          onboardingCompleted: false,
        },
      });

      return newUser;
    });

    // Set session
    const session = await getSession();
    session.userId = user.id;
    session.email = user.email;
    session.refreshedAt = Date.now();
    await session.save();

    return NextResponse.json({ ok: true, userId: user.id });
  } catch {
    return NextResponse.json(
      { error: t("api.internalError") },
      { status: 500 }
    );
  }
}

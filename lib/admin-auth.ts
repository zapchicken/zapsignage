import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const ADMIN_SESSION_COOKIE = "zap_admin_session";

type AdminCredential = {
  username?: string;
  email?: string;
  password: string;
};

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function parseAdminUsersJson(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const username =
          "username" in item && typeof item.username === "string"
            ? item.username.trim()
            : "";
        const email =
          "email" in item && typeof item.email === "string"
            ? normalizeEmail(item.email)
            : "";
        const password =
          "password" in item && typeof item.password === "string"
            ? item.password.trim()
            : "";
        const normalizedEmail = !email && isEmail(username) ? normalizeEmail(username) : email;
        const normalizedUsername = username || undefined;
        if ((!normalizedUsername && !normalizedEmail) || !password) return null;
        return {
          username: normalizedUsername,
          email: normalizedEmail || undefined,
          password,
        } satisfies AdminCredential;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  } catch {
    return [];
  }
}

function getAdminCredentials() {
  const rawUsers = process.env.ADMIN_USERS_JSON?.trim();
  if (rawUsers) {
    const parsed = parseAdminUsersJson(rawUsers);
    if (parsed.length > 0) return parsed;
  }

  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!password) return [];

  const username = process.env.ADMIN_USERNAME?.trim() || "admin";
  const configuredEmail = process.env.ADMIN_EMAIL?.trim();
  const email =
    configuredEmail && isEmail(configuredEmail)
      ? normalizeEmail(configuredEmail)
      : isEmail(username)
        ? normalizeEmail(username)
        : undefined;

  return [{ username, email, password }];
}

function buildCredentialKey(credential: AdminCredential) {
  return credential.email ?? credential.username ?? "";
}

function buildSessionToken(credential: AdminCredential) {
  return createHash("sha256")
    .update(`${buildCredentialKey(credential)}:${credential.password}`)
    .digest("hex");
}

function buildCompatibleSessionTokens(credential: AdminCredential) {
  const values = new Set<string>();
  const preferred = buildCredentialKey(credential);
  if (preferred) values.add(preferred);
  if (credential.username) values.add(credential.username);
  if (credential.email) values.add(credential.email);

  return Array.from(values).map((value) =>
    createHash("sha256").update(`${value}:${credential.password}`).digest("hex"),
  );
}

function buildLegacySessionToken(password: string) {
  return createHash("sha256").update(password).digest("hex");
}

function safeTokenEquals(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function isAdminSessionValid() {
  const credentials = getAdminCredentials();
  if (credentials.length === 0) return false;

  const cookieStore = await cookies();
  const currentToken = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!currentToken) return false;

  return credentials.some((credential) => {
    const validTokens = [
      ...buildCompatibleSessionTokens(credential),
      buildLegacySessionToken(credential.password),
    ];
    return validTokens.some((token) => safeTokenEquals(token, currentToken));
  });
}

export async function createAdminSession(input: AdminCredential) {
  if ((!input.username && !input.email) || !input.password) {
    throw new Error("Credenciais administrativas inválidas.");
  }

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE, buildSessionToken(input), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearAdminSession() {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE);
}

export async function requireAdminSessionJson() {
  const credentials = getAdminCredentials();
  if (credentials.length === 0) {
    return NextResponse.json(
      { erro: "Credenciais administrativas não configuradas." },
      { status: 500 },
    );
  }

  if (!(await isAdminSessionValid())) {
    return NextResponse.json(
      { erro: "Sessão administrativa inválida." },
      { status: 401 },
    );
  }

  return null;
}

export function validateAdminCredentials(input: {
  email: string;
  password: string;
}) {
  const login = input.email.trim();
  const password = input.password.trim();
  if (!login || !password) return null;
  const normalizedLogin = isEmail(login) ? normalizeEmail(login) : login;

  const match = getAdminCredentials().find((credential) => {
    const matchesEmail = credential.email === normalizedLogin;
    const matchesUsername = credential.username === login;
    return (matchesEmail || matchesUsername) && credential.password === password;
  });

  return match ?? null;
}

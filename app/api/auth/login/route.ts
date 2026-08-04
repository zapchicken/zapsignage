import { NextResponse } from "next/server";
import { createAdminSession, validateAdminCredentials } from "@/lib/admin-auth";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { email?: string; username?: string; password?: string }
    | null;
  const email = body?.email?.trim() ?? body?.username?.trim() ?? "";
  const password = body?.password?.trim() ?? "";

  if (!email || !password) {
    return NextResponse.json(
      { erro: "Informe o e-mail e a senha de acesso." },
      { status: 400 },
    );
  }

  if (email.includes("@") && !isValidEmail(email)) {
    return NextResponse.json({ erro: "Informe um e-mail válido." }, { status: 400 });
  }

  const credentials = validateAdminCredentials({ email, password });
  if (!credentials) {
    return NextResponse.json({ erro: "E-mail ou senha inválidos." }, { status: 401 });
  }

  await createAdminSession(credentials);
  return NextResponse.json({ ok: true });
}

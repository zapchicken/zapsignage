import { NextResponse } from "next/server";
import { createAdminSession, validateAdminCredentials } from "@/lib/admin-auth";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { email?: string; username?: string; password?: string }
    | null;
  const login = body?.email?.trim() ?? body?.username?.trim() ?? "";
  const password = body?.password?.trim() ?? "";

  if (!login || !password) {
    return NextResponse.json(
      { erro: "Informe o e-mail ou usuário e a senha de acesso." },
      { status: 400 },
    );
  }

  if (login.includes("@") && !isValidEmail(login)) {
    return NextResponse.json({ erro: "Informe um e-mail válido." }, { status: 400 });
  }

  const credentials = validateAdminCredentials({ email: login, password });
  if (!credentials) {
    return NextResponse.json({ erro: "E-mail, usuário ou senha inválidos." }, { status: 401 });
  }

  await createAdminSession(credentials);
  return NextResponse.json({ ok: true });
}

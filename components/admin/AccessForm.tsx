"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function AccessForm({ nextUrl }: { nextUrl: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  return (
    <Card
      title="Acesso administrativo"
      description="Digite seu e-mail ou usuário e a senha para liberar o painel de gerenciamento."
      className="border-border/70 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--card)_92%,var(--accent)_8%),var(--card))]"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setErro("");
          const login = email.trim();
          if (!login) {
            setErro("Informe seu e-mail ou usuário para entrar.");
            return;
          }
          if (login.includes("@") && !isValidEmail(login)) {
            setErro("Informe um e-mail válido.");
            return;
          }
          if (!password.trim()) {
            setErro("Informe sua senha.");
            return;
          }
          setEnviando(true);

          try {
            const response = await fetch("/api/auth/login", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ email: login, password }),
            });

            const data = (await response.json().catch(() => ({}))) as { erro?: string };
            if (!response.ok) {
              throw new Error(data.erro ?? "Falha ao autenticar.");
            }

            router.push(nextUrl);
            router.refresh();
          } catch (error) {
            setErro(error instanceof Error ? error.message : "Falha ao autenticar.");
          } finally {
            setEnviando(false);
          }
        }}
      >
        <Input
          type="text"
          placeholder="E-mail ou usuário"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoFocus
          autoComplete="username"
        />

        <div className="relative">
          <Input
            type={mostrarSenha ? "text" : "password"}
            placeholder="Senha"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className="pr-12"
          />
          <button
            type="button"
            onClick={() => setMostrarSenha((current) => !current)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/60 transition-colors hover:text-foreground"
            aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
            title={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
          >
            {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <div className="text-xs text-foreground/62">
          O campo aceita e-mail ou usuário. Com a configuração legada atual, o usuário padrão continua sendo <strong>admin</strong>.
        </div>

        {erro ? (
          <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            {erro}
          </div>
        ) : null}

        <Button type="submit" variant="primary" disabled={enviando}>
          {enviando ? "Entrando..." : "Entrar"}
        </Button>
      </form>
    </Card>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { navItems } from "@/components/admin/nav";
import { useState } from "react";

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);

  const sair = async () => {
    if (saindo) return;
    setSaindo(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setSaindo(false);
      router.push("/acesso");
    }
  };

  return (
    <aside className="hidden h-screen w-64 shrink-0 border-r border-border/70 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--card)_92%,var(--accent)_8%),var(--card))] sm:flex sm:flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] shadow-sm">
          <img src="/tv-favicon.svg" alt="ZapChicken" className="h-8 w-8 object-contain" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold leading-5">ZapChicken</div>
          <div className="text-xs text-foreground/62">Digital Signage</div>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-3 pt-1">
        {navItems.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-colors",
                active
                  ? "border border-transparent bg-accent text-black shadow-sm"
                  : "text-foreground/74 hover:bg-muted",
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="flex flex-col gap-2 px-3 pb-3 pt-2">
        <button
          type="button"
          onClick={sair}
          disabled={saindo}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-danger/25 bg-danger/10 px-3 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger/20 disabled:opacity-60"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          {saindo ? "Saindo…" : "Sair"}
        </button>
      </div>
      <div className="px-5 pb-5 text-xs text-foreground/58">ZapChicken Signage</div>
    </aside>
  );
}


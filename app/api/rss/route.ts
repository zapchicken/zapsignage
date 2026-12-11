import { XMLParser } from "fast-xml-parser";
import { NextResponse } from "next/server";
import { isAdminSessionValid } from "@/lib/admin-auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function get(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function isBlockedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // IPv4 privados / loopback / link-local / metadata
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 loopback / link-local / unique-local
  if (host.includes(":")) {
    if (
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.") ||
      host.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }

  return false;
}

function parseSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function detectCharsetFromContentType(contentType: string | null) {
  if (!contentType) return null;
  const m = /charset=([^;]+)/i.exec(contentType);
  if (!m) return null;
  return m[1]?.trim().toLowerCase() ?? null;
}

function detectCharsetFromXmlProlog(xml: string) {
  const head = xml.slice(0, 256);
  const m = /<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(head);
  if (!m) return null;
  return m[1]?.trim().toLowerCase() ?? null;
}

function decodeXml(buffer: ArrayBuffer, contentType: string | null) {
  const bytes = new Uint8Array(buffer);
  const charsetFromHeader = detectCharsetFromContentType(contentType);
  const tryDecode = (label: string) => {
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      return null;
    }
  };

  const utf8 = tryDecode("utf-8") ?? "";
  const charsetFromProlog = detectCharsetFromXmlProlog(utf8);

  const candidates = [
    charsetFromHeader,
    charsetFromProlog,
    "utf-8",
    "iso-8859-1",
    "windows-1252",
  ].filter((c): c is string => Boolean(c));

  for (const c of candidates) {
    const decoded = tryDecode(c);
    if (decoded) return decoded;
  }
  return utf8;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawUrl = searchParams.get("url")?.trim() ?? "";
  const quantidade = Number(searchParams.get("quantidade") ?? "10");

  if (!rawUrl) {
    return NextResponse.json(
      { ok: false, erro: "Parâmetro 'url' é obrigatório." },
      { status: 400 },
    );
  }

  const parsedUrl = parseSafeHttpUrl(rawUrl);
  if (!parsedUrl) {
    return NextResponse.json(
      { ok: false, erro: "URL de RSS inválida ou não permitida." },
      { status: 400 },
    );
  }

  // Permite apenas feeds RSS cadastrados e ativos, ou chamadas autenticadas do painel admin (botão Testar).
  const isAdmin = await isAdminSessionValid();
  if (!isAdmin) {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase
      .from("rss_sources")
      .select("id")
      .eq("url", rawUrl)
      .eq("ativo", true)
      .limit(1);
    if (error || !data?.length) {
      return NextResponse.json(
        { ok: false, erro: "Fonte RSS não autorizada ou inativa." },
        { status: 403 },
      );
    }
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      headers: {
        "user-agent": "ZapChicken-DigitalSignage/1.0",
        accept: "application/rss+xml, application/xml, text/xml, */*",
      },
      cache: "no-store",
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, erro: `Falha ao buscar RSS (HTTP ${res.status}).` },
        { status: 400 },
      );
    }

    const buffer = await res.arrayBuffer();
    const xml = decodeXml(buffer, res.headers.get("content-type"));
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "",
      textNodeName: "text",
      removeNSPrefix: true,
    });
    const parsed = parser.parse(xml) as unknown;

    const rss = get(parsed, "rss");
    const rssChannel = get(rss, "channel");
    const rssItems = get(rssChannel, "item");

    const feed = get(parsed, "feed");
    const feedEntries = get(feed, "entry");

    const channel = get(parsed, "channel");
    const channelItems = get(channel, "item");

    const items = rssItems ?? feedEntries ?? channelItems ?? [];

    const asArray = Array.isArray(items) ? items : [items];
    const titulos = asArray
      .map((it: unknown) => {
        const title = isRecord(it) ? it.title : undefined;
        if (typeof title === "string") return title;
        const text = isRecord(title) ? title.text : undefined;
        if (typeof text === "string") return text;
        return null;
      })
      .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
      .slice(0, Number.isFinite(quantidade) ? Math.max(1, quantidade) : 10);

    return NextResponse.json({ ok: true, titulos });
  } catch {
    return NextResponse.json(
      { ok: false, erro: "Não foi possível buscar/interpretar o RSS." },
      { status: 400 },
    );
  }
}

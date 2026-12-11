import type {
  Layout,
  LayoutTimelineItem,
  MarketingMessage,
  MediaItem,
  PlayerSettings,
  RssSource,
  ScheduleItem,
  StreamSource,
  Zone,
  ZoneTimelineBlock,
} from "@/lib/types";

export type PlayerBootstrapPayload = {
  generatedAt: number;
  midias: MediaItem[];
  fontesRss: RssSource[];
  streamSources: StreamSource[];
  mensagensMarketing: MarketingMessage[];
  layouts: Layout[];
  zonas: Zone[];
  timelinesByZone: Record<string, ZoneTimelineBlock[]>;
  timelineGlobal: LayoutTimelineItem[];
  agendamentos: ScheduleItem[];
  player: PlayerSettings;
};

const PLAYER_SNAPSHOT_KEY = "zap_player_snapshot_v1";

export function savePlayerSnapshot(payload: PlayerBootstrapPayload) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted browser errors.
  }
}

export function loadPlayerSnapshot(): PlayerBootstrapPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAYER_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlayerBootstrapPayload> | null;
    if (
      !parsed ||
      !Array.isArray(parsed.layouts) ||
      !Array.isArray(parsed.zonas) ||
      !parsed.player ||
      typeof parsed.timelinesByZone !== "object" ||
      parsed.timelinesByZone === null
    ) {
      return null;
    }
    return {
      generatedAt: typeof parsed.generatedAt === "number" ? parsed.generatedAt : 0,
      midias: Array.isArray(parsed.midias) ? parsed.midias : [],
      fontesRss: Array.isArray(parsed.fontesRss) ? parsed.fontesRss : [],
      streamSources: Array.isArray(parsed.streamSources) ? parsed.streamSources : [],
      mensagensMarketing: Array.isArray(parsed.mensagensMarketing)
        ? parsed.mensagensMarketing
        : [],
      layouts: parsed.layouts,
      zonas: parsed.zonas,
      timelinesByZone: parsed.timelinesByZone,
      timelineGlobal: Array.isArray(parsed.timelineGlobal) ? parsed.timelineGlobal : [],
      agendamentos: Array.isArray(parsed.agendamentos) ? parsed.agendamentos : [],
      player: parsed.player,
    };
  } catch {
    return null;
  }
}

export async function fetchPlayerBootstrap(token?: string | null): Promise<PlayerBootstrapPayload> {
  const url = token
    ? `/api/player?token=${encodeURIComponent(token)}`
    : "/api/player";
  const response = await fetch(url, {
    method: "GET",
    cache: "no-store",
  });
  if (!response.ok) {
    let erro = "Falha ao carregar programação do player.";
    try {
      const data = (await response.json()) as { erro?: string };
      if (data.erro) erro = data.erro;
    } catch {}
    throw new Error(erro);
  }
  return (await response.json()) as PlayerBootstrapPayload;
}

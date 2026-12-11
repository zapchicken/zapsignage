import { NextResponse } from "next/server";
import { isAdminSessionValid } from "@/lib/admin-auth";
import { getR2SignedReadUrl } from "@/lib/r2";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { PlayerBootstrapPayload } from "@/lib/playerData";
import type {
  Layout,
  LayoutTimelineItem,
  MarketingMessage,
  MediaItem,
  MediaType,
  PlayerSettings,
  RssSource,
  ScheduleItem,
  StreamSource,
  Zone,
  ZoneDisplayMode,
  ZoneTimelineBlock,
} from "@/lib/types";

const defaultPlayerSettings: PlayerSettings = {
  resolucao: "1920x1080",
  efeitoTransicao: "fade",
  volume: 0.8,
  iniciarTelaCheia: true,
  modoEmergenciaAtivo: false,
};

type MediaRow = {
  id: string;
  nome: string;
  tipo: MediaType;
  mime_type: string | null;
  tags: string[] | null;
  ativo: boolean;
  r2_key: string;
  public_url: string;
  created_at: string;
};

type RssSourceRow = {
  id: string;
  nome: string;
  url: string;
  ativo: boolean;
  created_at: string;
};

type StreamSourceRow = {
  id: string;
  nome: string;
  url: string;
  ativo: boolean;
  created_at: string;
};

type MarketingMessageRow = {
  id: string;
  texto: string;
  ativo: boolean;
  peso: number;
  created_at: string;
};

type LayoutRow = {
  id: string;
  nome: string;
  ativo: boolean;
  created_at: string;
};

type ZoneRow = {
  id: string;
  layout_id: string;
  nome: string;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  z_index: number | null;
  modo_exibicao: ZoneDisplayMode;
  exibicao_programada_ativa: boolean | null;
  inicio_exibicao_segundos: number | null;
  duracao_exibicao_segundos: number | null;
  ciclo_exibicao_segundos: number | null;
  reorganiza_outras_zonas: boolean | null;
  pos_x_alternativo: number | null;
  pos_y_alternativo: number | null;
  width_alternativo: number | null;
  height_alternativo: number | null;
  ticker_fonte_px: number | null;
  ticker_background: string | null;
  ticker_duracao_segundos: number | null;
  ticker_text_color: string | null;
  ticker_padding_x: number | null;
  ticker_padding_y: number | null;
};

type ZoneTimelineRow = {
  id: string;
  zone_id: string;
  tipo: ZoneTimelineBlock["tipo"];
  media_id: string | null;
  rss_source_id: string | null;
  stream_source_id: string | null;
  texto: string | null;
  stream_url: string | null;
  duracao: number;
  ordem: number;
  config: Record<string, unknown> | null;
};

type LayoutTimelineRow = {
  id: string;
  layout_id: string;
  duracao: number;
  ordem: number;
};

type ScheduleRow = {
  id: string;
  layout_id: string;
  data_inicio: string;
  data_fim: string;
};

type PlayerSettingsRow = {
  resolucao: string | null;
  efeito_transicao: PlayerSettings["efeitoTransicao"] | null;
  volume: number | null;
  iniciar_tela_cheia: boolean | null;
  modo_emergencia_ativo: boolean | null;
  layout_emergencia_id: string | null;
};

function mediaFromRow(row: MediaRow, directUrl?: string): MediaItem {
  return {
    id: row.id,
    nome: row.nome,
    tipo: row.tipo,
    mimeType: row.mime_type ?? "application/octet-stream",
    tags: row.tags ?? [],
    ativo: row.ativo,
    r2Key: row.r2_key,
    publicUrl: row.public_url,
    directUrl,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function rssFromRow(row: RssSourceRow): RssSource {
  return {
    id: row.id,
    nome: row.nome,
    url: row.url,
    ativo: row.ativo,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function streamFromRow(row: StreamSourceRow): StreamSource {
  return {
    id: row.id,
    nome: row.nome,
    url: row.url,
    ativo: row.ativo,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function marketingFromRow(row: MarketingMessageRow): MarketingMessage {
  return {
    id: row.id,
    texto: row.texto,
    ativo: row.ativo,
    peso: row.peso,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function layoutFromRow(row: LayoutRow): Layout {
  return {
    id: row.id,
    nome: row.nome,
    ativo: row.ativo,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function zoneFromRow(row: ZoneRow): Zone {
  return {
    id: row.id,
    layoutId: row.layout_id,
    nome: row.nome,
    posX: Number(row.pos_x),
    posY: Number(row.pos_y),
    width: Number(row.width),
    height: Number(row.height),
    zIndex: row.z_index ?? 0,
    modoExibicao: row.modo_exibicao,
    exibicaoProgramadaAtiva: row.exibicao_programada_ativa ?? false,
    inicioExibicaoSegundos: row.inicio_exibicao_segundos ?? undefined,
    duracaoExibicaoSegundos: row.duracao_exibicao_segundos ?? undefined,
    cicloExibicaoSegundos: row.ciclo_exibicao_segundos ?? undefined,
    reorganizaOutrasZonas: row.reorganiza_outras_zonas ?? false,
    posXAlternativo: row.pos_x_alternativo ?? undefined,
    posYAlternativo: row.pos_y_alternativo ?? undefined,
    widthAlternativo: row.width_alternativo ?? undefined,
    heightAlternativo: row.height_alternativo ?? undefined,
    tickerFontePx: row.ticker_fonte_px ?? undefined,
    tickerBackground: row.ticker_background ?? undefined,
    tickerDuracaoSegundos: row.ticker_duracao_segundos ?? undefined,
    tickerTextColor: row.ticker_text_color ?? undefined,
    tickerPaddingX: row.ticker_padding_x ?? undefined,
    tickerPaddingY: row.ticker_padding_y ?? undefined,
  };
}

function blockFromRow(row: ZoneTimelineRow): ZoneTimelineBlock {
  return {
    id: row.id,
    zoneId: row.zone_id,
    tipo: row.tipo,
    mediaId: row.media_id ?? undefined,
    rssSourceId: row.rss_source_id ?? undefined,
    streamSourceId: row.stream_source_id ?? undefined,
    texto: row.texto ?? undefined,
    streamUrl: row.stream_url ?? undefined,
    duracao: row.duracao,
    ordem: row.ordem,
    config: row.config ?? {},
  };
}

function scheduleFromRow(row: ScheduleRow): ScheduleItem {
  return {
    id: row.id,
    layoutId: row.layout_id,
    dataInicio: row.data_inicio,
    dataFim: row.data_fim,
  };
}

function layoutTimelineFromRow(row: LayoutTimelineRow): LayoutTimelineItem {
  return {
    id: row.id,
    layoutId: row.layout_id,
    duracao: row.duracao,
    ordem: row.ordem,
  };
}

function playerFromRow(row: PlayerSettingsRow | null | undefined): PlayerSettings {
  if (!row) return defaultPlayerSettings;
  return {
    resolucao: row.resolucao ?? defaultPlayerSettings.resolucao,
    efeitoTransicao: row.efeito_transicao ?? defaultPlayerSettings.efeitoTransicao,
    volume: Number(row.volume ?? defaultPlayerSettings.volume),
    iniciarTelaCheia: row.iniciar_tela_cheia ?? defaultPlayerSettings.iniciarTelaCheia,
    modoEmergenciaAtivo:
      row.modo_emergencia_ativo ?? defaultPlayerSettings.modoEmergenciaAtivo,
    layoutEmergenciaId: row.layout_emergencia_id ?? undefined,
  };
}

export async function GET(request: Request) {
  const configuredToken = process.env.PLAYER_ACCESS_TOKEN?.trim();
  if (configuredToken) {
    const { searchParams } = new URL(request.url);
    const providedToken =
      searchParams.get("token")?.trim() ||
      request.headers.get("x-player-token")?.trim() ||
      "";
    const isAdmin = await isAdminSessionValid();
    if (providedToken !== configuredToken && !isAdmin) {
      return NextResponse.json(
        { erro: "Token de acesso do player inválido." },
        { status: 401 },
      );
    }
  }

  try {
    const supabase = getSupabaseServerClient();
    const [
      mediaRes,
      rssRes,
      streamRes,
      marketingRes,
      layoutsRes,
      zonesRes,
      zoneTimelineRes,
      layoutTimelineRes,
      schedulesRes,
      playerRes,
    ] = await Promise.all([
      supabase.from("media").select("*").eq("ativo", true).order("created_at", { ascending: false }),
      supabase.from("rss_sources").select("*").eq("ativo", true).order("created_at", { ascending: false }),
      supabase.from("stream_sources").select("*").eq("ativo", true).order("created_at", { ascending: false }),
      supabase.from("marketing_messages").select("*").eq("ativo", true).order("created_at", { ascending: false }),
      supabase.from("layouts").select("*").eq("ativo", true).order("created_at", { ascending: false }),
      supabase.from("zones").select("*"),
      supabase.from("zone_timeline").select("*").order("ordem", { ascending: true }),
      supabase.from("layout_timeline").select("*").order("ordem", { ascending: true }),
      supabase.from("schedules").select("*").order("data_inicio", { ascending: false }),
      supabase.from("player_settings").select("*").eq("id", "playerSettings").maybeSingle(),
    ]);

    const firstError =
      mediaRes.error ??
      rssRes.error ??
      streamRes.error ??
      marketingRes.error ??
      layoutsRes.error ??
      zonesRes.error ??
      zoneTimelineRes.error ??
      layoutTimelineRes.error ??
      schedulesRes.error ??
      playerRes.error;
    if (firstError) throw new Error(firstError.message);

    const layouts = (layoutsRes.data as LayoutRow[]).map(layoutFromRow);
    const activeLayoutIds = new Set(layouts.map((l) => l.id));

    const zonas = (zonesRes.data as ZoneRow[])
      .map(zoneFromRow)
      .filter((z) => activeLayoutIds.has(z.layoutId));
    const zoneMap = new Map(zonas.map((z) => [z.id, z]));

    const timelineGlobal = (layoutTimelineRes.data as LayoutTimelineRow[])
      .map(layoutTimelineFromRow)
      .filter((item) => activeLayoutIds.has(item.layoutId));

    const agendamentos = (schedulesRes.data as ScheduleRow[])
      .map(scheduleFromRow)
      .filter((item) => activeLayoutIds.has(item.layoutId));

    const activeMediaRows = mediaRes.data as MediaRow[];
    const activeMediaIds = new Set(activeMediaRows.map((m) => m.id));
    const fontesRss = (rssRes.data as RssSourceRow[]).map(rssFromRow);
    const activeRssIds = new Set(fontesRss.map((r) => r.id));
    const streamSources = (streamRes.data as StreamSourceRow[]).map(streamFromRow);
    const activeStreamIds = new Set(streamSources.map((s) => s.id));

    const timelinesByZone: Record<string, ZoneTimelineBlock[]> = {};
    const usedMediaIds = new Set<string>();

    for (const row of zoneTimelineRes.data as ZoneTimelineRow[]) {
      const zone = zoneMap.get(row.zone_id);
      if (!zone) continue;

      const block = blockFromRow(row);
      if (zone.modoExibicao === "ticker") {
        if (block.tipo !== "rss" && block.tipo !== "texto") continue;
        if (block.tipo === "rss" && (!block.rssSourceId || !activeRssIds.has(block.rssSourceId))) {
          continue;
        }
      } else if (zone.modoExibicao === "stream") {
        if (block.tipo !== "stream") continue;
        if (block.streamSourceId && !activeStreamIds.has(block.streamSourceId)) {
          continue;
        }
        if (!block.streamSourceId && !block.streamUrl?.trim()) continue;
      } else {
        if (block.tipo !== "media") continue;
        if (!block.mediaId || !activeMediaIds.has(block.mediaId)) continue;
        usedMediaIds.add(block.mediaId);
      }

      if (!timelinesByZone[zone.id]) timelinesByZone[zone.id] = [];
      timelinesByZone[zone.id].push(block);
    }

    for (const zoneId of Object.keys(timelinesByZone)) {
      timelinesByZone[zoneId].sort((a, b) => a.ordem - b.ordem);
    }

    // Assina no R2 apenas as mídias ativas que estão realmente referenciadas em alguma zona ativa.
    const midias = await Promise.all(
      activeMediaRows
        .filter((row) => usedMediaIds.has(row.id))
        .map(async (row) => {
          const directUrl = row.r2_key
            ? await getR2SignedReadUrl({
                key: row.r2_key,
                expiresIn: 60 * 60 * 6,
              }).catch(() => undefined)
            : undefined;
          return mediaFromRow(row, directUrl);
        }),
    );

    const payload: PlayerBootstrapPayload = {
      generatedAt: Date.now(),
      midias,
      fontesRss,
      streamSources,
      mensagensMarketing: (marketingRes.data as MarketingMessageRow[]).map(marketingFromRow),
      layouts,
      zonas,
      timelinesByZone,
      timelineGlobal,
      agendamentos,
      player: playerFromRow((playerRes.data as PlayerSettingsRow | null) ?? null),
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno no player.";
    return NextResponse.json({ erro: message }, { status: 500 });
  }
}

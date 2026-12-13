"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import type {
  MarketingMessage,
  MediaItem,
  PlayerSettings,
  RssSource,
  StreamSource,
  Zone,
  ZoneTimelineBlock,
} from "@/lib/types";
import { escolherLayoutAtivo } from "@/lib/playerRuntime";
import {
  fetchPlayerBootstrap,
  loadPlayerSnapshot,
  savePlayerSnapshot,
  type PlayerBootstrapPayload,
} from "@/lib/playerData";
import { escolherMensagemPonderada, montarTickerTexto } from "@/lib/ticker";
import {
  getInitialLiteMode,
  getInitialTickerMode,
  persistLiteMode,
  persistTickerMode,
  type TickerRenderMode,
} from "@/lib/device";
import { cacheMediaInBackground, getCachedMediaObjectUrl } from "@/lib/mediaCache";
import { WeatherWidget } from "@/components/widgets/WeatherWidget";

function useLoopingBlock(blocks: ZoneTimelineBlock[]) {
  const [index, setIndex] = useState(0);
  const blocksKey = blocks.map((b) => b.id).join(",");

  useEffect(() => {
    setIndex(0);
  }, [blocksKey]);

  useEffect(() => {
    if (blocks.length <= 1) return;
    const current = blocks[index] ?? blocks[0];
    const ms = Math.max(1, current.duracao || 1) * 1000;
    const t = window.setTimeout(() => {
      setIndex((i) => (i + 1) % blocks.length);
    }, ms);
    return () => window.clearTimeout(t);
  }, [blocks, blocksKey, index]);

  return blocks[index] ?? null;
}

function hasAlternativeGeometry(zone: Zone) {
  return (
    typeof zone.posXAlternativo === "number" &&
    typeof zone.posYAlternativo === "number" &&
    typeof zone.widthAlternativo === "number" &&
    typeof zone.heightAlternativo === "number"
  );
}

function zoneRight(zone: Pick<Zone, "posX" | "width">) {
  return zone.posX + zone.width;
}

function zoneBottom(zone: Pick<Zone, "posY" | "height">) {
  return zone.posY + zone.height;
}

function rectanglesOverlap(
  a: Pick<Zone, "posX" | "posY" | "width" | "height">,
  b: Pick<Zone, "posX" | "posY" | "width" | "height">,
) {
  return (
    a.posX < zoneRight(b) &&
    zoneRight(a) > b.posX &&
    a.posY < zoneBottom(b) &&
    zoneBottom(a) > b.posY
  );
}

function getAutomaticAvailableArea(zones: Zone[]) {
  const tolerance = 1;
  let left = 0;
  let top = 0;
  let right = 100;
  let bottom = 100;

  for (const zone of zones) {
    const touchesLeft = zone.posX <= tolerance;
    const touchesTop = zone.posY <= tolerance;
    const touchesRight = zoneRight(zone) >= 100 - tolerance;
    const touchesBottom = zoneBottom(zone) >= 100 - tolerance;
    const spansHeight = touchesTop && touchesBottom;
    const spansWidth = touchesLeft && touchesRight;

    if (spansHeight && touchesLeft) {
      left = Math.max(left, zoneRight(zone));
    } else if (spansHeight && touchesRight) {
      right = Math.min(right, zone.posX);
    }

    if (spansWidth && touchesTop) {
      top = Math.max(top, zoneBottom(zone));
    } else if (spansWidth && touchesBottom) {
      bottom = Math.min(bottom, zone.posY);
    }
  }

  if (right - left <= 1 || bottom - top <= 1) return null;

  return {
    posX: left,
    posY: top,
    width: right - left,
    height: bottom - top,
  };
}

function getAutomaticGeometry(
  zone: Zone,
  availableArea: { posX: number; posY: number; width: number; height: number } | null,
  overlayZones: Zone[],
) {
  if (!availableArea) return null;
  if (!overlayZones.some((overlay) => rectanglesOverlap(zone, overlay))) return null;

  const left = Math.max(zone.posX, availableArea.posX);
  const top = Math.max(zone.posY, availableArea.posY);
  const right = Math.min(zoneRight(zone), availableArea.posX + availableArea.width);
  const bottom = Math.min(zoneBottom(zone), availableArea.posY + availableArea.height);

  if (right - left <= 1 || bottom - top <= 1) return null;

  return {
    posX: left,
    posY: top,
    width: right - left,
    height: bottom - top,
  };
}

function geometryChanged(
  zone: Zone,
  next: { posX: number; posY: number; width: number; height: number },
) {
  return (
    zone.posX !== next.posX ||
    zone.posY !== next.posY ||
    zone.width !== next.width ||
    zone.height !== next.height
  );
}

function getZoneCycleSeconds(zone: Zone, layoutDurationSeconds: number | null) {
  if ((zone.cicloExibicaoSegundos ?? 0) > 0) return zone.cicloExibicaoSegundos ?? null;
  if ((layoutDurationSeconds ?? 0) > 0) return layoutDurationSeconds;
  const fallback =
    Math.max(0, zone.inicioExibicaoSegundos ?? 0) + Math.max(0, zone.duracaoExibicaoSegundos ?? 0);
  return fallback > 0 ? fallback : null;
}

function isProgrammedZoneVisible(input: {
  zone: Zone;
  layoutDurationSeconds: number | null;
  referenceSeconds: number;
}) {
  if (!input.zone.exibicaoProgramadaAtiva) return true;

  const duration = Math.max(0, input.zone.duracaoExibicaoSegundos ?? 0);
  const start = Math.max(0, input.zone.inicioExibicaoSegundos ?? 0);
  const cycle = getZoneCycleSeconds(input.zone, input.layoutDurationSeconds);
  if (duration <= 0 || !cycle || cycle <= 0) return false;
  if (duration >= cycle) return true;

  const position = ((input.referenceSeconds % cycle) + cycle) % cycle;
  const end = start + duration;
  if (end <= cycle) return position >= start && position < end;
  return position >= start || position < end % cycle;
}

async function buscarTitulosRss(url: string) {
  const res = await fetch(`/api/rss?url=${encodeURIComponent(url)}&quantidade=10`, {
    cache: "no-store",
  });
  const data = (await res.json()) as unknown;
  if (!data || typeof data !== "object") {
    return { titulos: [] as string[], erro: "Resposta inválida." };
  }
  const v = data as Record<string, unknown>;
  if (v.ok !== true) {
    const erro = typeof v.erro === "string" ? v.erro : "Falha ao buscar RSS.";
    return { titulos: [] as string[], erro };
  }
  if (!Array.isArray(v.titulos)) return { titulos: [] as string[], erro: "RSS sem títulos." };
  const titulos = v.titulos.filter((t): t is string => typeof t === "string" && Boolean(t.trim()));
  return { titulos };
}

function getTransitionAnimationClass(efeito: string | undefined, liteMode: boolean) {
  if (liteMode) return "";
  switch (efeito) {
    case "fade":
      return "animate-[fadeIn_.35s_ease-out]";
    case "slide":
      return "animate-[slideInLeft_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "slideRight":
      return "animate-[slideInRight_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "slideUp":
      return "animate-[slideInUp_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "slideDown":
      return "animate-[slideInDown_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "zoomIn":
      return "animate-[zoomIn_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "zoomOut":
      return "animate-[zoomOut_.45s_cubic-bezier(.2,.8,.2,1)]";
    case "flipX":
      return "animate-[flipInX_.6s_cubic-bezier(.2,.8,.2,1)]";
    case "flipY":
      return "animate-[flipInY_.6s_cubic-bezier(.2,.8,.2,1)]";
    case "rotateIn":
      return "animate-[rotateIn_.55s_cubic-bezier(.2,.8,.2,1)]";
    case "blurIn":
      return "animate-[blurIn_.55s_ease-out]";
    case "wipe":
      return "animate-[wipeIn_.55s_cubic-bezier(.2,.8,.2,1)]";
    default:
      return "animate-[fadeIn_.35s_ease-out]";
  }
}

const ZoneMedia = memo(function ZoneMedia({
  blocks,
  midias,
  settings,
  fitMode = "cover",
  liteMode = false,
}: {
  blocks: ZoneTimelineBlock[];
  midias: MediaItem[];
  settings: PlayerSettings | null;
  fitMode?: "cover" | "contain";
  liteMode?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const midiasRef = useRef<MediaItem[]>(midias);
  useEffect(() => {
    midiasRef.current = midias;
  }, [midias]);

  const [index, setIndex] = useState(0);
  const [resolvedMedia, setResolvedMedia] = useState<{
    blockId: string;
    src: string;
  } | null>(null);
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const blocksKey = useMemo(() => blocks.map((b) => b.id).join(","), [blocks]);

  useEffect(() => {
    setIndex(0);
  }, [blocksKey]);

  const block = blocks[index] ?? blocks[0] ?? null;
  const blockId = block?.id ?? null;
  const blockDuracao = block?.duracao ?? 0;
  const media = useMemo(() => {
    if (!block?.mediaId) return null;
    return midias.find((m) => m.id === block.mediaId && m.ativo) ?? null;
  }, [block, midias]);
  const mediaId = media?.id ?? null;
  const mediaTipo = media?.tipo ?? null;

  const nextMediaId = useMemo(() => {
    if (blocks.length <= 1) return null;
    const nextBlock = blocks[(index + 1) % blocks.length];
    return nextBlock?.mediaId ?? null;
  }, [blocks, index]);

  const advanceToNext = useCallback(() => {
    if (blocks.length <= 1) return;
    setIndex((current) => (current + 1) % blocks.length);
  }, [blocks.length]);

  const isSingleVideo = blocks.length === 1 && mediaTipo === "video";
  const volume = Math.max(0, Math.min(1, settings?.volume ?? 0.8));
  const muted = volume <= 0;
  const anim = getTransitionAnimationClass(settings?.efeitoTransicao, liteMode);
  const resolvedSrc =
    blockId && resolvedMedia?.blockId === blockId ? resolvedMedia.src : null;

  // Resolve URL estável (Cache API local -> URL direta R2 -> /api/media/[id])
  // Só troca quando mudar o bloco ou a mídia, evitando reiniciar o vídeo em sync de fundo.
  useEffect(() => {
    let cancelled = false;
    const currentMedia = mediaId
      ? midiasRef.current.find((m) => m.id === mediaId && m.ativo) ?? null
      : null;

    const revokeCurrentObjectUrl = () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };

    setVideoDurationSeconds(null);

    if (!blockId || !currentMedia) {
      revokeCurrentObjectUrl();
      setResolvedMedia(null);
      return;
    }

    const networkUrl = currentMedia.directUrl || currentMedia.publicUrl;
    let backgroundCacheTimer: number | null = null;

    const resolve = async () => {
      const cachedUrl = await getCachedMediaObjectUrl(currentMedia.id);
      if (cancelled) {
        if (cachedUrl) URL.revokeObjectURL(cachedUrl);
        return;
      }

      revokeCurrentObjectUrl();
      if (cachedUrl) {
        objectUrlRef.current = cachedUrl;
        setResolvedMedia({ blockId, src: cachedUrl });
      } else {
        setResolvedMedia({ blockId, src: networkUrl });
        // No modo TV Box, aguarda a reprodução estabilizar antes de gravar no cache local
        // para não disputar rede/CPU/eMMC com o decodificador de vídeo.
        const delayMs = liteMode ? 6000 : 1000;
        const maxBytes = liteMode ? 25 * 1024 * 1024 : undefined;
        backgroundCacheTimer = window.setTimeout(() => {
          if (!cancelled) {
            void cacheMediaInBackground(currentMedia, { maxBytes });
          }
        }, delayMs);
      }
    };

    void resolve();

    return () => {
      cancelled = true;
      if (backgroundCacheTimer !== null) {
        window.clearTimeout(backgroundCacheTimer);
      }
    };
  }, [blockId, liteMode, mediaId]);

  // Limpa qualquer Object URL ao desmontar o componente.
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Pré-carrega a próxima mídia em segundo plano para o cache local.
  useEffect(() => {
    if (!nextMediaId) return;
    const delayMs = liteMode ? 8000 : 1500;
    const maxBytes = liteMode ? 25 * 1024 * 1024 : undefined;
    const timer = window.setTimeout(() => {
      const target = midiasRef.current.find((m) => m.id === nextMediaId && m.ativo);
      if (target) {
        void cacheMediaInBackground(target, { maxBytes });
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [liteMode, nextMediaId]);

  // Timer de troca:
  // - Imagens: respeitam block.duracao normalmente.
  // - Vídeos com múltiplos blocos: avançam principalmente por onEnded; este timer é apenas fallback de segurança.
  // - Vídeo único: usa loop nativo do <video>, sem desmontar/remontar.
  useEffect(() => {
    if (!blockId || !mediaTipo || blocks.length <= 1) return;

    if (mediaTipo === "imagem") {
      const ms = Math.max(1, blockDuracao || 5) * 1000;
      const timer = window.setTimeout(advanceToNext, ms);
      return () => window.clearTimeout(timer);
    }

    const expectedDuration = Math.max(blockDuracao || 10, videoDurationSeconds ?? 0);
    const watchdogMs = (expectedDuration + 25) * 1000;
    const watchdog = window.setTimeout(advanceToNext, watchdogMs);
    return () => window.clearTimeout(watchdog);
  }, [advanceToNext, blockDuracao, blockId, blocks.length, mediaTipo, videoDurationSeconds]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || mediaTipo !== "video" || !resolvedSrc) return;
    video.volume = volume;
    video.muted = muted;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === "function") {
      void playPromise.catch(() => {
        // Se o navegador/TV Box bloquear autoplay com áudio, força mudo para não ficar em tela preta.
        if (!video.muted) {
          video.muted = true;
          void video.play().catch(() => {});
        }
      });
    }
  }, [blockId, mediaTipo, muted, resolvedSrc, volume]);

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setVideoDurationSeconds(Math.ceil(video.duration));
    }
  };

  const handleMediaError = () => {
    const currentMedia = mediaId
      ? midiasRef.current.find((m) => m.id === mediaId) ?? null
      : null;
    if (!currentMedia || !blockId) return;
    if (resolvedSrc !== currentMedia.publicUrl) {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      setResolvedMedia({ blockId, src: currentMedia.publicUrl });
      return;
    }
    if (blocks.length > 1) {
      window.setTimeout(advanceToNext, 1000);
    }
  };

  if (!block || !media) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-white/75">
        Sem conteúdo
      </div>
    );
  }

  if (!resolvedSrc) {
    return <div className="h-full w-full bg-black" />;
  }

  if (media.tipo === "video") {
    return (
      <video
        ref={videoRef}
        key={`${block.id}:${media.id}`}
        src={resolvedSrc}
        className={[
          "h-full w-full bg-black",
          fitMode === "contain" ? "object-contain" : "object-cover",
          isSingleVideo ? "" : anim,
        ].join(" ")}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={isSingleVideo ? undefined : advanceToNext}
        onError={handleMediaError}
        preload="auto"
        loop={isSingleVideo}
        muted={muted}
        autoPlay
        playsInline
        disablePictureInPicture
      />
    );
  }

  return (
    <img
      key={`${block.id}:${media.id}`}
      src={resolvedSrc}
      alt={media.nome}
      decoding="async"
      onError={handleMediaError}
      className={[
        "h-full w-full bg-black",
        fitMode === "contain" ? "object-contain" : "object-cover",
        anim,
      ].join(" ")}
    />
  );
});

function parseInternalWeatherUrl(rawUrl: string) {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, "http://localhost");
    if (parsed.pathname !== "/widget/tempo") return null;
    const dias = Number(parsed.searchParams.get("dias") ?? "10");
    return {
      cidade: parsed.searchParams.get("cidade") ?? "Jaguariuna",
      estado: parsed.searchParams.get("estado") ?? "SP",
      pais: parsed.searchParams.get("pais") ?? "BR",
      dias: Number.isFinite(dias) ? Math.max(1, Math.min(10, Math.round(dias))) : 10,
    };
  } catch {
    return null;
  }
}

const ZoneStream = memo(function ZoneStream({
  blocks,
  settings,
  streamSources,
  fitMode = "cover",
  liteMode = false,
}: {
  blocks: ZoneTimelineBlock[];
  settings: PlayerSettings | null;
  streamSources: StreamSource[];
  fitMode?: "cover" | "contain";
  liteMode?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const block = useLoopingBlock(blocks);
  const streamSource = useMemo(() => {
    if (!block?.streamSourceId) return null;
    return streamSources.find((item) => item.id === block.streamSourceId) ?? null;
  }, [block, streamSources]);

  const rawUrl = streamSource?.url?.trim() || block?.streamUrl?.trim();
  const internalWeather = useMemo(
    () => (rawUrl ? parseInternalWeatherUrl(rawUrl) : null),
    [rawUrl],
  );
  const url = rawUrl ?? "";

  const volume = Math.max(0, Math.min(1, settings?.volume ?? 0.8));
  const muted = volume <= 0;
  const [erro, setErro] = useState<string>("");
  const isHls = url ? /\.m3u8(?:$|\?)/i.test(url) : false;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url || !isHls) return;

    let hls: Hls | null = null;
    let disposed = false;
    let usingNativeHls = false;

    const playVideo = () => {
      video.volume = volume;
      video.muted = muted;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === "function") {
        void playPromise.catch(() => {
          if (!video.muted) {
            video.muted = true;
            void video.play().catch(() => {});
          }
        });
      }
    };

    setErro("");

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        capLevelToPlayerSize: true,
        startLevel: liteMode ? 0 : -1,
        maxBufferLength: liteMode ? 25 : 30,
        maxMaxBufferLength: liteMode ? 35 : 60,
        backBufferLength: liteMode ? 8 : 10,
        maxBufferHole: 0.5,
        highBufferWatchdogPeriod: 3,
      });

      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
        if (liteMode && hls && data.levels.length > 1) {
          let max540Level = -1;
          let max720Level = -1;
          for (let i = 0; i < data.levels.length; i++) {
            const levelHeight = data.levels[i]?.height ?? 0;
            if (levelHeight > 0 && levelHeight <= 540) {
              max540Level = i;
            }
            if (levelHeight > 0 && levelHeight <= 720) {
              max720Level = i;
            }
          }
          const chosenCap = max540Level >= 0 ? max540Level : max720Level;
          if (chosenCap >= 0) {
            hls.autoLevelCapping = chosenCap;
          }
        }
        playVideo();
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls?.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
          return;
        }
        if (!disposed) setErro("Nao foi possivel reproduzir este stream HLS.");
        hls?.destroy();
        hls = null;
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      usingNativeHls = true;
      video.src = url;
      video.addEventListener("loadedmetadata", playVideo);
    } else {
      setErro("Este navegador nao oferece suporte nativo a HLS.");
    }

    return () => {
      disposed = true;
      if (usingNativeHls) {
        video.removeEventListener("loadedmetadata", playVideo);
        video.removeAttribute("src");
        video.load();
      } else {
        hls?.destroy();
      }
    };
  }, [block?.id, isHls, liteMode, muted, url, volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHls) return;
    video.volume = volume;
    video.muted = muted;
  }, [isHls, muted, volume]);

  if (!block || !url) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-white/75">
        Sem stream
      </div>
    );
  }

  // Renderiza o widget interno de tempo diretamente na árvore React (sem <iframe> nem 2º Next.js na RAM).
  if (internalWeather) {
    return (
      <WeatherWidget
        key={block.id}
        cidadeInicial={internalWeather.cidade}
        estadoInicial={internalWeather.estado}
        paisInicial={internalWeather.pais}
        dias={internalWeather.dias}
        lite={liteMode}
        embedded
      />
    );
  }

  if (isHls) {
    return (
      <div className="relative h-full w-full bg-black">
        <video
          ref={videoRef}
          key={block.id}
          className={[
            "h-full w-full bg-black",
            fitMode === "contain" ? "object-contain" : "object-cover",
          ].join(" ")}
          autoPlay
          muted={muted}
          playsInline
          disablePictureInPicture
        />
        {erro ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-4 text-center text-sm text-white/80">
            {erro}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <iframe
      key={block.id}
      src={url}
      className="h-full w-full border-0"
      allow="autoplay; fullscreen"
    />
  );
});

const ZoneTicker = memo(function ZoneTicker({
  zone,
  blocks,
  fontes,
  mensagens,
  tickerMode = "scroll",
}: {
  zone: {
    tickerFontePx?: number;
    tickerBackground?: string;
    tickerDuracaoSegundos?: number;
    tickerTextColor?: string;
    tickerPaddingX?: number;
    tickerPaddingY?: number;
  };
  blocks: ZoneTimelineBlock[];
  fontes: RssSource[];
  mensagens: MarketingMessage[];
  tickerMode?: TickerRenderMode;
}) {
  const [texto, setTexto] = useState("");
  const [itensSlide, setItensSlide] = useState<string[]>([]);
  const [slideIndex, setSlideIndex] = useState(0);
  const [status, setStatus] = useState<string>("");
  const lastSignatureRef = useRef<string>("");
  const duracao = Math.max(10, Math.min(180, zone.tickerDuracaoSegundos ?? 60));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [duracaoEfetiva, setDuracaoEfetiva] = useState(duracao);
  const [distanciaPx, setDistanciaPx] = useState<number>(0);
  const fontSize = Math.max(12, Math.min(64, zone.tickerFontePx ?? 22));
  const background = zone.tickerBackground?.trim() ? zone.tickerBackground.trim() : "#000000";
  const textColor = zone.tickerTextColor?.trim() ? zone.tickerTextColor.trim() : "#ffffff";
  const padX = Math.max(0, Math.min(48, zone.tickerPaddingX ?? 16));
  const padY = Math.max(0, Math.min(32, zone.tickerPaddingY ?? 8));

  const rssIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of blocks) if (b.tipo === "rss" && b.rssSourceId) ids.add(b.rssSourceId);
    return Array.from(ids);
  }, [blocks]);

  const textosFixos = useMemo(() => {
    const out: string[] = [];
    for (const b of blocks) if (b.tipo === "texto" && b.texto?.trim()) out.push(b.texto.trim());
    return out;
  }, [blocks]);

  const rssUrlsKey = useMemo(() => {
    return rssIds
      .map((id) => fontes.find((f) => f.id === id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f && f.ativo))
      .map((f) => f.url)
      .join("|");
  }, [fontes, rssIds]);

  const mensagensKey = useMemo(() => {
    return mensagens
      .filter((m) => m.ativo && m.texto.trim())
      .map((m) => `${m.id}:${m.peso}:${m.texto.trim()}`)
      .join("|");
  }, [mensagens]);

  const textosFixosKey = textosFixos.join("|");

  useEffect(() => {
    let alive = true;

    const run = async () => {
      if (alive && !lastSignatureRef.current) setStatus("Carregando RSS...");
      const urls = rssUrlsKey ? rssUrlsKey.split("|").filter(Boolean) : [];

      const noticias: string[] = [];
      const erros: string[] = [];
      for (const u of urls) {
        const res = await buscarTitulosRss(u);
        noticias.push(...res.titulos);
        if (res.erro) erros.push(res.erro);
      }

      // Evita recriar a string com Math.random() quando nada mudou, eliminando saltos no ticker.
      const nextSignature = `${textosFixosKey}::${noticias.join("||")}::${mensagensKey}`;
      if (nextSignature === lastSignatureRef.current && lastSignatureRef.current) {
        return;
      }

      const textoRss = montarTickerTexto({
        noticias,
        mensagens,
        proporcaoNoticiasParaMensagem: 2,
      });

      const textoLocal = textosFixos.length ? `${textosFixos.join(" ⬢ ")} ⬢ ` : "";
      const fallbackMarketing = montarTickerTexto({ noticias: [], mensagens });
      const final =
        textoLocal || textoRss || fallbackMarketing || "Configure RSS e/ou Mensagens ⬢ ";

      const nextSlides: string[] = [];
      if (textosFixos.length) {
        nextSlides.push(...textosFixos);
      } else if (noticias.length) {
        for (let i = 0; i < noticias.length; i++) {
          nextSlides.push(noticias[i]);
          if ((i + 1) % 2 === 0) {
            const msg = escolherMensagemPonderada(mensagens);
            if (msg) nextSlides.push(msg.texto.trim());
          }
        }
      } else {
        for (const m of mensagens) {
          if (m.ativo && m.texto.trim()) nextSlides.push(m.texto.trim());
        }
      }
      if (!nextSlides.length) {
        nextSlides.push("Configure RSS e/ou Mensagens");
      }

      let nextStatus = "";
      if (textoLocal) nextStatus = "Texto";
      else if (textoRss) nextStatus = `RSS (${noticias.length})`;
      else if (fallbackMarketing) nextStatus = "Marketing";
      else nextStatus = "Sem conteúdo";
      if (!textoRss && urls.length && erros.length) nextStatus = `Falha RSS (${erros[0]})`;

      if (alive) {
        lastSignatureRef.current = nextSignature;
        setTexto(final);
        setItensSlide(nextSlides);
        setSlideIndex(0);
        setStatus(nextStatus);
      }
    };

    void run();
    const t = window.setInterval(run, 120_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [mensagens, mensagensKey, rssUrlsKey, textosFixos, textosFixosKey]);

  // No modo Slides (TV Box), alterna manchetes a cada 7s sem animação 60fps na GPU Mali-400.
  useEffect(() => {
    if (tickerMode !== "slides" || itensSlide.length <= 1) return;
    const interval = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % itensSlide.length);
    }, 7000);
    return () => window.clearInterval(interval);
  }, [itensSlide.length, tickerMode]);

  useEffect(() => {
    if (tickerMode === "slides") return;
    const gapPx = 48;
    const update = () => {
      const container = containerRef.current;
      const content = contentRef.current;
      if (!container || !content) return;
      const cw = Math.max(1, container.clientWidth);
      const tw = Math.max(1, content.scrollWidth);
      const distancia = Math.max(1, tw + gapPx);
      setDistanciaPx((prev) => (Math.abs(prev - distancia) < 1 ? prev : distancia));
      const ratio = distancia / cw;
      const next = Math.max(10, Math.min(900, duracao * ratio));
      setDuracaoEfetiva((prev) => (Math.abs(prev - next) < 0.25 ? prev : next));
    };

    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (ro) {
      if (containerRef.current) ro.observe(containerRef.current);
      if (contentRef.current) ro.observe(contentRef.current);
    }
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [duracao, texto, fontSize, padX, padY, tickerMode]);

  if (tickerMode === "slides") {
    const currentText = itensSlide[slideIndex] ?? itensSlide[0] ?? texto ?? "";
    return (
      <div
        className="relative flex h-full w-full items-center justify-between gap-4 overflow-hidden"
        style={{
          background,
          color: textColor,
          padding: `${padY}px ${padX}px`,
          contain: "strict",
        }}
      >
        <div
          className="min-w-0 flex-1 truncate font-medium"
          style={{ fontSize }}
        >
          {currentText || " "}
        </div>
        {itensSlide.length > 1 ? (
          <div className="shrink-0 rounded bg-black/35 px-2 py-0.5 text-xs opacity-75">
            {slideIndex + 1}/{itensSlide.length}
          </div>
        ) : null}
        {(status.startsWith("Falha") ||
          status === "Sem conteúdo" ||
          status === "Carregando RSS...") && (
          <div className="absolute right-2 top-2 rounded bg-black/60 px-2 py-1 text-[10px] text-white/80">
            {status}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{
        background,
        color: textColor,
        padding: `${padY}px ${padX}px`,
        contain: "layout paint style",
      }}
    >
      <div ref={containerRef} className="absolute inset-0 flex items-center overflow-hidden">
        <div className="whitespace-nowrap" style={{ fontSize }}>
          {distanciaPx > 0 ? (
            <div
              className="flex will-change-transform"
              style={{
                ["--ticker-distance" as never]: `${distanciaPx}px`,
                animation: `ticker ${duracaoEfetiva}s linear infinite`,
              }}
            >
              <div ref={contentRef} className="shrink-0">
                {texto || " "}
              </div>
              <div aria-hidden="true" className="shrink-0 pl-12">
                {texto || " "}
              </div>
            </div>
          ) : (
            <div ref={contentRef} className="inline-block">
              {texto || " "}
            </div>
          )}
        </div>
      </div>
      {(status.startsWith("Falha") ||
        status === "Sem conteúdo" ||
        status === "Carregando RSS...") && (
        <div className="absolute right-2 top-2 rounded bg-black/60 px-2 py-1 text-[10px] text-white/80">
          {status}
        </div>
      )}
      <style jsx>{`
        @keyframes ticker {
          0% {
            transform: translate3d(0, 0, 0);
          }
          100% {
            transform: translate3d(calc(var(--ticker-distance) * -1), 0, 0);
          }
        }
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
      `}</style>
    </div>
  );
});

type ActiveStageState = {
  layoutId: string | null;
  origem: string;
  visibleZoneIdsKey: string;
};

function mergeTimelines(
  prev: Record<string, ZoneTimelineBlock[]>,
  next: Record<string, ZoneTimelineBlock[]>,
) {
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  const sameZones =
    prevKeys.length === nextKeys.length && nextKeys.every((key) => key in prev);
  if (!sameZones) return next;

  let changed = false;
  const merged: Record<string, ZoneTimelineBlock[]> = {};
  for (const key of nextKeys) {
    if (JSON.stringify(prev[key]) === JSON.stringify(next[key])) {
      merged[key] = prev[key];
    } else {
      merged[key] = next[key];
      changed = true;
    }
  }
  return changed ? merged : prev;
}

export function PlayerStage() {
  const [data, setData] = useState<PlayerBootstrapPayload | null>(null);
  const [timelines, setTimelines] = useState<Record<string, ZoneTimelineBlock[]>>({});
  const [erroPlayer, setErroPlayer] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageState, setStageState] = useState<ActiveStageState>({
    layoutId: null,
    origem: "vazio",
    visibleZoneIdsKey: "",
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liteMode, setLiteMode] = useState(false);
  const [tickerMode, setTickerMode] = useState<TickerRenderMode>("scroll");

  const layoutActivationRef = useRef<{
    layoutId: string | null;
    origem: string;
    ativadoEmMs: number;
  } | null>(null);

  const applyPayload = useCallback((payload: PlayerBootstrapPayload) => {
    setData(payload);
    setTimelines((prev) => mergeTimelines(prev, payload.timelinesByZone));
    setErroPlayer(null);
  }, []);

  const sincronizar = useCallback(
    async (silencioso = false) => {
      try {
        const token =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("token")
            : null;
        const payload = await fetchPlayerBootstrap(token);
        applyPayload(payload);
        savePlayerSnapshot(payload);
      } catch (error) {
        if (!silencioso) {
          setErroPlayer(
            error instanceof Error
              ? error.message
              : "Falha ao carregar a programação do player.",
          );
        } else {
          console.error("Falha ao sincronizar o player em segundo plano", error);
        }
      }
    },
    [applyPayload],
  );

  useEffect(() => {
    setLiteMode(getInitialLiteMode());
    setTickerMode(getInitialTickerMode());

    // Carrega último snapshot salvo localmente para boot imediato mesmo se a internet estiver fora.
    const cached = loadPlayerSnapshot();
    if (cached) {
      applyPayload(cached);
    }

    void sincronizar(Boolean(cached));
  }, [applyPayload, sincronizar]);

  // Sincroniza programação (layouts, zonas, agendamentos, emergência, mídias e timelines) em 1 única requisição a cada 60s.
  useEffect(() => {
    const interval = window.setInterval(() => {
      void sincronizar(true);
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [sincronizar]);

  const hidratado = Boolean(data);
  const layouts = useMemo(() => data?.layouts ?? [], [data?.layouts]);
  const zonas = useMemo(() => data?.zonas ?? [], [data?.zonas]);
  const midias = useMemo(() => data?.midias ?? [], [data?.midias]);
  const fontesRss = useMemo(() => data?.fontesRss ?? [], [data?.fontesRss]);
  const streamSources = useMemo(() => data?.streamSources ?? [], [data?.streamSources]);
  const mensagensMarketing = useMemo(
    () => data?.mensagensMarketing ?? [],
    [data?.mensagensMarketing],
  );
  const timelineGlobal = useMemo(() => data?.timelineGlobal ?? [], [data?.timelineGlobal]);
  const agendamentos = useMemo(() => data?.agendamentos ?? [], [data?.agendamentos]);
  const settings = data?.player ?? null;

  const activeLayoutIds = useMemo(
    () => new Set(layouts.filter((l) => l.ativo).map((l) => l.id)),
    [layouts],
  );

  // Verifica layout ativo e zonas programadas sem forçar re-render quando nada mudou.
  useEffect(() => {
    if (!hidratado || !settings) return;
    const tick = () => {
      const agora = new Date();
      const chosen = escolherLayoutAtivo({
        agora,
        settings,
        timelineGlobal,
        agendamentos,
        activeLayoutIds,
      });

      const currentActivation = layoutActivationRef.current;
      const changed =
        !currentActivation ||
        currentActivation.layoutId !== chosen.layoutId ||
        currentActivation.origem !== chosen.origem;

      if (changed) {
        layoutActivationRef.current = {
          layoutId: chosen.layoutId,
          origem: chosen.origem,
          ativadoEmMs: agora.getTime(),
        };
      }

      const ativadoEmMs = layoutActivationRef.current?.ativadoEmMs ?? agora.getTime();
      const localElapsed = chosen.layoutId
        ? Math.max(0, Math.floor((agora.getTime() - ativadoEmMs) / 1000))
        : 0;
      const referenceSeconds =
        chosen.origem === "timelineGlobal"
          ? chosen.tempoDecorridoNoLayoutSegundos
          : localElapsed;

      const visibleZoneIdsKey = chosen.layoutId
        ? zonas
            .filter((z) => z.layoutId === chosen.layoutId)
            .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
            .filter((zone) =>
              isProgrammedZoneVisible({
                zone,
                layoutDurationSeconds: chosen.duracaoLayoutSegundos,
                referenceSeconds,
              }),
            )
            .map((z) => z.id)
            .join(",")
        : "";

      setStageState((prev) => {
        if (
          prev.layoutId === chosen.layoutId &&
          prev.origem === chosen.origem &&
          prev.visibleZoneIdsKey === visibleZoneIdsKey
        ) {
          return prev;
        }
        return {
          layoutId: chosen.layoutId,
          origem: chosen.origem,
          visibleZoneIdsKey,
        };
      });
    };

    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [activeLayoutIds, agendamentos, hidratado, settings, timelineGlobal, zonas]);

  const layoutId = stageState.layoutId;

  const zonasDoLayout = useMemo(() => {
    if (!layoutId) return [];
    return zonas
      .filter((z) => z.layoutId === layoutId)
      .slice()
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  }, [zonas, layoutId]);

  const zonasVisiveis = useMemo(() => {
    if (!stageState.visibleZoneIdsKey) return [];
    const visibleSet = new Set(stageState.visibleZoneIdsKey.split(","));
    return zonasDoLayout.filter((zone) => visibleSet.has(zone.id));
  }, [stageState.visibleZoneIdsKey, zonasDoLayout]);

  const overlayZones = useMemo(
    () => zonasVisiveis.filter((zone) => zone.reorganizaOutrasZonas),
    [zonasVisiveis],
  );

  const overlayAtivo = overlayZones.length > 0;

  const availableArea = useMemo(
    () => getAutomaticAvailableArea(overlayZones),
    [overlayZones],
  );

  const zonasRenderizadas = useMemo(
    () =>
      zonasVisiveis.map((zone) => {
        if (!overlayAtivo || zone.reorganizaOutrasZonas) {
          return { zone, fitMode: "cover" as const };
        }

        if (hasAlternativeGeometry(zone)) {
          const next = {
            ...zone,
            posX: zone.posXAlternativo ?? zone.posX,
            posY: zone.posYAlternativo ?? zone.posY,
            width: zone.widthAlternativo ?? zone.width,
            height: zone.heightAlternativo ?? zone.height,
          };
          return {
            zone: next,
            fitMode: geometryChanged(zone, next) ? ("contain" as const) : ("cover" as const),
          };
        }

        const automaticGeometry = getAutomaticGeometry(zone, availableArea, overlayZones);
        if (!automaticGeometry) {
          return { zone, fitMode: "cover" as const };
        }

        return {
          zone: {
            ...zone,
            ...automaticGeometry,
          },
          fitMode: geometryChanged(zone, automaticGeometry)
            ? ("contain" as const)
            : ("cover" as const),
        };
      }),
    [availableArea, overlayAtivo, overlayZones, zonasVisiveis],
  );

  useEffect(() => {
    if (!hidratado || !settings?.iniciarTelaCheia) return;
    const el = stageRef.current;
    if (!el) return;
    const tryFs = async () => {
      if (document.fullscreenElement) return;
      try {
        await el.requestFullscreen();
      } catch {}
    };
    void tryFs();
  }, [hidratado, settings?.iniciarTelaCheia]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    onChange();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleLiteMode = () => {
    setLiteMode((prev) => {
      const next = !prev;
      persistLiteMode(next);
      return next;
    });
  };

  const toggleTickerMode = () => {
    setTickerMode((prev) => {
      const next: TickerRenderMode = prev === "slides" ? "scroll" : "slides";
      persistTickerMode(next);
      return next;
    });
  };

  return (
    <div ref={stageRef} className="fixed inset-0 bg-black">
      {erroPlayer && !hidratado ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-white/80">
          <div>{erroPlayer}</div>
          <button
            type="button"
            onClick={() => void sincronizar(false)}
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-black"
          >
            Tentar novamente
          </button>
        </div>
      ) : !hidratado || !settings ? (
        <div className="flex h-full w-full items-center justify-center text-sm text-white/80">
          Carregando...
        </div>
      ) : !layoutId ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-sm text-white/80">
          <div>Nenhum layout definido para exibição.</div>
          <div className="text-xs text-white/60">
            Configure a timeline global ou um agendamento.
          </div>
        </div>
      ) : (
        <div className="relative h-full w-full">
          {zonasRenderizadas.map(({ zone: z, fitMode }) => (
            <div
              key={z.id}
              className="absolute overflow-hidden bg-black"
              style={{
                left: `${z.posX}%`,
                top: `${z.posY}%`,
                width: `${z.width}%`,
                height: `${z.height}%`,
                zIndex: z.zIndex ?? 0,
              }}
            >
              {z.modoExibicao === "ticker" ? (
                <ZoneTicker
                  zone={z}
                  blocks={timelines[z.id] ?? []}
                  fontes={fontesRss}
                  mensagens={mensagensMarketing}
                  tickerMode={tickerMode}
                />
              ) : z.modoExibicao === "stream" ? (
                <ZoneStream
                  blocks={timelines[z.id] ?? []}
                  settings={settings}
                  streamSources={streamSources}
                  fitMode={fitMode}
                  liteMode={liteMode}
                />
              ) : (
                <ZoneMedia
                  blocks={timelines[z.id] ?? []}
                  midias={midias}
                  settings={settings}
                  fitMode={fitMode}
                  liteMode={liteMode}
                />
              )}
            </div>
          ))}

          {!isFullscreen && (
            <div className="absolute right-4 top-4 z-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={toggleLiteMode}
                className="rounded-lg border border-white/20 bg-black/75 px-3 py-2 text-xs font-semibold text-white"
              >
                Modo TV Box: {liteMode ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={toggleTickerMode}
                className="rounded-lg border border-white/20 bg-black/75 px-3 py-2 text-xs font-semibold text-white"
              >
                RSS: {tickerMode === "slides" ? "Manchetes" : "Rolagem"}
              </button>
              <button
                type="button"
                onClick={() => stageRef.current?.requestFullscreen?.()}
                className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-black"
              >
                Entrar em tela cheia
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

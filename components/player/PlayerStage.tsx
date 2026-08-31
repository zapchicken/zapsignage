"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { useAppStore } from "@/lib/store";
import type { Zone, ZoneTimelineBlock } from "@/lib/types";
import { escolherLayoutAtivo } from "@/lib/playerRuntime";
import { montarTickerTexto } from "@/lib/ticker";

function useLoopingBlock(
  blocks: ZoneTimelineBlock[],
  durationOverride?: { blockId: string; seconds: number } | null,
) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [blocks.map((b) => b.id).join(",")]);

  useEffect(() => {
    if (!blocks.length) return;
    const current = blocks[index] ?? blocks[0];
    const effectiveDuration =
      durationOverride && durationOverride.blockId === current.id
        ? durationOverride.seconds
        : current.duracao;
    const ms = Math.max(1, effectiveDuration || 1) * 1000;
    const t = window.setTimeout(() => {
      setIndex((i) => (i + 1) % blocks.length);
    }, ms);
    return () => window.clearTimeout(t);
  }, [blocks, durationOverride, index]);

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
  return a.posX < zoneRight(b) && zoneRight(a) > b.posX && a.posY < zoneBottom(b) && zoneBottom(a) > b.posY;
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
  if (!data || typeof data !== "object") return { titulos: [] as string[], erro: "Resposta inválida." };
  const v = data as Record<string, unknown>;
  if (v.ok !== true) {
    const erro = typeof v.erro === "string" ? v.erro : "Falha ao buscar RSS.";
    return { titulos: [] as string[], erro };
  }
  if (!Array.isArray(v.titulos)) return { titulos: [] as string[], erro: "RSS sem títulos." };
  const titulos = v.titulos.filter((t): t is string => typeof t === "string" && Boolean(t.trim()));
  return { titulos };
}

function ZoneMedia({
  blocks,
  fitMode = "cover",
}: {
  blocks: ZoneTimelineBlock[];
  fitMode?: "cover" | "contain";
}) {
  const midias = useAppStore((s) => s.midias);
  const settings = useAppStore((s) => s.player);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [durationOverride, setDurationOverride] = useState<{
    blockId: string;
    seconds: number;
  } | null>(null);
  const block = useLoopingBlock(blocks, durationOverride);
  const media = useMemo(() => {
    if (!block?.mediaId) return null;
    return midias.find((m) => m.id === block.mediaId) ?? null;
  }, [block, midias]);
  const url = media?.publicUrl ?? null;
  const volume = Math.max(0, Math.min(1, settings?.volume ?? 0.8));
  const muted = volume <= 0;
  const efeito = settings?.efeitoTransicao ?? "fade";
  const anim = (() => {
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
  })();

  useEffect(() => {
    setDurationOverride(null);
  }, [block?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || media?.tipo !== "video") return;
    video.volume = volume;
    video.muted = muted;
    void video.play().catch(() => {});
  }, [block?.id, media?.tipo, muted, volume]);

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video || !block) return;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    setDurationOverride({
      blockId: block.id,
      // Arredonda para cima para evitar cortar o final do clipe.
      seconds: Math.ceil(video.duration),
    });
  };

  if (!block || !media || !url) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-foreground/72">
        Sem conteúdo
      </div>
    );
  }

  if (media.tipo === "video") {
    return (
      <video
        ref={videoRef}
        key={block.id}
        src={url}
        className={[
          "h-full w-full bg-black",
          fitMode === "contain" ? "object-contain" : "object-cover",
          anim,
        ].join(" ")}
        onLoadedMetadata={handleLoadedMetadata}
        muted={muted}
        autoPlay
        playsInline
      />
    );
  }

  return (
    <img
      key={block.id}
      src={url}
      alt={media.nome}
      className={[
        "h-full w-full bg-black",
        fitMode === "contain" ? "object-contain" : "object-cover",
        anim,
      ].join(" ")}
    />
  );
}

function ZoneStream({
  blocks,
  fitMode = "cover",
}: {
  blocks: ZoneTimelineBlock[];
  fitMode?: "cover" | "contain";
}) {
  const settings = useAppStore((s) => s.player);
  const streamSources = useAppStore((s) => s.streamSources);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const block = useLoopingBlock(blocks);
  const streamSource = useMemo(() => {
    if (!block?.streamSourceId) return null;
    return streamSources.find((item) => item.id === block.streamSourceId) ?? null;
  }, [block?.streamSourceId, streamSources]);
  const url = streamSource?.url?.trim() || block?.streamUrl?.trim();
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
      void video.play().catch(() => {});
    };

    setErro("");

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });

      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, playVideo);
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
  }, [block?.id, isHls, muted, url, volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHls) return;
    video.volume = volume;
    video.muted = muted;
  }, [isHls, muted, volume]);

  if (!block || !url) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-foreground/72">
        Sem stream
      </div>
    );
  }

  if (isHls) {
    return (
      <div className="relative h-full w-full bg-black">
        <video
          ref={videoRef}
          key={block.id}
          className={["h-full w-full bg-black", fitMode === "contain" ? "object-contain" : "object-cover"].join(" ")}
          autoPlay
          muted={muted}
          playsInline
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
      className="h-full w-full"
      allow="autoplay; fullscreen"
    />
  );
}

function ZoneTicker({
  zone,
  blocks,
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
}) {
  const fontes = useAppStore((s) => s.fontesRss);
  const mensagens = useAppStore((s) => s.mensagensMarketing);
  const [texto, setTexto] = useState("");
  const [status, setStatus] = useState<string>("");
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

  useEffect(() => {
    let alive = true;

    const run = async () => {
      if (alive) setStatus("Carregando RSS...");
      const urls = rssIds
        .map((id) => fontes.find((f) => f.id === id))
        .filter(Boolean)
        .filter((f) => f!.ativo)
        .map((f) => f!.url);

      const noticias: string[] = [];
      const erros: string[] = [];
      for (const u of urls) {
        const res = await buscarTitulosRss(u);
        noticias.push(...res.titulos);
        if (res.erro) erros.push(res.erro);
      }

      const textoRss = montarTickerTexto({
        noticias,
        mensagens,
        proporcaoNoticiasParaMensagem: 2,
      });

      const textoLocal = textosFixos.length ? `${textosFixos.join(" ⬢ ")} ⬢ ` : "";
      const fallbackMarketing = montarTickerTexto({ noticias: [], mensagens });
      const final = textoLocal || textoRss || fallbackMarketing || "Configure RSS e/ou Mensagens ⬢ ";

      let nextStatus = "";
      if (textoLocal) nextStatus = "Texto";
      else if (textoRss) nextStatus = `RSS (${noticias.length})`;
      else if (fallbackMarketing) nextStatus = "Marketing";
      else nextStatus = "Sem conteúdo";
      if (!textoRss && urls.length && erros.length) nextStatus = `Falha RSS (${erros[0]})`;

      if (alive) {
        setTexto(final);
        setStatus(nextStatus);
      }
    };

    void run();
    const t = window.setInterval(run, 30_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [rssIds.join(","), fontes, mensagens, textosFixos.join("|")]);

  useEffect(() => {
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
  }, [duracao, texto, fontSize, padX, padY]);

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ background, color: textColor, padding: `${padY}px ${padX}px` }}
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
            transform: translateX(0);
          }
          100% {
            transform: translateX(calc(var(--ticker-distance) * -1));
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
}

export function PlayerStage() {
  const hidratar = useAppStore((s) => s.hidratar);
  const hidratado = useAppStore((s) => s.hidratado);
  const layouts = useAppStore((s) => s.layouts);
  const zonas = useAppStore((s) => s.zonas);
  const timelineGlobal = useAppStore((s) => s.timelineGlobal);
  const agendamentos = useAppStore((s) => s.agendamentos);
  const settings = useAppStore((s) => s.player);
  const carregarTimelineZona = useAppStore((s) => s.carregarTimelineZona);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [layoutId, setLayoutId] = useState<string | null>(null);
  const [origem, setOrigem] = useState<string>("vazio");
  const [duracaoLayoutSegundos, setDuracaoLayoutSegundos] = useState<number | null>(null);
  const [tempoDecorridoNoLayoutSegundos, setTempoDecorridoNoLayoutSegundos] = useState(0);
  const [tempoDecorridoLayoutLocalSegundos, setTempoDecorridoLayoutLocalSegundos] = useState(0);
  const [timelines, setTimelines] = useState<Record<string, ZoneTimelineBlock[]>>({});
  const [isFullscreen, setIsFullscreen] = useState(false);
  const layoutActivationRef = useRef<{
    layoutId: string | null;
    origem: string;
    ativadoEmMs: number;
  } | null>(null);

  useEffect(() => {
    void hidratar();
  }, [hidratar]);

  useEffect(() => {
    if (!hidratado || !settings) return;
    const tick = () => {
      const agora = new Date();
      const chosen = escolherLayoutAtivo({
        agora,
        settings,
        timelineGlobal,
        agendamentos,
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
      setLayoutId(chosen.layoutId);
      setOrigem(chosen.origem);
      setDuracaoLayoutSegundos(chosen.duracaoLayoutSegundos);
      setTempoDecorridoNoLayoutSegundos(chosen.tempoDecorridoNoLayoutSegundos);
      setTempoDecorridoLayoutLocalSegundos(
        chosen.layoutId ? Math.max(0, Math.floor((agora.getTime() - ativadoEmMs) / 1000)) : 0,
      );
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [hidratado, settings, timelineGlobal, agendamentos]);

  const zonasDoLayout = useMemo(() => {
    if (!layoutId) return [];
    return zonas
      .filter((z) => z.layoutId === layoutId)
      .slice()
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  }, [zonas, layoutId]);

  const referenceSeconds =
    origem === "timelineGlobal" ? tempoDecorridoNoLayoutSegundos : tempoDecorridoLayoutLocalSegundos;

  const zonasVisiveis = useMemo(
    () =>
      zonasDoLayout.filter((zone) =>
        isProgrammedZoneVisible({
          zone,
          layoutDurationSeconds: duracaoLayoutSegundos,
          referenceSeconds,
        }),
      ),
    [duracaoLayoutSegundos, referenceSeconds, zonasDoLayout],
  );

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
          fitMode: geometryChanged(zone, automaticGeometry) ? ("contain" as const) : ("cover" as const),
        };
      }),
    [availableArea, overlayAtivo, overlayZones, zonasVisiveis],
  );

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (!layoutId) {
        setTimelines({});
        return;
      }
      const entries: Record<string, ZoneTimelineBlock[]> = {};
      for (const z of zonasDoLayout) {
        const all = await carregarTimelineZona(z.id);
        const filtrados =
          z.modoExibicao === "ticker"
            ? all.filter((b) => b.tipo === "rss" || b.tipo === "texto")
            : z.modoExibicao === "stream"
              ? all.filter((b) => b.tipo === "stream")
              : all.filter((b) => b.tipo === "media");
        entries[z.id] = filtrados.sort((a, b) => a.ordem - b.ordem);
      }
      if (alive) setTimelines(entries);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [layoutId, zonasDoLayout.map((z) => z.id).join(","), carregarTimelineZona]);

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

  const layoutNome = useMemo(() => {
    if (!layoutId) return null;
    return layouts.find((l) => l.id === layoutId)?.nome ?? null;
  }, [layouts, layoutId]);

  return (
    <div ref={stageRef} className="fixed inset-0 bg-black">
      {!hidratado || !settings ? (
        <div className="flex h-full w-full items-center justify-center text-sm text-foreground/72">
          Carregando...
        </div>
      ) : !layoutId ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-sm text-foreground/72">
          <div>Nenhum layout definido para exibição.</div>
          <div className="text-xs text-foreground/60">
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
                <ZoneTicker zone={z} blocks={timelines[z.id] ?? []} />
              ) : z.modoExibicao === "stream" ? (
                <ZoneStream
                  blocks={timelines[z.id] ?? []}
                  fitMode={fitMode}
                />
              ) : (
                <ZoneMedia
                  blocks={timelines[z.id] ?? []}
                  fitMode={fitMode}
                />
              )}
            </div>
          ))}

          {!isFullscreen && (
            <button
              type="button"
              onClick={() => stageRef.current?.requestFullscreen?.()}
              className="absolute right-4 top-4 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-black"
            >
              Entrar em tela cheia
            </button>
          )}
        </div>
      )}
    </div>
  );
}



"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { CSS } from "@dnd-kit/utilities";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useAppStore } from "@/lib/store";
import { createId } from "@/lib/repo";
import type {
  LayoutTimelineItem,
  MediaItem,
  TimelineBlockType,
  ZoneTimelineBlock,
} from "@/lib/types";

const videoDurationCache = new Map<string, Promise<number | null>>();

async function getVideoDurationSeconds(media: MediaItem | null | undefined) {
  if (!media || media.tipo !== "video") return null;
  const cached = videoDurationCache.get(media.id);
  if (cached) return cached;

  const pending = new Promise<number | null>((resolve) => {
    const video = document.createElement("video");
    let settled = false;

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };

    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        finish(null);
        return;
      }
      // Arredonda para cima para evitar cortar o final do vídeo.
      finish(Math.ceil(video.duration));
    };
    video.onerror = () => finish(null);
    video.src = media.directUrl || media.publicUrl;
  });

  videoDurationCache.set(media.id, pending);
  return pending;
}

function SortableRow({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={[
        "flex items-stretch rounded-xl border border-border bg-card touch-pan-y",
        isDragging ? "opacity-70" : "",
      ].join(" ")}
    >
      <button
        type="button"
        aria-label="Arrastar para reordenar"
        title="Arrastar para reordenar"
        className="flex shrink-0 cursor-grab items-center justify-center border-r border-border/60 px-2.5 text-foreground/55 hover:bg-muted active:cursor-grabbing touch-none"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function tipoLabel(tipo: TimelineBlockType) {
  if (tipo === "media") return "Mídia";
  if (tipo === "rss") return "RSS";
  if (tipo === "texto") return "Texto";
  return "Stream";
}

export default function TimelinesPage() {
  const params = useSearchParams();
  const layouts = useAppStore((s) => s.layouts);
  const zonas = useAppStore((s) => s.zonas);
  const midias = useAppStore((s) => s.midias);
  const fontesRss = useAppStore((s) => s.fontesRss);
  const streamSources = useAppStore((s) => s.streamSources);
  const timelineGlobal = useAppStore((s) => s.timelineGlobal);
  const carregarTimelineZona = useAppStore((s) => s.carregarTimelineZona);
  const salvarTimelineZona = useAppStore((s) => s.salvarTimelineZona);
  const salvarTimelineGlobal = useAppStore((s) => s.salvarTimelineGlobal);

  const layoutFromUrl = params.get("layout") ?? "";
  const [layoutId, setLayoutId] = useState(layoutFromUrl);
  const zonasDoLayout = useMemo(
    () => zonas.filter((z) => z.layoutId === layoutId),
    [zonas, layoutId],
  );
  const [zoneId, setZoneId] = useState("");

  const [blocks, setBlocks] = useState<ZoneTimelineBlock[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroCarregar, setErroCarregar] = useState<string>("");
  const [erroTimelineGlobal, setErroTimelineGlobal] = useState<string>("");
  const [salvandoTimelineGlobal, setSalvandoTimelineGlobal] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [novoTipo, setNovoTipo] = useState<TimelineBlockType>("media");
  const [novoMediaId, setNovoMediaId] = useState("");
  const [novoRssId, setNovoRssId] = useState("");
  const [novoTexto, setNovoTexto] = useState("");
  const [novoStreamModo, setNovoStreamModo] = useState<"catalogo" | "url">("catalogo");
  const [novoStreamSourceId, setNovoStreamSourceId] = useState("");
  const [novoStreamUrl, setNovoStreamUrl] = useState("");
  const [novoDuracao, setNovoDuracao] = useState("10");
  const [weatherCidade, setWeatherCidade] = useState("Jaguariuna");
  const [weatherEstado, setWeatherEstado] = useState("SP");
  const [weatherPais, setWeatherPais] = useState("BR");
  const [weatherDias, setWeatherDias] = useState("10");

  const zonaSelecionada = useMemo(
    () => (zoneId ? zonasDoLayout.find((z) => z.id === zoneId) ?? null : null),
    [zonasDoLayout, zoneId],
  );
  const weatherWidgetUrl = useMemo(() => {
    const params = new URLSearchParams({
      cidade: weatherCidade.trim() || "Jaguariuna",
      estado: weatherEstado.trim() || "SP",
      pais: weatherPais.trim() || "BR",
      dias: String(Math.max(1, Math.min(10, Number(weatherDias) || 10))),
    });
    return `/widget/tempo?${params.toString()}`;
  }, [weatherCidade, weatherDias, weatherEstado, weatherPais]);
  const streamSourcesAtivos = useMemo(
    () =>
      streamSources
        .filter((source) => source.ativo)
        .slice()
        .sort((a, b) => a.nome.localeCompare(b.nome)),
    [streamSources],
  );

  const preencherDuracaoAutomatica = async (
    mediaId: string,
    onSuccess: (seconds: number) => void,
  ) => {
    const media = midias.find((item) => item.id === mediaId);
    const seconds = await getVideoDurationSeconds(media);
    if (!seconds) return;
    onSuccess(seconds);
  };

  useEffect(() => {
    if (!zonasDoLayout.length) {
      setZoneId("");
      setBlocks([]);
      return;
    }
    if (!zoneId || !zonasDoLayout.some((z) => z.id === zoneId)) {
      setZoneId(zonasDoLayout[0]?.id ?? "");
    }
  }, [zonasDoLayout, zoneId]);

  useEffect(() => {
    setBlocks([]);
    setErroCarregar("");
  }, [layoutId]);

  useEffect(() => {
    if (!zonaSelecionada) return;
    if (zonaSelecionada.modoExibicao === "ticker") setNovoTipo("rss");
    else if (zonaSelecionada.modoExibicao === "stream") setNovoTipo("stream");
    else setNovoTipo("media");
  }, [zonaSelecionada]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (!zoneId) {
        setBlocks([]);
        return;
      }
      setErroCarregar("");
      setCarregando(true);
      try {
        const b = await carregarTimelineZona(zoneId);
        if (!alive) return;
        setBlocks(b.slice().sort((a, b) => a.ordem - b.ordem));
      } catch {
        if (!alive) return;
        setErroCarregar("Falha ao carregar a timeline desta zona.");
        setBlocks([]);
      } finally {
        if (!alive) return;
        setCarregando(false);
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [zoneId, carregarTimelineZona]);

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = blocks.findIndex((b) => b.id === active.id);
    const newIndex = blocks.findIndex((b) => b.id === over.id);
    const next = arrayMove(blocks, oldIndex, newIndex).map((b, idx) => ({
      ...b,
      ordem: idx + 1,
    }));
    setBlocks(next);
  };

  const moverBloco = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const next = arrayMove(blocks, index, target).map((b, idx) => ({
      ...b,
      ordem: idx + 1,
    }));
    setBlocks(next);
  };

  const moverGlobalItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= globalItems.length) return;
    const next = arrayMove(globalItems, index, target).map((b, idx) => ({
      ...b,
      ordem: idx + 1,
    }));
    setGlobalItems(next);
  };

  // Facilita rolagem com controle remoto de TV Box (setas / PageUp / PageDown) quando fora de campos de texto.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;

      if (event.key === "ArrowDown" || event.key === "PageDown") {
        event.preventDefault();
        window.scrollBy({ top: event.key === "PageDown" ? 420 : 220, behavior: "smooth" });
      } else if (event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        window.scrollBy({ top: event.key === "PageUp" ? -420 : -220, behavior: "smooth" });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const atualizarBloco = (id: string, patch: Partial<ZoneTimelineBlock>) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    );
  };

  const adicionarBloco = () => {
    if (!zoneId) return;
    const duracao = Math.max(1, Number(novoDuracao) || 10);
    const ordem = blocks.length + 1;
    const base: ZoneTimelineBlock = {
      id: createId(),
      zoneId,
      tipo: novoTipo,
      duracao,
      ordem,
      config: {},
    };

    const block: ZoneTimelineBlock =
      novoTipo === "media"
        ? { ...base, mediaId: novoMediaId || undefined }
        : novoTipo === "rss"
          ? {
              ...base,
              rssSourceId: novoRssId || undefined,
              config: { quantidade: 5, proporcao: "2:1" },
            }
          : novoTipo === "texto"
            ? { ...base, texto: novoTexto || "" }
            : novoStreamModo === "catalogo"
              ? { ...base, streamSourceId: novoStreamSourceId || undefined }
              : { ...base, streamUrl: novoStreamUrl || "" };

    setBlocks([...blocks, block]);
  };

  const salvar = async () => {
    if (!zoneId) return;
    setSalvando(true);
    const normalized = blocks
      .map((b, idx) => ({ ...b, ordem: idx + 1, zoneId }))
      .filter((b) => {
        if (b.tipo === "media") return Boolean(b.mediaId);
        if (b.tipo === "rss") return Boolean(b.rssSourceId);
        if (b.tipo === "texto") return Boolean(b.texto?.trim());
        return Boolean(b.streamSourceId || b.streamUrl?.trim());
      });
    await salvarTimelineZona(zoneId, normalized);
    setBlocks(normalized);
    setSalvando(false);
  };

  const [globalItems, setGlobalItems] = useState<LayoutTimelineItem[]>(timelineGlobal);
  useEffect(() => {
    const validLayoutIds = new Set(layouts.map((layout) => layout.id));
    setGlobalItems(timelineGlobal.filter((item) => validLayoutIds.has(item.layoutId)));
  }, [layouts, timelineGlobal]);

  const onDragEndGlobal = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = globalItems.findIndex((b) => b.id === active.id);
    const newIndex = globalItems.findIndex((b) => b.id === over.id);
    const next = arrayMove(globalItems, oldIndex, newIndex).map((b, idx) => ({
      ...b,
      ordem: idx + 1,
    }));
    setGlobalItems(next);
  };

  const salvarGlobal = async () => {
    setErroTimelineGlobal("");
    setSalvandoTimelineGlobal(true);
    try {
      const validLayoutIds = new Set(layouts.map((layout) => layout.id));
      const normalized = globalItems
        .filter((item) => validLayoutIds.has(item.layoutId))
        .map((item, idx) => ({ ...item, ordem: idx + 1 }));
      await salvarTimelineGlobal(normalized);
      setGlobalItems(normalized);
    } catch (error) {
      setErroTimelineGlobal(
        error instanceof Error
          ? error.message
          : "Falha ao salvar a timeline global.",
      );
    } finally {
      setSalvandoTimelineGlobal(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-6">
      <Card
        title="Timeline por Zona"
        description="Sequência de blocos (mídia, RSS, texto, stream) com loop infinito"
        actions={
          <Button variant="primary" onClick={() => void salvar()} disabled={!zoneId || salvando}>
            {salvando ? "Salvando..." : "Salvar Timeline"}
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Select value={layoutId} onChange={(e) => setLayoutId(e.target.value)}>
              <option value="">Selecione um layout...</option>
              {layouts
                .slice()
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
            </Select>
          </div>
          <div className="lg:col-span-4">
            <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)} disabled={!layoutId}>
              <option value="">Selecione uma zona...</option>
              {zonasDoLayout
                .slice()
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.nome} ({z.modoExibicao})
                  </option>
                ))}
            </Select>
          </div>
          <div className="lg:col-span-4">
            <div className="rounded-xl border border-border bg-muted px-4 py-2 text-sm">
              Duração total:{" "}
              <span className="font-semibold">
                {blocks.reduce((acc, b) => acc + (b.duracao || 0), 0)}s
              </span>
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <Select
              value={novoTipo}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "media" || v === "rss" || v === "texto" || v === "stream") {
                  setNovoTipo(v);
                }
              }}
              disabled={!zoneId}
            >
              <option value="media">Mídia</option>
              <option value="rss">RSS</option>
              <option value="texto">Texto</option>
              <option value="stream">Stream</option>
            </Select>
          </div>
          <div className="lg:col-span-7">
            {novoTipo === "media" ? (
              <Select
                value={novoMediaId}
                onChange={(e) => {
                  const value = e.target.value;
                  setNovoMediaId(value);
                  if (!value) return;
                  void preencherDuracaoAutomatica(value, (seconds) => {
                    setNovoDuracao(String(seconds));
                  });
                }}
                disabled={!zoneId}
              >
                <option value="">Selecione uma mídia...</option>
                {midias
                  .filter((m) => m.ativo)
                  .slice()
                  .sort((a, b) => a.nome.localeCompare(b.nome))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome} ({m.tipo})
                    </option>
                  ))}
              </Select>
            ) : novoTipo === "rss" ? (
              <Select value={novoRssId} onChange={(e) => setNovoRssId(e.target.value)} disabled={!zoneId}>
                <option value="">Selecione uma fonte RSS...</option>
                {fontesRss
                  .filter((f) => f.ativo)
                  .slice()
                  .sort((a, b) => a.nome.localeCompare(b.nome))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                    </option>
                  ))}
              </Select>
            ) : novoTipo === "texto" ? (
              <Input
                placeholder="Texto..."
                value={novoTexto}
                onChange={(e) => setNovoTexto(e.target.value)}
                disabled={!zoneId}
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <Select
                  value={novoStreamModo}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === "catalogo" || value === "url") setNovoStreamModo(value);
                  }}
                  disabled={!zoneId}
                >
                  <option value="catalogo">Stream salva</option>
                  <option value="url">URL avulsa</option>
                </Select>
                {novoStreamModo === "catalogo" ? (
                  <Select
                    value={novoStreamSourceId}
                    onChange={(e) => setNovoStreamSourceId(e.target.value)}
                    disabled={!zoneId}
                  >
                    <option value="">Selecione uma stream...</option>
                    {streamSourcesAtivos.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.nome}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    className="md:col-span-2"
                    placeholder="URL do stream (m3u8/embed)..."
                    value={novoStreamUrl}
                    onChange={(e) => setNovoStreamUrl(e.target.value)}
                    disabled={!zoneId}
                  />
                )}
                {novoStreamModo === "catalogo" && (
                  <div className="rounded-xl border border-border bg-muted px-3 py-2 text-xs text-foreground/72 md:col-span-2">
                    Cadastre streams na aba <span className="font-semibold">Streams</span> e reutilize aqui.
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="lg:col-span-2 flex gap-2">
            <Input
              placeholder="Duração (s)"
              value={novoDuracao}
              onChange={(e) => setNovoDuracao(e.target.value)}
              disabled={!zoneId}
              inputMode="numeric"
            />
            <Button onClick={adicionarBloco} disabled={!zoneId}>
              Adicionar
            </Button>
          </div>
        </div>

        {novoTipo === "media" && (
          <div className="mt-2 text-xs text-foreground/72">
            Para vídeos, a duração é preenchida automaticamente com base no arquivo para evitar cortes.
          </div>
        )}

        {zonaSelecionada?.modoExibicao === "stream" && (
          <div className="mt-5 rounded-2xl border border-border bg-muted p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="text-sm font-semibold">Widget interno de tempo</div>
                <div className="text-xs text-foreground/72">
                  Gere uma URL pronta para usar a previsão por cidade em uma zona de stream.
                </div>
              </div>
              <Button
                type="button"
                onClick={() => {
                  setNovoStreamModo("url");
                  setNovoStreamSourceId("");
                  setNovoStreamUrl(weatherWidgetUrl);
                }}
              >
                Usar no campo acima
              </Button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <Input
                  placeholder="Cidade"
                  value={weatherCidade}
                  onChange={(e) => setWeatherCidade(e.target.value)}
                />
              </div>
              <div className="lg:col-span-2">
                <Input
                  placeholder="Estado"
                  value={weatherEstado}
                  onChange={(e) => setWeatherEstado(e.target.value)}
                />
              </div>
              <div className="lg:col-span-2">
                <Input
                  placeholder="País"
                  value={weatherPais}
                  onChange={(e) => setWeatherPais(e.target.value)}
                />
              </div>
              <div className="lg:col-span-2">
                <Input
                  placeholder="Dias"
                  value={weatherDias}
                  onChange={(e) => setWeatherDias(e.target.value)}
                  inputMode="numeric"
                />
              </div>
              <div className="lg:col-span-2">
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => window.open(weatherWidgetUrl, "_blank", "noopener,noreferrer")}
                >
                  Abrir teste
                </Button>
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/72">
              URL gerada: <span className="font-mono text-[11px]">{weatherWidgetUrl}</span>
            </div>
          </div>
        )}

        <div className="mt-5">
          {carregando ? (
            <div className="rounded-xl border border-border bg-muted p-6 text-center text-sm text-foreground/72">
              Carregando timeline...
            </div>
          ) : erroCarregar ? (
            <div className="rounded-xl border border-border bg-muted p-6 text-center text-sm text-foreground/72">
              {erroCarregar}
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                <div className="flex flex-col gap-2">
                  {blocks.map((b, blockIndex) => (
                    <SortableRow key={b.id} id={b.id}>
                      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground/72">
                            {tipoLabel(b.tipo)} ⬢ {b.duracao}s
                          </div>
                          <div className="truncate text-sm font-semibold">
                            {b.tipo === "media"
                              ? midias.find((m) => m.id === b.mediaId)?.nome ?? "Mídia não encontrada"
                              : b.tipo === "rss"
                                ? fontesRss.find((f) => f.id === b.rssSourceId)?.nome ?? "RSS não encontrado"
                                : b.tipo === "texto"
                                  ? b.texto
                                  : streamSources.find((s) => s.id === b.streamSourceId)?.nome ??
                                    b.streamUrl ??
                                    "Stream não encontrada"}
                          </div>
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div>
                              <div className="text-[11px] font-semibold text-foreground/72">
                                Duração (s)
                              </div>
                              <Input
                                value={String(b.duracao)}
                                onChange={(e) =>
                                  atualizarBloco(b.id, {
                                    duracao: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                inputMode="numeric"
                              />
                            </div>

                            {b.tipo === "media" ? (
                              <div className="sm:col-span-2">
                                <div className="text-[11px] font-semibold text-foreground/72">
                                  Mídia
                                </div>
                                <Select
                                  value={b.mediaId ?? ""}
                                  onChange={(e) => {
                                    const value = e.target.value || undefined;
                                    atualizarBloco(b.id, { mediaId: value });
                                    if (!value) return;
                                    void preencherDuracaoAutomatica(value, (seconds) => {
                                      setBlocks((prev) =>
                                        prev.map((item) =>
                                          item.id === b.id && item.mediaId === value
                                            ? { ...item, duracao: seconds }
                                            : item,
                                        ),
                                      );
                                    });
                                  }}
                                >
                                  <option value="">Selecione uma mídia...</option>
                                  {midias
                                    .filter((m) => m.ativo)
                                    .slice()
                                    .sort((a, b) => a.nome.localeCompare(b.nome))
                                    .map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {m.nome} ({m.tipo})
                                      </option>
                                    ))}
                                </Select>
                                <div className="mt-1 text-[11px] text-foreground/60">
                                  Vídeos usam a duração real automaticamente no player.
                                </div>
                              </div>
                            ) : b.tipo === "rss" ? (
                              <div className="sm:col-span-2">
                                <div className="text-[11px] font-semibold text-foreground/72">
                                  Fonte RSS
                                </div>
                                <Select
                                  value={b.rssSourceId ?? ""}
                                  onChange={(e) =>
                                    atualizarBloco(b.id, { rssSourceId: e.target.value || undefined })
                                  }
                                >
                                  <option value="">Selecione uma fonte RSS...</option>
                                  {fontesRss
                                    .filter((f) => f.ativo)
                                    .slice()
                                    .sort((a, b) => a.nome.localeCompare(b.nome))
                                    .map((f) => (
                                      <option key={f.id} value={f.id}>
                                        {f.nome}
                                      </option>
                                    ))}
                                </Select>
                              </div>
                            ) : b.tipo === "texto" ? (
                              <div className="sm:col-span-2">
                                <div className="text-[11px] font-semibold text-foreground/72">
                                  Texto
                                </div>
                                <Input
                                  value={b.texto ?? ""}
                                  onChange={(e) => atualizarBloco(b.id, { texto: e.target.value })}
                                />
                              </div>
                            ) : (
                              <div className="sm:col-span-2">
                                <div className="text-[11px] font-semibold text-foreground/72">
                                  Stream
                                </div>
                                <div className="grid grid-cols-1 gap-2">
                                  <Select
                                    value={b.streamSourceId ?? "__custom__"}
                                    onChange={(e) => {
                                      const value = e.target.value;
                                      if (value === "__custom__") {
                                        atualizarBloco(b.id, { streamSourceId: undefined });
                                        return;
                                      }
                                      atualizarBloco(b.id, {
                                        streamSourceId: value || undefined,
                                        streamUrl: undefined,
                                      });
                                    }}
                                  >
                                    <option value="__custom__">URL avulsa</option>
                                    {streamSourcesAtivos.map((source) => (
                                      <option key={source.id} value={source.id}>
                                        {source.nome}
                                      </option>
                                    ))}
                                  </Select>
                                  {!b.streamSourceId && (
                                    <Input
                                      value={b.streamUrl ?? ""}
                                      onChange={(e) =>
                                        atualizarBloco(b.id, { streamUrl: e.target.value })
                                      }
                                      placeholder="URL do stream (m3u8/embed)..."
                                    />
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Mover bloco para cima"
                            title="Mover para cima"
                            disabled={blockIndex === 0}
                            onClick={() => moverBloco(blockIndex, -1)}
                          >
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Mover bloco para baixo"
                            title="Mover para baixo"
                            disabled={blockIndex === blocks.length - 1}
                            onClick={() => moverBloco(blockIndex, 1)}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setBlocks(blocks.filter((x) => x.id !== b.id).map((x, idx) => ({ ...x, ordem: idx + 1 })))}
                          >
                            Remover
                          </Button>
                        </div>
                      </div>
                    </SortableRow>
                  ))}
                  {!blocks.length && (
                    <div className="rounded-xl border border-dashed border-border bg-muted p-8 text-center text-sm text-foreground/72">
                      Adicione blocos para montar a timeline desta zona.
                    </div>
                  )}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
      </Card>

      <Card
        title="Timeline Global"
        description="Controla a troca automática de layouts (loop)"
        actions={
          <Button
            variant="primary"
            onClick={() => void salvarGlobal()}
            disabled={!globalItems.length}
          >
            {salvandoTimelineGlobal ? "Salvando..." : "Salvar Timeline Global"}
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <Select
              value=""
              onChange={(e) => {
                const layoutId = e.target.value;
                if (!layoutId) return;
                const item: LayoutTimelineItem = { id: createId(), layoutId, duracao: 60, ordem: globalItems.length + 1 };
                setGlobalItems([...globalItems, item]);
                e.target.value = "";
              }}
            >
              <option value="">Adicionar layout...</option>
              {layouts
                .filter((l) => l.ativo)
                .slice()
                .sort((a, b) => a.nome.localeCompare(b.nome))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
            </Select>
          </div>
          <div className="lg:col-span-4 rounded-xl border border-border bg-muted px-4 py-2 text-sm">
            Duração total:{" "}
            <span className="font-semibold">
              {globalItems.reduce((acc, b) => acc + (b.duracao || 0), 0)}s
            </span>
          </div>
        </div>

        <div className="mt-5">
          {erroTimelineGlobal ? (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              {erroTimelineGlobal}
            </div>
          ) : null}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEndGlobal}>
            <SortableContext items={globalItems.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col gap-2">
                {globalItems.map((it, globalIndex) => (
                  <SortableRow key={it.id} id={it.id}>
                    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {layouts.find((l) => l.id === it.layoutId)?.nome ?? "Layout"}
                        </div>
                        <div className="text-xs text-foreground/60">
                          Duração: {it.duracao}s
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Input
                          className="w-28"
                          value={String(it.duracao)}
                          onChange={(e) => {
                            const d = Math.max(1, Number(e.target.value) || 1);
                            setGlobalItems(globalItems.map((x) => (x.id === it.id ? { ...x, duracao: d } : x)));
                          }}
                          inputMode="numeric"
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Mover layout para cima"
                          title="Mover para cima"
                          disabled={globalIndex === 0}
                          onClick={() => moverGlobalItem(globalIndex, -1)}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Mover layout para baixo"
                          title="Mover para baixo"
                          disabled={globalIndex === globalItems.length - 1}
                          onClick={() => moverGlobalItem(globalIndex, 1)}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setGlobalItems(globalItems.filter((x) => x.id !== it.id).map((x, idx) => ({ ...x, ordem: idx + 1 })))}
                        >
                          Remover
                        </Button>
                      </div>
                    </div>
                  </SortableRow>
                ))}
                {!globalItems.length && (
                  <div className="rounded-xl border border-dashed border-border bg-muted p-8 text-center text-sm text-foreground/72">
                    Adicione layouts para montar a timeline global.
                  </div>
                )}
              </div>
            </SortableContext>
          </DndContext>
        </div>
      </Card>

      <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2">
        <button
          type="button"
          aria-label="Rolar página para cima"
          title="Subir página"
          onClick={() => window.scrollBy({ top: -320, behavior: "smooth" })}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-lg hover:bg-muted"
        >
          <ChevronUp className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Rolar página para baixo"
          title="Descer página"
          onClick={() => window.scrollBy({ top: 320, behavior: "smooth" })}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-lg hover:bg-muted"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}



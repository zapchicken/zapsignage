"use client";

import { create } from "zustand";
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
import {
  addMedia,
  createLayout,
  createMarketingMessage,
  createRssSource,
  createStreamSource,
  createSchedule,
  createZone,
  deleteLayout,
  deleteMarketingMessage,
  deleteMedia,
  deleteRssSource,
  deleteStreamSource,
  deleteSchedule,
  deleteZone,
  loadBootstrapData,
  listZoneTimeline,
  putLayoutTimeline,
  putZoneTimelineBlocks,
  toggleLayoutAtivo,
  toggleMarketingMessageAtivo,
  toggleMediaAtivo,
  upsertRssSource,
  upsertStreamSource,
  updateZone,
} from "@/lib/repo";
import { setPlayerSettings } from "@/lib/db";

type AppState = {
  hidratado: boolean;
  carregando: boolean;
  erroPainel: string | null;
  midias: MediaItem[];
  fontesRss: RssSource[];
  streamSources: StreamSource[];
  mensagensMarketing: MarketingMessage[];
  layouts: Layout[];
  zonas: Zone[];
  timelineGlobal: LayoutTimelineItem[];
  agendamentos: ScheduleItem[];
  player: PlayerSettings | null;

  hidratar: () => Promise<void>;
  recarregarSilencioso: () => Promise<void>;

  criarMidia: (input: {
    file: File;
    nome?: string;
    tags?: string[];
  }) => Promise<void>;
  alternarMidiaAtiva: (id: string, ativo: boolean) => Promise<void>;
  removerMidia: (id: string, options?: { force?: boolean }) => Promise<void>;

  criarFonteRss: (nome: string, url: string) => Promise<void>;
  salvarFonteRss: (source: RssSource) => Promise<void>;
  removerFonteRss: (id: string) => Promise<void>;

  criarStreamSource: (nome: string, url: string) => Promise<void>;
  salvarStreamSource: (source: StreamSource) => Promise<void>;
  removerStreamSource: (id: string) => Promise<void>;

  criarMensagemMarketing: (texto: string, peso: number) => Promise<void>;
  alternarMensagemMarketingAtiva: (id: string, ativo: boolean) => Promise<void>;
  removerMensagemMarketing: (id: string) => Promise<void>;

  criarLayout: (nome: string) => Promise<void>;
  alternarLayoutAtivo: (id: string, ativo: boolean) => Promise<void>;
  removerLayout: (id: string) => Promise<void>;

  criarZona: (input: {
    layoutId: string;
    nome: string;
    posX: number;
    posY: number;
    width: number;
    height: number;
    zIndex?: number;
    modoExibicao: ZoneDisplayMode;
    exibicaoProgramadaAtiva?: boolean;
    inicioExibicaoSegundos?: number;
    duracaoExibicaoSegundos?: number;
    cicloExibicaoSegundos?: number;
    reorganizaOutrasZonas?: boolean;
    posXAlternativo?: number;
    posYAlternativo?: number;
    widthAlternativo?: number;
    heightAlternativo?: number;
    tickerFontePx?: number;
    tickerBackground?: string;
    tickerDuracaoSegundos?: number;
    tickerTextColor?: string;
    tickerPaddingX?: number;
    tickerPaddingY?: number;
  }) => Promise<void>;
  salvarZona: (zone: Zone) => Promise<void>;
  removerZona: (id: string) => Promise<void>;

  carregarTimelineZona: (zoneId: string) => Promise<ZoneTimelineBlock[]>;
  salvarTimelineZona: (zoneId: string, blocks: ZoneTimelineBlock[]) => Promise<void>;

  salvarTimelineGlobal: (items: LayoutTimelineItem[]) => Promise<void>;

  criarAgendamento: (layoutId: string, dataInicio: string, dataFim: string) => Promise<void>;
  removerAgendamento: (id: string) => Promise<void>;

  salvarPlayer: (value: PlayerSettings) => Promise<void>;
};

function inferMediaType(file: File): MediaType {
  if (file.type.startsWith("video/")) return "video";
  return "imagem";
}

export const useAppStore = create<AppState>((set, get) => ({
  hidratado: false,
  carregando: false,
  erroPainel: null,
  midias: [],
  fontesRss: [],
  streamSources: [],
  mensagensMarketing: [],
  layouts: [],
  zonas: [],
  timelineGlobal: [],
  agendamentos: [],
  player: null,

  hidratar: async () => {
    if (get().carregando || (get().hidratado && !get().erroPainel)) return;
    set({ carregando: true, erroPainel: null });
    try {
      const bootstrap = await loadBootstrapData();
      set({
        midias: bootstrap.midias,
        fontesRss: bootstrap.fontesRss,
        streamSources: bootstrap.streamSources,
        mensagensMarketing: bootstrap.mensagensMarketing,
        layouts: bootstrap.layouts,
        zonas: bootstrap.zonas,
        timelineGlobal: bootstrap.timelineGlobal,
        agendamentos: bootstrap.agendamentos,
        player: bootstrap.player,
        hidratado: true,
        carregando: false,
        erroPainel: null,
      });
    } catch (error) {
      console.error("Falha ao hidratar o painel", error);
      set({
        carregando: false,
        erroPainel:
          error instanceof Error ? error.message : "Falha ao carregar os dados do painel.",
      });
    }
  },

  recarregarSilencioso: async () => {
    try {
      const bootstrap = await loadBootstrapData();
      set({
        midias: bootstrap.midias,
        fontesRss: bootstrap.fontesRss,
        streamSources: bootstrap.streamSources,
        mensagensMarketing: bootstrap.mensagensMarketing,
        layouts: bootstrap.layouts,
        zonas: bootstrap.zonas,
        timelineGlobal: bootstrap.timelineGlobal,
        agendamentos: bootstrap.agendamentos,
        player: bootstrap.player,
        hidratado: true,
        erroPainel: null,
      });
    } catch (error) {
      console.error("Falha ao sincronizar dados em segundo plano", error);
    }
  },

  criarMidia: async ({ file, nome, tags }) => {
    const item = await addMedia({
      nome: nome?.trim() ? nome.trim() : file.name,
      tipo: inferMediaType(file),
      mimeType: file.type || "application/octet-stream",
      tags: (tags ?? []).filter(Boolean),
      file,
    });
    set({ midias: [item, ...get().midias] });
  },
  alternarMidiaAtiva: async (id, ativo) => {
    await toggleMediaAtivo(id, ativo);
    set({
      midias: get().midias.map((m) => (m.id === id ? { ...m, ativo } : m)),
    });
  },
  removerMidia: async (id, options) => {
    await deleteMedia(id, options);
    set({ midias: get().midias.filter((m) => m.id !== id) });
  },

  criarFonteRss: async (nome, url) => {
    const item = await createRssSource({ nome, url });
    set({ fontesRss: [item, ...get().fontesRss] });
  },
  salvarFonteRss: async (source) => {
    const item = await upsertRssSource(source);
    set({
      fontesRss: get().fontesRss.map((s) => (s.id === item.id ? item : s)),
    });
  },
  removerFonteRss: async (id) => {
    await deleteRssSource(id);
    set({ fontesRss: get().fontesRss.filter((s) => s.id !== id) });
  },

  criarStreamSource: async (nome, url) => {
    const item = await createStreamSource({ nome, url });
    set({ streamSources: [item, ...get().streamSources] });
  },
  salvarStreamSource: async (source) => {
    const item = await upsertStreamSource(source);
    set({
      streamSources: get().streamSources.map((s) => (s.id === item.id ? item : s)),
    });
  },
  removerStreamSource: async (id) => {
    await deleteStreamSource(id);
    set({ streamSources: get().streamSources.filter((s) => s.id !== id) });
  },

  criarMensagemMarketing: async (texto, peso) => {
    const item = await createMarketingMessage({ texto, peso });
    set({ mensagensMarketing: [item, ...get().mensagensMarketing] });
  },
  alternarMensagemMarketingAtiva: async (id, ativo) => {
    await toggleMarketingMessageAtivo(id, ativo);
    set({
      mensagensMarketing: get().mensagensMarketing.map((m) =>
        m.id === id ? { ...m, ativo } : m,
      ),
    });
  },
  removerMensagemMarketing: async (id) => {
    await deleteMarketingMessage(id);
    set({
      mensagensMarketing: get().mensagensMarketing.filter((m) => m.id !== id),
    });
  },

  criarLayout: async (nome) => {
    const item = await createLayout({ nome });
    set({ layouts: [item, ...get().layouts] });
  },
  alternarLayoutAtivo: async (id, ativo) => {
    await toggleLayoutAtivo(id, ativo);
    set({
      layouts: get().layouts.map((l) => (l.id === id ? { ...l, ativo } : l)),
    });
  },
  removerLayout: async (id) => {
    await deleteLayout(id);
    set({
      layouts: get().layouts.filter((l) => l.id !== id),
      zonas: get().zonas.filter((z) => z.layoutId !== id),
    });
  },

  criarZona: async (input) => {
    const zone = await createZone(input);
    set({ zonas: [zone, ...get().zonas] });
  },
  salvarZona: async (zone) => {
    await updateZone(zone);
    set({
      zonas: get().zonas.map((z) => (z.id === zone.id ? zone : z)),
    });
  },
  removerZona: async (id) => {
    await deleteZone(id);
    set({ zonas: get().zonas.filter((z) => z.id !== id) });
  },

  carregarTimelineZona: async (zoneId) => {
    return listZoneTimeline(zoneId);
  },
  salvarTimelineZona: async (zoneId, blocks) => {
    await putZoneTimelineBlocks(zoneId, blocks);
  },

  salvarTimelineGlobal: async (items) => {
    await putLayoutTimeline(items);
    set({ timelineGlobal: items });
  },

  criarAgendamento: async (layoutId, dataInicio, dataFim) => {
    const item = await createSchedule({ layoutId, dataInicio, dataFim });
    set({ agendamentos: [item, ...get().agendamentos] });
  },
  removerAgendamento: async (id) => {
    await deleteSchedule(id);
    set({ agendamentos: get().agendamentos.filter((a) => a.id !== id) });
  },

  salvarPlayer: async (value) => {
    await setPlayerSettings(value);
    set({ player: value });
  },
}));


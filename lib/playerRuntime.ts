import type { LayoutTimelineItem, PlayerSettings, ScheduleItem } from "@/lib/types";

export function formatDateInSaoPaulo(date: Date) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    // Fallback manual UTC-3 caso Intl/timezone falhe em ambiente restrito.
    const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
    return brt.toISOString().slice(0, 10);
  }
}

export function escolherLayoutAtivo(input: {
  agora: Date;
  settings: PlayerSettings;
  timelineGlobal: LayoutTimelineItem[];
  agendamentos: ScheduleItem[];
  activeLayoutIds?: Set<string>;
}) {
  const isLayoutAllowed = (layoutId: string) =>
    !input.activeLayoutIds || input.activeLayoutIds.has(layoutId);

  if (
    input.settings.modoEmergenciaAtivo &&
    input.settings.layoutEmergenciaId &&
    isLayoutAllowed(input.settings.layoutEmergenciaId)
  ) {
    return {
      layoutId: input.settings.layoutEmergenciaId,
      origem: "emergencia" as const,
      duracaoLayoutSegundos: null,
      tempoDecorridoNoLayoutSegundos: 0,
    };
  }

  const hoje = formatDateInSaoPaulo(input.agora);
  const ativos = input.agendamentos
    .filter(
      (a) =>
        isLayoutAllowed(a.layoutId) &&
        a.dataInicio <= hoje &&
        hoje <= a.dataFim,
    )
    .sort((a, b) => b.dataInicio.localeCompare(a.dataInicio));

  if (ativos.length) {
    return {
      layoutId: ativos[0].layoutId,
      origem: "agendamento" as const,
      duracaoLayoutSegundos: null,
      tempoDecorridoNoLayoutSegundos: 0,
    };
  }

  const items = input.timelineGlobal
    .slice()
    .filter((i) => i.duracao > 0 && isLayoutAllowed(i.layoutId))
    .sort((a, b) => a.ordem - b.ordem);

  const total = items.reduce((acc, it) => acc + it.duracao, 0);
  if (!items.length || total <= 0) {
    return {
      layoutId: null,
      origem: "vazio" as const,
      duracaoLayoutSegundos: null,
      tempoDecorridoNoLayoutSegundos: 0,
    };
  }

  const t = Math.floor(input.agora.getTime() / 1000);
  const pos = t % total;
  let acc = 0;
  for (const it of items) {
    const inicioItem = acc;
    acc += it.duracao;
    if (pos < acc) {
      return {
        layoutId: it.layoutId,
        origem: "timelineGlobal" as const,
        duracaoLayoutSegundos: it.duracao,
        tempoDecorridoNoLayoutSegundos: pos - inicioItem,
      };
    }
  }
  return {
    layoutId: items[0].layoutId,
    origem: "timelineGlobal" as const,
    duracaoLayoutSegundos: items[0].duracao,
    tempoDecorridoNoLayoutSegundos: 0,
  };
}

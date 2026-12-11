"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Film, Play } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Modal } from "@/components/ui/Modal";
import { useAppStore } from "@/lib/store";
import { MediaInUseError } from "@/lib/repo";
import type { MediaItem, MediaType } from "@/lib/types";

type MediaUsage = {
  provider: string;
  limitBytes: number;
  totalBytes: number;
  remainingBytes: number;
  totalObjects: number;
  usagePercent: number;
  limitSource: string;
  platformUploadLimitBytes: number | null;
  platformUploadLimitSource: string;
  directUploadEnabled: boolean;
};

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1000 && unitIndex < units.length - 1) {
    size /= 1000;
    unitIndex += 1;
  }
  return `${size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2)} ${units[unitIndex]}`;
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "-";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return mins > 0 ? `${mins}m ${String(secs).padStart(2, "0")}s` : `${secs}s`;
}

function MediaPreview({ item }: { item: MediaItem }) {
  const [src, setSrc] = useState(item.directUrl || item.publicUrl);

  useEffect(() => {
    setSrc(item.directUrl || item.publicUrl);
  }, [item.directUrl, item.publicUrl]);

  if (item.tipo === "video") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[linear-gradient(135deg,#18181b,#09090b)] text-white/85">
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10">
          <Play className="h-5 w-5 fill-current" />
        </div>
        <div className="flex items-center gap-1.5 text-xs font-medium text-white/70">
          <Film className="h-3.5 w-3.5" />
          <span>Vídeo • clique para reproduzir</span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={item.nome}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (src !== item.publicUrl) setSrc(item.publicUrl);
      }}
      className="h-full w-full object-cover"
    />
  );
}

function MediaModal({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const [src, setSrc] = useState(item.directUrl || item.publicUrl);
  const [videoInfo, setVideoInfo] = useState<{
    width: number;
    height: number;
    duration: number;
  } | null>(null);

  useEffect(() => {
    setSrc(item.directUrl || item.publicUrl);
    setVideoInfo(null);
  }, [item.directUrl, item.id, item.publicUrl]);

  const highResWarning =
    videoInfo !== null && (videoInfo.width > 1280 || videoInfo.height > 720);

  return (
    <Modal open onClose={onClose} title={item.nome}>
      <div className="flex flex-col gap-4">
        <div className="aspect-video overflow-hidden rounded-xl border border-border bg-black">
          {item.tipo === "video" ? (
            <video
              key={src}
              src={src}
              className="h-full w-full object-contain"
              controls
              preload="auto"
              playsInline
              disablePictureInPicture
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setVideoInfo({
                  width: v.videoWidth || 0,
                  height: v.videoHeight || 0,
                  duration: Number.isFinite(v.duration) ? v.duration : 0,
                });
              }}
              onError={() => {
                if (src !== item.publicUrl) setSrc(item.publicUrl);
              }}
            />
          ) : null}
          {item.tipo === "imagem" ? (
            <img
              src={src}
              alt={item.nome}
              onError={() => {
                if (src !== item.publicUrl) setSrc(item.publicUrl);
              }}
              className="h-full w-full object-contain"
            />
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-muted p-3 text-sm">
            <div className="text-xs font-semibold text-foreground/72">
              Tipo
            </div>
            <div className="mt-1 font-semibold">
              {item.tipo === "video" ? "Vídeo" : "Imagem"}
              {item.mimeType ? ` (${item.mimeType})` : ""}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-muted p-3 text-sm">
            <div className="text-xs font-semibold text-foreground/72">
              Tags
            </div>
            <div className="mt-1 font-semibold">
              {item.tags.length ? item.tags.join(", ") : "-"}
            </div>
          </div>
          {item.tipo === "video" && videoInfo ? (
            <div className="rounded-xl border border-border bg-muted p-3 text-sm sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-foreground/72">
                    Diagnóstico do vídeo
                  </div>
                  <div className="mt-1 font-semibold">
                    {videoInfo.width > 0 && videoInfo.height > 0
                      ? `${videoInfo.width}×${videoInfo.height}`
                      : "Resolução indisponível"}{" "}
                    • Duração: {formatDuration(videoInfo.duration)}
                  </div>
                </div>
                <a
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-muted"
                >
                  Abrir arquivo direto
                </a>
              </div>
              {highResWarning ? (
                <div className="mt-2 text-xs text-accent-2">
                  Resolução acima de 720p: em TV Box antiga (ex.: TX2), prefira MP4 H.264 720p a 30 fps para evitar travamentos.
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export default function MidiasPage() {
  const midias = useAppStore((s) => s.midias);
  const criarMidia = useAppStore((s) => s.criarMidia);
  const alternarMidiaAtiva = useAppStore((s) => s.alternarMidiaAtiva);
  const removerMidia = useAppStore((s) => s.removerMidia);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<"todos" | MediaType>("todos");
  const [tags, setTags] = useState("promocoes, marketing");
  const [selecionada, setSelecionada] = useState<MediaItem | null>(null);
  const [excluindoMidia, setExcluindoMidia] = useState<MediaItem | null>(null);
  const [excluindoEmUso, setExcluindoEmUso] = useState<number | null>(null);
  const [excluindoCarregando, setExcluindoCarregando] = useState(false);
  const [erroUpload, setErroUpload] = useState("");
  const [usoMidias, setUsoMidias] = useState<MediaUsage | null>(null);
  const [carregandoUso, setCarregandoUso] = useState(true);

  const carregarUso = async () => {
    setCarregandoUso(true);
    try {
      const response = await fetch("/api/media/usage", { cache: "no-store" });
      const data = (await response.json()) as MediaUsage & { erro?: string };
      if (!response.ok) {
        throw new Error(data.erro ?? "Falha ao consultar o uso do armazenamento.");
      }
      setUsoMidias(data);
    } catch (error) {
      setErroUpload(
        error instanceof Error
          ? error.message
          : "Falha ao consultar o uso do armazenamento.",
      );
    } finally {
      setCarregandoUso(false);
    }
  };

  useEffect(() => {
    void carregarUso();
  }, []);

  const filtradas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return midias
      .filter((m) => (tipo === "todos" ? true : m.tipo === tipo))
      .filter((m) => (b ? m.nome.toLowerCase().includes(b) : true))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [midias, busca, tipo]);

  const limiteAtingido = (usoMidias?.remainingBytes ?? 1) <= 0;
  const faixaUsoClassName =
    (usoMidias?.usagePercent ?? 0) >= 95
      ? "bg-danger"
      : (usoMidias?.usagePercent ?? 0) >= 80
        ? "bg-accent-2"
        : "bg-success";

  return (
    <div className="flex w-full flex-col gap-6">
      <Card
        title="Biblioteca de Mídias"
        description="Gerencie seus vídeos e imagens com controle de uso do Cloudflare R2"
        actions={
          <div className="inline-flex items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              className="sr-only"
              accept="video/*,image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setErroUpload("");
                if (usoMidias && file.size > usoMidias.remainingBytes) {
                  setErroUpload(
                    `Arquivo bloqueado: ${formatBytes(file.size)} excede o espaço restante de ${formatBytes(usoMidias.remainingBytes)}.`,
                  );
                  e.target.value = "";
                  return;
                }
                const parsedTags = tags
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean);
                try {
                  await criarMidia({ file, tags: parsedTags });
                  await carregarUso();
                } catch (error) {
                  setErroUpload(
                    error instanceof Error ? error.message : "Falha ao enviar a mídia.",
                  );
                } finally {
                  e.target.value = "";
                }
              }}
            />
            <Button
              type="button"
              variant="primary"
              onClick={() => fileInputRef.current?.click()}
              disabled={limiteAtingido || carregandoUso}
            >
              {limiteAtingido ? "Limite atingido" : "+ Adicionar Mídia"}
            </Button>
          </div>
        }
      >
        <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-2xl border border-border bg-muted p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-foreground/60">
              Limite configurado
            </div>
            <div className="mt-2 text-2xl font-semibold">
              {usoMidias ? formatBytes(usoMidias.limitBytes) : "Carregando..."}
            </div>
            <div className="mt-1 text-sm text-foreground/72">
              Referência do app para o plano gratuito do R2
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-muted p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-foreground/60">
              Uso atual
            </div>
            <div className="mt-2 text-2xl font-semibold">
              {usoMidias ? formatBytes(usoMidias.totalBytes) : "Carregando..."}
            </div>
            <div className="mt-1 text-sm text-foreground/72">
              {usoMidias ? `${usoMidias.totalObjects} objeto(s) no bucket` : "Consultando bucket"}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-muted p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-foreground/60">
              Espaço restante
            </div>
            <div className="mt-2 text-2xl font-semibold">
              {usoMidias ? formatBytes(usoMidias.remainingBytes) : "Carregando..."}
            </div>
            <div className="mt-1 text-sm text-foreground/72">
              {usoMidias ? `${usoMidias.usagePercent.toFixed(1)}% do limite em uso` : "Aguardando medição"}
            </div>
          </div>
        </div>

        <div className="mb-5 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-semibold">Uso do armazenamento</span>
            <span className="text-foreground/72">
              {usoMidias ? `${usoMidias.usagePercent.toFixed(1)}%` : carregandoUso ? "Carregando..." : "-"}
            </span>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all ${faixaUsoClassName}`}
              style={{ width: `${Math.min(100, usoMidias?.usagePercent ?? 0)}%` }}
            />
          </div>
          <div className="mt-3 text-sm text-foreground/72">
            O app bloqueia uploads acima do limite configurado para evitar ultrapassar a faixa gratuita do Cloudflare R2.
          </div>
        </div>

        {erroUpload ? (
          <div className="mb-5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            {erroUpload}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Input
              placeholder="Buscar mídia..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <div className="lg:col-span-3">
            <Select
              value={tipo}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "todos" || v === "video" || v === "imagem") {
                  setTipo(v);
                }
              }}
            >
              <option value="todos">Todos os tipos</option>
              <option value="video">Vídeos</option>
              <option value="imagem">Imagens</option>
            </Select>
          </div>
          <div className="lg:col-span-5">
            <Input
              placeholder="Tags padrão (separadas por vírgula)"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {filtradas.map((m) => (
            <div
              key={m.id}
              className="group overflow-hidden rounded-2xl border border-border bg-card"
            >
              <button
                type="button"
                onClick={() => setSelecionada(m)}
                className="relative block aspect-video w-full overflow-hidden bg-black"
              >
                <MediaPreview item={m} />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 text-left">
                  <div className="truncate text-sm font-semibold text-white">
                    {m.nome}
                  </div>
                </div>
              </button>
              <div className="flex items-center justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col">
                  <div className="text-xs text-foreground/60">
                    {m.tipo === "video" ? "Vídeo" : "Imagem"}
                  </div>
                  <div className="truncate text-xs text-foreground/60">
                    {m.tags.length ? m.tags.join(", ") : "sem tags"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={m.ativo}
                    onChange={(v) => void alternarMidiaAtiva(m.id, v)}
                    label="Ativo"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setErroUpload("");
                      setExcluindoEmUso(null);
                      setExcluindoMidia(m);
                    }}
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            </div>
          ))}
          {!filtradas.length && (
            <div className="col-span-full rounded-xl border border-dashed border-border bg-muted p-8 text-center text-sm text-foreground/72">
              Nenhuma mídia encontrada. Clique em &quot;Adicionar Mídia&quot;.
            </div>
          )}
        </div>
      </Card>

      {selecionada && (
        <MediaModal item={selecionada} onClose={() => setSelecionada(null)} />
      )}

      <Modal
        open={Boolean(excluindoMidia)}
        onClose={() => {
          if (excluindoCarregando) return;
          setExcluindoMidia(null);
          setExcluindoEmUso(null);
        }}
        title="Confirmar Exclusão"
      >
        <div className="flex flex-col gap-5">
          {excluindoEmUso ? (
            <div className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
              A mídia <span className="font-semibold">{excluindoMidia?.nome}</span> está em uso em{" "}
              <span className="font-semibold">{excluindoEmUso}</span> bloco(s) de timeline. Se
              continuar, esses blocos também serão removidos das timelines.
            </div>
          ) : (
            <p className="text-sm text-foreground/84">
              Tem certeza que deseja excluir a mídia{" "}
              <span className="font-semibold">{excluindoMidia?.nome}</span>? O arquivo também será
              removido do Cloudflare R2.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={excluindoCarregando}
              onClick={() => {
                setExcluindoMidia(null);
                setExcluindoEmUso(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={excluindoCarregando}
              onClick={async () => {
                if (!excluindoMidia) return;
                setExcluindoCarregando(true);
                setErroUpload("");
                try {
                  await removerMidia(excluindoMidia.id, {
                    force: Boolean(excluindoEmUso),
                  });
                  await carregarUso();
                  setExcluindoMidia(null);
                  setExcluindoEmUso(null);
                } catch (error) {
                  if (error instanceof MediaInUseError) {
                    setExcluindoEmUso(error.inUseCount);
                  } else {
                    setErroUpload(
                      error instanceof Error ? error.message : "Falha ao excluir a mídia.",
                    );
                    setExcluindoMidia(null);
                    setExcluindoEmUso(null);
                  }
                } finally {
                  setExcluindoCarregando(false);
                }
              }}
            >
              {excluindoCarregando
                ? "Excluindo..."
                : excluindoEmUso
                  ? "Excluir mesmo assim"
                  : "Excluir"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

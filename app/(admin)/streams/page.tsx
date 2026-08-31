"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { Modal } from "@/components/ui/Modal";
import { useAppStore } from "@/lib/store";
import type { StreamSource } from "@/lib/types";

export default function StreamsPage() {
  const streams = useAppStore((s) => s.streamSources);
  const criarStream = useAppStore((s) => s.criarStreamSource);
  const salvarStream = useAppStore((s) => s.salvarStreamSource);
  const removerStream = useAppStore((s) => s.removerStreamSource);

  const [nome, setNome] = useState("");
  const [url, setUrl] = useState("");
  const [busca, setBusca] = useState("");

  const [editandoStream, setEditandoStream] = useState<StreamSource | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editUrl, setEditUrl] = useState("");

  const [excluindoId, setExcluindoId] = useState<string | null>(null);

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return streams
      .filter((item) =>
        termo
          ? item.nome.toLowerCase().includes(termo) || item.url.toLowerCase().includes(termo)
          : true,
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [busca, streams]);

  const onSalvarAtivo = async (source: StreamSource, ativo: boolean) => {
    await salvarStream({ ...source, ativo });
  };

  const abrirEdicao = (stream: StreamSource) => {
    setEditandoStream(stream);
    setEditNome(stream.nome);
    setEditUrl(stream.url);
  };

  const salvarEdicao = async () => {
    if (!editandoStream) return;
    const n = editNome.trim();
    const u = editUrl.trim();
    if (!n || !u) return;
    await salvarStream({ ...editandoStream, nome: n, url: u });
    setEditandoStream(null);
  };

  const confirmarExcluir = async () => {
    if (!excluindoId) return;
    await removerStream(excluindoId);
    setExcluindoId(null);
  };

  return (
    <div className="flex w-full flex-col gap-6">
      <Card
        title="Streams Cadastradas"
        description="Salve links de stream para reutilizar nas timelines sem digitar a URL toda vez"
        actions={
          <Button
            variant="primary"
            onClick={async () => {
              const n = nome.trim();
              const u = url.trim();
              if (!n || !u) return;
              await criarStream(n, u);
              setNome("");
              setUrl("");
            }}
          >
            + Nova Stream
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <Input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="lg:col-span-6">
            <Input placeholder="URL da stream" value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="lg:col-span-3">
            <Input
              placeholder="Buscar..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-5 overflow-hidden rounded-2xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs font-semibold text-foreground/72">
              <tr>
                <th className="px-4 py-3">Nome</th>
                <th className="px-4 py-3">URL</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((stream) => (
                <tr key={stream.id} className="border-t border-border">
                  <td className="px-4 py-3 font-semibold">{stream.nome}</td>
                  <td className="px-4 py-3 text-foreground/72">
                    <a
                      className="hover:underline"
                      href={stream.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {stream.url}
                    </a>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={stream.ativo}
                        onChange={(v) => void onSalvarAtivo(stream, v)}
                        label="Ativo"
                      />
                      <span className="text-xs text-foreground/60">
                        {stream.ativo ? "Ativo" : "Inativo"}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        onClick={() => window.open(stream.url, "_blank", "noopener,noreferrer")}
                      >
                        Testar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => abrirEdicao(stream)}>
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExcluindoId(stream.id)}
                      >
                        Excluir
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {!filtradas.length && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-sm text-foreground/72">
                    Nenhuma stream cadastrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={!!editandoStream}
        onClose={() => setEditandoStream(null)}
        title="Editar Stream"
      >
        <div className="flex flex-col gap-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground/72">Nome</label>
            <Input
              placeholder="Nome da stream"
              value={editNome}
              onChange={(e) => setEditNome(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground/72">URL</label>
            <Input
              placeholder="URL da stream"
              value={editUrl}
              onChange={(e) => setEditUrl(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditandoStream(null)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void salvarEdicao()}>
              Salvar
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!excluindoId}
        onClose={() => setExcluindoId(null)}
        title="Confirmar Exclusão"
      >
        <div className="flex flex-col gap-5">
          <p className="text-sm text-foreground/84">
            Tem certeza que deseja excluir esta stream? Esta ação não pode ser desfeita.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setExcluindoId(null)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void confirmarExcluir()}>
              Excluir
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

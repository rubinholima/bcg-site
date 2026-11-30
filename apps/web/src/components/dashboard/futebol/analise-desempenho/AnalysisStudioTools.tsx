"use client";

import { useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { moveItem } from "@/lib/analysis-studio-082";
import {
  eventsToCsv,
  playerStatistics,
  tagCounts,
  type EventFilter,
  type StudioEvent,
} from "@/lib/analysis-studio-completion";
import type { AnalysisTagDefinition, TeamMetrics } from "@/lib/performance-analysis-types";
import { AnalysisStudioReport } from "./AnalysisStudioReport";

type Props = {
  tenantId: string;
  sessionId: string;
  tags: AnalysisTagDefinition[];
  events: StudioEvent[];
  videoSourceId?: string | null;
  onChanged: () => void;
  onFilter: (filter: EventFilter) => void;
  onPlay: (eventId: string) => void;
  onPlayMany: (eventIds: string[]) => void;
  metrics: TeamMetrics | null;
};

export function AnalysisStudioTools({ tenantId, sessionId, tags, events, onChanged, onFilter, onPlay, onPlayMany, metrics }: Props) {
  const [editingId, setEditingId] = useState("");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#f59e0b");
  const [shortcut, setShortcut] = useState("");
  const [group, setGroup] = useState("Geral");
  const [pre, setPre] = useState("8");
  const [post, setPost] = useState("4");
  const [qualifiers, setQualifiers] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [behavior, setBehavior] = useState("instant");
  const [buttonSize, setButtonSize] = useState("md");
  const [message, setMessage] = useState("");
  const [collectionName, setCollectionName] = useState("");

  const counts = tagCounts(events);
  const players = playerStatistics(events);

  async function saveTag() {
    const key = shortcut.trim().toLowerCase();
    if (key && tags.some((tag) => tag.id !== editingId && tag.shortcutKey?.trim().toLowerCase() === key)) {
      setMessage("Este atalho já está em uso.");
      return;
    }
    await api.post("/performance-analysis/tags", {
      tenantId,
      ...(editingId ? { id: editingId } : {}),
      label: label.trim(),
      ...(editingId ? {} : { key: label.trim().toLowerCase().replace(/\s+/g, "_") }),
      color,
      shortcutKey: shortcut || null,
      tagGroup: group,
      qualifiers: qualifiers.split(",").map((item) => item.trim()).filter(Boolean),
      autoClipPreMs: Math.round(Number(pre) * 1000),
      autoClipPostMs: Math.round(Number(post) * 1000),
      stateBehavior: behavior,
      icon: `size:${buttonSize}`,
    });
    setLabel("");
    setMessage("Tag salva no quadro.");
    onChanged();
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) return;
    await api.post("/performance-analysis/codeboard-templates", {
      tenantId,
      name,
      board: tags.map((tag) => ({
        id: tag.id,
        label: tag.label,
        color: tag.color,
        shortcutKey: tag.shortcutKey,
        tagGroup: tag.tagGroup,
        sortOrder: tag.sortOrder,
        qualifiers: tag.qualifiers,
        autoClipPreMs: tag.autoClipPreMs,
        autoClipPostMs: tag.autoClipPostMs,
      })),
    });
    setMessage("Modelo salvo. Os eventos antigos continuam com a tag original.");
  }

  async function createCollection() {
    const title = collectionName.trim();
    if (!title) return;
    await api.post(`/performance-analysis/sessions/${sessionId}/collections`, { title });
    setCollectionName("");
    setMessage("Coleção criada nesta sessão.");
  }

  function downloadCsv() {
    const csv = eventsToCsv(events, []);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "analise.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3 p-2 text-xs">
      <p className="font-semibold uppercase text-muted-foreground">Quadro</p>
      <select
        value={editingId}
        onChange={(e) => {
          const id = e.target.value;
          setEditingId(id);
          const tag = tags.find((item) => item.id === id);
          if (!tag) return;
          setLabel(tag.label);
          setColor(tag.color || "#f59e0b");
          setShortcut(tag.shortcutKey || "");
          setGroup(tag.tagGroup || "Geral");
          setPre(String(Math.round((tag.autoClipPreMs ?? 8000) / 1000)));
          setPost(String(Math.round((tag.autoClipPostMs ?? 4000) / 1000)));
        }}
        className="h-8 w-full rounded border border-border bg-background text-foreground"
      >
        <option value="">Nova tag</option>
        {tags.map((tag) => (
          <option key={tag.id} value={tag.id}>{tag.label}</option>
        ))}
      </select>
      <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nova tag" className="h-8 text-foreground" />
      <div className="flex gap-1">
        <Input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Grupo" className="h-8 text-foreground" />
        <Input value={shortcut} onChange={(e) => setShortcut(e.target.value)} placeholder="Atalho" className="h-8 w-16 text-foreground" />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10" />
      </div>
      <div className="flex gap-1">
        <Input value={pre} onChange={(e) => setPre(e.target.value)} placeholder="Pré s" className="h-8 text-foreground" />
        <Input value={post} onChange={(e) => setPost(e.target.value)} placeholder="Pós s" className="h-8 text-foreground" />
        <select value={behavior} onChange={(e) => setBehavior(e.target.value)} className="h-8 rounded bg-background text-foreground">
          <option value="instant">Instantâneo</option>
          <option value="duration_interval">Duração</option>
        </select>
        <select value={buttonSize} onChange={(e) => setButtonSize(e.target.value)} className="h-8 rounded bg-background text-foreground">
          <option value="sm">Botão curto</option>
          <option value="md">Botão médio</option>
          <option value="lg">Botão alto</option>
        </select>
      </div>
      <Input value={qualifiers} onChange={(e) => setQualifiers(e.target.value)} placeholder="Etiquetas separadas por vírgula" className="h-8 text-foreground" />
      <Button type="button" size="sm" disabled={!label.trim()} onClick={() => void saveTag()}>Salvar tag</Button>
      <div className="flex gap-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!editingId}
          onClick={() => {
            setEditingId("");
            setLabel(`${label} cópia`);
          }}
        >
          Duplicar
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!editingId}
          onClick={() => {
            const tag = tags.find((item) => item.id === editingId);
            if (!tag) return;
            void api.post("/performance-analysis/tags", { tenantId, id: tag.id, label: tag.label, active: false }).then(() => onChanged());
          }}
        >
          Arquivar
        </Button>
      </div>
      <div className="space-y-1">
        {tags.map((tag, index) => (
          <button
            key={tag.id}
            type="button"
            draggable
            onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/plain"));
              const next = moveItem(tags, from, index);
              void api.post("/performance-analysis/tags/reorder", { tenantId, orderedIds: next.map((item) => item.id) }).then(() => onChanged());
            }}
            className="block w-full rounded px-1 py-1 text-left hover:bg-white/5"
          >
            {tag.label}
          </button>
        ))}
      </div>

      <div className="flex gap-1">
        <Input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Nome do modelo" className="h-8 text-foreground" />
        <Button type="button" size="sm" variant="outline" onClick={() => void saveTemplate()}>Salvar modelo</Button>
      </div>

      <p className="font-semibold uppercase text-muted-foreground">Atletas</p>
      {players.map((player) => (
        <button key={player.playerId} type="button" className="block w-full rounded px-1 py-1 text-left hover:bg-white/5" onClick={() => onFilter({ playerId: player.playerId })}>
          {player.playerName}: {player.total} ações
          {player.successPct != null ? ` · ${player.successPct}%` : ""}
        </button>
      ))}

      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={counts} onClick={(state) => {
            const index = Number(state?.activeTooltipIndex ?? -1);
            const tag = counts[index]?.tag;
            const found = tags.find((item) => item.label === tag);
            if (found) onFilter({ tagId: found.id });
          }}>
            <XAxis dataKey="tag" hide />
            <YAxis allowDecimals={false} width={24} />
            <Tooltip />
            <Bar dataKey="total" fill="#7c3aed" />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {events.slice(0, 8).map((event) => (
        <button key={event.id} type="button" className="block w-full truncate text-left hover:bg-white/5" onClick={() => onPlay(event.id)}>
          {event.tagLabel} · {event.playerName ?? "coletivo"}
        </button>
      ))}

      <div className="flex gap-1">
        <Input value={collectionName} onChange={(e) => setCollectionName(e.target.value)} placeholder="Coleção" className="h-8 text-foreground" />
        <Button type="button" size="sm" variant="outline" onClick={() => void createCollection()}>Criar</Button>
      </div>
      <div className="flex gap-1">
        <Button type="button" size="sm" variant="outline" onClick={downloadCsv}>CSV</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => window.open(`/api/performance-analysis/sessions/${sessionId}/export.xlsx`, "_blank")}>Planilha</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => window.open(`/api/performance-analysis/sessions/${sessionId}/export.pdf`, "_blank")}>PDF</Button>
      </div>
      <AnalysisStudioReport
        tenantId={tenantId}
        sessionId={sessionId}
        tags={tags}
        events={events}
        metrics={metrics}
        onPlay={onPlay}
        onPlayMany={onPlayMany}
        onChanged={onChanged}
      />
      {message ? <p className="text-amber-200">{message}</p> : null}
    </div>
  );
}

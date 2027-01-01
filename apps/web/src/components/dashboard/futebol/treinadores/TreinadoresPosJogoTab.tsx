"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { NativeSelectField } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { formatDateDayMonYear } from "@/lib/format-date";
import { getPlayerListDisplayName } from "@/lib/player-display-name";
import type { CoachContextPlayer, CoachContextResponse, CoachMatchReport } from "@/lib/treinadores-types";
import { COACH_ATTACHMENT_KINDS } from "@/lib/treinadores-types";
import {
  computeMatchBestPlayerIds,
  computeTeamRatingAverageFromStrings,
} from "@/lib/coach-match-report-stats";
import { TreinadoresMediaPicker } from "./TreinadoresMediaPicker";

type PlayerRatingDraft = {
  playerId: string;
  name: string;
  jerseyNumber: number | null;
  rating: string;
  assists: string;
  individualReport: string;
  isStaffStandout: boolean;
};

type AttachmentDraft = {
  label: string;
  fileUrl: string;
  kind: string;
};

type OpponentPlayerDraft = {
  key: string;
  jerseyNumber: string;
  position: string;
  notes: string;
};

function newOpponentPlayerDraft(): OpponentPlayerDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    jerseyNumber: "",
    position: "",
    notes: "",
  };
}

function emptyOpponentPlayers(): OpponentPlayerDraft[] {
  return [newOpponentPlayerDraft()];
}

function opponentPlayersFromReport(data: CoachMatchReport): OpponentPlayerDraft[] {
  const rows =
    data.opponentBestPlayers && data.opponentBestPlayers.length > 0
      ? data.opponentBestPlayers
      : data.opponentBestJersey != null || data.opponentBestPosition || data.opponentBestNotes
        ? [
            {
              jerseyNumber: data.opponentBestJersey,
              position: data.opponentBestPosition,
              notes: data.opponentBestNotes,
            },
          ]
        : [];

  if (rows.length === 0) return emptyOpponentPlayers();

  return rows.map((row) => ({
    key: row.id ?? newOpponentPlayerDraft().key,
    jerseyNumber: row.jerseyNumber != null ? String(row.jerseyNumber) : "",
    position: row.position ?? "",
    notes: row.notes ?? "",
  }));
}

interface Props {
  tenantId: string;
  category?: string;
  contextLoading: boolean;
  context: CoachContextResponse | null;
}

function sortPlayersByJersey(players: CoachContextPlayer[]) {
  return [...players].sort((a, b) => {
    const ja = a.jerseyNumber ?? 9999;
    const jb = b.jerseyNumber ?? 9999;
    if (ja !== jb) return ja - jb;
    return a.name.localeCompare(b.name, "pt-BR");
  });
}

function emptyDraft(players: CoachContextPlayer[]): PlayerRatingDraft[] {
  return sortPlayersByJersey(players).map((p) => ({
    playerId: p.id,
    name: getPlayerListDisplayName(p),
    jerseyNumber: p.jerseyNumber,
    rating: "",
    assists: "",
    individualReport: "",
    isStaffStandout: false,
  }));
}

export function TreinadoresPosJogoTab({ tenantId, category, contextLoading, context }: Props) {
  const [reports, setReports] = useState<CoachMatchReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<string>("");
  const [travelLogisticsId, setTravelLogisticsId] = useState("");
  const [fmfMatchReportId, setFmfMatchReportId] = useState("");
  const [selectedGameKey, setSelectedGameKey] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [opponentName, setOpponentName] = useState("");
  const [matchSummary, setMatchSummary] = useState("");
  const [aspectsToImprove, setAspectsToImprove] = useState("");
  const [goodActions, setGoodActions] = useState("");
  const [opponentPlayers, setOpponentPlayers] = useState<OpponentPlayerDraft[]>(emptyOpponentPlayers);
  const [generalNotes, setGeneralNotes] = useState("");
  const [status, setStatus] = useState("rascunho");
  const [playerRatings, setPlayerRatings] = useState<PlayerRatingDraft[]>([]);
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [feedback, setFeedback] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: "",
    message: "",
  });
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const completedGames = useMemo(
    () => context?.completedGames ?? [],
    [context?.completedGames],
  );

  const gameOptions = useMemo(
    () =>
      completedGames.map((g) => ({
        value: g.gameKey,
        label: `${g.opponentName} · ${g.scoreLabel} · ${formatDateDayMonYear(new Date(g.matchDate))}`,
      })),
    [completedGames],
  );

  const teamRatingAverage = useMemo(
    () => computeTeamRatingAverageFromStrings(playerRatings),
    [playerRatings],
  );

  const matchBestPlayerIds = useMemo(
    () => computeMatchBestPlayerIds(playerRatings),
    [playerRatings],
  );

  const matchBestPlayers = useMemo(
    () => playerRatings.filter((p) => matchBestPlayerIds.includes(p.playerId)),
    [playerRatings, matchBestPlayerIds],
  );

  const loadReports = () => {
    if (!tenantId) return;
    setLoading(true);
    const params = new URLSearchParams({ tenantId });
    if (category) params.set("category", category);
    api
      .get<CoachMatchReport[]>(`/futebol-treinadores/match-reports?${params}`)
      .then(({ data }) => setReports(Array.isArray(data) ? data : []))
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadReports();
  }, [tenantId, category]);

  const resetForm = () => {
    setSelectedId("");
    setSelectedGameKey("");
    setTravelLogisticsId("");
    setFmfMatchReportId("");
    setMatchDate("");
    setOpponentName("");
    setMatchSummary("");
    setAspectsToImprove("");
    setGoodActions("");
    setOpponentPlayers(emptyOpponentPlayers());
    setGeneralNotes("");
    setStatus("rascunho");
    setPlayerRatings(emptyDraft(context?.players ?? []));
    setAttachments([]);
  };

  useEffect(() => {
    if (!selectedId) {
      setPlayerRatings(emptyDraft(context?.players ?? []));
      return;
    }
    api.get<CoachMatchReport>(`/futebol-treinadores/match-reports/${selectedId}`).then(({ data }) => {
      if (!data) return;
      setTravelLogisticsId(data.travelLogisticsId ?? "");
      setFmfMatchReportId(data.fmfMatchReportId ?? "");
      const gameKey =
        data.fmfMatchReportId
          ? `fmf:${data.fmfMatchReportId}`
          : data.travelLogisticsId
            ? `travel:${data.travelLogisticsId}`
            : "";
      setSelectedGameKey(gameKey);
      setMatchDate(data.matchDate ? data.matchDate.slice(0, 10) : "");
      setOpponentName(data.opponentName ?? "");
      setMatchSummary(data.matchSummary ?? data.teamReport ?? "");
      setAspectsToImprove(data.aspectsToImprove ?? "");
      setGoodActions(data.goodActions ?? "");
      setOpponentPlayers(opponentPlayersFromReport(data));
      setGeneralNotes(data.generalNotes ?? "");
      setStatus(data.status ?? "rascunho");
      const byId = new Map(data.playerRatings.map((r) => [r.playerId, r]));
      setPlayerRatings(
        emptyDraft(context?.players ?? []).map((p) => {
          const row = byId.get(p.playerId);
          return {
            ...p,
            rating: row?.rating != null ? String(row.rating) : "",
            assists: row?.assists != null ? String(row.assists) : "",
            individualReport: row?.individualReport ?? "",
            isStaffStandout: !!row?.isStaffStandout,
          };
        }),
      );
      setAttachments(
        data.attachments.map((a) => ({
          label: a.label ?? "",
          fileUrl: a.fileUrl,
          kind: a.kind ?? "outro",
        })),
      );
    });
  }, [selectedId, context?.players]);

  const handleGameChange = (gameKey: string) => {
    setSelectedGameKey(gameKey);
    if (!gameKey) {
      setTravelLogisticsId("");
      setFmfMatchReportId("");
      return;
    }
    const game = completedGames.find((g) => g.gameKey === gameKey);
    if (!game) return;
    setTravelLogisticsId(game.travelLogisticsId ?? "");
    setFmfMatchReportId(game.fmfMatchReportId ?? "");
    setMatchDate(game.matchDate.slice(0, 10));
    setOpponentName(game.opponentName);
  };

  const handleSave = async () => {
    if (!tenantId) return;
    setSaving(true);
    try {
      const payload = {
        id: selectedId || undefined,
        tenantId,
        category: category || null,
        travelLogisticsId: travelLogisticsId || null,
        fmfMatchReportId: fmfMatchReportId || null,
        matchDate: matchDate || null,
        opponentName: opponentName || null,
        matchSummary,
        aspectsToImprove,
        goodActions,
        opponentBestPlayers: opponentPlayers
          .map((row) => ({
            jerseyNumber: row.jerseyNumber === "" ? null : Number(row.jerseyNumber),
            position: row.position || null,
            notes: row.notes || null,
          }))
          .filter(
            (row) =>
              (row.jerseyNumber != null && Number.isFinite(row.jerseyNumber)) ||
              row.position ||
              row.notes,
          ),
        generalNotes,
        status,
        playerRatings: playerRatings.map((p) => ({
          playerId: p.playerId,
          rating: p.rating === "" ? null : Number(p.rating),
          assists: p.assists === "" ? 0 : Number(p.assists),
          individualReport: p.individualReport || null,
          isStaffStandout: p.isStaffStandout,
        })),
        attachments: attachments.filter((a) => a.fileUrl.trim()),
      };
      const { data } = await api.post<CoachMatchReport>("/futebol-treinadores/match-reports", payload);
      if (data?.id) setSelectedId(data.id);
      loadReports();
      setFeedback({ open: true, title: "Salvo", message: "Relatório pós-jogo salvo." });
    } catch (e) {
      setFeedback({
        open: true,
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível salvar.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await api.delete(`/futebol-treinadores/match-reports/${deleteId}`);
      if (selectedId === deleteId) resetForm();
      loadReports();
    } catch (e) {
      setFeedback({
        open: true,
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível excluir.",
      });
    } finally {
      setDeleteId(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      {contextLoading ? (
        <div className="lg:col-span-2 flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">Relatórios</CardTitle>
          <Button type="button" size="sm" variant="outline" onClick={resetForm}>
            <Plus className="mr-1 h-4 w-4" />
            Novo
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {loading ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum relatório ainda.</p>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className={`rounded-lg border p-3 text-sm ${selectedId === r.id ? "border-primary bg-primary/5" : "border-border/60"}`}
              >
                <button type="button" className="w-full text-left" onClick={() => setSelectedId(r.id)}>
                  <div className="font-medium">{r.opponentName ?? "Jogo"}</div>
                  <div className="text-muted-foreground">
                    {r.matchDate ? formatDateDayMonYear(new Date(r.matchDate)) : "—"} · {r.status}
                  </div>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-2 h-8 text-destructive"
                  onClick={() => setDeleteId(r.id)}
                >
                  <Trash2 className="mr-1 h-4 w-4" />
                  Excluir
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Relatório pós-jogo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Jogo</Label>
            <NativeSelectField
              value={selectedGameKey}
              onChange={(e) => handleGameChange(e.target.value)}
              placeholder={gameOptions.length === 0 ? "Nenhum jogo realizado — preencha manualmente" : "Selecione o jogo…"}
              options={gameOptions}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Data</Label>
              <Input
                type="date"
                className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Adversário</Label>
              <Input value={opponentName} onChange={(e) => setOpponentName(e.target.value)} />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Resumo do jogo</Label>
            <Textarea rows={4} value={matchSummary} onChange={(e) => setMatchSummary(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label>Aspectos a melhorar</Label>
            <Textarea rows={3} value={aspectsToImprove} onChange={(e) => setAspectsToImprove(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label>Boas ações</Label>
            <Textarea rows={3} value={goodActions} onChange={(e) => setGoodActions(e.target.value)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-border/60 p-4 space-y-1">
              <p className="text-xs text-muted-foreground">Nota geral da equipe (média)</p>
              <p className="text-2xl font-semibold tabular-nums">
                {teamRatingAverage != null ? teamRatingAverage.toFixed(1) : "—"}
              </p>
            </div>
            <div className="rounded-lg border border-border/60 p-4 space-y-2">
              <p className="text-xs text-muted-foreground">Melhor(es) do jogo</p>
              {matchBestPlayers.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {matchBestPlayers.map((p) => (
                    <li key={p.playerId} className="font-medium">
                      {p.jerseyNumber != null ? `#${p.jerseyNumber} ` : ""}
                      {p.name}
                      {p.rating !== "" ? ` · ${p.rating}` : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Preencha as notas dos atletas.</p>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-border/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Melhor(es) jogador(es) adversário</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpponentPlayers((rows) => [...rows, newOpponentPlayerDraft()])}
              >
                <Plus className="mr-2 h-4 w-4" />
                Adicionar
              </Button>
            </div>
            <div className="space-y-4">
              {opponentPlayers.map((row, idx) => (
                <div key={row.key} className="space-y-3 rounded-lg border border-border/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Adversário {idx + 1}
                    </p>
                    {opponentPlayers.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 text-destructive hover:text-destructive"
                        onClick={() =>
                          setOpponentPlayers((rows) => rows.filter((item) => item.key !== row.key))
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label className="text-xs">Camisa</Label>
                      <Input
                        type="number"
                        min={1}
                        max={99}
                        placeholder="—"
                        value={row.jerseyNumber}
                        onChange={(e) => {
                          const next = [...opponentPlayers];
                          next[idx] = { ...row, jerseyNumber: e.target.value };
                          setOpponentPlayers(next);
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs">Posição</Label>
                      <Input
                        placeholder="Ex.: volante, zagueiro…"
                        value={row.position}
                        onChange={(e) => {
                          const next = [...opponentPlayers];
                          next[idx] = { ...row, position: e.target.value };
                          setOpponentPlayers(next);
                        }}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Características que favoreceram</Label>
                    <Textarea
                      rows={3}
                      placeholder="Descreva o que se destacou no adversário…"
                      value={row.notes}
                      onChange={(e) => {
                        const next = [...opponentPlayers];
                        next[idx] = { ...row, notes: e.target.value };
                        setOpponentPlayers(next);
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Observações gerais</Label>
            <Textarea rows={3} value={generalNotes} onChange={(e) => setGeneralNotes(e.target.value)} />
          </div>

          <div className="space-y-3">
            <Label>Notas por atleta (0 a 5)</Label>
            <div className="overflow-x-auto rounded-lg border border-border/60">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-14 text-center">#</TableHead>
                    <TableHead>Atleta</TableHead>
                    <TableHead className="w-24 text-center">Nota</TableHead>
                    <TableHead className="w-24 text-center">Assist.</TableHead>
                    <TableHead className="w-28 text-center">Destaque</TableHead>
                    <TableHead className="min-w-[180px]">Obs.</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {playerRatings.map((p, idx) => (
                    <TableRow
                      key={p.playerId}
                      className={
                        matchBestPlayerIds.includes(p.playerId) || p.isStaffStandout
                          ? "bg-primary/5"
                          : undefined
                      }
                    >
                      <TableCell className="text-center font-medium tabular-nums">
                        {p.jerseyNumber ?? "—"}
                      </TableCell>
                      <TableCell className="font-medium">
                        {p.name}
                        {matchBestPlayerIds.includes(p.playerId) ? (
                          <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                            Melhor nota
                          </span>
                        ) : null}
                        {p.isStaffStandout ? (
                          <span className="ml-2 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-300">
                            Destaque
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          max={5}
                          step={0.5}
                          placeholder="—"
                          className="h-9 text-center"
                          value={p.rating}
                          onChange={(e) => {
                            const next = [...playerRatings];
                            next[idx] = { ...p, rating: e.target.value };
                            setPlayerRatings(next);
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step={1}
                          placeholder="0"
                          className="h-9 text-center"
                          value={p.assists}
                          onChange={(e) => {
                            const next = [...playerRatings];
                            next[idx] = { ...p, assists: e.target.value };
                            setPlayerRatings(next);
                          }}
                        />
                      </TableCell>
                      <TableCell className="text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-violet-500"
                          checked={p.isStaffStandout}
                          aria-label={`Destaque comissão — ${p.name}`}
                          onChange={(e) => {
                            const next = [...playerRatings];
                            next[idx] = { ...p, isStaffStandout: e.target.checked };
                            setPlayerRatings(next);
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="Observação"
                          className="h-9"
                          value={p.individualReport}
                          onChange={(e) => {
                            const next = [...playerRatings];
                            next[idx] = { ...p, individualReport: e.target.value };
                            setPlayerRatings(next);
                          }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Label>Anexos</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAttachments((prev) => [...prev, { label: "", fileUrl: "", kind: "outro" }])}
              >
                <Plus className="mr-1 h-4 w-4" />
                Anexo
              </Button>
            </div>
            {attachments.map((a, idx) => (
              <div key={idx} className="rounded-lg border border-border/60 p-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="text-xs">Tipo</Label>
                    <NativeSelectField
                      value={a.kind}
                      onChange={(e) => {
                        const next = [...attachments];
                        next[idx] = { ...a, kind: e.target.value };
                        setAttachments(next);
                      }}
                      options={COACH_ATTACHMENT_KINDS.map((k) => ({ value: k.value, label: k.label }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Descrição</Label>
                    <Input
                      value={a.label}
                      onChange={(e) => {
                        const next = [...attachments];
                        next[idx] = { ...a, label: e.target.value };
                        setAttachments(next);
                      }}
                    />
                  </div>
                </div>
                <TreinadoresMediaPicker
                  tenantId={tenantId}
                  value={a.fileUrl}
                  onChange={(url) => {
                    const next = [...attachments];
                    next[idx] = { ...a, fileUrl: url };
                    setAttachments(next);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remover anexo
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label>Status</Label>
            <NativeSelectField
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[
                { value: "rascunho", label: "Rascunho" },
                { value: "finalizado", label: "Finalizado" },
              ]}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Salvar relatório
            </Button>
          </div>
        </CardContent>
      </Card>

      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((f) => ({ ...f, open }))}
        title={feedback.title}
        message={feedback.message}
      />

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir relatório?</AlertDialogTitle>
            <AlertDialogDescription>Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
        </>
      )}
    </div>
  );
}

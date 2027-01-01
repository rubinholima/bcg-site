"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import {
  fixtureLabel,
  conflicts,
  windowLabels,
  COPINHA_PRESET,
  groupCodes,
  planRotation,
  rotate,
  type Exception,
  type PlanRow,
} from "@/lib/coverage-rotation";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CoverageData, Edit } from "./CoveragePanel";

type Preview = {
  version: string;
  changed: number;
  rows: {
    fixtureId: string;
    duplicate: boolean;
    conflict: boolean;
    issues: (keyof typeof windowLabels)[];
    existing: string[];
  }[];
};

function Account({
  coaches,
  value,
  label,
  change,
}: Pick<CoverageData, "coaches"> & {
  value: string;
  label: string;
  change: (value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const found = coaches.filter((c) => normalize(c.label).includes(normalize(search.trim())));
  return (
    <div className="min-w-52 space-y-1">
      <Input
        type="search"
        aria-label={"Buscar conta para " + label}
        placeholder="Buscar por nome ou função"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <NativeSelect
        aria-label={"Conta de " + label}
        value={value}
        onChange={(e) => {
          change(e.target.value);
          setSearch("");
        }}
      >
        <option value="">Selecione a conta</option>
        {coaches
          .filter((c) => c.id === value || found.includes(c))
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
      </NativeSelect>
      {!found.length && <p role="status">Sem resultado entre as contas desbloqueadas vinculadas ao clube.</p>}
    </div>
  );
}

export function CoverageEditor({
  competition,
  coaches,
  edit,
  cancel,
  refresh,
}: CoverageData & {
  edit: Edit;
  cancel: () => void;
  refresh: () => void;
}) {
  const rotation = edit.kind === "rotation";
  const official = !!competition.features?.officialTableSync;
  const codes = groupCodes(competition.groups, official);
  const count = official ? COPINHA_PRESET.groups : Math.max(1, codes.size);
  const [rounds, setRounds] = useState(
    official ? COPINHA_PRESET.rounds : Math.max(1, ...edit.matches.map((m) => m.round ?? 1)),
  );
  const [step, setStep] = useState(official ? COPINHA_PRESET.step : 1);
  const [appliedStep, setAppliedStep] = useState(step);
  const [team, setTeam] = useState(() =>
    rotate(official ? COPINHA_PRESET.labels : ["Avaliador 1"], count, rounds, step),
  );
  const [userId, setUserId] = useState(edit.replaceId ?? "");
  const original = edit.matches[0]?.assignments.find((a) => a.userId === edit.replaceId);
  const modeOnly =
    official &&
    original &&
    original.substitution?.state !== "approved" &&
    (original.status !== "pending" || !!original.targetAthleteId);
  const [exceptions, setExceptions] = useState<Record<string, Exception>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [editing, setEditing] = useState("");
  const account = (id: string) =>
    coaches.find((c) => c.id === id)?.label.split(" · ")[0] ?? (id ? "Conta indisponível" : "Sem vínculo");
  function resetPreview() {
    setPreview(null);
    setError("");
  }
  function change(id: string, patch: Exception) {
    resetPreview();
    setExceptions((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }
  const { rows, issues } = rotation
    ? planRotation(edit.matches, codes, team, rounds, exceptions, official)
    : {
        rows: edit.matches.map(
          (match): PlanRow => ({
            match,
            label: "Manual",
            userId: exceptions[match.id]?.userId || userId,
            replay: exceptions[match.id]?.replay ?? original?.replay ?? false,
            round: match.round,
            replaceId: edit.replaceId,
          }),
        ),
        issues: [],
      };
  const existing = (r: PlanRow) =>
    r.match.assignments.find((a) => a.userId === r.userId && a.userId !== edit.replaceId);
  const live = rows
    .filter((r) => !r.problem && existing(r)?.status !== "completed")
    .map((r) => ({
      ...r,
      replay: existing(r)?.replay ?? r.replay,
      userId: r.userId || (rotation ? "vaga/" + r.label : "manual"),
    }));
  const { pairs, byMatch, suggested, additional, recommendations } = conflicts(live, official);
  const replays = rows.filter((r) => suggested.has(r.match.id) && !existing(r));
  const invalid =
    appliedStep !== step ||
    issues.length > 0 ||
    rows.some((r) => r.problem || !r.userId || (r.replaceId === r.userId && r.replay === !!original?.replay));
  const checks = new Map(preview?.rows.map((r) => [r.fixtureId, r]));
  const choices = rows.map((r) => ({
    fixtureId: r.match.id,
    sourceKey: r.match.sourceKey,
    groupId: r.match.groupId ?? null,
    userId: r.userId,
    round: r.round,
    kickoffAt: r.match.kickoffAt ?? null,
    replaceId: r.replaceId,
    replay: r.replay,
  }));
  async function submit(confirm: boolean) {
    if (busy || invalid || !rows.length || (confirm && !preview)) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<Preview>(`/captacao/competitions/${competition.id}/coverage-plan`, {
        choices,
        confirm,
        version: preview?.version,
      });
      if (confirm) setSuccess(`${data.changed} atribuições salvas. As demais foram preservadas.`);
      else {
        setPreview(data);
        setOnlyIssues(false);
      }
    } catch (reason) {
      setPreview(null);
      setError(reason instanceof Error ? reason.message : "Falha na atribuição. Confira a agenda.");
    } finally {
      setBusy(false);
    }
  }
  if (success)
    return (
      <PageSection title="Cobertura">
        <p role="status">{success}</p>
        <Button onClick={refresh}>Voltar à cobertura</Button>
      </PageSection>
    );
  return (
    <PageSection
      title={rotation ? "Planejar rodízio" : edit.replaceId ? "Alterar avaliador" : "Atribuir avaliador"}
      action={
        <Button disabled={busy} variant="outline" onClick={cancel}>
          Voltar sem salvar
        </Button>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
        {rotation ? (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <strong>
                {official ? "Copinha 2027" : "Rodízio personalizado"} · {count} grupos
              </strong>
              <label>
                Rodadas
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={rounds}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (!Number.isInteger(n) || n < 1 || n > 100) return;
                    setRounds(n);
                    resetPreview();
                    setTeam(
                      team.map((person) => ({
                        ...person,
                        cells: Array.from({ length: n }, (_, i) => person.cells[i] ?? ""),
                      })),
                    );
                  }}
                />
              </label>
              <label>
                Avanço em grupos
                <Input
                  type="number"
                  value={step}
                  onChange={(e) => {
                    if (Number.isSafeInteger(+e.target.value)) {
                      setStep(+e.target.value);
                      resetPreview();
                    }
                  }}
                />
              </label>
              <Button
                variant="outline"
                onClick={() => {
                  setTeam([
                    ...team,
                    { userId: "", label: "Avaliador " + (team.length + 1), cells: Array(rounds).fill("") },
                  ]);
                  resetPreview();
                }}
              >
                Adicionar avaliador
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setAppliedStep(step);
                  setTeam(
                    rotate(
                      team.map((p) => p.label),
                      count,
                      rounds,
                      step,
                    ).map((p, i) => ({ ...p, userId: team[i].userId })),
                  );
                  resetPreview();
                }}
              >
                Redistribuir grupos com este avanço
              </Button>
            </div>
            {appliedStep !== step && (
              <p role="status">
                Redistribua para aplicar o novo avanço ou volte a {appliedStep}. A redistribuição substitui as células
                editadas.
              </p>
            )}
            {!official && (
              <p>
                {competition.groups.map((g) => codes.get(g.id) + " = " + g.name).join(" · ") || "1 = jogos sem grupo"}
              </p>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Avaliador</TableHead>
                  <TableHead>Conta confirmada pela coordenação</TableHead>
                  {Array.from({ length: rounds }, (_, i) => (
                    <TableHead key={i}>Rodada {i + 1}</TableHead>
                  ))}
                  <TableHead>Jogos</TableHead>
                  <TableHead>Equipe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {team.map((person, index) => {
                  function patch(fields: Partial<typeof person>) {
                    resetPreview();
                    setTeam(team.map((p, i) => (i === index ? { ...p, ...fields } : p)));
                  }
                  return (
                    <TableRow key={index}>
                      <TableCell>
                        <Input
                          className="min-w-28"
                          aria-label={"Nome " + (index + 1)}
                          value={person.label}
                          onChange={(e) => patch({ label: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Account
                          coaches={coaches}
                          value={person.userId}
                          label={person.label}
                          change={(value) => patch({ userId: value })}
                        />
                      </TableCell>
                      {person.cells.map((cell, i) => (
                        <TableCell key={i}>
                          <Input
                            className="min-w-24"
                            aria-label={person.label + " grupos da rodada " + (i + 1)}
                            value={cell}
                            onChange={(e) =>
                              patch({ cells: person.cells.map((c, j) => (i === j ? e.target.value : c)) })
                            }
                          />
                        </TableCell>
                      ))}
                      <TableCell>
                        {
                          rows.filter((r) =>
                            person.userId ? r.userId === person.userId : r.label === person.label && !r.userId,
                          ).length
                        }
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          disabled={team.length === 1}
                          onClick={() => {
                            setTeam(team.filter((_, i) => i !== index));
                            resetPreview();
                          }}
                        >
                          Retirar
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </>
        ) : (
          <div className="max-w-md">
            {modeOnly ? (
              <p>
                {account(edit.replaceId!)} · Para trocar o responsável, aprove a solicitação de substituição. O modo de
                cobertura pode ser alterado.
              </p>
            ) : (
              <>
                {edit.replaceId && (
                  <p>Atual · {account(edit.replaceId)}. Troque a conta ou altere a opção de reprise.</p>
                )}
                <Account
                  coaches={
                    edit.replaceId
                      ? coaches.filter(
                          (c) => c.id === edit.replaceId || !edit.matches[0].assignments.some((a) => a.userId === c.id),
                        )
                      : coaches
                  }
                  value={userId}
                  label="avaliador"
                  change={(value) => {
                    setUserId(value);
                    resetPreview();
                  }}
                />
              </>
            )}
          </div>
        )}
        <h3 className="font-semibold">
          Prévia · {rows.length} jogos · {rows.filter((r) => existing(r)).length} já atribuídos à mesma conta
        </h3>
        {issues.length > 0 && (
          <p className="text-amber-600" role="status">
            {issues.join(" · ")}
          </p>
        )}
        {rotation && (
          <p>
            {Array.from(
              { length: rounds },
              (_, i) => "Rodada " + (i + 1) + " · " + rows.filter((r) => r.round === i + 1).length + " jogos",
            ).join(" / ")}
          </p>
        )}
        <p>
          {official ? (
            <>
              {pairs.filter((p) => p[2] === "direct").length} conflitos diretos ·{" "}
              {pairs.filter((p) => p[2] === "overlap").length} sobreposições prováveis ·{" "}
              {pairs.filter((p) => p[2] === "attention").length} avisos (105 a 134 min) · {additional.size} jogos exigem
              outro avaliador ou troca
            </>
          ) : (
            <>{pairs.length} pares com intervalo menor que 3 h</>
          )}{" "}
          · {rows.filter((r) => r.replay).length} reprises selecionadas ·{" "}
          {Object.keys(exceptions).filter((id) => exceptions[id].userId).length} trocas individuais
        </p>
        {official && pairs.length > 0 && (
          <details>
            <summary className="min-h-11 cursor-pointer">Conferir pares de jogos ({pairs.length})</summary>
            {pairs.map(([a, b, kind]) => (
              <p key={a.match.id + b.match.id} className="text-orange-600">
                {windowLabels[kind]} ·{" "}
                {a.userId.startsWith("vaga/") || a.userId === "manual" ? a.label : account(a.userId)} ·{" "}
                {fixtureLabel(a.match)} e {fixtureLabel(b.match)}
              </p>
            ))}
          </details>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <label>
            <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Só
            pendências e conflitos
          </label>
          {!!replays.length && (
            <Button
              variant="outline"
              onClick={() => {
                const next = { ...exceptions };
                for (const { match } of replays) next[match.id] = { ...next[match.id], replay: true };
                setExceptions(next);
                resetPreview();
                setOnlyIssues(false);
              }}
            >
              Marcar {replays.length} reprises sugeridas na prévia
            </Button>
          )}
        </div>
        <Table containerClassName="max-h-[60vh]">
          <TableHeader className="sticky top-0 bg-background">
            <TableRow>
              <TableHead>Rodada / Grupo</TableHead>
              <TableHead>Partida</TableHead>
              <TableHead>Avaliador proposto</TableHead>
              <TableHead>Agenda e atribuições</TableHead>
              <TableHead>Exceção</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const m = r.match;
              const check = checks.get(m.id);
              const clash = byMatch.get((r.userId || (rotation ? "vaga/" + r.label : "manual")) + "/" + m.id);
              const issues = check && !check.duplicate ? check.issues : [...(clash ?? [])];
              const duplicate = check?.duplicate ?? !!existing(r);
              if (onlyIssues && !issues.length && !r.problem && r.userId && !duplicate && !m.assignments.length)
                return null;
              const current = check?.existing ?? m.assignments.map((a) => a.userId);
              return (
                <TableRow key={m.id}>
                  <TableCell>
                    {rotation && !m.round && !official ? (
                      <NativeSelect
                        aria-label={"Rodada de " + fixtureLabel(m)}
                        value={r.round ?? ""}
                        onChange={(e) => change(m.id, { round: Number(e.target.value) || undefined })}
                      >
                        <option value="">Rodada</option>
                        {team[0].cells.map((_, i) => (
                          <option key={i} value={i + 1}>
                            {i + 1}
                          </option>
                        ))}
                      </NativeSelect>
                    ) : (
                      "R" + (r.round ?? "—")
                    )}{" "}
                    · {competition.groups.find((g) => g.id === m.groupId)?.name ?? "Sem grupo"}
                  </TableCell>
                  <TableCell className="min-w-48">{fixtureLabel(m)}</TableCell>
                  <TableCell>
                    {r.label} {exceptions[m.id]?.userId && " · Exceção"}
                    <br />
                    {account(r.userId)}
                  </TableCell>
                  <TableCell className="min-w-44">
                    {current.length > 0 && (
                      <p>
                        Atual · {current.map(account).join(", ")} ·{" "}
                        {duplicate
                          ? "Duplicada, manter"
                          : edit.replaceId === r.userId
                            ? "Manter avaliador"
                            : edit.replaceId
                              ? "Substituir"
                              : "Adicionar"}
                      </p>
                    )}
                    {r.problem && <p className="text-red-500">{r.problem}</p>}
                    {!m.kickoffAt && <p>Horário a confirmar</p>}
                    {issues.map((kind) => (
                      <p key={kind} className={kind === "attention" ? "text-amber-600" : "text-red-500"}>
                        {windowLabels[kind]} · {kind === "attention" ? "não bloqueia" : "reprise ou troca"}
                      </p>
                    ))}
                    {recommendations.get(m.id)?.map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                    {duplicate && existing(r)?.replay && <p>Reprise já programada</p>}
                    {!duplicate && (
                      <label>
                        <input
                          type="checkbox"
                          checked={r.replay}
                          onChange={(e) => change(m.id, { replay: e.target.checked })}
                        />{" "}
                        Reprise
                      </label>
                    )}
                  </TableCell>
                  <TableCell>
                    {!edit.replaceId && (
                      <Button variant="ghost" onClick={() => setEditing(editing === m.id ? "" : m.id)}>
                        {editing === m.id ? "Fechar" : "Trocar"}
                      </Button>
                    )}
                    {editing === m.id && (
                      <Account
                        label={fixtureLabel(m)}
                        coaches={coaches}
                        value={exceptions[m.id]?.userId ?? ""}
                        change={(value) => change(m.id, { userId: value })}
                      />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {error && (
          <p role="alert" className="text-red-500">
            {error}
          </p>
        )}
        {preview && (
          <p role="status">
            {preview.changed} alterações · {preview.rows.filter((r) => r.conflict).length} jogos com conflito na agenda
            · {official && <>{preview.rows.filter((r) => r.issues.includes("attention")).length} jogos com aviso · </>}
            {rows.length - preview.changed} duplicadas preservadas
          </p>
        )}
        {preview ? (
          <Button
            disabled={invalid || !preview.changed || preview.rows.some((r) => r.conflict)}
            onClick={() => void submit(true)}
          >
            {busy ? "Salvando…" : "Confirmar " + preview.changed + " atribuições"}
          </Button>
        ) : (
          <Button disabled={invalid || !rows.length} onClick={() => void submit(false)}>
            {busy ? "Conferindo…" : "Conferir prévia com a agenda"}
          </Button>
        )}
      </fieldset>
    </PageSection>
  );
}

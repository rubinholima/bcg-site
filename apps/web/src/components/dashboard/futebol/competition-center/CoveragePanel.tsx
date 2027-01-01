"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { DashboardFilterBar, FilterBarField } from "@/components/dashboard/cup360/DashboardFilterBar";
import { NativeSelect } from "@/components/ui/native-select";
import { recordingLabel, recordingLink, validLink, limited, replayRisk } from "@/lib/match-transmission";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { todayBrazil } from "@/lib/competition-center-metrics";
import {
  fixtureLabel,
  kickoffLabels,
  conflicts,
  windowLabels,
  type Group,
  type PlanRow,
} from "@/lib/coverage-rotation";
import type { CalendarMatch } from "../CompetitionCalendar";
import { CoverageEditor } from "./CoverageEditor";
import { MatchEditDialog } from "./MatchEditDialog";

export type CoverageData = {
  competition: {
    id: string;
    tenantId?: string;
    groups: Group[];
    fixtures: CalendarMatch[];
    features?: { officialTableSync?: boolean };
    capabilities?: { canEditMatch?: boolean };
  };
  coaches: { id: string; label: string }[];
};
export type Edit = { kind: "rotation" | "manual"; matches: CalendarMatch[]; replaceId?: string };

type Assignment = CalendarMatch["assignments"][number];

function review(competition: CoverageData["competition"]) {
  const people = new Map<string, string>();
  const slots: PlanRow[] = competition.fixtures.flatMap((match) =>
    match.assignments.map((a) => {
      const label = a.user?.name ?? "Sem nome";
      people.set(a.userId, label);
      return { match, userId: a.userId, label, round: match.round ?? a.round, replay: !!a.replay };
    }),
  );
  const rounds = [...new Set(slots.map((s) => s.round ?? 0))].sort((a, b) => a - b);
  const task = (slot: PlanRow) => slot.match.assignments.find((a) => a.userId === slot.userId)!;
  const complete = (slot: PlanRow) => task(slot).status === "completed";
  const { byMatch, pairs, additional, recommendations } = conflicts(
    slots.filter((s) => !complete(s)),
    !!competition.features?.officialTableSync,
  );
  const today = todayBrazil();
  const overdue = (slot: PlanRow) => {
    const deadline = task(slot).deadlineAt;
    const date = kickoffLabels(slot.match).date;
    return (
      !complete(slot) &&
      (deadline ? Date.parse(deadline) < Date.now() : slot.match.status === "finished" || (!!date && date < today))
    );
  };
  const kinds = (s: PlanRow) => byMatch.get(s.userId + "/" + s.match.id);
  return { slots, people, rounds, task, complete, overdue, pairs, kinds, byMatch, additional, recommendations };
}

function Matrix({
  competition,
  open,
  report,
}: Pick<CoverageData, "competition"> & {
  open: (matches: CalendarMatch[]) => void;
  report: ReturnType<typeof review>;
}) {
  const { slots, people, rounds, task, complete, overdue, kinds } = report;
  function groupButton(group: string, games: PlanRow[]) {
    const done = games.filter(complete).length;
    const clash = games.some((s) => [...(kinds(s) ?? [])].some((k) => k !== "attention"));
    const warning = games.some((s) => kinds(s)?.has("attention"));
    const active = done > 0 || games.some((s) => ["in_progress", "reopened"].includes(task(s).status));
    const [state, color] =
      done === games.length
        ? ["Concluído", "bg-green-100 text-green-900"]
        : clash
          ? ["Conflito", "bg-orange-200 text-orange-950"]
          : games.some(overdue)
            ? ["Atrasado", "bg-red-100 text-red-900"]
            : active
              ? ["Em andamento", "bg-yellow-100 text-yellow-950"]
              : ["Próximo", "bg-zinc-200 text-zinc-900"];
    return (
      <button
        key={group}
        type="button"
        onClick={() => open(games.map((s) => s.match))}
        className={"m-0.5 min-h-11 rounded-md px-2 text-left text-xs hover:underline " + color}
      >
        <strong>
          {competition.groups.find((g) => g.id === group)?.name ?? "Sem grupo"} · {done}/{games.length}
        </strong>
        <br />
        {state}
        {warning && " · Atenção"}
        {games.some((s) => s.replay) && " · Reprise"}
      </button>
    );
  }
  return (
    <PageSection title="Avaliadores por rodada">
      {!slots.length ? (
        <p className="text-sm">Sem atribuições. Use Planejar rodízio para conferir a distribuição.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Avaliador</TableHead>
              {rounds.map((round) => (
                <TableHead key={round}>{round ? "Rodada " + round : "Sem rodada"}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...people].map(([id, name]) => {
              const mine = slots.filter((s) => s.userId === id);
              return (
                <TableRow key={id}>
                  <TableCell className="sticky left-0 bg-background">
                    {name}
                    <br />
                    {mine.filter(complete).length}/{mine.length} concluídos
                  </TableCell>
                  {rounds.map((round) => {
                    const games = mine.filter((s) => (s.round ?? 0) === round);
                    return (
                      <TableCell key={round} className="min-w-40">
                        {[...new Set(games.map((s) => s.match.groupId ?? ""))].map((group) =>
                          groupButton(
                            group,
                            games.filter((s) => (s.match.groupId ?? "") === group),
                          ),
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </PageSection>
  );
}

function RequestDecision({ assignment, refresh }: { assignment: Assignment; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = assignment.substitution;
  if (!request || request.state === "rejected") return null;
  async function decide(action: "approve" | "reject") {
    setBusy(true);
    try {
      await api.post(`/captacao/competitions/assignments/${assignment.id}/substitution`, {
        action,
        requestId: request?.requestId,
      });
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível atualizar o pedido.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="basis-full rounded-lg border border-border p-2">
      <p className="break-words">
        {request.state === "approved" ? "Aprovada · falta reatribuir" : "Substituição solicitada"} · {request.reason}
      </p>
      {request.state === "requested" && (
        <>
          <Button disabled={busy} variant="outline" onClick={() => void decide("approve")}>
            Aprovar
          </Button>
          <Button disabled={busy} variant="ghost" onClick={() => void decide("reject")}>
            Recusar
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function CoveragePanel({ competition, coaches, refresh }: CoverageData & { refresh: () => void }) {
  const official = !!competition.features?.officialTableSync;
  const [date, setDate] = useState(() =>
    official ? "" : (competition.fixtures.find((f) => f.dateLabel && f.dateLabel >= todayBrazil())?.dateLabel ?? ""),
  );
  const [person, setPerson] = useState("");
  const [round, setRound] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("all");
  const [focus, setFocus] = useState<CalendarMatch[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [editMatch, setEditMatch] = useState<CalendarMatch | null>(null);
  const canEditMatch = !!competition.capabilities?.canEditMatch;
  const [limit, setLimit] = useState(20);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!official) return;
    const timer = window.setInterval(() => setClock(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [official]);
  const report = useMemo(() => review(competition), [competition, clock]);
  const { people, slots, task, kinds, pairs, overdue, complete } = report;
  const scope = (focus ?? competition.fixtures).filter(
    (m) => (!date || kickoffLabels(m).date === date) && (!group || m.groupId === group),
  );
  const scopeIds = new Set(scope.map((m) => m.id));
  const scoped = slots.filter(
    (s) => scopeIds.has(s.match.id) && (!person || s.userId === person) && (!round || String(s.round) === round),
  );
  const assigned = new Set(scoped.map((s) => s.match.id));
  const base = scope.filter(
    (m) => assigned.has(m.id) || (!person && !m.assignments.length && (!round || String(m.round) === round)),
  );
  const games = (key: string, label: string, list: CalendarMatch[]) => ({
    key,
    label,
    ids: new Set(list.map((m) => m.id)),
    count: list.length,
  });
  const tasks = (key: string, label: string, predicate: (s: PlanRow) => boolean) => {
    return games(
      key,
      label,
      scoped.filter(predicate).map((s) => s.match),
    );
  };
  const inScope = new Set(scoped);
  const issues = (kind: keyof typeof windowLabels, label: string) => ({
    ...tasks(kind, label, (s) => !!kinds(s)?.has(kind)),
    count: pairs.filter(([a, b, k]) => k === kind && (inScope.has(a) || inScope.has(b))).length,
  });
  const uncovered = (m: CalendarMatch) =>
    m.assignments.length === 0 ||
    (m.assignments.every((a) => a.replay) &&
      !m.assignments.some((a) => a.status === "completed") &&
      replayRisk(m) >= 2);
  const options = [
    games("all", "Total de jogos", base),
    games(
      "assigned",
      "Com avaliador",
      base.filter((m) => assigned.has(m.id)),
    ),
    games(
      "free",
      "Sem avaliador",
      base.filter((m) => !m.assignments.length),
    ),
    games("live", "Jogos ao vivo", [...new Set(scoped.filter((s) => !s.replay).map((s) => s.match))]),
    games("replay", "Reprises planejadas", [...new Set(scoped.filter((s) => s.replay).map((s) => s.match))]),
    ...(official
      ? [
          games(
            "ready",
            "Gravações disponíveis",
            base.filter((m) => recordingLink(m)),
          ),
          games(
            "uncertain",
            "Sem garantia de reprise",
            base.filter((m) => replayRisk(m) >= 2),
          ),
          games(
            "limited",
            "Disponibilidade limitada",
            base.filter((m) => limited(m)),
          ),
          games(
            "risk",
            "Risco de perda de cobertura",
            base.filter((m) => uncovered(m) || report.additional.has(m.id)),
          ),
          games(
            "extra",
            "Outro avaliador necessário",
            base.filter((m) => report.additional.has(m.id)),
          ),
          games(
            "requestsVideo",
            "Pedidos de gravação e falhas",
            base.filter((m) => m.requests?.broken || m.requests?.missing),
          ),
          tasks("waiting", "Reprises sem gravação", (s) => !complete(s) && s.replay && !recordingLink(s.match)),
          issues("direct", "Conflitos diretos"),
          issues("overlap", "Sobreposições prováveis"),
          issues("attention", "Avisos de agenda"),
          tasks("requests", "Substituições em aberto", (s) => {
            const state = task(s).substitution?.state;
            return state === "requested" || state === "approved";
          }),
        ]
      : [issues("conflict", "Conflitos de agenda")]),
    tasks("completed", "Avaliações concluídas", complete),
    tasks("overdue", "Avaliações atrasadas", overdue),
  ];
  const late = new Set(scoped.filter(overdue).map((s) => task(s).id));
  const chosen = options.find((o) => o.key === status) ?? options[0];
  const shown = base.filter((m) => chosen.ids.has(m.id));
  function resetSelection() {
    setSelected([]);
    setLimit(20);
  }
  function clearFilters() {
    resetSelection();
    setDate("");
    setGroup("");
    setRound("");
    setPerson("");
    setStatus("all");
    setFocus(null);
  }
  const unavailable = !coaches.length;
  if (edit)
    return (
      <CoverageEditor
        competition={competition}
        coaches={coaches}
        edit={edit}
        cancel={() => setEdit(null)}
        refresh={refresh}
      />
    );
  return (
    <>
      <PageSection
        title="Cobertura"
        action={
          <Button
            disabled={unavailable || !competition.fixtures.length}
            onClick={() =>
              setEdit({
                kind: "rotation",
                matches: competition.fixtures.filter(
                  (f) => !competition.features?.officialTableSync || f.phase === "group",
                ),
              })
            }
          >
            Planejar rodízio
          </Button>
        }
      >
        {unavailable && (
          <p role="alert">
            Nenhum avaliador disponível. É necessário acesso ao painel, vínculo com esta empresa e conta desbloqueada.
          </p>
        )}
        {!focus && (
          <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
              Matriz por avaliador e rodada
            </summary>
            <Matrix
              report={report}
              competition={competition}
              open={(games) => {
                clearFilters();
                setFocus(games);
              }}
            />
          </details>
        )}
      </PageSection>
      <PageSection title={focus ? "Jogos do grupo" : "Plano de cobertura"}>
        <DashboardFilterBar>
          <FilterBarField label="Avaliador">
            <NativeSelect
              aria-label="Avaliador"
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                resetSelection();
              }}
            >
              <option value="">Todos</option>
              {[...people].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </FilterBarField>
          <FilterBarField label="Grupo">
            <NativeSelect
              aria-label="Grupo"
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                resetSelection();
              }}
            >
              <option value="">Todos</option>
              {competition.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </NativeSelect>
          </FilterBarField>
          <FilterBarField label="Rodada">
            <NativeSelect
              aria-label="Rodada"
              value={round}
              onChange={(e) => {
                setRound(e.target.value);
                resetSelection();
              }}
            >
              <option value="">Todas</option>
              {[...new Set([...report.rounds, ...competition.fixtures.map((m) => m.round ?? 0)])]
                .filter(Boolean)
                .sort((a, b) => a - b)
                .map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
            </NativeSelect>
          </FilterBarField>
          <FilterBarField label="Data de Brasília">
            <Input
              aria-label="Data de Brasília"
              type="date"
              className="text-foreground"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                resetSelection();
              }}
            />
          </FilterBarField>
          <FilterBarField label="Situação">
            <NativeSelect
              aria-label="Situação"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                resetSelection();
              }}
            >
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </FilterBarField>
          <Button variant="ghost" onClick={clearFilters}>
            {focus ? "Voltar ao plano" : "Limpar filtros"}
          </Button>
        </DashboardFilterBar>
        <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={o.key === status}
              className="min-w-0 text-left"
              onClick={() => {
                setStatus(o.key);
                resetSelection();
              }}
            >
              <KpiCard
                className={"h-full " + (o.key === status ? "ring-2 ring-violet-500" : "")}
                label={o.label}
                value={o.count}
              />
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <p className="text-sm">
            {chosen.label} · {shown.length} jogos
          </p>
          <Button
            variant="outline"
            disabled={!shown.length}
            onClick={() => setSelected(selected.length === shown.length ? [] : shown.map((m) => m.id))}
          >
            {selected.length === shown.length ? "Limpar seleção" : "Selecionar todos"}
          </Button>
          <Button
            disabled={!selected.length || unavailable}
            onClick={() => setEdit({ kind: "manual", matches: shown.filter((m) => selected.includes(m.id)) })}
          >
            Atribuir em lote ({selected.length})
          </Button>
        </div>
        {!shown.length && <p className="py-3 text-sm">Sem jogos neste filtro.</p>}
        {shown.slice(0, limit).map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-3 border-b py-3 text-sm">
            <label className="flex min-h-11 min-w-48 flex-1 items-center gap-2">
              <input
                type="checkbox"
                checked={selected.includes(m.id)}
                onChange={(e) =>
                  setSelected(e.target.checked ? [...selected, m.id] : selected.filter((id) => id !== m.id))
                }
              />
              <span>
                {fixtureLabel(m)}
                <br />
                {competition.groups.find((g) => g.id === m.groupId)?.name} {m.round && " · Rodada " + m.round} ·{" "}
                {m.venue}
              </span>
            </label>
            <div className="min-w-0 max-w-full sm:max-w-md">
              {m.assignments
                .filter((a) => !person || person === a.userId)
                .map((a) => (
                  <div key={a.userId} className="flex flex-wrap items-center gap-1">
                    {a.user?.name ?? "Avaliador"} · {a.replay ? "Reprise planejada" : "Ao vivo"}
                    {a.status === "completed"
                      ? " · Avaliação concluída"
                      : a.status !== "pending"
                        ? " · Em avaliação"
                        : " · Pendente"}
                    {late.has(a.id) && <span className="text-red-500">Atrasada</span>}
                    {[...(report.byMatch.get(a.userId + "/" + m.id) ?? [])].map((k) => (
                      <span key={k} className={k === "attention" ? "text-amber-600" : "text-red-500"}>
                        {windowLabels[k]}
                      </span>
                    ))}
                    <RequestDecision assignment={a} refresh={refresh} />
                    {a.status !== "completed" && (official || (a.status === "pending" && !a.targetAthleteId)) ? (
                      <Button
                        variant="ghost"
                        onClick={() => setEdit({ kind: "manual", matches: [m], replaceId: a.userId })}
                      >
                        {a.substitution?.state === "approved" ? "Reatribuir" : "Alterar cobertura"}
                      </Button>
                    ) : null}
                  </div>
                ))}
            </div>
            <Button variant="outline" disabled={unavailable} onClick={() => setEdit({ kind: "manual", matches: [m] })}>
              {m.assignments.length ? "Adicionar avaliador" : "Atribuir avaliador"}
            </Button>
            {canEditMatch ? (
              <Button type="button" variant="secondary" className="min-h-9" onClick={() => setEditMatch(m)}>
                Editar partida
              </Button>
            ) : null}
            <Link
              className="underline"
              href={`/dashboard/futebol/captacao/competicoes/jogos/${m.id}?view=assistir&tab=avaliar`}
            >
              {official
                ? "Gerenciar links"
                : validLink(m.transmissionUrl)
                  ? "Assistir e avaliar"
                  : "Gerenciar transmissão"}
            </Link>
            {official && (
              <div className="text-xs">
                <p>
                  {m.broadcaster || "Emissora a definir"} · {recordingLabel(m, clock)}
                </p>
                {m.requests?.missing && <p>Gravação solicitada</p>}
                {m.requests?.broken && <p>Link informado como indisponível</p>}
                {uncovered(m) && (
                  <p className="text-amber-600">Priorizar cobertura ao vivo ou designar outro avaliador</p>
                )}
                {report.recommendations.get(m.id)?.map((note) => (
                  <p key={note}>{note}</p>
                ))}
                {recordingLink(m) && (
                  <Link
                    className="underline"
                    href={`/dashboard/futebol/captacao/competicoes/jogos/${m.id}?view=assistir&tab=avaliar&replay=1`}
                  >
                    Assistir à gravação
                  </Link>
                )}
              </div>
            )}
          </div>
        ))}
        {limit < shown.length && (
          <Button variant="outline" onClick={() => setLimit(limit + 20)}>
            Mostrar mais jogos
          </Button>
        )}
      </PageSection>
      <MatchEditDialog
        match={editMatch}
        open={!!editMatch}
        onOpenChange={(open) => !open && setEditMatch(null)}
        onSaved={refresh}
      />
    </>
  );
}

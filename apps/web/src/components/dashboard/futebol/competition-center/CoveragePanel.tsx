"use client";

import { useState } from "react";
import Link from "next/link";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { todayBrazil } from "@/lib/competition-center-metrics";
import { fixtureLabel, conflicts, type Group, type PlanRow } from "@/lib/coverage-rotation";
import type { CalendarMatch } from "../CompetitionCalendar";
import { CoverageEditor } from "./CoverageEditor";

export type CoverageData = {
  competition: { id: string; groups: Group[]; fixtures: CalendarMatch[]; features?: { officialTableSync?: boolean } };
  coaches: { id: string; label: string }[];
};
export type Edit = { kind: "rotation" | "manual"; matches: CalendarMatch[]; replaceId?: string };

function Matrix({ competition, open }: Pick<CoverageData, "competition"> & { open: (matches: CalendarMatch[]) => void }) {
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
  const { byMatch } = conflicts(slots.filter((s) => !complete(s)));
  const overdue = (slot: PlanRow) => {
    const deadline = task(slot).deadlineAt;
    return (
      !complete(slot) &&
      (deadline
        ? Date.parse(deadline) < Date.now()
        : slot.match.status === "finished" || (!!slot.match.dateLabel && slot.match.dateLabel < todayBrazil()))
    );
  };
  function groupButton(group: string, games: PlanRow[]) {
    const done = games.filter(complete).length;
    const clash = games.some((s) => byMatch.has(s.userId + "/" + s.match.id));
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

export function CoveragePanel({ competition, coaches, refresh }: CoverageData & { refresh: () => void }) {
  const [date, setDate] = useState(
    () => competition.fixtures.find((f) => f.dateLabel && f.dateLabel >= todayBrazil())?.dateLabel ?? "",
  );
  const [focus, setFocus] = useState<CalendarMatch[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const shown = focus ?? competition.fixtures.filter((f) => !date || f.dateLabel === date);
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
                matches: competition.fixtures.filter((f) => !competition.features?.officialTableSync || f.phase === "group"),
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
          <Matrix
            competition={competition}
            open={(games) => {
              setFocus(games);
              setSelected([]);
            }}
          />
        )}
      </PageSection>
      <PageSection title={focus ? "Jogos do grupo" : "Plano diário"}>
        <div className="flex flex-wrap items-end gap-2">
          {focus ? (
            <Button
              variant="outline"
              onClick={() => {
                setFocus(null);
                setSelected([]);
              }}
            >
              Voltar ao plano diário
            </Button>
          ) : (
            <label>
              Data de Brasília
              <Input
                type="date"
                className="min-h-11 text-foreground"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setSelected([]);
                }}
              />
            </label>
          )}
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
        {!shown.length && <p className="py-3 text-sm">Sem jogos nesta data.</p>}
        {shown.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-3 border-b py-3 text-sm">
            <label className="flex min-h-11 min-w-48 flex-1 items-center gap-2">
              <input
                type="checkbox"
                checked={selected.includes(m.id)}
                onChange={(e) => setSelected(e.target.checked ? [...selected, m.id] : selected.filter((id) => id !== m.id))}
              />
              <span>
                {fixtureLabel(m)}
                <br />
                {competition.groups.find((g) => g.id === m.groupId)?.name} {m.round && " · Rodada " + m.round} · {m.venue}
              </span>
            </label>
            <div>
              {m.assignments.map((a) => (
                <div key={a.userId} className="flex flex-wrap items-center gap-1">
                  {a.user?.name ?? "Avaliador"} {a.replay && " · Reprise"}
                  {a.status === "pending" && !a.targetAthleteId ? (
                    <Button variant="ghost" onClick={() => setEdit({ kind: "manual", matches: [m], replaceId: a.userId })}>
                      Alterar avaliador
                    </Button>
                  ) : (
                    <span className="text-xs">
                      Tarefa protegida · {a.status === "completed" ? "concluída" : "individual ou iniciada"}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <Button variant="outline" disabled={unavailable} onClick={() => setEdit({ kind: "manual", matches: [m] })}>
              {m.assignments.length ? "Adicionar avaliador" : "Atribuir avaliador"}
            </Button>
            <Link
              className="underline"
              href={`/dashboard/futebol/captacao/competicoes/jogos/${m.id}?view=assistir&tab=avaliar`}
            >
              Assistir e avaliar
            </Link>
          </div>
        ))}
      </PageSection>
    </>
  );
}

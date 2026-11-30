"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";

type Competition = {
  id: string;
  name: string;
  season: string;
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
  sourceUrl?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
  _count?: { groups: number; clubs: number; fixtures: number };
};

type Detail = Competition & {
  fixtureListAvailable: boolean;
  liveScoreFeed: boolean;
  groups: Array<{ id: string; name: string; city: string | null; clubs: Array<{ id: string; name: string; state: string | null }> }>;
  fixtures: Array<{
    id: string;
    phase: string;
    status: string;
    dateLabel?: string | null;
    timeLabel?: string | null;
    venue?: string | null;
    homeLabel?: string | null;
    awayLabel?: string | null;
    homeScore?: number | null;
    awayScore?: number | null;
    sourceUrl?: string | null;
    assignments: Array<{ id: string; userId: string; status: string; deadlineAt?: string | null }>;
  }>;
};

type Assignment = {
  id: string;
  status: string;
  deadlineAt?: string | null;
  fixture: { dateLabel?: string | null; timeLabel?: string | null; homeLabel?: string | null; awayLabel?: string | null; competition: { name: string } };
};

export function CompetitionMonitor() {
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [rows, setRows] = useState<Competition[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [mine, setMine] = useState<Assignment[]>([]);
  const [message, setMessage] = useState("");
  const [fixtureId, setFixtureId] = useState("");
  const [coachId, setCoachId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [athleteKey, setAthleteKey] = useState("");
  const [athleteName, setAthleteName] = useState("");
  const [score, setScore] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      const list = res.data ?? [];
      setTenants(list);
      if (list[0]) setTenantId(list[0].id);
    }).catch(() => setTenants([]));
    void api.get<Assignment[]>("/captacao/competitions/mine").then((res) => setMine(res.data ?? [])).catch(() => setMine([]));
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Competition[]>(`/captacao/competitions?tenantId=${tenantId}`).then((res) => {
      setRows(res.data ?? []);
      if (res.data?.[0]) setSelectedId(res.data[0].id);
    }).catch(() => setRows([]));
  }, [tenantId]);

  useEffect(() => {
    if (!selectedId) return;
    void api.get<Detail>(`/captacao/competitions/${selectedId}`).then((res) => setDetail(res.data)).catch(() => setDetail(null));
  }, [selectedId]);

  async function sync() {
    const res = await api.post<{ groups: number; clubs: number; fixtureListAvailable: boolean }>("/captacao/competitions/sync-groups", { tenantId });
    setMessage(`Boletim aplicado: ${res.data.groups} grupos e ${res.data.clubs} clubes. Tabela de jogos ainda não publicada pela FPF.`);
    const list = await api.get<Competition[]>(`/captacao/competitions?tenantId=${tenantId}`);
    setRows(list.data ?? []);
    if (list.data?.[0]) setSelectedId(list.data[0].id);
  }

  return (
    <Cup360PageShell
      actions={
        <>
          <NativeSelect value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
          </NativeSelect>
          <Button type="button" onClick={() => void sync()} disabled={!tenantId}>Sincronizar boletim</Button>
        </>
      }
    >
      <PageSection title="Competições">
        <div className="flex flex-wrap gap-2">
          {rows.map((row) => (
            <Button key={row.id} type="button" variant={row.id === selectedId ? "default" : "outline"} onClick={() => setSelectedId(row.id)}>
              {row.name}
            </Button>
          ))}
        </div>
        {detail ? (
          <div className="mt-3 space-y-1 text-sm">
            <p>Temporada {detail.season} · {detail.startsOn?.slice(0, 10)} a {detail.endsOn?.slice(0, 10)}</p>
            <p>Fonte {detail.lastSyncStatus ?? "ainda não sincronizada"} {detail.lastSyncAt ? `· ${detail.lastSyncAt.slice(0, 16).replace("T", " ")}` : ""}</p>
            {detail.sourceUrl ? <a className="text-primary underline" href={detail.sourceUrl} target="_blank" rel="noreferrer">Documento oficial</a> : null}
            <p>{detail.fixtureListAvailable ? "Tabela importada." : "A FPF ainda não publicou a tabela de 2027 neste canal."} Placar ao vivo oficial: não verificado.</p>
            {detail.lastSyncError ? <p className="text-amber-200">{detail.lastSyncError}</p> : null}
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">Nenhuma competição neste clube.</p>}
        {message ? <p className="mt-2 text-sm">{message}</p> : null}
      </PageSection>

      <PageSection title="Meus jogos">
        {mine.length ? mine.map((item) => (
          <p key={item.id} className="text-sm">
            {item.fixture.competition.name}: {item.fixture.homeLabel ?? "A definir"} x {item.fixture.awayLabel ?? "A definir"} · {item.fixture.dateLabel ?? "sem data"} {item.fixture.timeLabel ?? ""} · {item.status}
            {item.deadlineAt ? ` · prazo ${item.deadlineAt.slice(0, 10)}` : ""}
          </p>
        )) : <p className="text-sm text-muted-foreground">Nenhum jogo designado.</p>}
      </PageSection>

      <PageSection title="Grupos e clubes">
        <div className="grid gap-3 md:grid-cols-2">
          {detail?.groups.map((group) => (
            <div key={group.id} className="rounded border border-border p-2">
              <p className="font-medium">{group.name} · {group.city}</p>
              {group.clubs.map((club) => <p key={club.id} className="text-sm">{club.name} {club.state}</p>)}
            </div>
          ))}
        </div>
      </PageSection>

      <PageSection title="Calendário">
        {detail?.fixtures.length ? detail.fixtures.map((fixture) => (
          <button key={fixture.id} type="button" className="block w-full rounded border border-border p-2 text-left text-sm" onClick={() => setFixtureId(fixture.id)}>
            <span>{fixture.phase === "knockout" ? "Mata-mata" : "Fase de grupos"} · {fixture.status}</span>
            <span className="mt-1 block">{fixture.homeLabel ?? "A definir"} x {fixture.awayLabel ?? "A definir"}</span>
            <span className="block text-muted-foreground">{fixture.dateLabel ?? "Data não publicada"} {fixture.timeLabel ?? ""} {fixture.venue ? `· ${fixture.venue}` : ""}</span>
            {fixture.homeScore != null ? <span className="block">Placar oficial {fixture.homeScore} x {fixture.awayScore ?? 0}</span> : <span className="block">Escalação: provisória até a súmula oficial</span>}
            <span className="block">Avaliadores: {fixture.assignments.length}</span>
          </button>
        )) : <p className="text-sm text-muted-foreground">Sem jogos datados. A fase eliminatória pode ser reservada antes dos clubes serem definidos.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Input value={coachId} onChange={(event) => setCoachId(event.target.value)} placeholder="Id do treinador" className="h-9 max-w-xs text-foreground" />
          <Input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} className="h-9 text-foreground" />
          <Button type="button" variant="outline" disabled={!fixtureId || !coachId} onClick={() => void api.post(`/captacao/competitions/fixtures/${fixtureId}/assignments`, { userId: coachId, deadlineAt: deadline || null }).then(() => setMessage("Designação salva. Nenhuma notificação foi enviada."))}>Designar</Button>
          <Button type="button" variant="outline" disabled={!selectedId} onClick={() => void api.post(`/captacao/competitions/${selectedId}/fixtures/knockout`, { label: "Fase eliminatória" }).then(() => setMessage("Vaga de mata-mata reservada, sem data inventada."))}>Reservar mata-mata</Button>
        </div>
      </PageSection>

      <PageSection title="Avaliação">
        <div className="grid gap-2 md:grid-cols-2">
          <Input value={athleteKey} onChange={(event) => setAthleteKey(event.target.value)} placeholder="Identificador da fonte" className="text-foreground" />
          <Input value={athleteName} onChange={(event) => setAthleteName(event.target.value)} placeholder="Nome publicado" className="text-foreground" />
          <Input value={score} onChange={(event) => setScore(event.target.value)} placeholder="Nota 0 a 10, vazio se não avaliado" className="text-foreground" />
          <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Observação" className="text-foreground" />
        </div>
        <Button
          type="button"
          className="mt-2"
          disabled={!tenantId || !athleteKey || !athleteName}
          onClick={() => void api.post<{ id: string }>("/captacao/competitions/athletes", { tenantId, sourceAthleteId: athleteKey, name: athleteName }).then(async (athlete) => {
            if (!fixtureId) {
              setMessage("Atleta externo registrado. Ele não entra no elenco do clube.");
              return;
            }
            const clubId = detail?.groups[0]?.clubs[0]?.id;
            if (!clubId) return;
            await api.post("/captacao/competitions/evaluations", {
              fixtureId,
              athleteId: athlete.data.id,
              clubId,
              evaluatorUserId: coachId,
              score: score === "" ? null : Number(score),
              observation: note,
              status: score === "" ? "draft" : "completed",
            });
            setMessage("Avaliação gravada sem nota padrão e sem substituir outro avaliador.");
          })}
        >
          Salvar atleta externo
        </Button>
      </PageSection>
    </Cup360PageShell>
  );
}

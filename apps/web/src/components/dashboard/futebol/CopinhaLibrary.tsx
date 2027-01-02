"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { isLive, recordingLabel, recordingLink, validLink, type BroadcastInfo } from "@/lib/match-transmission";
import { kickoffLabels } from "@/lib/coverage-rotation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ClubCrest } from "./competition-center/ClubCrest";

const tabs = [
  "Minha Copinha",
  "Todos os jogos",
  "Ao vivo",
  "Reprises disponíveis",
  "Biblioteca de jogos",
  "Minhas avaliações",
  "Atletas monitorados",
] as const;
type Game = BroadcastInfo & {
  id: string;
  matchNumber: string;
  status: string;
  homeLabel: string;
  awayLabel: string;
  homeClub?: { crestUrl?: string };
  awayClub?: { crestUrl?: string };
  kickoffAt: string | null;
  group?: { name: string };
  round?: number;
  myStatus?: string;
  marks: Array<{
    id: string;
    kind: string;
    status: string;
    athlete: { name: string };
    score: number | null;
    updatedAt: string;
  }>;
};
type Library = { games: Game[]; monitored: Array<{ id: string; name: string; games: string[] }> };

export function RecordingActions({ game, refresh }: { game: BroadcastInfo & { id: string }; refresh: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(kind: "broken" | "missing") {
    setBusy(true);
    setError("");
    try {
      await api.post(`/captacao/competitions/fixtures/${game.id}/recording-request`, {
        kind,
        version: game.broadcastVersion,
      });
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível registrar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-1">
      {!recordingLink(game) && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy || game.requests?.missing}
          onClick={() => void send("missing")}
        >
          {game.requests?.missing ? "Gravação solicitada" : "Solicitar gravação"}
        </Button>
      )}
      {(recordingLink(game) || validLink(game.transmissionUrl)) && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy || game.requests?.broken}
          onClick={() => void send("broken")}
        >
          {game.requests?.broken ? "Falha informada" : "Informar link indisponível"}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function CopinhaLibrary({ id, children }: { id: string; children: ReactNode }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>(tabs[0]);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Library>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [count, setCount] = useState(16);
  const refresh = () => setRevision((i) => i + 1);
  useEffect(() => {
    if (tab === tabs[0]) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    void api
      .get<Library>(`/captacao/competitions/${id}/library`, { signal })
      .then((res) => {
        if (!signal.aborted) setData(res.data);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, tab, revision]);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [tab]);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const games = (data?.games ?? []).filter((g) => {
    if (tab === tabs[2] && !isLive(g)) return false;
    if (tab === tabs[3] && !recordingLink(g, now)) return false;
    if (tab === tabs[5] && !g.marks.length) return false;
    if (tab === tabs[6] && !data?.monitored.some((m) => m.games.includes(g.id))) return false;
    return [
      g.homeLabel,
      g.awayLabel,
      g.matchNumber,
      g.group?.name,
      g.broadcaster,
      ...g.marks.map((m) => m.athlete.name),
      ...data!.monitored.filter((m) => m.games.includes(g.id)).map((m) => m.name),
    ]
      .join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(term);
  });
  if (tab === tabs[4]) games.sort((a, b) => Number(!!recordingLink(b, now)) - Number(!!recordingLink(a, now)));
  return (
    <>
      <nav className="mb-3 flex gap-1 overflow-x-auto pb-2" aria-label="Copinha">
        {tabs.map((t) => (
          <Button
            key={t}
            type="button"
            className="min-h-11 shrink-0"
            variant={tab === t ? "default" : "outline"}
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t);
              setQuery("");
              setCount(16);
            }}
          >
            {t}
          </Button>
        ))}
      </nav>
      {tab === tabs[0] ? (
        children
      ) : failed ? (
        <Button onClick={refresh}>Falha ao carregar · tentar novamente</Button>
      ) : !data ? (
        <p role="status">Buscando jogos…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              className="min-h-11 sm:max-w-xs"
              aria-label="Buscar jogos"
              placeholder="Time, grupo, atleta ou emissora"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCount(16);
              }}
            />
            <span>{games.length} jogos</span>
            <Button variant="ghost" onClick={refresh}>
              Atualizar
            </Button>
          </div>
          {!games.length && <p className="py-4 text-sm">Nenhum jogo nesta seleção.</p>}
          {games.slice(0, count).map((game) => {
            const kickoff = kickoffLabels(game);
            const replay = recordingLink(game, now);
            const live = isLive(game);
            const href = "/dashboard/futebol/captacao/competicoes/jogos/" + game.id;
            const watch = href + "?view=assistir&tab=avaliar";
            const label =
              game.myStatus === "completed"
                ? "Avaliação concluída"
                : game.marks.length
                  ? "Continuar avaliação"
                  : game.myStatus
                    ? "Avaliar partida"
                    : "Avaliação complementar";
            return (
              <article key={game.id} className="space-y-2 border-b border-border py-4 text-sm">
                <p className="text-muted-foreground">
                  #{game.matchNumber} · {kickoff.date?.split("-").reverse().join("/")} {kickoff.time} (Brasília) ·{" "}
                  {game.group?.name} {game.round && " · Rodada " + game.round}
                </p>
                <p className="flex flex-wrap items-center gap-1 font-semibold">
                  <ClubCrest url={game.homeClub?.crestUrl} />
                  {game.homeLabel} × <ClubCrest url={game.awayClub?.crestUrl} />
                  {game.awayLabel}
                </p>
                <p>
                  {game.broadcaster || "Emissora a definir"} ·{" "}
                  {live
                    ? "Ao vivo"
                    : game.status === "finished" || game.manualLive?.stage === "finished"
                      ? "Encerrada"
                      : "Transmissão prevista"}{" "}
                  · {recordingLabel(game, now)}
                </p>
                {game.requests?.broken && <p className="text-amber-600">Falha de acesso informada à coordenação</p>}
                {game.myReplay && !replay && game.myStatus !== "completed" && (
                  <p className="text-amber-600">Reprise sem garantia · revisar a cobertura com a coordenação</p>
                )}
                {game.myStatus && (
                  <p>Avaliação oficial · {game.myReplay ? "Reprise planejada" : "Cobertura ao vivo"}</p>
                )}
                {data.monitored
                  .filter((m) => m.games.includes(game.id))
                  .map((m) => (
                    <p key={m.id}>Monitorado · {m.name}</p>
                  ))}
                {tab === tabs[5] &&
                  game.marks.map((m) => (
                    <p key={m.id}>
                      {m.athlete.name} · {m.kind === "complementary" ? "Complementar" : "Oficial"} ·{" "}
                      {m.score ?? "Sem nota"} · {m.status === "completed" ? "Salva" : "Rascunho"} ·{" "}
                      {new Date(m.updatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                    </p>
                  ))}
                <div className="flex flex-wrap gap-2">
                  {game.myStatus !== "completed" && <Button asChild className="min-h-11">
                    <Link href={watch + (replay && (tab === tabs[3] || !live) ? "&replay=1" : live ? "&live=1" : "")}>Avaliar por camisa</Link>
                  </Button>}
                  {live && validLink(game.transmissionUrl) && (
                    <Button asChild className="min-h-11">
                      <Link href={watch + "&live=1"}>Assistir ao vivo</Link>
                    </Button>
                  )}
                  {replay && (
                    <Button asChild className="min-h-11">
                      <Link href={watch + "&replay=1"}>Assistir novamente</Link>
                    </Button>
                  )}
                  <Button variant="outline" className="min-h-11" asChild>
                    <Link href={href + "?tab=avaliar"}>{label}</Link>
                  </Button>
                </div>
                <RecordingActions game={game} refresh={refresh} />
              </article>
            );
          })}
          {games.length > count && (
            <Button variant="outline" onClick={() => setCount(count + 16)}>
              Mostrar mais
            </Button>
          )}
        </>
      )}
    </>
  );
}

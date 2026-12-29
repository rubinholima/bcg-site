"use client";

import { broadcastLabel } from "@/lib/match-transmission";

import { useEffect, useMemo, useState } from "react";
import { Maximize, Shield, Trophy } from "lucide-react";
import { getPublicImageUrl } from "@/lib/media-url";
import { computeGroupStandings } from "@/lib/competition-center-standings";
import type { CalendarMatch } from "@/components/dashboard/futebol/CompetitionCalendar";

type Fixture = Omit<CalendarMatch, "assignments"> & {
  homeCrest?: string; awayCrest?: string;
  manual: { stage: string; home: number | null; away: number | null } | null;
};
type Team = { name: string; crest?: string | null };
type Line = {
  name: string; crest?: string | null; detail?: string | null;
  values: (number | string | null)[];
};
type Page = { title: string; columns?: string[]; rows?: Line[]; games?: Fixture[] };
type Summary = { mode: "scouting"; completed: number; unassigned: number; matches: number; athletes: number;
  evaluators: { name: string | null; assigned: number; pending: number; athletes: number; completed: number; percentage: number }[] };
type Intelligence = { mode: "executive"; monitored: number; pending: number; highlights: number; athletes: number;
  talents: { name: string; clubName: string | null; crestUrl: string | null; position: string | null; displayAverage: string | null; matches: number }[] };
type Public = { mode: "today" | "competition"; groups: { id: string; name: string }[]; fixtures: Fixture[]; today: string };
type Display = (Public | Summary | Intelligence) & { name: string; season: string; rotation: number; updatedAt: string };

const titles = { today: "Jogos do dia", competition: "Central da competição", scouting: "Sala de captação", executive: "Inteligência executiva" };
const stages: Record<string, string> = { first: "1º tempo", interval: "Intervalo", second: "2º tempo", finished: "Final" };
const isPrivate = (data: Display) => data.mode === "scouting" || data.mode === "executive";
function split<T>(rows: T[], count: number) {
  return Array.from({ length: Math.ceil(rows.length / count) }, (_, i) => rows.slice(i * count, (i + 1) * count));
}

function panels(data: Display) {
  const pages: Page[] = [];
  const stats: [string, number][] = [];
  const table = (title: string, columns: string[], rows: Line[]) => {
    for (const group of split(rows, 6)) pages.push({ title, columns, rows: group });
  };
  if (data.mode === "scouting") {
    stats.push(["Jogos", data.matches], ["Cobertura concluída", data.completed], ["Sem designação", data.unassigned], ["Atletas avaliados", data.athletes]);
    table("Produtividade da equipe", ["Atribuídos", "Concluídos", "Pendentes", "Atletas", "Conclusão"],
      data.evaluators.map(e => ({ name: e.name || "Avaliador", values: [e.assigned, e.completed, e.pending, e.athletes, e.percentage + "%"] })));
  } else if (data.mode === "executive") {
    stats.push(["Avaliados", data.athletes], ["Destaques > 7", data.highlights], ["Monitorados", data.monitored], ["2ª avaliação pendente", data.pending]);
    table("Talentos · avaliações concluídas", ["Posição", "Jogos", "Média"],
      data.talents.map((t, i) => ({ name: (i + 1) + ". " + t.name, detail: t.clubName, crest: t.crestUrl,
        values: [t.position, t.matches, t.displayAverage] })));
  } else {
    const games = (title: string, list: Fixture[]) => split(list, 5).map(group => ({ title, games: group }));
    if (data.mode === "today") {
      pages.push(...games(data.today.split("-").reverse().join("/") + " · Brasília", data.fixtures));
    } else {
      const knockout = (f: Fixture) => /knockout|mata|elim/i.test(f.phase);
      const results = (f: Fixture) => f.status === "finished" || f.manual?.stage === "finished";
      const buckets: Page[][] = [
        games("Resultados recentes", data.fixtures.filter(results).reverse()),
        games("Próximos jogos e partidas em andamento", data.fixtures.filter(f =>
          !results(f) && !knockout(f) && (!!f.manual || !f.dateLabel || f.dateLabel >= data.today))),
        games("Mata-mata", data.fixtures.filter(knockout)),
      ];
      // Usar o cálculo do centro de competições somente com placares confirmados.
      const clubs = new Map<string, Team>();
      const standings = computeGroupStandings(data.fixtures.map(f => {
        // A classificação e o escudo usam o ID da inscrição, sem inferir identidades por nome.
        if (f.homeClubId && f.homeLabel) clubs.set(f.homeClubId, { name: f.homeLabel, crest: f.homeCrest });
        if (f.awayClubId && f.awayLabel) clubs.set(f.awayClubId, { name: f.awayLabel, crest: f.awayCrest });
        return { ...f, assignments: [], homeLabel: f.homeClubId ?? f.homeLabel, awayLabel: f.awayClubId ?? f.awayLabel };
      }), data.groups);
      for (const group of standings) {
        table(group.groupName + " · classificação calculada", ["J", "V", "E", "D", "SG", "Pts"],
          group.rows.map((r, i) => ({ name: (i + 1) + ". " + (clubs.get(r.clubName)?.name ?? r.clubName),
            crest: clubs.get(r.clubName)?.crest ?? null,
            values: [r.played, r.wins, r.draws, r.losses, r.goalDifference, r.points] })));
      }
      buckets.unshift(pages.splice(0));
      while (buckets.some(b => b.length)) for (const b of buckets) if (b.length) pages.push(b.shift()!);
    }
  }
  if (!pages.length) pages.push({ title: data.mode === "today" ? "Nenhum jogo programado para hoje" : "Sem registros disponíveis neste recorte" });
  return { pages, stats };
}

function Crest({ url }: { url?: string | null }) {
  const src = getPublicImageUrl(url);
  const [broken, setBroken] = useState("");
  const size = "h-[2em] w-[2em] shrink-0 object-contain";
  return !src || broken === src ? <Shield className={size + " text-slate-500"} /> :
    <img className={size} alt="" src={src} referrerPolicy="no-referrer" onError={() => setBroken(src)} />;
}

function Side({ name, crest, home }: Team & { home?: boolean }) {
  return <div className={"flex min-w-0 items-center gap-[0.65em] " + (home ? "justify-end text-right" : "flex-row-reverse justify-end")}>
    <span className="line-clamp-2">{name}</span><Crest url={crest} />
  </div>;
}

function Game({ game }: { game: Fixture }) {
  const a = game.homeScore ?? game.manual?.home;
  const b = game.awayScore ?? game.manual?.away;
  return <div className="grid min-h-0 grid-cols-[12%_1fr_15%_1fr_15%] items-center gap-[0.4em] rounded-[0.6em] border border-white/10 bg-white/[.06] px-[0.8em] font-semibold">
    <div className="tabular-nums">{game.timeLabel ?? "—"}<p className="text-[.7em] text-slate-300">{game.dateLabel?.split("-").reverse().join("/")}</p></div>
    <Side home name={game.homeLabel || "A definir"} crest={game.homeCrest} />
    <div className="text-center">
      <strong className="text-[1.45em] tabular-nums">{a == null || b == null ? "×" : a + " – " + b}</strong>
      <div className="text-[.63em] text-cyan-200">{game.manual ? "Manual · " + stages[game.manual.stage] : game.status === "finished" ? "Final" : game.status === "scheduled" ? "Agendado" : "A definir"}</div>
    </div>
    <Side name={game.awayLabel || "A definir"} crest={game.awayCrest} />
    <span className="line-clamp-2 text-right text-[.76em] text-slate-300">{broadcastLabel(game)}</span>
  </div>;
}

function Board({ page }: { page: Page }) {
  const columns = page.columns ?? [];
  const style = { gridTemplateColumns: "minmax(0,1fr) repeat(" + columns.length + ", " + (columns.length === 3 ? "18%" : columns.length === 6 ? "9%" : "12%") + ")" };
  return <section key={page.title} className="flex min-h-0 flex-1 flex-col gap-[.3em] animate-in fade-in duration-500">
    <div className="flex h-[1.9em] items-center text-[1.1em] font-semibold text-cyan-200">{page.title}</div>
    {page.games && <div className="grid min-h-0 flex-1 grid-rows-5 gap-[.35em]">
      {page.games.map(game => <Game key={game.id} game={game} />)}
    </div>}
    {page.rows && <>
      <div className="grid px-[1em] text-center text-[.78em] font-semibold text-slate-300" style={style}>
        <span />{columns.map(c => <span key={c}>{c}</span>)}
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-6 gap-[.25em]">
        {page.rows.map((row, i) => <div key={i} style={style} className="grid items-center rounded-[.45em] bg-white/[.07] px-[.8em] font-semibold">
          <div className="flex min-w-0 items-center gap-[.7em]">
            {row.crest !== undefined && <Crest url={row.crest} />}
            <div className="truncate">{row.name}{row.detail && <span className="ml-[1em] text-[.78em] font-normal text-slate-300">{row.detail}</span>}</div>
          </div>
          {row.values.map((value, j) => <span key={j} className="truncate text-center tabular-nums last:text-cyan-200">{value ?? "—"}</span>)}
        </div>)}
      </div>
    </>}
  </section>;
}

function deviceKey() {
  // A chave aleatória pertence ao navegador. Não usar o token da tela como credencial privada.
  const key = "bcg-tv-device-v1";
  let device = localStorage.getItem(key);
  if (!device || !/^[0-9a-f]{64}$/.test(device)) {
    device = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(key, device);
  }
  return device;
}

export function CompetitionDisplay({ token, itemId, offset, loop, slot }: {
  token: string; itemId: string; offset?: number; loop: number; slot: number | null;
}) {
  const [display, setDisplay] = useState<Display | null>(null);
  const [code, setCode] = useState("");
  const [failed, setFailed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const content = useMemo(() => display ? panels(display) : null, [display]);
  useEffect(() => {
    if (offset != null) return;
    const start = Date.now();
    const clock = window.setInterval(() => setElapsed(Date.now() - start), 500);
    return () => window.clearInterval(clock);
  }, [offset != null]);

  useEffect(() => {
    let stopped = false;
    let generation = 0;
    let next: number;
    let request: AbortController | undefined;
    async function refresh() {
      if (document.hidden) return;
      const version = ++generation;
      request = new AbortController();
      const deadline = window.setTimeout(() => request?.abort(), 8000);
      let delay = 5000;
      try {
        let device: string | undefined;
        try { device = deviceKey(); } catch { /* telas públicas não dependem de armazenamento */ }
        const res = await fetch("/api/public/boston-tv/play/" + encodeURIComponent(token) + "/competition/" + encodeURIComponent(itemId), {
          method: "POST", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device }), signal: request.signal,
        });
        if (!res.ok) throw new Error();
        const data: Display | { locked: true; code: string } = await res.json();
        if (stopped || version !== generation) return;
        setFailed(false);
        if ("locked" in data) {
          setCode(data.code);
          setDisplay(null);
        } else {
          setCode("");
          setDisplay(data);
          delay = isPrivate(data) ? 10000 : 30000;
        }
      } catch {
        if (!stopped && version === generation) {
          setCode("");
          setDisplay(null);
          setFailed(true);
        }
      } finally {
        window.clearTimeout(deadline);
        if (!stopped && version === generation) next = window.setTimeout(refresh, delay);
      }
    }
    function visibility() {
      generation++;
      window.clearTimeout(next);
      request?.abort();
      setDisplay(null);
      setCode("");
      if (!document.hidden) void refresh();
    }
    document.addEventListener("visibilitychange", visibility);
    void refresh();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", visibility);
      window.clearTimeout(next);
      request?.abort();
    };
  }, [itemId, token]);

  // A volta seguinte continua a sequência, inclusive quando um bloco não comporta todas as páginas.
  const interval = (display?.rotation ?? 12) * 1000;
  const firstPage = slot ? loop * Math.ceil(slot / interval) : 0;
  const index = content ? (firstPage + Math.floor((offset ?? elapsed) / interval)) % content.pages.length : 0;
  return <div className="relative flex h-full w-full items-center justify-center bg-black text-white">
    <main style={{ width: "min(100vw, 177.778vh)", height: "min(56.25vw, 100vh)", fontSize: "min(1.72vw,3.057vh)" }}
      className="flex flex-col gap-[.5em] bg-gradient-to-br from-[#102b55] via-[#09172c] to-[#060d19] px-[2em] py-[1.15em] leading-tight">
      <header className="flex items-center gap-[.85em] border-b border-white/20 pb-[.65em]">
        <Trophy className="size-[2em] shrink-0 text-cyan-200" />
        <div className="min-w-0 flex-1">
          <p className="text-[.68em] font-semibold uppercase tracking-[.16em] text-cyan-200">BCG TV · {display ? titles[display.mode] : "Central de Competições"}</p>
          <h1 className="truncate text-[1.55em] font-bold tracking-tight">{display?.name ?? "CUP360"}</h1>
        </div>
        {display && <span className="rounded-full border border-white/30 px-[1em] py-[.35em] text-[.78em]">{display.season}</span>}
        <button type="button" aria-label="Tela cheia" onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen?.().catch(() => {});
        }}><Maximize className="size-[1em]" /></button>
      </header>
      {content && display ? <>
        {content.stats.length > 0 && <div className="grid grid-cols-4 gap-[.5em]">
          {content.stats.map(([label, value]) => <div key={label} className="rounded-[.6em] bg-blue-500/20 px-[.75em] py-[.35em]">
            <p className="text-[.7em] text-slate-200">{label}</p><strong className="text-[1.4em] tabular-nums">{value}</strong>
          </div>)}
        </div>}
        <Board page={content.pages[index]} key={index} />
        <footer className="flex justify-between border-t border-white/20 pt-[.55em] text-[.73em] text-slate-300">
          <span>{isPrivate(display) ? "Uso restrito · Avaliações consolidadas" : "CUP360 · Horários de Brasília"}</span>
          <span>Atualizado às {new Date(display.updatedAt).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {index + 1} / {content.pages.length}</span>
        </footer>
      </> : <div className="m-auto space-y-[1em] text-center">
        {code ? <><h2>Autorize este dispositivo no editor da playlist</h2>
          <strong className="font-mono text-[2em] tracking-wide">{code.toUpperCase().match(/.{4}/g)?.join(" ")}</strong></>
          : <p>{failed ? "Exibição indisponível. Tentando reconectar…" : "Atualizando programação…"}</p>}
      </div>}
    </main>
  </div>;
}

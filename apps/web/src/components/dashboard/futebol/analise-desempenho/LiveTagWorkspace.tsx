"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { analysisEventQueue } from "@/lib/analysis-event-queue";
import {
  getVideoTimeCapabilities,
  isEditableTarget,
  readHtml5TimeMs,
  readYoutubeTimeMs,
} from "@/lib/analysis-player-time";
import { labelOutcome, parseStringList } from "@/lib/analysis-tag-labels";
import { createYoutubePlayer, extractYoutubeVideoId, type YoutubePlayerHandle } from "@/lib/youtube-iframe-player";
import {
  DEFAULT_POSSESSION_SHORTCUTS,
  isFocusProtectedTarget,
  shouldIgnoreKeyRepeat,
} from "@/lib/live-tag-shortcuts";
import {
  type AnalysisEventRow,
  type AnalysisClipPlayback,
  type AnalysisClipRow,
  type AnalysisVideoSourcePublic,
  type AnalysisSessionDetail,
  type AnalysisTagDefinition,
  type TeamMetrics,
  parseTagOutcomes,
} from "@/lib/performance-analysis-types";
import { AnalysisTacticalDrawDialog } from "./AnalysisTacticalDrawDialog";
import { AnalysisPitchMap } from "./AnalysisPitchMap";
import {
  AnalysisVideoTelestrationCanvas,
  AnalysisVideoTelestrationToolbar,
  type AnalysisVideoStroke,
} from "./AnalysisVideoTelestrationLayer";
import {
  labelPitchZone,
  resolvePitchZoneFromXY,
  type AnalysisPitchZoneKey,
} from "@/lib/analysis-pitch-zones";
import { cn } from "@/lib/utils";
import {
  DEFAULT_STUDIO_LAYOUT,
  clampStudioLayout,
  parseStudioLayout,
  serializeStudioLayout,
  STUDIO_LAYOUT_STORAGE_KEY,
  switchStudioMode,
  workspaceGridColumns,
  type StudioLayout,
  type StudioMode,
} from "@/lib/analysis-studio-layout";
import { virtualClipBounds } from "@/lib/analysis-virtual-clip";
import { editClipBounds, filterStudioEvents, type EventFilter } from "@/lib/analysis-studio-completion";
import { applyHandleDrag, applyLabelSelection, joinLabels, moveItem, pointerToTimelineMs, splitLabels } from "@/lib/analysis-studio-082";
import { freezeReview, readLabels } from "@/lib/analysis-studio-083";
import { AnalysisVideoFrameLayer } from "./AnalysisVideoFrameLayer";
import { dragStudioDivider, toggleStudioPanel } from "@/lib/analysis-studio-layout";
import { AnalysisStudioTools } from "./AnalysisStudioTools";
import { AnalysisTacticalAnnotationBoard } from "./AnalysisTacticalAnnotationBoard";
import { annotationPlaybackDocument, emptyTacticalDocument, readAnnotationStrokes, type TacticalVectorDocument } from "@/lib/analysis-tactical-vector";

type RosterPlayer = {
  id: string;
  name: string;
  jerseyNumber: number | null;
  position: string | null;
};

type OpponentPlayer = { id: string; name: string; jerseyNumber: number | null };

type LiveClockDto = {
  running: boolean;
  period: string;
  clockSeconds: number;
  effectiveClockSeconds: number;
  effectiveMatchElapsedMs: number;
  display: string;
  scoreHome: number | null;
  scoreAway: number | null;
  videoSyncOffsetMs: number;
};

type PendingCapture = {
  clientEventKey: string;
  serverEventId?: string;
  tag: AnalysisTagDefinition;
  stampedStartMs: number;
  stampedMatchClock: number;
  teamSide: "proprio" | "adversario";
  needsPlayer: boolean;
  needsField: boolean;
  needsOutcome: boolean;
  needsQualifier: boolean;
};

const PERIOD_LABELS: Record<string, string> = {
  "1T": "1º tempo",
  "2T": "2º tempo",
  INT: "Intervalo",
  PR: "Prorrogação",
};

const OUTCOME_LABEL: Record<string, string> = {
  certo: "Certo",
  errado: "Errado",
  gol: "Gol",
  defesa: "No gol (defesa)",
  fora: "Para fora",
  bloqueada: "Bloqueada",
  vencido: "Ganho",
  perdido: "Perdido",
  neutro: "—",
  a_favor: "A favor",
  contra: "Contra",
};

type PlaybackItem = { kind: "event" | "clip"; id: string };
type Segment = { sourceId: string; startMs: number; endMs: number };

type Props = {
  sessionId: string;
  tenantId: string;
  mode: "live" | "review";
};

export function LiveTagWorkspace({ sessionId, tenantId, mode }: Props) {
  const [detail, setDetail] = useState<AnalysisSessionDetail | null>(null);
  const [clock, setClock] = useState<LiveClockDto | null>(null);
  const [roster, setRoster] = useState<RosterPlayer[]>([]);
  const [opponentRoster, setOpponentRoster] = useState<OpponentPlayer[]>([]);
  const [events, setEvents] = useState<AnalysisEventRow[]>([]);
  const [metrics, setMetrics] = useState<TeamMetrics | null>(null);
  const [possession, setPossession] = useState<{
    ourPossessionMs: number;
    opponentPossessionMs: number;
    ballOutMs: number;
    ourPossessionPct: number | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [playerSearch, setPlayerSearch] = useState("");
  const [opponentSearch, setOpponentSearch] = useState("");
  const [teamSide, setTeamSide] = useState<"proprio" | "adversario">("proprio");
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [selectedOpponentPlayerId, setSelectedOpponentPlayerId] = useState("");
  const [selectedZone, setSelectedZone] = useState<AnalysisPitchZoneKey | null>(null);
  const [fieldXY, setFieldXY] = useState<{ x: number; y: number } | null>(null);
  const [clips, setClips] = useState<AnalysisClipRow[]>([]);
  const [playbackSource, setPlaybackSource] = useState<AnalysisVideoSourcePublic>();
  const [segment, setSegment] = useState<Segment | null>(null);
  const [drawToolActive, setDrawToolActive] = useState(false);
  const [drawStrokes, setDrawStrokes] = useState<AnalysisVideoStroke[]>([]);
  const [resetOpen, setResetOpen] = useState(false);
  const [queueTick, setQueueTick] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [studioLayout, setStudioLayout] = useState<StudioLayout>(DEFAULT_STUDIO_LAYOUT);
  const [narrowWorkspace, setNarrowWorkspace] = useState(false);
  const [videoToolbarHost, setVideoToolbarHost] = useState<HTMLDivElement | null>(null);
  const layoutSaveSkips = useRef(2);
  const [eventFilter, setEventFilter] = useState<EventFilter>({});
  const [drawingDoc, setDrawingDoc] = useState<TacticalVectorDocument>(emptyTacticalDocument());
  const [savedDrawings, setSavedDrawings] = useState<Array<{
    startMs: number;
    endMs: number | null;
    vectorJson: TacticalVectorDocument | null;
    strokes: ReturnType<typeof readAnnotationStrokes>;
  }>>([]);
  const segmentRef = useRef<Segment | null>(null);
  const finishedRef = useRef(false);
  const requestRef = useRef(0);
  const youtubeSourceRef = useRef<string | undefined>(undefined);
  const queueRef = useRef<PlaybackItem[] | null>(null);
  const queueIndexRef = useRef(0);
  const possessionRequests = useRef<Promise<void>>(Promise.resolve());
  const clipEndHandlerRef = useRef<() => void>(() => undefined);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showDrawings, setShowDrawings] = useState(true);
  const [clipDraft, setClipDraft] = useState<{ eventId: string | null; videoSourceId: string; startSec: string; endSec: string; clipId?: string } | null>(null);
  const [clipMessage, setClipMessage] = useState("");
  const [videoTimeMs, setVideoTimeMs] = useState(0);
  const [timelineOrigin, setTimelineOrigin] = useState(0);
  const [listOutcome, setListOutcome] = useState("");
  const [playbackRate, setPlaybackRate] = useState(1);
  const [pendingCapture, setPendingCapture] = useState<PendingCapture | null>(null);
  const [selectedQualifier, setSelectedQualifier] = useState("");
  const [selectedOutcome, setSelectedOutcome] = useState("");
  const [drawOpen, setDrawOpen] = useState(false);
  const [drawEvent, setDrawEvent] = useState<AnalysisEventRow | null>(null);
  const [eventAnnotationIds, setEventAnnotationIds] = useState<Record<string, string>>({});
  const [youtubePlayer, setYoutubePlayer] = useState<YoutubePlayerHandle | null>(null);
  const [youtubeReady, setYoutubeReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubeContainerRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const clipStepRef = useRef<{ previous: () => void; next: () => void }>({
    previous: () => undefined,
    next: () => undefined,
  });
  const openedClipIdRef = useRef<string | null>(null);
  const drawingRequestRef = useRef(0);
  const activeVideoIdRef = useRef<string | undefined>(undefined);
  const lastPlayerRef = useRef("");

  const reloadEvents = useCallback(async () => {
    const [{ data: evs }, { data: m }, { data: savedClips }] = await Promise.all([
      api.get<AnalysisEventRow[]>(`/performance-analysis/sessions/${sessionId}/events`),
      api.get<{ team: TeamMetrics; possession?: typeof possession }>(
        `/performance-analysis/sessions/${sessionId}/metrics`,
      ),
      api.get<AnalysisClipRow[]>(`/performance-analysis/sessions/${sessionId}/clips`),
    ]);
    setEvents(Array.isArray(evs) ? evs : []);
    setClips(Array.isArray(savedClips) ? savedClips : []);
    setMetrics(m.team);
    if (m.possession) setPossession(m.possession);
  }, [sessionId]);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: sess }, { data: ros }, { data: opp }] = await Promise.all([
        api.get<AnalysisSessionDetail>(`/performance-analysis/sessions/${sessionId}`),
        api.get<{ players: RosterPlayer[] }>(`/performance-analysis/sessions/${sessionId}/roster`),
        api.get<{ players: OpponentPlayer[] }>(
          `/performance-analysis/sessions/${sessionId}/opponent-roster`,
        ),
      ]);
      setDetail(sess);
      setClock(sess.session.liveClock as LiveClockDto);
      setRoster(ros.players ?? []);
      setOpponentRoster(opp.players ?? []);
      await reloadEvents();
    } finally {
      setLoading(false);
    }
  }, [sessionId, reloadEvents]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  useEffect(() => {
    setStudioLayout(parseStudioLayout(window.localStorage.getItem(STUDIO_LAYOUT_STORAGE_KEY)));
  }, []);

  useEffect(() => {
    if (layoutSaveSkips.current > 0) {
      layoutSaveSkips.current -= 1;
      return;
    }
    window.localStorage.setItem(STUDIO_LAYOUT_STORAGE_KEY, serializeStudioLayout(studioLayout));
  }, [studioLayout]);

  useEffect(() => {
    const el = workspaceRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setNarrowWorkspace(width < 1100);
      if (width < 2 || height < 2) return;
      setStudioLayout((current) => {
        const next = clampStudioLayout(current, { width, height });
        if (
          next.leftRatio === current.leftRatio &&
          next.rightRatio === current.rightRatio &&
          next.timelineHeight === current.timelineHeight &&
          next.timelineZoom === current.timelineZoom
        ) {
          return current;
        }
        return next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading, detail]);

  useEffect(() => {
    const unsub = analysisEventQueue.subscribe(() => setQueueTick((n) => n + 1));
    const unbind = analysisEventQueue.bindSession(sessionId, tenantId);
    return () => {
      unsub();
      unbind();
    };
  }, [sessionId, tenantId]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!clock?.running) return;
      setClock((c) =>
        c
          ? {
              ...c,
              effectiveClockSeconds: c.effectiveClockSeconds + 1,
              effectiveMatchElapsedMs: c.effectiveMatchElapsedMs + 1000,
              display: formatClockDisplay(c.effectiveClockSeconds + 1),
            }
          : c,
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [clock?.running]);

  const filteredRoster = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.jerseyNumber ?? "").includes(q),
    );
  }, [roster, playerSearch]);

  const filteredOpponent = useMemo(() => {
    const q = opponentSearch.trim().toLowerCase();
    if (!q) return opponentRoster;
    return opponentRoster.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.jerseyNumber ?? "").includes(q),
    );
  }, [opponentRoster, opponentSearch]);

  const activeVideo = playbackSource ?? detail?.videoSources[0];
  activeVideoIdRef.current = activeVideo?.id;
  const sessionVideo = detail?.videoSources.find((video) => video.id === activeVideo?.id);
  const youtubeVideoId = extractYoutubeVideoId(activeVideo?.externalUrl);
  const streamPath = activeVideo?.streamUrl ? `/api${activeVideo.streamUrl}` : null;
  const videoCaps = getVideoTimeCapabilities(Boolean(streamPath), Boolean(youtubeVideoId), youtubeReady);
  const timelineDurationMs = Math.max(activeVideo?.durationMs ?? 0, videoTimeMs, 1);
  const timelineSpanMs = timelineDurationMs / Math.max(studioLayout.timelineZoom, 1);
  const timelineMaxOrigin = Math.max(0, timelineDurationMs - timelineSpanMs);
  const timelineOriginMs = studioLayout.timelineZoom <= 1 ? 0 : Math.min(Math.max(0, timelineOrigin), timelineMaxOrigin);
  const unsupportedExternalUrl = Boolean(activeVideo?.externalUrl && !youtubeVideoId && !streamPath);

  useEffect(() => {
    if (studioLayout.timelineZoom <= 1) {
      setTimelineOrigin(0);
      return;
    }
    const duration = Math.max(activeVideo?.durationMs ?? 0, 1);
    const windowSpan = duration / studioLayout.timelineZoom;
    setTimelineOrigin((current) => Math.min(current, Math.max(0, duration - windowSpan)));
  }, [studioLayout.timelineZoom, activeVideo?.durationMs]);

  useEffect(() => {
    if (!youtubeVideoId || !youtubeContainerRef.current) {
      setYoutubePlayer(null);
      setYoutubeReady(false);
      return;
    }
    let handle: YoutubePlayerHandle | null = null;
    let cancelled = false;
    const el = youtubeContainerRef.current;
    void createYoutubePlayer(el, youtubeVideoId)
      .then((h) => {
        if (cancelled) { h.destroy(); return; }
        handle = h;
        youtubeSourceRef.current = activeVideo?.id;
        setYoutubePlayer(h);
        setYoutubeReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setClipMessage("Não foi possível carregar o vídeo do YouTube.");
        setYoutubePlayer(null);
        setYoutubeReady(false);
      });
    return () => {
      cancelled = true;
      handle?.destroy();
      youtubeSourceRef.current = undefined;
      setYoutubePlayer(null);
      setYoutubeReady(false);
    };
  }, [youtubeVideoId, activeVideo?.id]);

  const ourTeamLabel = "Nosso time";
  const opponentTeamLabel = "Adversário";

  async function clockCmd(body: Record<string, unknown>) {
    const request = possessionRequests.current.then(() => api.patch<{ liveClock: LiveClockDto }>(
      `/performance-analysis/sessions/${sessionId}/live-clock`,
      body,
    ));
    possessionRequests.current = request.then(() => undefined, () => undefined);
    const { data } = await request;
    setClock(data.liveClock);
    if (body.action === "set_period" || body.action === "reset" || body.action === "pause") await reloadEvents();
  }

  function captureVideoMs(): number | null {
    const fromYt = youtubeSourceRef.current === activeVideo?.id ? readYoutubeTimeMs(youtubePlayer) : null;
    if (fromYt != null) return fromYt;
    const fromVideo = readHtml5TimeMs(videoRef, 0);
    if (fromVideo != null) return fromVideo;
    return null;
  }

  function stampNow() {
    const vid = sessionVideo ? captureVideoMs() : null;
    return {
      startMs: vid == null ? 0 : Math.max(0, vid + (clock?.videoSyncOffsetMs ?? 0)),
      matchClockSeconds: clock?.effectiveClockSeconds ?? 0,
      matchPeriod: clock?.period ?? "1T",
      videoTimeUnknown: vid == null && !youtubeVideoId && !streamPath,
    };
  }

  async function captureTagStamp(tag: AnalysisTagDefinition, side: "proprio" | "adversario") {
    if (!clock) return;
    const stamp = stampNow();
    const outcomes = parseTagOutcomes(tag.outcomes);
    const qualifiers = parseStringList(tag.qualifiers);
    const needsOutcome = outcomes.length > 1;
    const needsQualifier = qualifiers.length > 1;
    const needsPlayer = Boolean(tag.requiresPlayer);
    const needsField = Boolean((tag as { requiresFieldLocation?: boolean }).requiresFieldLocation);

    const clientEventKey = analysisEventQueue.enqueue({
      tenantId,
      sessionId,
      capturedAtMs: Date.now(),
      payload: {
        tagDefinitionId: tag.id,
        teamSide: side,
        outcome: needsOutcome ? null : outcomes[0] ?? "neutro",
        startMs: stamp.startMs ?? 0,
        matchPeriod: stamp.matchPeriod,
        matchClockSeconds: stamp.matchClockSeconds,
        videoSourceId: sessionVideo?.id ?? null,
        liveCaptureStamp: true,
        source: "LIVE",
      },
    });

    const pending: PendingCapture = {
      clientEventKey,
      tag,
      stampedStartMs: stamp.startMs,
      stampedMatchClock: stamp.matchClockSeconds,
      teamSide: side,
      needsPlayer,
      needsField,
      needsOutcome,
      needsQualifier,
    };
    setSelectedQualifier("");
    setSelectedOutcome("");
    setPendingCapture(pending);

  if (!needsPlayer && !needsField && !needsOutcome && !needsQualifier) {
      setPendingCapture(null);
    }
    window.setTimeout(() => void reloadEvents(), 600);
  }

  async function finishPendingCapture(outcome?: string) {
    if (!pendingCapture) return;
    const patch: Record<string, unknown> = {};
    if (outcome || selectedOutcome) patch.outcome = outcome ?? selectedOutcome;
    if (selectedQualifier) patch.eventQualifier = selectedQualifier;
    if (pendingCapture.teamSide === "proprio" && selectedPlayerId) {
      patch.playerId = selectedPlayerId;
    }
    if (pendingCapture.teamSide === "adversario" && selectedOpponentPlayerId) {
      patch.opponentPlayerId = selectedOpponentPlayerId;
    }
    if (selectedZone) {
      patch.fieldZoneKey = selectedZone;
    } else if (fieldXY) {
      patch.fieldX = fieldXY.x;
      patch.fieldY = fieldXY.y;
      patch.fieldZoneKey = resolvePitchZoneFromXY(fieldXY.x, fieldXY.y);
    }

    const item = analysisEventQueue.getSnapshot().find((q) => q.clientEventKey === pendingCapture.clientEventKey);
    if (item?.serverEventId) {
      await api.patch(`/performance-analysis/events/${item.serverEventId}`, patch);
    } else {
      analysisEventQueue.patchPayload(pendingCapture.clientEventKey, patch);
    }
    if (pendingCapture.teamSide === "proprio" && selectedPlayerId) lastPlayerRef.current = selectedPlayerId;
    setPendingCapture(null);
    setSelectedZone(null);
    setFieldXY(null);
    await reloadEvents();
  }

  async function transitionPossession(target: "our" | "opponent" | "out") {
    if (!clock) return;
    const videoMs = sessionVideo ? captureVideoMs() : null;
    const transition = {
      target,
      startMs: videoMs,
      videoSourceId: videoMs == null ? null : sessionVideo?.id,
      clientEventKey: crypto.randomUUID(),
    };
    const request = possessionRequests.current.then(async () => {
      await api.post(`/performance-analysis/sessions/${sessionId}/possession-transition`, transition);
    });
    possessionRequests.current = request.catch(() => undefined);
    try {
      await request;
      await reloadEvents();
    } catch {
      setClipMessage("Não foi possível registrar a mudança de posse.");
    }
  }

  async function undoLast() {
    const q = await analysisEventQueue.undoQueuedOrSynced(sessionId);
    if (q === "none") {
      await api.post(`/performance-analysis/sessions/${sessionId}/events/undo`, {});
    }
    await reloadEvents();
  }

  function togglePlayPause() {
    if (segmentRef.current && finishedRef.current && queueRef.current) {
      queueSeek(queueIndexRef.current);
      return;
    }
    if (youtubePlayer && videoCaps.canPlayPause) {
      const st = youtubePlayer.getPlayerState();
      if (st === "playing") youtubePlayer.pause();
      else youtubePlayer.play();
      return;
    }
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  }

  function seekVideoMs(ms: number) {
    const bounds = segmentRef.current;
    const target = bounds ? Math.min(bounds.endMs, Math.max(bounds.startMs, ms)) : ms;
    if (youtubePlayer && videoCaps.canSeek) youtubePlayer.seekToMs(target);
    else if (videoRef.current?.readyState) videoRef.current.currentTime = target / 1000;
  }

  async function playQueueItem(index: number, request: number) {
    const queue = queueRef.current;
    if (!queue) return;
    for (let i = index; i < queue.length; i += 1) {
      const item = queue[i];
      const event = item.kind === "event" ? events.find((row) => row.id === item.id) : undefined;
      const saved = event && (clips.find((clip) => clip.sourceEventId === event.id) ??
        clips.find((clip) => clip.events?.some((link) => link.event.id === event.id)));
      const clipId = item.kind === "clip" ? item.id : saved?.id;
      try {
        let source: AnalysisVideoSourcePublic | undefined;
        let bounds: { startMs: number; endMs: number } | undefined;
        if (clipId) {
          const { data } = await api.get<AnalysisClipPlayback>(`/performance-analysis/clips/${clipId}/playback`);
          source = data.videoSource;
          bounds = data.clip;
        } else if (event?.videoSourceId) {
          source = detail?.videoSources.find((video) => video.id === event.videoSourceId);
          const tag = detail?.tags.find((entry) => entry.id === event.tagDefinitionId);
          bounds = virtualClipBounds(event.startMs, tag?.autoClipPreMs ?? 8000, tag?.autoClipPostMs ?? 4000, source?.durationMs);
        }
        if (request !== requestRef.current) return;
        if (!source || !bounds || (!source.streamUrl && !extractYoutubeVideoId(source.externalUrl))) {
          setClipMessage("O item não tem uma fonte de vídeo reproduzível.");
          continue;
        }
        const eventId = event?.id ?? clips.find((clip) => clip.id === clipId)?.sourceEventId ?? null;
        queueIndexRef.current = i;
        setClipMessage("");
        setSelectedEventId(eventId);
        openedClipIdRef.current = clipId ?? null;
        setClipDraft({
          eventId,
          videoSourceId: source.id,
          clipId,
          startSec: String(bounds.startMs / 1000),
          endSec: String(bounds.endMs / 1000),
        });
        setPlaybackSource(source);
        setSegment({ sourceId: source.id, startMs: bounds.startMs, endMs: bounds.endMs });
        return;
      } catch {
        if (request !== requestRef.current) return;
        setClipMessage("Não foi possível carregar o clipe.");
      }
    }
  }

  function queueSeek(index: number) {
    segmentRef.current = null;
    setSegment(null);
    videoRef.current?.pause();
    youtubePlayer?.pause();
    void playQueueItem(index, ++requestRef.current);
  }

  function startQueue(items: PlaybackItem[]) {
    if (!items.length) return;
    queueRef.current = items;
    queueIndexRef.current = 0;
    queueSeek(0);
  }

  function playEventClip(eventId: string) {
    startQueue([{ kind: "event", id: eventId }]);
  }

  function navigableEvents() {
    return events
      .filter((event) => {
        if (activeVideo?.id && event.videoSourceId && event.videoSourceId !== activeVideo.id) return false;
        const source = event.videoSourceId
          ? detail?.videoSources.find((video) => video.id === event.videoSourceId)
          : activeVideo;
        const playable = Boolean(source?.streamUrl || extractYoutubeVideoId(source?.externalUrl));
        const hasClip = clips.some(
          (clip) => clip.sourceEventId === event.id || clip.events?.some((link) => link.event.id === event.id),
        );
        return playable || hasClip;
      })
      .slice()
      .sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
  }

  function stepUnqueued(direction: -1 | 1) {
    const list = navigableEvents();
    if (!list.length) return;
    let index = selectedEventId ? list.findIndex((event) => event.id === selectedEventId) : -1;
    if (index < 0) {
      if (direction > 0) {
        index = list.findIndex((event) => event.startMs > videoTimeMs + 40);
      } else {
        for (let i = list.length - 1; i >= 0; i -= 1) {
          if (list[i].startMs < videoTimeMs - 40) {
            index = i;
            break;
          }
        }
      }
    } else {
      index += direction;
    }
    if (index < 0 || index >= list.length) return;
    queueRef.current = list.map((event) => ({ kind: "event", id: event.id }));
    queueSeek(index);
  }

  function isSingleEventQueue(queue: PlaybackItem[] | null) {
    return !!queue && queue.length === 1 && queue[0].kind === "event";
  }

  function advanceClip() {
    const queue = queueRef.current;
    if (queue && !isSingleEventQueue(queue)) {
      if (queueIndexRef.current + 1 < queue.length) queueSeek(queueIndexRef.current + 1);
      return;
    }
    stepUnqueued(1);
  }
  clipEndHandlerRef.current = advanceClip;

  function previousClip() {
    const queue = queueRef.current;
    if (queue && !isSingleEventQueue(queue)) {
      if (queueIndexRef.current > 0) queueSeek(queueIndexRef.current - 1);
      return;
    }
    stepUnqueued(-1);
  }
  clipStepRef.current = { previous: previousClip, next: advanceClip };

  function clearPlayback() {
    requestRef.current += 1;
    segmentRef.current = null;
    queueRef.current = null;
    setSegment(null);
    // YouTube drops the native segment end after a seek.
    if (youtubePlayer) youtubePlayer.seekToMs(youtubePlayer.getCurrentTimeMs() ?? videoTimeMs);
  }

  function freezeSelected() {
    const event = events.find((item) => item.id === selectedEventId);
    const plan = freezeReview(event?.videoSourceId === activeVideo?.id ? event?.startMs ?? videoTimeMs : videoTimeMs);
    seekVideoMs(plan.seekMs);
    videoRef.current?.pause();
    youtubePlayer?.pause();
    setShowDrawings(plan.showDrawing);
    setStudioLayout((current) => ({ ...current, mode: "drawing" }));
  }

  function playMany(eventIds: string[]) {
    startQueue(eventIds.map((id) => ({ kind: "event", id })));
  }

  function playClips(clipIds: string[]) {
    startQueue(clipIds.map((id) => ({ kind: "clip", id })));
  }

  async function saveClipDraft() {
    if (!clipDraft || !activeVideo || clipDraft.videoSourceId !== activeVideo.id) return;
    if (!Number.isFinite(Number(clipDraft.startSec)) || !Number.isFinite(Number(clipDraft.endSec))) {
      setClipMessage("Informe tempos válidos para o clipe.");
      return;
    }
    const edited = editClipBounds(
      { startMs: 0, endMs: 1 },
      { startMs: Math.round(Number(clipDraft.startSec) * 1000), endMs: Math.round(Number(clipDraft.endSec) * 1000) },
      activeVideo.durationMs,
    );
    if ("error" in edited) {
      setClipMessage(edited.error);
      return;
    }
    try {
      let clipId = clipDraft.clipId || openedClipIdRef.current || undefined;
      if (clipId) {
        await api.patch(`/performance-analysis/clips/${clipId}`, edited);
        openedClipIdRef.current = clipId;
      } else {
        const created = await api.post<{ id: string }>(`/performance-analysis/sessions/${sessionId}/clips`, {
          videoSourceId: activeVideo.id,
          title: "Clipe ajustado",
          startMs: edited.startMs,
          endMs: edited.endMs,
          sourceEventId: clipDraft.eventId,
          eventIds: clipDraft.eventId ? [clipDraft.eventId] : [],
        });
        clipId = created.data.id;
        openedClipIdRef.current = clipId;
      }
      setClipDraft((current) => current === clipDraft ? { ...current, clipId } : current);
      await reloadEvents();
      setClipMessage("Limites do clipe salvos. O instante da tag não mudou.");
    } catch {
      setClipMessage("Não foi possível salvar os limites do clipe.");
    }
  }

  function startDrag(edge: "left" | "right" | "timeline" | "quadCol" | "quadRow", event: React.PointerEvent) {
    event.preventDefault();
    const start = edge === "timeline" || edge === "quadRow" ? event.clientY : event.clientX;
    const origin = studioLayout;
    const move = (ev: PointerEvent) => {
      const delta = (edge === "timeline" || edge === "quadRow" ? ev.clientY : ev.clientX) - start;
      const box = workspaceRef.current?.getBoundingClientRect();
      setStudioLayout(dragStudioDivider(origin, edge, delta, {
        width: box?.width || window.innerWidth,
        height: box?.height || window.innerHeight,
      }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function toggleExpanded() {
    setExpanded((v) => !v);
    if (!expanded && workspaceRef.current?.requestFullscreen) {
      void workspaceRef.current.requestFullscreen().catch(() => undefined);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  const tagsByGroup = useMemo(() => {
    const groups = new Map<string, AnalysisTagDefinition[]>();
    for (const t of detail?.tags ?? []) {
      const g = t.tagGroup || t.category || "Geral";
      const list = groups.get(g) ?? [];
      list.push(t);
      groups.set(g, list);
    }
    for (const [, list] of groups) list.sort((a, b) => a.sortOrder - b.sortOrder);
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [detail?.tags]);

  const activePossession = useMemo(() => {
    const keys = {
      state_posse_proprio: ourTeamLabel,
      state_posse_adversario: opponentTeamLabel,
      state_bola_fora: "Bola fora",
    } as const;
    const open = [...events]
      .reverse()
      .find((e) => e.tagDefinition?.key && e.tagDefinition.key in keys && e.possessionStartMs != null && e.possessionEndMs == null);
    if (!open?.tagDefinition?.key) return null;
    const label = keys[open.tagDefinition.key as keyof typeof keys];
    const elapsedSec =
      open.possessionStartMs != null && clock?.effectiveMatchElapsedMs != null
        ? Math.max(0, Math.floor((clock.effectiveMatchElapsedMs - open.possessionStartMs) / 1000))
        : null;
    return { label, elapsedSec, eventId: open.id };
  }, [events, clock?.effectiveMatchElapsedMs, ourTeamLabel, opponentTeamLabel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isFocusProtectedTarget(e.target) || isEditableTarget(e.target)) return;
      if (e.key === " " && videoCaps.canPlayPause) {
        e.preventDefault();
        togglePlayPause();
        return;
      }
      if (shouldIgnoreKeyRepeat(e)) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        if (e.key === "ArrowLeft") clipStepRef.current.previous();
        else clipStepRef.current.next();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void undoLast();
        return;
      }
      const posKey = e.key as keyof typeof DEFAULT_POSSESSION_SHORTCUTS;
      if (DEFAULT_POSSESSION_SHORTCUTS[posKey]) {
        e.preventDefault();
        void transitionPossession(DEFAULT_POSSESSION_SHORTCUTS[posKey]);
        return;
      }
      if (!detail?.tags) return;
      const key = e.key.toLowerCase();
      const tag = detail.tags.find((t) => t.shortcutKey === key);
      if (tag) {
        e.preventDefault();
        void captureTagStamp(tag, teamSide);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detail?.tags, teamSide, clock, videoCaps.canPlayPause]);

  useEffect(() => {
    if (!segment || segment.sourceId !== activeVideo?.id) return;
    const activate = () => {
      finishedRef.current = false;
      segmentRef.current = segment;
    };
    if (youtubeVideoId) {
      if (youtubePlayer && youtubeSourceRef.current === segment.sourceId) {
        youtubePlayer.loadSegment(segment.startMs, segment.endMs, true);
        activate();
      }
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    const start = () => {
      video.currentTime = segment.startMs / 1000;
      activate();
      void video.play().catch(() => undefined);
    };
    if (video.readyState >= 1) start();
    else video.addEventListener("loadedmetadata", start, { once: true });
    return () => video.removeEventListener("loadedmetadata", start);
  }, [segment, activeVideo?.id, youtubePlayer, youtubeVideoId]);

  function checkClipEnd(ms: number, pause: () => void, ended = false) {
    const bounds = segmentRef.current;
    if (!bounds || finishedRef.current || (!ended && ms < bounds.endMs)) return;
    finishedRef.current = true;
    pause();
    clipEndHandlerRef.current();
  }

  useEffect(() => {
    if (!youtubePlayer) return;
    const id = window.setInterval(() => {
      const ms = youtubePlayer.getCurrentTimeMs();
      if (ms == null) return;
      setVideoTimeMs(ms);
      const state = youtubePlayer.getPlayerState();
      if (state === "playing" || state === "paused" || state === "ended") {
        checkClipEnd(ms, () => youtubePlayer.pause(), state === "ended");
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [youtubePlayer]);

  const reloadDrawings = useCallback(async () => {
    const videoId = activeVideo?.id ?? null;
    const request = ++drawingRequestRef.current;
    if (!videoId) {
      setSavedDrawings([]);
      return;
    }
    try {
      const res = await api.get<Array<{ startMs: number; endMs: number | null; vectorJson: TacticalVectorDocument | null; strokes?: unknown }>>(
        `/performance-analysis/sessions/${sessionId}/video-annotations?videoSourceId=${videoId}`,
      );
      if (request !== drawingRequestRef.current || activeVideoIdRef.current !== videoId) return;
      const rows = Array.isArray(res.data) ? res.data : [];
      setSavedDrawings(rows.map((row) => ({
        startMs: row.startMs,
        endMs: row.endMs,
        vectorJson: row.vectorJson,
        strokes: readAnnotationStrokes(row.strokes),
      })));
    } catch {
      if (request !== drawingRequestRef.current || activeVideoIdRef.current !== videoId) return;
      setSavedDrawings([]);
    }
  }, [activeVideo?.id, sessionId]);

  useEffect(() => {
    setSavedDrawings([]);
    void reloadDrawings();
  }, [reloadDrawings]);

  const queue = analysisEventQueue.getForSession(sessionId);
  const pendingCount = queueTick >= 0 ? queue.filter((q) => q.status === "pending" || q.status === "syncing").length : 0;
  const failed = queue.filter((q) => q.status === "failed");

  if (loading && !detail) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div
      ref={workspaceRef}
      className={cn(
        "flex h-[calc(100dvh-6.5rem)] min-h-0 flex-col gap-2 overflow-hidden bg-[#0C1220] p-3 text-[#F1F5F9]",
        expanded && "fixed inset-0 z-50 h-dvh",
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 rounded-md bg-[#1C2637] px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wide">ANALYSIS STUDIO</p>
          <p className="truncate text-[11px] text-[#94A3B8]">
            {detail?.session.title || "Sessão"}
            {" · "}
            {mode === "live" ? "Ao vivo" : "Revisão"}
            {" · "}
            {detail?.session.status || "—"}
            {" · "}
            {PERIOD_LABELS[clock?.period ?? "1T"] ?? clock?.period} · {clock?.display ?? "0:00"}
            {pendingCount > 0 ? ` · ${pendingCount} pendente(s)` : ""}
            {possession?.ourPossessionPct != null ? ` · Posse ${possession.ourPossessionPct}%` : ""}
          </p>
          {activePossession ? (
            <p className="truncate text-[11px] text-[#94A3B8]">
              Estado: {activePossession.label}
              {activePossession.elapsedSec != null ? ` · ${formatClockDisplay(activePossession.elapsedSec)}` : ""}
            </p>
          ) : null}
        </div>
        <Button type="button" size="sm" variant="outline" className="shrink-0 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={toggleExpanded}>
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          {expanded ? "Sair" : "Expandir"}
        </Button>
      </div>

      <div className="flex shrink-0 gap-1">
        {(
          [
            ["compact", "Tagueamento"],
            ["codeboard", "Quadro"],
            ["drawing", "Desenho"],
            ["stats", "Estatísticas"],
          ] as Array<[StudioMode, string]>
        ).map(([id, label]) => {
          const active = studioLayout.mode === id && studioLayout.maximized !== "video";
          return (
            <button
              key={id}
              type="button"
              className={cn(
                "h-9 flex-1 rounded-md px-2 text-sm font-medium",
                active ? "bg-[#E2E8F0] text-[#111827]" : "bg-[#243247] text-[#F1F5F9]",
              )}
              onClick={() => setStudioLayout((current) => switchStudioMode(current, id))}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          className={cn(
            "h-9 flex-1 rounded-md px-2 text-sm font-medium",
            studioLayout.maximized === "video" ? "bg-[#E2E8F0] text-[#111827]" : "bg-[#243247] text-[#F1F5F9]",
          )}
          onClick={() =>
            setStudioLayout((current) => ({
              ...current,
              maximized: current.maximized === "video" ? "none" : "video",
            }))
          }
        >
          Vídeo
        </button>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {(["1T", "INT", "2T", "PR"] as const).map((p) => (
          <Button
            key={p}
            size="sm"
            variant={clock?.period === p ? "secondary" : "outline"}
            type="button"
            className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]"
            onClick={() => void clockCmd({ action: "set_period", period: p })}
          >
            {PERIOD_LABELS[p]}
          </Button>
        ))}
        <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setStudioLayout((current) => toggleStudioPanel(current, "timeline"))}>
          Timeline
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setStudioLayout(DEFAULT_STUDIO_LAYOUT)}>
          Layout padrão
        </Button>
        {mode === "live" ? (
          <>
            {!clock?.running ? (
              <Button size="sm" type="button" className="h-8" onClick={() => void clockCmd({ action: clock?.clockSeconds ? "resume" : "start" })}>
                <Play className="mr-1 h-4 w-4" />
                {clock?.clockSeconds ? "Retomar" : "Iniciar"}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" type="button" className="h-8" onClick={() => void clockCmd({ action: "pause" })}>
                <Pause className="mr-1 h-4 w-4" />
                Pausar
              </Button>
            )}
            <Button size="sm" variant="outline" type="button" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setResetOpen(true)}>
              <RotateCcw className="h-4 w-4" />
            </Button>
          </>
        ) : null}
      </div>

      {pendingCapture ? (
        <div className="shrink-0 border-b border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
          Completar: {pendingCapture.tag.label} · {formatClockDisplay(pendingCapture.stampedMatchClock)}
          {pendingCapture.needsOutcome ? (
            <span className="ml-2 inline-flex gap-1">
              {parseTagOutcomes(pendingCapture.tag.outcomes).map((o) => (
                <Button key={o} size="sm" type="button" variant={selectedOutcome === o ? "default" : "outline"} onClick={() => setSelectedOutcome(o)}>
                  {labelOutcome(o)}
                </Button>
              ))}
            </span>
          ) : null}
          <Button className="ml-2" size="sm" type="button" onClick={() => void finishPendingCapture(selectedOutcome || undefined)}>
            Concluir
          </Button>
        </div>
      ) : null}

      <div
        className={cn(
          "grid min-h-0 min-w-0 flex-1 gap-0",
          narrowWorkspace ? "overflow-y-auto" : "overflow-hidden",
        )}
        style={{
          gridTemplateColumns: workspaceGridColumns(studioLayout, narrowWorkspace),
          gridTemplateRows:
            studioLayout.maximized === "video"
              ? "minmax(0,1fr)"
              : narrowWorkspace
                ? studioLayout.collapsedTimeline
                  ? "minmax(240px, auto) minmax(280px, 46vh) minmax(220px, auto)"
                  : "minmax(240px, auto) minmax(280px, 46vh) minmax(220px, auto) 8px minmax(160px, auto)"
                : studioLayout.collapsedTimeline
                  ? "minmax(0,1fr)"
                  : `minmax(0,1fr) 8px ${studioLayout.timelineHeight}px`,
        }}
      >
        {studioLayout.maximized !== "video" ? (
          <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md bg-[#151E2D]">
            {studioLayout.mode === "stats" ? (
              <AnalysisStudioTools
                tenantId={tenantId}
                sessionId={sessionId}
                tags={detail?.tags ?? []}
                videoSourceId={activeVideo?.id}
                events={filterStudioEvents(events.map((ev) => ({
                  id: ev.id,
                  tagId: ev.tagDefinitionId,
                  tagLabel: ev.tagDefinition?.label ?? "Tag",
                  playerId: ev.playerId,
                  playerName: ev.player?.name,
                  outcome: ev.outcome,
                  period: ev.matchPeriod,
                  startMs: ev.startMs,
                  fieldX: ev.fieldX,
                  fieldY: ev.fieldY,
                  fieldZoneKey: ev.fieldZoneKey,
                  destX: "destX" in ev ? (ev as { destX?: number | null }).destX : null,
                  destY: "destY" in ev ? (ev as { destY?: number | null }).destY : null,
                  qualifier: "eventQualifier" in ev ? (ev as { eventQualifier?: string | null }).eventQualifier : null,
                })), { ...eventFilter, outcome: listOutcome || eventFilter.outcome })}
                onChanged={() => void reloadAll()}
                onFilter={setEventFilter}
                onPlay={playEventClip}
                onPlayMany={playMany}
                onPlayClips={playClips}
                metrics={metrics}
              />
            ) : studioLayout.mode === "drawing" ? (
              <div className="h-full min-h-0 space-y-2 overflow-y-auto p-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">Desenho</p>
                <AnalysisTacticalAnnotationBoard value={drawingDoc} onChange={setDrawingDoc} />
                <Button
                  type="button"
                  size="sm"
                  disabled={!sessionVideo}
                  onClick={() => {
                    if (!sessionVideo?.id) return;
                    const videoId = sessionVideo.id;
                    void api.post(`/performance-analysis/sessions/${sessionId}/video-annotations`, {
                      videoSourceId: videoId,
                      startMs: videoTimeMs,
                      endMs: videoTimeMs + 4000,
                      strokes: drawStrokes,
                      vectorJson: drawingDoc,
                      schemaVersion: 1,
                    }).then(() => {
                      if (activeVideoIdRef.current !== videoId) return;
                      setSavedDrawings((current) => [...current, {
                        startMs: videoTimeMs,
                        endMs: videoTimeMs + 4000,
                        vectorJson: drawingDoc,
                        strokes: readAnnotationStrokes(drawStrokes),
                      }]);
                    });
                  }}
                >
                  Salvar desenho
                </Button>
                {streamPath && sessionVideo?.id ? (
                  <AnalysisVideoTelestrationToolbar
                    sessionId={sessionId}
                    videoSourceId={sessionVideo.id}
                    videoRef={videoRef}
                    toolActive={drawToolActive}
                    setToolActive={setDrawToolActive}
                    strokes={drawStrokes}
                    setStrokes={setDrawStrokes}
                    onSaved={() => { void reloadDrawings(); }}
                  />
                ) : null}
              </div>
            ) : (
              <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden p-2.5">
                <section className="min-h-0 flex-1 overflow-y-auto">
                  <button type="button" className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]" onClick={() => setStudioLayout((current) => toggleStudioPanel(current, "tags"))}>Tags / etiquetas</button>
                  {studioLayout.collapsedPanels.tags ? null : (
                  <div className={cn("grid gap-1.5", studioLayout.mode === "codeboard" ? "grid-cols-1" : "grid-cols-2")}>
                    {tagsByGroup.flatMap(([, tags]) => tags).map((tag) => (
                      <Button
                        key={tag.id}
                        type="button"
                        size="sm"
                        variant="outline"
                        className={cn(
                          "h-auto justify-start border-[#344155] bg-[#24364A] text-left text-xs text-[#F1F5F9]",
                          studioLayout.mode === "codeboard" && "min-h-14 text-sm",
                          tag.icon === "size:lg" && "min-h-16",
                          tag.icon === "size:sm" && "min-h-8",
                        )}
                        style={tag.color ? { borderColor: tag.color, backgroundColor: `${tag.color}22` } : undefined}
                        onClick={() => void captureTagStamp(tag, teamSide)}
                        draggable
                        onDragStart={(event) => event.dataTransfer.setData("text/plain", tag.id)}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          const ids = (detail?.tags ?? []).map((item) => item.id);
                          const next = moveItem(ids, ids.indexOf(event.dataTransfer.getData("text/plain")), ids.indexOf(tag.id));
                          void api.post("/performance-analysis/tags/reorder", { tenantId, orderedIds: next });
                        }}
                      >
                        <span className="truncate">{tag.label}</span>
                        {tag.shortcutKey ? <span className="ml-auto text-[10px] opacity-70">{tag.shortcutKey.toUpperCase()}</span> : null}
                      </Button>
                    ))}
                  </div>
                  )}
                  {studioLayout.collapsedPanels.labels ? null : (
                  <div className="mt-2 flex flex-wrap gap-1 border-t border-[#344155] pt-2">
                    {(detail?.tags ?? []).flatMap((tag) => readLabels(tag.qualifiers)).filter((label) => !label.archived).map((label) => {
                      const catalog = (detail?.tags ?? []).flatMap((tag) => readLabels(tag.qualifiers)).filter((item) => !item.archived);
                      const active = splitLabels(selectedQualifier).includes(label.name);
                      return (
                      <Button key={label.id} type="button" size="sm" variant={active ? "default" : "outline"} style={{ borderColor: label.color }} onClick={() => setSelectedQualifier(joinLabels(applyLabelSelection(splitLabels(selectedQualifier), label, catalog)))}>
                        {label.name}
                      </Button>
                      );
                    })}
                    {["certo", "errado"].map((o) => (
                      <Button key={o} type="button" size="sm" variant={selectedOutcome === o ? "default" : "outline"} onClick={() => setSelectedOutcome(o)}>
                        {labelOutcome(o)}
                      </Button>
                    ))}
                  </div>
                  )}
                </section>
                <section className="min-h-0 flex-1 overflow-hidden border-t border-[#344155] pt-2">
                  <button type="button" className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]" onClick={() => setStudioLayout((current) => toggleStudioPanel(current, "players"))}>Atletas</button>
                  {studioLayout.collapsedPanels.players ? null : (
                  <div className="flex h-[calc(100%-1.25rem)] min-h-0 flex-col">
                    <div className="mb-1 flex gap-1">
                      <Button type="button" size="sm" variant={teamSide === "proprio" ? "default" : "outline"} className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setTeamSide("proprio")}>Nosso</Button>
                      <Button type="button" size="sm" variant={teamSide === "adversario" ? "default" : "outline"} className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setTeamSide("adversario")}>Adv.</Button>
                    </div>
                    <Input value={teamSide === "proprio" ? playerSearch : opponentSearch} onChange={(e) => (teamSide === "proprio" ? setPlayerSearch(e.target.value) : setOpponentSearch(e.target.value))} placeholder="Buscar atleta..." className="mb-1 h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" />
                    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                      {(teamSide === "proprio" ? filteredRoster : filteredOpponent).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          title={p.name}
                          className={cn("block w-full truncate rounded px-2 py-1.5 text-left text-xs", (teamSide === "proprio" ? selectedPlayerId : selectedOpponentPlayerId) === p.id ? "bg-[#E2E8F0] text-[#111827]" : "bg-[#243247] text-[#F1F5F9]")}
                          onClick={() => (teamSide === "proprio" ? setSelectedPlayerId(p.id) : setSelectedOpponentPlayerId(p.id))}
                        >
                          <span className="font-semibold">{p.jerseyNumber ?? "—"}</span> {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  )}
                </section>
                <section className="shrink-0">
                  <button type="button" className="w-full rounded-md bg-[#183D31] px-3 py-2 text-sm font-medium text-[#F1F5F9]" onClick={() => setStudioLayout((current) => toggleStudioPanel(current, "pitch"))}>
                    Localização no campo
                  </button>
                  {studioLayout.collapsedPanels.pitch ? null : (
                  <AnalysisPitchMap
                    className="max-w-none w-full"
                    points={events.filter((e) => e.fieldX != null && e.fieldY != null).slice(-12).map((e) => ({
                      eventId: e.id,
                      x: e.fieldX!,
                      y: e.fieldY!,
                      fieldZoneKey: e.fieldZoneKey,
                      label: e.tagDefinition?.label,
                    }))}
                    selectedZone={selectedZone}
                    onPickZone={(zone) => {
                      setSelectedZone(zone);
                      setFieldXY(null);
                    }}
                    onPick={(x, y) => {
                      setFieldXY({ x, y });
                      setSelectedZone(resolvePitchZoneFromXY(x, y));
                    }}
                  />
                  )}
                </section>
              </div>
            )}
          </aside>
        ) : null}
        {studioLayout.maximized !== "video" && !narrowWorkspace ? (
          <div className="cursor-col-resize rounded-sm bg-[#243247]" onPointerDown={(e) => startDrag("left", e)} />
        ) : null}

        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md bg-black">
          <div ref={setVideoToolbarHost} className="shrink-0 empty:hidden" />
          <div className="relative min-h-0 flex-1">
          {youtubeVideoId ? (
            <div ref={youtubeContainerRef} className="h-full w-full" />
          ) : streamPath ? (
            <>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                key={activeVideo?.id}
                ref={videoRef}
                src={streamPath}
                onEnded={() => checkClipEnd(videoTimeMs, () => undefined, true)}
                className="h-full w-full object-contain"
                onTimeUpdate={(e) => {
                  const ms = Math.round(e.currentTarget.currentTime * 1000);
                  setVideoTimeMs(ms);
                  checkClipEnd(ms, () => {
                    e.currentTarget.pause();
                    const end = segmentRef.current?.endMs;
                    if (end != null && ms > end) e.currentTarget.currentTime = end / 1000;
                  });
                }}
                onRateChange={(e) => setPlaybackRate(e.currentTarget.playbackRate)}
              />
              <AnalysisVideoTelestrationCanvas
                videoRef={videoRef}
                toolActive={drawToolActive}
                strokes={drawStrokes}
                setStrokes={setDrawStrokes}
              />
              <AnalysisVideoFrameLayer
                active={studioLayout.mode === "drawing"}
                show={showDrawings}
                videoRef={videoRef}
                toolbarHost={videoToolbarHost}
                value={drawingDoc}
                onChange={setDrawingDoc}
                playback={showDrawings ? annotationPlaybackDocument(savedDrawings.find((item) => videoTimeMs >= item.startMs && videoTimeMs <= (item.endMs ?? item.startMs + 4000)) ?? { vectorJson: null, strokes: [] }) : null}
              />
            </>
          ) : unsupportedExternalUrl ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
              <p className="text-sm text-[#F1F5F9]">Este endereço externo não reproduz dentro do estúdio.</p>
              <a href={activeVideo?.externalUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="text-sm text-violet-300 underline">
                Abrir fora do estúdio
              </a>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1 p-4 text-center">
              <p className="text-sm tracking-wide text-[#F1F5F9]">ÁREA DE VÍDEO</p>
              <p className="text-xs text-[#94A3B8]">Nenhum vídeo vinculado à sessão.</p>
            </div>
          )}
          </div>
          <div className="flex shrink-0 flex-col gap-1 border-t border-[#344155] bg-[#151E2D] p-2">
            <div className="flex flex-wrap items-center justify-center gap-1">
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Voltar 5 segundos" onClick={() => { const cur = captureVideoMs(); if (cur != null) seekVideoMs(Math.max(0, cur - 5000)); }}>−5s</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Clipe anterior" aria-keyshortcuts="ArrowLeft" onClick={previousClip}>Anterior</Button>
              <Button type="button" size="sm" variant="secondary" className="h-8" aria-label="Reproduzir ou pausar" aria-keyshortcuts="Space" onClick={togglePlayPause}><Play className="h-4 w-4" /></Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Próximo clipe" aria-keyshortcuts="ArrowRight" onClick={advanceClip}>Próximo</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Avançar 5 segundos" onClick={() => { const cur = captureVideoMs(); if (cur != null) seekVideoMs(cur + 5000); }}>+5s</Button>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1">
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Reprodução contínua" onClick={clearPlayback}>Contínuo</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Repetir clipe" onClick={() => { if (queueRef.current) queueSeek(queueIndexRef.current); }}>Repetir</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label="Congelar quadro" onClick={freezeSelected}>Congelar quadro</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" aria-label={showDrawings ? "Ocultar desenho" : "Ver desenho"} onClick={() => setShowDrawings((value) => !value)}>{showDrawings ? "Ocultar desenho" : "Ver desenho"}</Button>
              <span className="rounded bg-black px-2 py-1 text-xs text-[#F1F5F9]">{formatClockDisplay(Math.floor(videoTimeMs / 1000))}</span>
              {youtubeVideoId ? <span className="rounded bg-black px-2 py-1 text-[10px] text-amber-100">O corte do YouTube segue o tempo do player.</span> : null}
            </div>
          </div>
        </section>

        {studioLayout.maximized !== "video" && !narrowWorkspace ? (
          <div className="cursor-col-resize rounded-sm bg-[#243247]" onPointerDown={(e) => startDrag("right", e)} />
        ) : null}
        {studioLayout.maximized !== "video" ? (
          <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md bg-[#151E2D] p-2.5">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">Eventos / clipes</p>
            <Input value={eventFilter.text ?? ""} onChange={(e) => setEventFilter((current) => ({ ...current, text: e.target.value }))} placeholder="Buscar evento..." className="mb-2 h-8 border-[#344155] bg-[#243247] text-[#F1F5F9]" />
            <div className="mb-2 flex flex-col gap-1">
              <select value={eventFilter.tagId ?? ""} onChange={(e) => setEventFilter((current) => ({ ...current, tagId: e.target.value }))} className="h-8 w-full rounded border border-[#344155] bg-[#243247] px-2 text-sm text-[#F1F5F9]">
                <option value="">Tag</option>
                {(detail?.tags ?? []).map((tag) => <option key={tag.id} value={tag.id}>{tag.label}</option>)}
              </select>
              <select value={eventFilter.playerId ?? ""} onChange={(e) => setEventFilter((current) => ({ ...current, playerId: e.target.value }))} className="h-8 w-full rounded border border-[#344155] bg-[#243247] px-2 text-sm text-[#F1F5F9]">
                <option value="">Atleta</option>
                {roster.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
              </select>
              <select value={eventFilter.period ?? ""} onChange={(e) => setEventFilter((current) => ({ ...current, period: e.target.value }))} className="h-8 w-full rounded border border-[#344155] bg-[#243247] px-2 text-sm text-[#F1F5F9]">
                <option value="">Período</option>
                <option value="1T">1º tempo</option>
                <option value="2T">2º tempo</option>
              </select>
              <select value={eventFilter.kind ?? "all"} onChange={(e) => setEventFilter((current) => ({ ...current, kind: e.target.value as EventFilter["kind"] }))} className="h-8 w-full rounded border border-[#344155] bg-[#243247] px-2 text-sm text-[#F1F5F9]">
                <option value="all">Tipo</option>
                <option value="shot">Finalização</option>
                <option value="cross">Cruzamento</option>
                <option value="pass">Passe</option>
              </select>
              <select value={eventFilter.qualifier ?? ""} onChange={(e) => setEventFilter((current) => ({ ...current, qualifier: e.target.value }))} className="h-8 w-full rounded border border-[#344155] bg-[#243247] px-2 text-sm text-[#F1F5F9]">
                <option value="">Etiqueta</option>
                {Array.from(new Set((detail?.tags ?? []).flatMap((tag) => readLabels(tag.qualifiers)).filter((label) => !label.archived).map((label) => label.name))).map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <div className="flex gap-1">
                {["", "certo", "errado"].map((outcome) => (
                  <Button key={outcome || "todos"} type="button" size="sm" variant={listOutcome === outcome ? "default" : "outline"} className="h-8 flex-1 border-[#344155] bg-[#243247] text-[#F1F5F9]" onClick={() => setListOutcome(outcome)}>
                    {outcome ? labelOutcome(outcome) : "Todos"}
                  </Button>
                ))}
              </div>
            </div>
            {clipDraft ? (
              <div className="mb-2 space-y-1">
                <div className="flex gap-1">
                  <Input value={clipDraft.startSec} onChange={(e) => setClipDraft({ ...clipDraft, startSec: e.target.value })} className="h-8 text-foreground" />
                  <Input value={clipDraft.endSec} onChange={(e) => setClipDraft({ ...clipDraft, endSec: e.target.value })} className="h-8 text-foreground" />
                </div>
                <div className="flex gap-1">
                  <Button type="button" size="sm" onClick={() => void saveClipDraft()}>Salvar clipe</Button>
                  {clipDraft.clipId || openedClipIdRef.current ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => { openedClipIdRef.current = null; setClipDraft({ ...clipDraft, clipId: undefined }); }}>Novo clipe</Button>
                  ) : null}
                  <Button type="button" size="sm" variant="outline" onClick={() => { openedClipIdRef.current = null; setClipDraft(null); clearPlayback(); }}>Cancelar</Button>
                </div>
              </div>
            ) : null}
            {clipMessage ? <p className="text-[10px] text-amber-200">{clipMessage}</p> : null}
            <div className="min-h-0 flex-1 overflow-y-auto">
            {tagsByGroup.map(([group, tags]) => {
              const rows = filterStudioEvents(
                events.map((ev) => ({
                  id: ev.id,
                  tagId: ev.tagDefinitionId,
                  tagLabel: ev.tagDefinition?.label ?? "",
                  playerId: ev.playerId,
                  playerName: ev.player?.name,
                  outcome: ev.outcome,
                  period: ev.matchPeriod,
                  qualifier: "eventQualifier" in ev ? (ev as { eventQualifier?: string | null }).eventQualifier : null,
                  startMs: ev.startMs,
                  fieldX: ev.fieldX,
                  fieldY: ev.fieldY,
                })),
                { ...eventFilter, outcome: listOutcome || eventFilter.outcome },
              ).filter((ev) => tags.some((tag) => tag.id === ev.tagId));
              if (!rows.length) return null;
              return (
                <div key={group} className="mb-2">
                  <p className="text-xs font-medium">{group} ({rows.length})</p>
                  {rows.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      className="block w-full truncate rounded px-1 py-1 text-left text-xs hover:bg-white/5"
                      onClick={() => playEventClip(ev.id)}
                    >
                      {ev.tagLabel} · {formatClockDisplay(Math.floor(ev.startMs / 1000))}
                    </button>
                  ))}
                </div>
              );
            })}
            </div>
          </aside>
        ) : null}

        {!studioLayout.collapsedTimeline && studioLayout.maximized !== "video" ? (
          <div className="col-span-full cursor-row-resize rounded-sm bg-[#243247]" onPointerDown={(e) => startDrag("timeline", e)} />
        ) : null}
        {!studioLayout.collapsedTimeline && studioLayout.maximized !== "video" ? (
          <div className="col-span-full min-h-0 overflow-auto rounded-md bg-[#151E2D] p-2.5">
            <div className="mb-1 flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">Timeline</p>
              <Button type="button" size="sm" variant="ghost" className="h-7 text-[#F1F5F9]" aria-label="Diminuir zoom da timeline" onClick={() => setStudioLayout((current) => ({ ...current, timelineZoom: Math.max(1, current.timelineZoom - 0.5) }))}>−</Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 text-[#F1F5F9]" aria-label="Aumentar zoom da timeline" onClick={() => setStudioLayout((current) => ({ ...current, timelineZoom: Math.min(4, current.timelineZoom + 0.5) }))}>+</Button>
              {studioLayout.timelineZoom > 1 ? (
                <>
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-[#F1F5F9]" aria-label="Janela anterior da timeline" disabled={timelineOriginMs <= 0} onClick={() => setTimelineOrigin((current) => Math.max(0, current - timelineSpanMs * 0.5))}>Janela −</Button>
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-[#F1F5F9]" aria-label="Próxima janela da timeline" disabled={timelineOriginMs >= timelineMaxOrigin - 1} onClick={() => setTimelineOrigin((current) => Math.min(timelineMaxOrigin, current + timelineSpanMs * 0.5))}>Janela +</Button>
                </>
              ) : null}
            </div>
            {tagsByGroup.map(([group, tags]) => {
              const span = timelineSpanMs;
              const origin = timelineOriginMs;
              return (
                <div key={group} className="mb-1 grid h-6 grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
                  <span className="truncate text-[10px] text-[#94A3B8]">{group}</span>
                  <div className="relative h-full overflow-hidden rounded bg-[#243247]">
                  {filterStudioEvents(
                    events.map((ev) => ({
                      id: ev.id,
                      tagId: ev.tagDefinitionId,
                      tagLabel: ev.tagDefinition?.label ?? "",
                      startMs: ev.startMs,
                      playerId: ev.playerId,
                      outcome: ev.outcome,
                      period: ev.matchPeriod,
                      qualifier: "eventQualifier" in ev ? (ev as { eventQualifier?: string | null }).eventQualifier : null,
                    })),
                    { ...eventFilter, outcome: listOutcome || eventFilter.outcome },
                  ).filter((ev) => tags.some((tag) => tag.id === ev.tagId)).map((ev) => {
                    const selected = selectedEventId === ev.id && clipDraft?.eventId === ev.id;
                    const start = selected ? Number(clipDraft?.startSec ?? 0) * 1000 : ev.startMs;
                    const end = selected ? Number(clipDraft?.endSec ?? 0) * 1000 : ev.startMs;
                    const left = `${((start - origin) / span) * 100}%`;
                    const width = selected ? `max(8px, ${(Math.max(end - start, 1) / span) * 100}%)` : "2.5rem";
                    return (
                    <button
                      key={ev.id}
                      type="button"
                      className={cn("absolute top-1 h-4 rounded", selected && "ring-2 ring-amber-200")}
                      style={{
                        left,
                        width,
                        background: detail?.tags.find((tag) => tag.id === ev.tagId)?.color || "#7c3aed",
                      }}
                      onClick={() => playEventClip(ev.id)}
                    >
                      {selected ? (
                        <>
                        <span
                          className="absolute left-0 top-0 h-full w-2 cursor-ew-resize bg-white"
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            const track = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
                            const move = (ev: PointerEvent) => {
                              if (!track || !clipDraft) return;
                              const ms = pointerToTimelineMs({ clientX: ev.clientX, trackLeft: track.left, trackWidth: track.width, spanMs: span }) + origin;
                              const next = applyHandleDrag({ startMs: Number(clipDraft.startSec) * 1000, endMs: Number(clipDraft.endSec) * 1000 }, "start", ms, activeVideo?.durationMs);
                              if (!("error" in next)) setClipDraft({ ...clipDraft, startSec: String(next.startMs / 1000) });
                            };
                            const up = () => {
                              window.removeEventListener("pointermove", move);
                              window.removeEventListener("pointerup", up);
                            };
                            window.addEventListener("pointermove", move);
                            window.addEventListener("pointerup", up);
                          }}
                        />
                        <span
                          className="absolute right-0 top-0 h-full w-2 cursor-ew-resize bg-white"
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            const track = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
                            const move = (ev: PointerEvent) => {
                              if (!track || !clipDraft) return;
                              const ms = pointerToTimelineMs({ clientX: ev.clientX, trackLeft: track.left, trackWidth: track.width, spanMs: span }) + origin;
                              const next = applyHandleDrag({ startMs: Number(clipDraft.startSec) * 1000, endMs: Number(clipDraft.endSec) * 1000 }, "end", ms, activeVideo?.durationMs);
                              if (!("error" in next)) setClipDraft({ ...clipDraft, endSec: String(next.endMs / 1000) });
                            };
                            const up = () => {
                              window.removeEventListener("pointermove", move);
                              window.removeEventListener("pointerup", up);
                            };
                            window.addEventListener("pointermove", move);
                            window.addEventListener("pointerup", up);
                          }}
                        />
                        </>
                      ) : null}
                    </button>
                    );
                  })}
                  <span className="absolute top-0 z-10 h-full w-0.5 bg-[#FBBF24]" style={{ left: `${((videoTimeMs - origin) / span) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* STUDIO_END */}
      {activeVideo?.id ? (
        <AnalysisTacticalDrawDialog
          open={drawOpen}
          onOpenChange={setDrawOpen}
          sessionId={sessionId}
          videoSourceId={activeVideo.id}
          startMs={drawEvent?.startMs ?? captureVideoMs() ?? 0}
          analysisEventId={drawEvent?.id ?? null}
          annotationId={drawEvent ? eventAnnotationIds[drawEvent.id] : null}
          onSaved={async () => {
            const videoId = activeVideo.id;
            if (drawEvent) {
              const eventId = drawEvent.id;
              const { data } = await api.get(`/performance-analysis/events/${eventId}/video-annotation`);
              if (activeVideoIdRef.current !== videoId) return;
              if (data && typeof data === "object" && "id" in data) {
                setEventAnnotationIds((m) => ({ ...m, [eventId]: String((data as { id: string }).id) }));
              }
            }
            if (activeVideoIdRef.current !== videoId) return;
            await reloadDrawings();
          }}
        />
      ) : null}

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Zerar relógio?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void clockCmd({ action: "reset" });
                setResetOpen(false);
              }}
            >
              Zerar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function formatClockDisplay(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function NativeSelectPlaybackRate({
  value,
  onChange,
}: {
  value: number;
  onChange: (rate: number) => void;
}) {
  return (
    <select
      className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
        <option key={r} value={r}>
          {r}×
        </option>
      ))}
    </select>
  );
}

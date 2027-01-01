"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModalNativeSelect } from "@/components/ui/modal-native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { CompetitionItem, CompetitionSettings, useTvCompetitions } from "@/components/boston-tv/CompetitionControls";
import { useAuth } from "@/context/AuthContext";
import {
  BostonTvEnabledChannelSelect,
  formatIptvChannelLabel,
  type IptvChannelOption,
} from "@/components/boston-tv/BostonTvEnabledChannelSelect";
import { BostonTvVmixChannelSelect } from "@/components/boston-tv/BostonTvVmixChannelSelect";
import { formatVmixChannelLabel } from "@/components/boston-tv/BostonTvVmixPanel";
import { BostonTvCollapsibleSection } from "@/components/boston-tv/BostonTvCollapsibleSection";
import { setStoredBostonTvTenantId } from "@/lib/boston-tv-tenant-storage";
import { BcgTvS3FilePicker } from "@/components/boston-tv/BcgTvS3FilePicker";
import {
  BOSTON_TV_ORIENTATION_OPTIONS,
  normalizeBostonTvDisplayOrientation,
} from "@/lib/boston-tv-display-orientation";
import type { MediaItem } from "@/lib/media-placeholders";
import {
  buildMediaDisplayNameLookup,
  mediaFileContentLabel,
} from "@/lib/media-display-label";
import { playbackModeLabel } from "@/lib/boston-tv-playback";

type Item = {
  id: string;
  contentType: string;
  url: string;
  durationSeconds: number | null;
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
  sortOrder: number;
};

type Playlist = {
  id: string;
  name: string;
  tenantId: string;
  displayOrientation?: string;
  repeatContinuously?: boolean;
  items: Item[];
};

const PLAYBACK_OPTIONS = [
  { value: "once", label: "Reproduzir uma vez" },
  { value: "count", label: "Repetir quantidade de vezes" },
  { value: "duration", label: "Repetir durante determinado tempo" },
  { value: "infinite", label: "Loop infinito" },
];

function playbackPayload(mode: string, count: string, duration: string) {
  if (mode === "count") {
    return { playbackMode: "count", repeatCount: Math.min(999, Math.max(1, parseInt(count, 10) || 2)) };
  }
  if (mode === "duration") {
    return {
      playbackMode: "duration",
      repeatDurationSeconds: Math.min(86400, Math.max(1, parseInt(duration, 10) || 60)),
    };
  }
  if (mode === "infinite") return { playbackMode: "infinite" };
  return { playbackMode: "once" };
}

const TYPE_LABEL: Record<string, string> = {
  competition_center: "Central de Competições",
  image_url: "Imagem",
  video_url: "Vídeo (arquivo)",
  youtube_video: "YouTube (URL)",
  iptv_stream: "Canal IPTV (ao vivo)",
  vmix_stream: "Fonte vMix — stream (HTTP)",
  ndi_stream: "Fonte vMix — NDI (baixa latência)",
};

const TYPE_OPTIONS = [
  { value: "competition_center", label: TYPE_LABEL.competition_center },
  { value: "image_url", label: TYPE_LABEL.image_url },
  { value: "video_url", label: TYPE_LABEL.video_url },
  { value: "youtube_video", label: TYPE_LABEL.youtube_video },
  { value: "vmix_stream", label: "Fonte vMix" },
  { value: "iptv_stream", label: TYPE_LABEL.iptv_stream },
];

function isVmixPlaylistType(ty: string): boolean {
  return ty === "vmix_stream" || ty === "ndi_stream";
}

function extractYoutubeId(url: string): string | null {
  const v = /[?&]v=([^&]+)/.exec(url);
  if (v?.[1]) return v[1];
  const be = /youtu\.be\/([^?]+)/.exec(url);
  if (be?.[1]) return be[1];
  return null;
}

function formatItemContent(
  item: Item,
  liveByStream: Map<string, string>,
  mediaNames: Map<string, string>,
): string {
  if (item.contentType === "iptv_stream") {
    return liveByStream.get(item.url) ?? "Canal IPTV ao vivo";
  }
  if (item.contentType === "vmix_stream") {
    return liveByStream.get(item.url) ?? "Fonte vMix (stream)";
  }
  if (item.contentType === "ndi_stream") {
    return liveByStream.get(item.url) ?? `NDI — ${item.url}`;
  }
  if (item.contentType === "youtube_video") {
    const yid = extractYoutubeId(item.url);
    return yid ? `YouTube — ${yid}` : "YouTube";
  }
  if (item.contentType === "image_url") {
    return mediaFileContentLabel(item.url, mediaNames, "Imagem");
  }
  if (item.contentType === "video_url") {
    return mediaFileContentLabel(item.url, mediaNames, "Vídeo");
  }
  return item.url;
}

export default function EditBostonTvPlaylistPage() {
  const params = useParams();
  const { canAccessModule, loading: authLoading } = useAuth();
  const id = params.id as string;
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const competitionList = useTvCompetitions(playlist?.tenantId);
  const [ty, setTy] = useState<string>("image_url");
  const [urlIn, setUrlIn] = useState("");
  const [durIn, setDurIn] = useState("15");
  const [playMode, setPlayMode] = useState("once");
  const [playCount, setPlayCount] = useState("2");
  const [playFor, setPlayFor] = useState("60");
  const [iptvChannelId, setIptvChannelId] = useState("");
  const [vmixChannelId, setVmixChannelId] = useState("");
  const [liveByStream, setLiveByStream] = useState<Map<string, string>>(new Map());
  const [mediaNames, setMediaNames] = useState<Map<string, string>>(new Map());
  const [addOpen, setAddOpen] = useState(true);
  const [itemsOpen, setItemsOpen] = useState(true);
  const [removeItemId, setRemoveItemId] = useState<string | null>(null);
  const [removingItem, setRemovingItem] = useState(false);

  const [editItem, setEditItem] = useState<Item | null>(null);
  const [editTy, setEditTy] = useState("image_url");
  const [editUrlIn, setEditUrlIn] = useState("");
  const [editDurIn, setEditDurIn] = useState("15");
  const [editPlayMode, setEditPlayMode] = useState("once");
  const [editPlayCount, setEditPlayCount] = useState("2");
  const [editPlayFor, setEditPlayFor] = useState("60");
  const [savingRepeat, setSavingRepeat] = useState(false);
  const [editIptvChannelId, setEditIptvChannelId] = useState("");
  const [editVmixChannelId, setEditVmixChannelId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [savingOrientation, setSavingOrientation] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const showFeedback = (message: string, title = "Atenção") => {
    setFeedback({ title, message });
  };

  const loadLiveLabels = useCallback(async (tenantId: string) => {
    try {
      const [iptvRes, vmixRes] = await Promise.all([
        api.get<{ items: (IptvChannelOption & { streamUrl: string })[] }>(
          `/boston-tv/iptv/channels?tenantId=${encodeURIComponent(tenantId)}&enabledOnly=1&limit=500`,
        ),
        api.get<{ items: { id: string; name: string; streamUrl: string }[] }>(
          `/boston-tv/vmix/channels?tenantId=${encodeURIComponent(tenantId)}&enabledOnly=1`,
        ),
      ]);
      const map = new Map<string, string>();
      for (const ch of iptvRes.data?.items ?? []) {
        if (ch.streamUrl) map.set(ch.streamUrl, formatIptvChannelLabel(ch));
      }
      for (const ch of vmixRes.data?.items ?? []) {
        if (ch.streamUrl) map.set(ch.streamUrl, formatVmixChannelLabel(ch));
        const ndi = (ch as { ndiSourceName?: string | null }).ndiSourceName;
        if (ndi) map.set(ndi, formatVmixChannelLabel(ch));
      }
      setLiveByStream(map);
    } catch {
      setLiveByStream(new Map());
    }
  }, []);

  const loadMediaNames = useCallback(async () => {
    try {
      const res = await fetch("/api/media?all=1", { credentials: "include", cache: "no-store" });
      const data = res.ok
        ? ((await res.json()) as { items: MediaItem[] })
        : { items: [] as MediaItem[] };
      setMediaNames(buildMediaDisplayNameLookup(data.items ?? []));
    } catch {
      setMediaNames(new Map());
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Playlist>(`/boston-tv/playlists/${id}`);
      setPlaylist(data ?? null);
      setErr(null);
      await loadMediaNames();
    } catch (e) {
      setPlaylist(null);
      setErr(e instanceof Error ? e.message : "Erro ao carregar");
    } finally {
      setLoading(false);
    }
  }, [id, loadMediaNames]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (playlist?.tenantId) void loadLiveLabels(playlist.tenantId);
  }, [playlist?.tenantId, loadLiveLabels]);

  useEffect(() => {
    if (playlist?.tenantId) setStoredBostonTvTenantId(playlist.tenantId);
  }, [playlist?.tenantId]);

  const saveDisplayOrientation = async (value: string) => {
    if (!playlist || savingOrientation) return;
    const orientation = normalizeBostonTvDisplayOrientation(value);
    setSavingOrientation(true);
    try {
      await api.patch(`/boston-tv/playlists/${id}`, { displayOrientation: orientation });
      setPlaylist((prev) =>
        prev ? { ...prev, displayOrientation: orientation } : prev,
      );
    } catch (e) {
      showFeedback(
        e instanceof Error ? e.message : "Não foi possível salvar o modo de exibição.",
        "Erro",
      );
    } finally {
      setSavingOrientation(false);
    }
  };

  const saveRepeat = async (checked: boolean) => {
    if (!playlist || savingRepeat) return;
    setSavingRepeat(true);
    try {
      await api.patch(`/boston-tv/playlists/${id}`, { repeatContinuously: checked });
      setPlaylist((prev) => (prev ? { ...prev, repeatContinuously: checked } : prev));
    } catch (e) {
      showFeedback(
        e instanceof Error ? e.message : "Não foi possível salvar a repetição da playlist.",
        "Erro",
      );
    } finally {
      setSavingRepeat(false);
    }
  };

  const addItem = async () => {
    if (!playlist) return;
    let url = urlIn.trim();
    let durationSeconds: number | undefined;

    if (ty === "competition_center") {
      if (!url.split("|")[0]) return showFeedback("Selecione a competição.");
      durationSeconds = Number(durIn);
    } else if (ty === "iptv_stream") {
      if (!iptvChannelId) return;
      const { data: list } = await api.get<{ items: { id: string; streamUrl: string }[] }>(
        `/boston-tv/iptv/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1&limit=200`,
      );
      const found = list?.items?.find((c) => c.id === iptvChannelId);
      if (!found) {
        showFeedback("Canal não encontrado ou não liberado.");
        return;
      }
      url = found.streamUrl;
      durationSeconds = Math.max(60, parseInt(durIn, 10) || 3600);
    } else if (isVmixPlaylistType(ty)) {
      if (!vmixChannelId) return;
      const { data: list } = await api.get<{
        items: { id: string; streamUrl: string; deliveryType?: string; ndiSourceName?: string | null }[];
      }>(
        `/boston-tv/vmix/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1`,
      );
      const found = list?.items?.find((c) => c.id === vmixChannelId);
      if (!found) {
        showFeedback("Fonte vMix não encontrada.");
        return;
      }
      if (found.deliveryType === "ndi" && found.ndiSourceName) {
        await api.post(`/boston-tv/playlists/${id}/items`, {
          contentType: "ndi_stream",
          url: found.ndiSourceName,
          durationSeconds: Math.max(60, parseInt(durIn, 10) || 3600),
          ...playbackPayload(playMode, playCount, playFor),
        });
        setVmixChannelId("");
        await load();
        return;
      }
      url = found.streamUrl;
      durationSeconds = Math.max(60, parseInt(durIn, 10) || 3600);
    } else {
      if (!url) return;
      if (ty === "image_url") {
        durationSeconds = Math.max(5, parseInt(durIn, 10) || 15);
      } else if (ty === "youtube_video" && durIn.trim()) {
        durationSeconds = Math.max(30, parseInt(durIn, 10) || 480);
      }
    }

    await api.post(`/boston-tv/playlists/${id}/items`, {
      contentType: ty,
      url,
      durationSeconds,
      ...playbackPayload(playMode, playCount, playFor),
    });
    setUrlIn("");
    setIptvChannelId("");
    await load();
  };

  const removeItem = async () => {
    if (!removeItemId) return;
    setRemovingItem(true);
    try {
      await api.delete(`/boston-tv/playlists/${id}/items/${removeItemId}`);
      setRemoveItemId(null);
      await load();
    } finally {
      setRemovingItem(false);
    }
  };

  const openEditItem = async (item: Item) => {
    setEditItem(item);
    setEditTy(item.contentType);
    setEditDurIn(String(item.durationSeconds ?? (item.contentType === "image_url" ? 15 : 3600)));
    setEditPlayMode(item.playbackMode || "once");
    setEditPlayCount(String(item.repeatCount ?? 2));
    setEditPlayFor(String(item.repeatDurationSeconds ?? 60));
    setEditUrlIn(
      item.contentType === "iptv_stream" || isVmixPlaylistType(item.contentType) ? "" : item.url,
    );
    setEditIptvChannelId("");
    setEditVmixChannelId("");

    if (item.contentType === "iptv_stream" && playlist?.tenantId) {
      try {
        const { data: list } = await api.get<{ items: { id: string; streamUrl: string }[] }>(
          `/boston-tv/iptv/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1&limit=500`,
        );
        const found = list?.items?.find((c) => c.streamUrl === item.url);
        if (found) setEditIptvChannelId(found.id);
      } catch {
        /* ignore */
      }
    }

    if (isVmixPlaylistType(item.contentType) && playlist?.tenantId) {
      try {
        const { data: list } = await api.get<{
          items: { id: string; streamUrl: string; ndiSourceName?: string | null }[];
        }>(
          `/boston-tv/vmix/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1`,
        );
        const found = list?.items?.find(
          (c) =>
            c.streamUrl === item.url ||
            (item.contentType === "ndi_stream" && c.ndiSourceName === item.url),
        );
        if (found) setEditVmixChannelId(found.id);
      } catch {
        /* ignore */
      }
    }
  };

  const saveEditItem = async () => {
    if (!editItem || !playlist) return;
    setSavingEdit(true);
    try {
      let url = editUrlIn.trim();
      let durationSeconds: number | null | undefined;

      if (editTy === "competition_center") {
        if (!url.split("|")[0]) return showFeedback("Selecione a competição.");
        durationSeconds = Number(editDurIn);
      } else if (editTy === "iptv_stream") {
        if (!editIptvChannelId) return;
        const { data: list } = await api.get<{ items: { id: string; streamUrl: string }[] }>(
          `/boston-tv/iptv/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1&limit=200`,
        );
        const found = list?.items?.find((c) => c.id === editIptvChannelId);
        if (!found) {
          showFeedback("Canal não encontrado ou não liberado.");
          return;
        }
        url = found.streamUrl;
        durationSeconds = Math.max(60, parseInt(editDurIn, 10) || 3600);
      } else if (isVmixPlaylistType(editTy)) {
        if (!editVmixChannelId) return;
        const { data: list } = await api.get<{
          items: { id: string; streamUrl: string; deliveryType?: string; ndiSourceName?: string | null }[];
        }>(
          `/boston-tv/vmix/channels?tenantId=${encodeURIComponent(playlist.tenantId)}&enabledOnly=1`,
        );
        const found = list?.items?.find((c) => c.id === editVmixChannelId);
        if (!found) {
          showFeedback("Fonte vMix não encontrada.");
          return;
        }
        if (found.deliveryType === "ndi" && found.ndiSourceName) {
          await api.patch(`/boston-tv/playlists/${id}/items/${editItem.id}`, {
            contentType: "ndi_stream",
            url: found.ndiSourceName,
            durationSeconds: Math.max(60, parseInt(editDurIn, 10) || 3600),
            ...playbackPayload(editPlayMode, editPlayCount, editPlayFor),
          });
          setEditItem(null);
          await load();
          return;
        }
        url = found.streamUrl;
        durationSeconds = Math.max(60, parseInt(editDurIn, 10) || 3600);
      } else {
        if (!url) return;
        if (editTy === "image_url") {
          durationSeconds = Math.max(5, parseInt(editDurIn, 10) || 15);
        } else if (editTy === "youtube_video") {
          durationSeconds = editDurIn.trim()
            ? Math.max(30, parseInt(editDurIn, 10) || 480)
            : null;
        } else {
          durationSeconds = null;
        }
      }

      await api.patch(`/boston-tv/playlists/${id}/items/${editItem.id}`, {
        contentType: editTy,
        url,
        durationSeconds,
        ...playbackPayload(editPlayMode, editPlayCount, editPlayFor),
      });
      setEditItem(null);
      await load();
    } finally {
      setSavingEdit(false);
    }
  };

  const sortedItems = useMemo(
    () =>
      [...(playlist?.items ?? [])].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
    [playlist?.items],
  );

  const moveItem = useCallback(
    async (itemId: string, direction: "up" | "down") => {
      const index = sortedItems.findIndex((i) => i.id === itemId);
      if (index < 0) return;
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= sortedItems.length) return;

      const current = sortedItems[index];
      const target = sortedItems[targetIndex];
      setReordering(true);
      try {
        await Promise.all([
          api.patch(`/boston-tv/playlists/${id}/items/${current.id}`, {
            sortOrder: target.sortOrder,
          }),
          api.patch(`/boston-tv/playlists/${id}/items/${target.id}`, {
            sortOrder: current.sortOrder,
          }),
        ]);
        await load();
      } finally {
        setReordering(false);
      }
    },
    [sortedItems, id, load],
  );

  if (!canAccessModule("boston_tv") && !authLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
        <p>Você não tem acesso ao módulo BCG TV.</p>
        <Link href="/dashboard">
          <Button variant="link" className="mt-2">
            Voltar ao dashboard
          </Button>
        </Link>
      </div>
    );
  }

  if (loading && !playlist) {
    return (
      <div className="py-8 text-muted-foreground text-sm">Carregando playlist…</div>
    );
  }

  if (err || !playlist) {
    return (
      <div className="space-y-4">
        <p className="text-destructive text-sm">{err ?? "Playlist não encontrada"}</p>
        <Link href="/dashboard/marketing/boston-tv">
          <Button variant="outline" size="sm">
            Voltar
          </Button>
        </Link>
      </div>
    );
  }

  const items = sortedItems;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/dashboard/marketing/boston-tv">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex-1 space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">{playlist.name}</h1>
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <Label htmlFor="display-orientation">Exibição na TV</Label>
            <ModalNativeSelect
              id="display-orientation"
              value={normalizeBostonTvDisplayOrientation(playlist.displayOrientation)}
              onChange={(v) => void saveDisplayOrientation(v)}
              placeholder="Modo de exibição"
              options={[...BOSTON_TV_ORIENTATION_OPTIONS]}
              disabled={savingOrientation}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox
              checked={playlist.repeatContinuously !== false}
              disabled={savingRepeat}
              onCheckedChange={(value) => void saveRepeat(value === true)}
            />
            Repetir playlist continuamente
          </label>
        </div>
      </div>

      <BostonTvCollapsibleSection
        title="Adicionar item"
        open={addOpen}
        onOpenChange={setAddOpen}
      >
          <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2 min-w-[200px]">
            <Label>Tipo</Label>
            <ModalNativeSelect
              value={ty}
              onChange={(v) => {
                setTy(v);
                if (v === "competition_center") { setDurIn("120"); setPlayMode("once"); }
                setUrlIn("");
                if (v === "iptv_stream" || isVmixPlaylistType(v)) setDurIn("3600");
                if (v === "image_url") setDurIn("15");
              }}
              placeholder="Tipo de conteúdo"
              options={TYPE_OPTIONS}
            />
          </div>
          <div className="space-y-2 min-w-[220px]">
            <Label>Reprodução</Label>
            <ModalNativeSelect
              value={playMode}
              onChange={setPlayMode}
              placeholder="Reprodução"
              options={PLAYBACK_OPTIONS}
            />
          </div>
          {playMode === "count" ? (
            <div className="space-y-2 w-32">
              <Label>Quantidade</Label>
              <Input
                type="number"
                min={1}
                max={999}
                value={playCount}
                onChange={(e) => setPlayCount(e.target.value)}
                className="text-foreground"
              />
            </div>
          ) : null}
          {playMode === "duration" ? (
            <div className="space-y-2 w-40">
              <Label>Tempo (segundos)</Label>
              <Input
                type="number"
                min={1}
                max={86400}
                value={playFor}
                onChange={(e) => setPlayFor(e.target.value)}
                className="text-foreground"
              />
            </div>
          ) : null}
          {ty === "image_url" || ty === "youtube_video" || ty === "iptv_stream" || isVmixPlaylistType(ty) ? (
            <div className="space-y-2 w-40">
              <Label>
                {ty === "image_url"
                  ? "Segundos na tela"
                  : ty === "iptv_stream" || isVmixPlaylistType(ty)
                    ? "Segundos no ar"
                    : "Tempo até próximo (s)"}
              </Label>
              <Input
                type="number"
                min={ty === "image_url" ? 5 : ty === "iptv_stream" || isVmixPlaylistType(ty) ? 60 : 30}
                value={durIn}
                onChange={(e) => setDurIn(e.target.value)}
                className="text-foreground"
              />
            </div>
          ) : null}
          {ty === "competition_center" ? (
            <CompetitionSettings value={urlIn} change={setUrlIn} duration={durIn} setDuration={setDurIn} list={competitionList} />
          ) : ty === "iptv_stream" ? (
            <div className="w-full sm:flex-1 min-w-[240px]">
              <BostonTvEnabledChannelSelect
                tenantId={playlist.tenantId}
                value={iptvChannelId}
                onChange={setIptvChannelId}
              />
            </div>
          ) : isVmixPlaylistType(ty) ? (
            <div className="w-full sm:flex-1 min-w-[240px]">
              <BostonTvVmixChannelSelect
                tenantId={playlist.tenantId}
                value={vmixChannelId}
                onChange={setVmixChannelId}
              />
            </div>
          ) : ty === "image_url" ? (
            <div className="w-full min-w-[280px] flex-1">
              <BcgTvS3FilePicker tenantId={playlist.tenantId} kind="image" value={urlIn} onChange={setUrlIn} />
            </div>
          ) : ty === "video_url" ? (
            <div className="w-full min-w-[280px] flex-1">
              <BcgTvS3FilePicker tenantId={playlist.tenantId} kind="video" value={urlIn} onChange={setUrlIn} />
            </div>
          ) : (
          <div className="space-y-2 flex-1 min-w-[240px]">
            <Label>URL do YouTube</Label>
            <Input
              value={urlIn}
              onChange={(e) => setUrlIn(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="text-foreground"
            />
          </div>
          )}
          <Button type="button" onClick={() => void addItem().catch(e => showFeedback(e.message || "Confira os dados e tente novamente."))} className="shrink-0 w-full sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            Incluir
          </Button>
          </div>
          </div>
      </BostonTvCollapsibleSection>

      <BostonTvCollapsibleSection
        title={`Itens (${items.length})`}
        open={itemsOpen}
        onOpenChange={setItemsOpen}
      >
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum item ainda.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Ordem</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Conteúdo</TableHead>
                  <TableHead>Duração</TableHead>
                  <TableHead>Reprodução</TableHead>
                  <TableHead className="w-36" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it, index) => (
                  <TableRow key={it.id}>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={reordering || index === 0}
                          onClick={() => void moveItem(it.id, "up")}
                          aria-label="Subir"
                        >
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={reordering || index === items.length - 1}
                          onClick={() => void moveItem(it.id, "down")}
                          aria-label="Descer"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{TYPE_LABEL[it.contentType] ?? it.contentType}</TableCell>
                    <TableCell className="max-w-[360px] truncate text-sm text-foreground">
                      {it.contentType === "competition_center"
                        ? <CompetitionItem key={it.url} value={it.url} itemId={it.id} options={competitionList.options} />
                        : formatItemContent(it, liveByStream, mediaNames)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {it.durationSeconds != null ? `${it.durationSeconds}s` : "—"}
                    </TableCell>
                    <TableCell className="text-sm">{playbackModeLabel(it)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => void openEditItem(it)}
                          aria-label="Editar"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setRemoveItemId(it.id)}
                          aria-label="Remover"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </BostonTvCollapsibleSection>

      <AlertDialog open={!!removeItemId} onOpenChange={(open) => !open && setRemoveItemId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover este item?</AlertDialogTitle>
            <AlertDialogDescription>
              O item sai da playlist. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingItem}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={removingItem}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void removeItem()}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!editItem} onOpenChange={(open) => !open && setEditItem(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar item da playlist</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Tipo</Label>
              <ModalNativeSelect
                value={editTy}
                onChange={(v) => {
                  setEditTy(v);
                  if (v !== editTy) setEditUrlIn("");
                  if (v === "competition_center") { setEditDurIn("120"); setEditPlayMode("once"); }
                  if (v === "iptv_stream" || isVmixPlaylistType(v)) setEditDurIn("3600");
                  if (v === "image_url") setEditDurIn("15");
                }}
                placeholder="Tipo de conteúdo"
                options={TYPE_OPTIONS}
              />
            </div>
            <div className="space-y-2">
              <Label>Reprodução</Label>
              <ModalNativeSelect
                value={editPlayMode}
                onChange={setEditPlayMode}
                placeholder="Reprodução"
                options={PLAYBACK_OPTIONS}
              />
            </div>
            {editPlayMode === "count" ? (
              <div className="space-y-2">
                <Label>Quantidade</Label>
                <Input
                  type="number"
                  min={1}
                  max={999}
                  value={editPlayCount}
                  onChange={(e) => setEditPlayCount(e.target.value)}
                  className="text-foreground"
                />
              </div>
            ) : null}
            {editPlayMode === "duration" ? (
              <div className="space-y-2">
                <Label>Tempo (segundos)</Label>
                <Input
                  type="number"
                  min={1}
                  max={86400}
                  value={editPlayFor}
                  onChange={(e) => setEditPlayFor(e.target.value)}
                  className="text-foreground"
                />
              </div>
            ) : null}
            {editTy === "image_url" || editTy === "youtube_video" || editTy === "iptv_stream" || isVmixPlaylistType(editTy) ? (
              <div className="space-y-2">
                <Label>
                  {editTy === "image_url"
                    ? "Segundos na tela"
                    : editTy === "iptv_stream" || isVmixPlaylistType(editTy)
                      ? "Segundos no ar"
                      : "Tempo até próximo (s)"}
                </Label>
                <Input
                  type="number"
                  min={editTy === "image_url" ? 5 : editTy === "iptv_stream" || isVmixPlaylistType(editTy) ? 60 : 30}
                  value={editDurIn}
                  onChange={(e) => setEditDurIn(e.target.value)}
                  className="text-foreground"
                />
              </div>
            ) : null}
            {editTy === "competition_center" ? (
              <CompetitionSettings value={editUrlIn} change={setEditUrlIn} duration={editDurIn} setDuration={setEditDurIn} list={competitionList} />
            ) : editTy === "iptv_stream" ? (
              <BostonTvEnabledChannelSelect
                tenantId={playlist.tenantId}
                value={editIptvChannelId}
                onChange={setEditIptvChannelId}
              />
            ) : isVmixPlaylistType(editTy) ? (
              <BostonTvVmixChannelSelect
                tenantId={playlist.tenantId}
                value={editVmixChannelId}
                onChange={setEditVmixChannelId}
              />
            ) : editTy === "image_url" ? (
              <BcgTvS3FilePicker tenantId={playlist.tenantId} kind="image" value={editUrlIn} onChange={setEditUrlIn} />
            ) : editTy === "video_url" ? (
              <BcgTvS3FilePicker tenantId={playlist.tenantId} kind="video" value={editUrlIn} onChange={setEditUrlIn} />
            ) : (
              <div className="space-y-2">
                <Label>URL do YouTube</Label>
                <Input
                  value={editUrlIn}
                  onChange={(e) => setEditUrlIn(e.target.value)}
                  className="text-foreground"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditItem(null)} disabled={savingEdit}>
              Cancelar
            </Button>
            <Button onClick={() => void saveEditItem().catch(e => showFeedback(e.message || "Confira os dados e tente novamente."))} disabled={savingEdit}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FeedbackModal
        open={feedback !== null}
        onOpenChange={(open) => !open && setFeedback(null)}
        title={feedback?.title ?? ""}
        message={feedback?.message ?? ""}
        variant="warning"
      />
    </div>
  );
}

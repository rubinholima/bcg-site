import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CENTER, CompetitionTvService } from './competition-tv.service';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { isPlayableIptvStreamUrl, isPrivateNetworkStreamUrl, isVmixLiveLanPageUrl } from './m3u-parser';
import {
  resolvePublicMediaUrl,
} from '../common/public-media-url.util';
import {
  BOSTON_TV_HALL_SYNC_FOLLOW,
  BOSTON_TV_HALL_SYNC_INDEPENDENT,
  BOSTON_TV_HALL_TENANT_SLUG,
} from './boston-tv-hall.constants';
import {
  effectiveItemDurationMs,
  hallElapsedMs,
  hallLoopDurationMs,
  hallNextItemElapsedMs,
  hallPositionInLoop,
  type HallSyncItem,
} from './boston-tv-hall-sync.util';
import { normalizePlaybackSettings } from './boston-tv-playback.util';
import {
  adaptPlaylistForInstalledApk,
  mp4DurationSecondsFromHeader,
  type InstalledApkItem,
} from './boston-tv-apk-playback.util';
import { normalizeBostonTvDisplayOrientation } from './boston-tv-orientation.constants';

const ITEM_TYPES = [CENTER, 'image_url', 'video_url', 'youtube_video', 'iptv_stream', 'vmix_stream', 'ndi_stream'] as const;

function toHallSyncItem(it: {
  contentType: string;
  durationSeconds: number | null;
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
}): HallSyncItem {
  return {
    contentType: it.contentType,
    durationSeconds: it.durationSeconds,
    playbackMode: it.playbackMode ?? 'once',
    repeatCount: it.repeatCount ?? null,
    repeatDurationSeconds: it.repeatDurationSeconds ?? null,
  };
}

const LIVE_STREAM_TYPES = new Set<string>(['iptv_stream', 'vmix_stream']);
const NDI_ITEM_TYPES = new Set<string>(['ndi_stream']);
const NATIVE_MP4_HIT_TTL_MS = 6 * 60 * 60 * 1000;
const NATIVE_MP4_MISS_TTL_MS = 10 * 60 * 1000;
const nativeMp4DurationCache = new Map<string, { seconds: number | null; expiresAt: number }>();
const nativeMp4DurationPending = new Map<string, Promise<number | null>>();

async function cachedMp4DurationSeconds(url: string): Promise<number | null> {
  const now = Date.now();
  const cached = nativeMp4DurationCache.get(url);
  if (cached && cached.expiresAt > now) return cached.seconds;
  const pending = nativeMp4DurationPending.get(url);
  if (pending) return pending;

  const task = (async () => {
    try {
      const res = await fetch(url, {
        headers: { Range: 'bytes=0-262143' },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok && res.status !== 206) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      return mp4DurationSecondsFromHeader(bytes);
    } catch {
      return null;
    }
  })();
  nativeMp4DurationPending.set(url, task);
  try {
    const seconds = await task;
    nativeMp4DurationCache.set(url, {
      seconds,
      expiresAt: Date.now() + (seconds != null && seconds > 0 ? NATIVE_MP4_HIT_TTL_MS : NATIVE_MP4_MISS_TTL_MS),
    });
    return seconds;
  } finally {
    nativeMp4DurationPending.delete(url);
  }
}

/** Ordena telas "1 - USA", "2 - …", "10 - …" numericamente. */
function bostonTvScreenSortNum(name: string): number {
  const m = /^(\d+)\s*-/.exec(name.trim());
  return m ? parseInt(m[1], 10) : 9999;
}

@Injectable()
export class BostonTvService {
  constructor(private readonly prisma: PrismaService, private readonly center: CompetitionTvService) {}

  private newPlayerToken(): string {
    return randomBytes(24).toString('hex');
  }

  private validateItemType(t: string): asserts t is (typeof ITEM_TYPES)[number] {
    if (!ITEM_TYPES.includes(t as (typeof ITEM_TYPES)[number])) {
      throw new BadRequestException(
        `Tipo de item inválido. Use: ${ITEM_TYPES.join(', ')}`,
      );
    }
  }

  private validateItemDuration(
    contentType: string,
    durationSeconds: number | null | undefined,
  ) {
    if (contentType === 'image_url') {
      if (
        durationSeconds === undefined ||
        durationSeconds === null ||
        durationSeconds < 5
      ) {
        throw new BadRequestException(
          'Imagens precisam de durationSeconds (mínimo 5 segundos).',
        );
      }
    }
    if (contentType === 'iptv_stream' || contentType === 'vmix_stream' || contentType === 'ndi_stream') {
      // Canal ao vivo — sem duração fixa
      return;
    }
  }

  private parseWeekly(raw: unknown): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue {
    if (raw === undefined || raw === null) return Prisma.JsonNull;
    if (!Array.isArray(raw)) {
      throw new BadRequestException('weeklySchedule deve ser um array ou vazio.');
    }
    return raw as Prisma.InputJsonValue;
  }

  /** APK BCG TV (NativePlayerActivity) — preserva ndi_stream em vez de fallback HLS. */
  isBcgTvNativeClient(
    userAgent?: string | null,
    clientHeader?: string | null,
  ): boolean {
    const hdr = (clientHeader ?? '').trim().toLowerCase();
    if (hdr === 'native' || hdr === 'bcgtv') return true;
    const ua = (userAgent ?? '').toLowerCase();
    return ua.includes('bcgtvplayer') || ua.includes('bcg-tv');
  }

  /**
   * Navegador (/tv) não recebe NDI — se o item for ndi_stream, usa streamUrl
   * da fonte vMix quando existir (mesmo comportamento de antes do APK).
   */
  private async mapItemsForWebPlayer(
    tenantId: string,
    items: Array<{
      id: string;
      contentType: string;
      url: string;
      durationSeconds: number | null;
      playbackMode?: string | null;
      repeatCount?: number | null;
      repeatDurationSeconds?: number | null;
      sortOrder: number;
      channelName?: string;
    }>,
  ) {
    const ndiKeys = items
      .filter((it) => it.contentType === 'ndi_stream')
      .map((it) => it.url.trim())
      .filter(Boolean);
    if (ndiKeys.length === 0) return items;

    const vmixChannels = await this.prisma.bostonTvVmixChannel.findMany({
      where: { tenantId, ndiSourceName: { in: ndiKeys } },
      select: { name: true, ndiSourceName: true, streamUrl: true },
    });
    const byNdi = new Map(
      vmixChannels
        .filter((ch) => ch.ndiSourceName?.trim())
        .map((ch) => [ch.ndiSourceName!.trim(), ch]),
    );

    return items.map((it) => {
      if (it.contentType !== 'ndi_stream') return it;
      const ch = byNdi.get(it.url.trim());
      const streamUrl = ch?.streamUrl?.trim() ?? '';
      if (!streamUrl || !isPlayableIptvStreamUrl(streamUrl)) return it;
      return {
        ...it,
        contentType: 'vmix_stream',
        url: streamUrl,
        channelName: ch!.name,
      };
    });
  }

  /** Payload público do player na TV — sem auth. */
  async getPublicPlayerPayload(
    playerToken: string,
    options?: { preferNativeNdi?: boolean; nativeAndroid?: boolean },
  ) {
    const ctx = await this.buildPlayerContext(playerToken);
    // NativePlayerActivity usa este discriminador para abrir PlayerActivity na
    // mesma tela. Não lê a URL nem inicia vídeo. Somente o cliente OkHttp do
    // APK recebe a transição. A WebView pede a programação real via client=web.
    if (options?.nativeAndroid && ctx.items.some(i => i.contentType === CENTER) &&
        !ctx.items.some(i => i.contentType === 'ndi_stream')) {
      return { ...ctx.meta, items: [{ id: 'web-' + ctx.meta.screenId, contentType: 'youtube_video', url: '', durationSeconds: null, sortOrder: 0 }] };
    }
    // App nativo (BCG TV) recebe ndi_stream cru → reproduz via NDI (baixa latência,
    // direto do output do vMix). Navegador recebe HLS/LiveLAN quando há URL de stream.
    const mappedItems = options?.preferNativeNdi
      ? ctx.items
      : await this.mapItemsForWebPlayer(ctx.tenantId, ctx.items);
    const items = mappedItems.map((it, index) => ({
      ...it,
      url: this.resolvePlayerItemUrl(it, playerToken, index),
    }));
    if (options?.preferNativeNdi && items.some((it) => it.contentType === 'video_url')) {
      const repeatContinuously =
        'repeatContinuously' in ctx.meta ? ctx.meta.repeatContinuously !== false : true;
      const syncWithHall = 'syncWithHall' in ctx && ctx.syncWithHall === true;
      const [probed, clock] = await Promise.all([
        this.probeNativeVideoDurations(items),
        this.installedApkClock(ctx.tenantId, ctx.meta.playlistId ?? null, syncWithHall),
      ]);
      const adapted = adaptPlaylistForInstalledApk({
        items,
        repeatContinuously,
        nowMs: Date.now(),
        elapsedMs: clock.elapsedMs,
        paused: clock.paused,
        playlistVersion: clock.playlistVersion,
        probedSecondsByItemId: probed,
      });
      return {
        ...ctx.meta,
        items: adapted.items,
        ...(adapted.hallSync ? { hallSync: adapted.hallSync } : {}),
      };
    }
    const hallSync =
      ctx.syncWithHall && ctx.meta.playlistId && ctx.tenantId
        ? await this.buildHallSyncPayload(ctx.tenantId, ctx.meta.playlistId, ctx.items)
        : null;
    return {
      ...ctx.meta,
      items,
      ...(hallSync ? { hallSync } : {}),
    };
  }

  /** Duração real do MP4, em cache, para o APK não cortar nem segurar o vídeo por 120s. */
  private async probeNativeVideoDurations(
    items: InstalledApkItem[],
  ): Promise<Map<string, number>> {
    const found = new Map<string, number>();
    await Promise.all(
      items.map(async (item) => {
        if (item.contentType !== 'video_url') return;
        if (item.durationSeconds != null && item.durationSeconds > 0) return;
        if (!/^https?:\/\//i.test(item.url)) return;
        const seconds = await cachedMp4DurationSeconds(item.url);
        if (seconds != null && seconds > 0) found.set(item.id, seconds);
      }),
    );
    return found;
  }

  private async installedApkClock(
    tenantId: string,
    playlistId: string | null,
    syncWithHall: boolean,
  ): Promise<{ elapsedMs: number; paused: boolean; playlistVersion: number }> {
    const now = Date.now();
    if (syncWithHall && playlistId && tenantId) {
      const channel = await this.prisma.bostonTvHallChannel.findFirst({
        where: { tenantId, playlistId },
      });
      if (channel) {
        return {
          elapsedMs: channel.isPaused
            ? channel.pausedElapsedMs
            : Math.max(0, now - channel.epochAt.getTime()),
          paused: channel.isPaused,
          playlistVersion: channel.playlistVersion,
        };
      }
    }
    return { elapsedMs: now, paused: false, playlistVersion: 1 };
  }

  private normalizeHallSyncMode(mode: string | undefined | null): string {
    return mode === BOSTON_TV_HALL_SYNC_INDEPENDENT
      ? BOSTON_TV_HALL_SYNC_INDEPENDENT
      : BOSTON_TV_HALL_SYNC_FOLLOW;
  }

  private async hallChannelPlaylist(tenantId: string) {
    return this.prisma.bostonTvHallChannel.findUnique({
      where: { tenantId },
      include: {
        playlist: {
          include: { items: { orderBy: { sortOrder: 'asc' } } },
        },
      },
    });
  }

  private resolvePlayerItemUrl(
    item: { contentType: string; url: string },
    playerToken: string,
    index: number,
  ): string {
    if (item.contentType === CENTER) return '';
    if (item.contentType === 'image_url' || item.contentType === 'video_url') {
      return resolvePublicMediaUrl(item.url) || item.url;
    }
    if (item.contentType === 'iptv_stream' || item.contentType === 'vmix_stream') {
      const streamUrl = item.url.trim();
      if (
        isPrivateNetworkStreamUrl(streamUrl) ||
        isVmixLiveLanPageUrl(streamUrl)
      ) {
        // Rede local (LiveLAN / vMix): o browser da TV acessa direto — proxy na nuvem não alcança 10.0.0.x
        return streamUrl;
      }
      return `/api/public/boston-tv/play/${encodeURIComponent(playerToken)}/stream?i=${index}`;
    }
    return item.url;
  }

  async competitionDisplay(token: string, itemId: string, device: unknown) {
    const ctx = await this.buildPlayerContext(token);
    const item = ctx.items.find(i => i.id === itemId && i.contentType === CENTER);
    if (!item || !ctx.meta.playlistId) throw new NotFoundException('Item indisponível.');
    const current = await this.prisma.bostonTvPlaylistItem.findFirst({
      where: { id: item.id, playlistId: ctx.meta.playlistId, playlist: { tenantId: ctx.tenantId }, contentType: CENTER, url: item.url },
      select: { id: true },
    });
    if (!current) throw new NotFoundException('Item indisponível.');
    return this.center.display(ctx.tenantId, ctx.meta.screenId, token, itemId, item.url, device);
  }

  async resolveIptvStreamUpstream(playerToken: string, itemIndex: number): Promise<string> {
    const ctx = await this.buildPlayerContext(playerToken);
    const webItems = await this.mapItemsForWebPlayer(ctx.tenantId, ctx.items);
    const item = webItems[itemIndex];
    if (!item || (!LIVE_STREAM_TYPES.has(item.contentType) && !NDI_ITEM_TYPES.has(item.contentType))) {
      throw new NotFoundException('Stream não encontrado para este item.');
    }
    if (NDI_ITEM_TYPES.has(item.contentType)) {
      throw new BadRequestException('Stream ao vivo indisponível para o navegador neste item.');
    }
    if (
      !isPlayableIptvStreamUrl(item.url) &&
      !isVmixLiveLanPageUrl(item.url)
    ) {
      throw new BadRequestException('Canal não é transmissão compatível com o player.');
    }
    return item.url;
  }

  private async buildPlayerContext(playerToken: string) {
    const screen = await this.prisma.bostonTvScreen.findUnique({
      where: { playerToken },
      include: {
        tenant: { select: { id: true, name: true } },
        iptvChannel: true,
        playlist: {
          include: {
            items: { orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    });
    if (!screen) {
      throw new NotFoundException('Tela não encontrada ou token inválido.');
    }

    const meta = {
      screenId: screen.id,
      screenName: screen.name,
      tenantName: screen.tenant.name,
      scheduleTimezone: screen.scheduleTimezone,
      weeklySchedule: screen.weeklySchedule ?? null,
    };

    if (screen.displayMode === 'iptv' && screen.iptvChannel) {
      const ch = screen.iptvChannel;
      return {
        meta: {
          ...meta,
          playlistId: null,
          playlistName: null,
          displayMode: 'iptv',
        },
        tenantId: screen.tenant.id,
        items: [
          {
            id: ch.id,
            contentType: 'iptv_stream',
            url: ch.streamUrl,
            durationSeconds: null,
            sortOrder: 0,
            channelName: ch.name,
          },
        ],
      };
    }

    const playlistItems = screen.playlist?.items ?? [];
    const hallSyncMode = this.normalizeHallSyncMode(screen.hallSyncMode);
    const followHall =
      hallSyncMode === BOSTON_TV_HALL_SYNC_FOLLOW &&
      screen.displayMode === 'playlist';

    let activePlaylistId = screen.playlist?.id ?? null;
    let activePlaylistName = screen.playlist?.name ?? null;
    let activeDisplayOrientation = normalizeBostonTvDisplayOrientation(
      screen.playlist?.displayOrientation,
    );
    let activeRepeat = screen.playlist?.repeatContinuously ?? true;
    let activeItems = playlistItems;

    let hallChannel: Awaited<ReturnType<typeof this.hallChannelPlaylist>> | null =
      null;
    if (followHall) {
      hallChannel = await this.hallChannelPlaylist(screen.tenant.id);
      if (hallChannel?.playlist) {
        activePlaylistId = hallChannel.playlistId;
        activePlaylistName = hallChannel.playlist.name;
        activeDisplayOrientation = normalizeBostonTvDisplayOrientation(
          hallChannel.playlist.displayOrientation,
        );
        activeItems = hallChannel.playlist.items;
        activeRepeat = hallChannel.playlist.repeatContinuously;
      }
    }

    const liveStreamUrls = activeItems
      .filter((it) => LIVE_STREAM_TYPES.has(it.contentType))
      .map((it) => it.url.trim());
    const ndiSourceKeys = activeItems
      .filter((it) => NDI_ITEM_TYPES.has(it.contentType))
      .map((it) => it.url.trim());
    const channelByUrl = new Map<string, string>();
    if (liveStreamUrls.length > 0 || ndiSourceKeys.length > 0) {
      const [iptvChannels, vmixStreamChannels, vmixNdiChannels] = await Promise.all([
        liveStreamUrls.length > 0
          ? this.prisma.bostonTvIptvChannel.findMany({
              where: {
                streamUrl: { in: liveStreamUrls },
                source: { tenantId: screen.tenant.id },
              },
              select: { streamUrl: true, name: true },
            })
          : Promise.resolve([]),
        liveStreamUrls.length > 0
          ? this.prisma.bostonTvVmixChannel.findMany({
              where: {
                tenantId: screen.tenant.id,
                streamUrl: { in: liveStreamUrls },
              },
              select: { streamUrl: true, name: true },
            })
          : Promise.resolve([]),
        ndiSourceKeys.length > 0
          ? this.prisma.bostonTvVmixChannel.findMany({
              where: {
                tenantId: screen.tenant.id,
                ndiSourceName: { in: ndiSourceKeys },
              },
              select: { ndiSourceName: true, name: true },
            })
          : Promise.resolve([]),
      ]);
      for (const ch of iptvChannels) {
        channelByUrl.set(ch.streamUrl, ch.name);
      }
      for (const ch of vmixStreamChannels) {
        channelByUrl.set(ch.streamUrl, ch.name);
      }
      for (const ch of vmixNdiChannels) {
        if (ch.ndiSourceName) channelByUrl.set(ch.ndiSourceName, ch.name);
      }
    }

    return {
      meta: {
        ...meta,
        playlistId: activePlaylistId,
        playlistName: activePlaylistName,
        displayMode: 'playlist',
        displayOrientation: activeDisplayOrientation,
        repeatContinuously: activeRepeat,
        hallSyncMode,
      },
      tenantId: screen.tenant.id,
      syncWithHall:
        followHall &&
        activePlaylistId != null &&
        hallChannel?.playlistId === activePlaylistId,
      items: activeItems.map((it) => ({
        id: it.id,
        contentType: it.contentType,
        url: it.url,
        durationSeconds: it.durationSeconds,
        playbackMode: it.playbackMode,
        repeatCount: it.repeatCount,
        repeatDurationSeconds: it.repeatDurationSeconds,
        sortOrder: it.sortOrder,
        channelName:
          LIVE_STREAM_TYPES.has(it.contentType) || NDI_ITEM_TYPES.has(it.contentType)
            ? channelByUrl.get(it.url.trim())
            : undefined,
      })),
    };
  }

  /** Lista telas numeradas do Hall para a página de instalação (sem tokens). */
  async listHallInstallerScreens() {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: BOSTON_TV_HALL_TENANT_SLUG },
      select: { id: true },
    });
    if (!tenant) return [];

    const rows = await this.prisma.bostonTvScreen.findMany({
      where: { tenantId: tenant.id },
      select: { name: true, locationHint: true },
    });

    const screens = rows
      .map((row) => {
        const num = bostonTvScreenSortNum(row.name);
        if (num === 9999) return null;
        return {
          num,
          name: row.name,
          locationHint: row.locationHint,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    return screens.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name, 'pt-BR'));
  }

  /** Playlists do Hall + Canal Hall — instalação na TV (sem auth). */
  async listHallPublicPlaylistsForInstall() {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: BOSTON_TV_HALL_TENANT_SLUG },
      select: { id: true },
    });
    if (!tenant) {
      return {
        hallChannel: { configured: false as const },
        playlists: [] as Array<{ id: string; name: string; itemCount: number }>,
      };
    }

    const [playlists, channel] = await Promise.all([
      this.prisma.bostonTvPlaylist.findMany({
        where: { tenantId: tenant.id },
        select: {
          id: true,
          name: true,
          _count: { select: { items: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.bostonTvHallChannel.findUnique({
        where: { tenantId: tenant.id },
        include: {
          playlist: {
            select: {
              id: true,
              name: true,
              _count: { select: { items: true } },
            },
          },
        },
      }),
    ]);

    const hallChannel = channel
      ? {
          configured: true as const,
          playlistId: channel.playlistId,
          playlistName: channel.playlist.name,
          itemCount: channel.playlist._count.items,
        }
      : { configured: false as const };

    return {
      hallChannel,
      playlists: playlists.map((p) => ({
        id: p.id,
        name: p.name,
        itemCount: p._count.items,
      })),
    };
  }

  /** Vincula playlist na tela do Hall (APK na instalação — sem auth). */
  async bindHallScreenPlaylistForInstall(
    num: number,
    hallSyncMode: string,
    playlistId?: string,
  ) {
    if (!Number.isInteger(num) || num < 1 || num > 999) {
      throw new BadRequestException('Número de tela inválido.');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: BOSTON_TV_HALL_TENANT_SLUG },
      select: { id: true },
    });
    if (!tenant) {
      throw new NotFoundException('Hall não configurado.');
    }

    const screen = await this.prisma.bostonTvScreen.findFirst({
      where: {
        tenantId: tenant.id,
        name: { startsWith: `${num} - ` },
      },
    });
    if (!screen) {
      throw new NotFoundException(`Tela ${num} não encontrada.`);
    }

    const mode = this.normalizeHallSyncMode(hallSyncMode);
    const data: Prisma.BostonTvScreenUpdateInput = {
      displayMode: 'playlist',
      hallSyncMode: mode,
      iptvChannel: { disconnect: true },
    };

    if (mode === BOSTON_TV_HALL_SYNC_INDEPENDENT) {
      if (!playlistId?.trim()) {
        throw new BadRequestException(
          'Escolha uma playlist para o modo individual.',
        );
      }
      await this.ensurePlaylistExistsForTenant(tenant.id, playlistId.trim());
      data.playlist = { connect: { id: playlistId.trim() } };
    } else {
      const resolved = await this.resolveScreenPlaylistBinding(
        tenant.id,
        mode,
        null,
      );
      if (resolved.playlistId) {
        data.playlist = { connect: { id: resolved.playlistId } };
      } else {
        data.playlist = { disconnect: true };
      }
    }

    await this.prisma.bostonTvScreen.update({
      where: { id: screen.id },
      data,
    });

    return {
      ok: true as const,
      num,
      hallSyncMode: mode,
      playlistId:
        mode === BOSTON_TV_HALL_SYNC_INDEPENDENT ? playlistId?.trim() : null,
    };
  }

  /** Resolve token do player pela numeração da planilha (ex.: 1 → "1 - USA"). */
  async resolveHallScreenPlayerToken(num: number): Promise<string> {
    if (!Number.isInteger(num) || num < 1 || num > 999) {
      throw new BadRequestException('Número de tela inválido.');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: BOSTON_TV_HALL_TENANT_SLUG },
      select: { id: true },
    });
    if (!tenant) {
      throw new NotFoundException('Hall não configurado.');
    }

    const screen = await this.prisma.bostonTvScreen.findFirst({
      where: {
        tenantId: tenant.id,
        name: { startsWith: `${num} - ` },
      },
      select: { playerToken: true, name: true },
    });
    if (!screen) {
      throw new NotFoundException(`Tela ${num} não encontrada.`);
    }

    return screen.playerToken;
  }

  async touchPlayer(playerToken: string) {
    const u = await this.prisma.bostonTvScreen.updateMany({
      where: { playerToken },
      data: { lastSeenAt: new Date() },
    });
    if (u.count === 0) throw new NotFoundException();
    return { ok: true };
  }

  /** --- Autenticado --- */

  async listPlaylists(
    tenantIds: string[] | null,
    tenantFilter: string | undefined,
  ) {
    if (tenantFilter) this.assertTenant(tenantIds, tenantFilter);
    const where =
      tenantFilter && tenantFilter.length > 0
        ? { tenantId: tenantFilter }
        : tenantIds !== null
          ? { tenantId: { in: tenantIds } }
          : {};
    return this.prisma.bostonTvPlaylist.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { items: true } } },
    });
  }

  async listScreens(
    tenantIds: string[] | null,
    tenantFilter: string | undefined,
  ) {
    if (tenantFilter) this.assertTenant(tenantIds, tenantFilter);
    const where =
      tenantFilter && tenantFilter.length > 0
        ? { tenantId: tenantFilter }
        : tenantIds !== null
          ? { tenantId: { in: tenantIds } }
          : {};
    const rows = await this.prisma.bostonTvScreen.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        playlist: { select: { id: true, name: true } },
        iptvChannel: { select: { id: true, name: true, groupTitle: true } },
      },
    });
    return rows.sort(
      (a, b) =>
        bostonTvScreenSortNum(a.name) - bostonTvScreenSortNum(b.name) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    );
  }

  async createPlaylist(input: {
    tenantId: string;
    name: string;
    allowedTenantIds: string[] | null;
  }) {
    this.assertTenant(input.allowedTenantIds, input.tenantId);
    return this.prisma.bostonTvPlaylist.create({
      data: {
        tenantId: input.tenantId,
        name: input.name.trim(),
        repeatContinuously: true,
      },
    });
  }

  async updatePlaylist(
    id: string,
    data: { name?: string; displayOrientation?: string; repeatContinuously?: boolean },
    allowedTenantIds: string[] | null,
  ) {
    await this.ensurePlaylistScope(id, allowedTenantIds);
    const update: Prisma.BostonTvPlaylistUpdateInput = {};
    if (data.name != null) update.name = data.name.trim();
    if (data.displayOrientation != null) {
      update.displayOrientation = normalizeBostonTvDisplayOrientation(
        data.displayOrientation,
      );
    }
    if (data.repeatContinuously != null) {
      update.repeatContinuously = data.repeatContinuously;
    }
    const row = await this.prisma.bostonTvPlaylist.update({
      where: { id },
      data: update,
    });
    if (data.repeatContinuously != null) {
      await this.bumpHallPlaylistChange(id);
    }
    return row;
  }

  async deletePlaylist(id: string, allowedTenantIds: string[] | null) {
    await this.ensurePlaylistScope(id, allowedTenantIds);
    await this.prisma.bostonTvPlaylist.delete({ where: { id } });
  }

  async getPlaylist(id: string, allowedTenantIds: string[] | null) {
    await this.ensurePlaylistScope(id, allowedTenantIds);
    return this.prisma.bostonTvPlaylist.findUnique({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: 'asc' } },
        tenant: { select: { id: true, name: true } },
      },
    });
  }

  async addPlaylistItem(
    playlistId: string,
    dto: {
      contentType: string;
      url: string;
      durationSeconds?: number;
      sortOrder?: number;
      playbackMode?: string;
      repeatCount?: number | null;
      repeatDurationSeconds?: number | null;
    },
    allowedTenantIds: string[] | null,
  ) {
    const playlist = await this.ensurePlaylistScope(playlistId, allowedTenantIds);
    this.validateItemType(dto.contentType.trim());
    if (dto.contentType.trim() === CENTER) await this.center.validate(playlist.tenantId, dto.url.trim(), dto.durationSeconds);
    this.validateItemDuration(
      dto.contentType.trim(),
      dto.durationSeconds,
    );

    const contentType = dto.contentType.trim();
    if (NDI_ITEM_TYPES.has(contentType)) {
      if (!dto.url.trim()) {
        throw new BadRequestException('Informe o nome da fonte NDI (vMix Output).');
      }
    } else if (LIVE_STREAM_TYPES.has(contentType) && !isPlayableIptvStreamUrl(dto.url)) {
      throw new BadRequestException(
        'Canal não é transmissão válida (ex.: link de site). Use stream .m3u8 ou .ts do vMix/IPTV.',
      );
    }

    let sortOrder = dto.sortOrder;
    if (sortOrder === undefined) {
      const agg = await this.prisma.bostonTvPlaylistItem.aggregate({
        where: { playlistId },
        _max: { sortOrder: true },
      });
      sortOrder = (agg._max.sortOrder ?? -1) + 1;
    }

    const playback = normalizePlaybackSettings(dto);
    return this.prisma.bostonTvPlaylistItem.create({
      data: {
        playlistId,
        contentType: dto.contentType.trim(),
        url: dto.url.trim(),
        durationSeconds:
          dto.durationSeconds !== undefined ? dto.durationSeconds : null,
        sortOrder,
        playbackMode: playback.playbackMode,
        repeatCount: playback.repeatCount,
        repeatDurationSeconds: playback.repeatDurationSeconds,
      },
    }).then(async (row) => {
      await this.bumpHallPlaylistChange(playlistId);
      return row;
    });
  }

  async updatePlaylistItem(
    playlistId: string,
    itemId: string,
    dto: {
      contentType?: string;
      url?: string;
      durationSeconds?: number | null;
      sortOrder?: number;
      playbackMode?: string;
      repeatCount?: number | null;
      repeatDurationSeconds?: number | null;
    },
    allowedTenantIds: string[] | null,
  ) {
    await this.ensurePlaylistScope(playlistId, allowedTenantIds);
    const item = await this.prisma.bostonTvPlaylistItem.findFirst({
      where: { id: itemId, playlistId },
    });
    if (!item) throw new NotFoundException('Item não encontrado');

    const nextType = (dto.contentType ?? item.contentType).trim();
    this.validateItemType(nextType);
    const nextDur =
      dto.durationSeconds !== undefined ? dto.durationSeconds : item.durationSeconds;
    this.validateItemDuration(nextType, nextDur);

    const nextUrl = dto.url !== undefined ? dto.url.trim() : item.url;
    if (nextType === CENTER) {
      const playlist = await this.ensurePlaylistScope(playlistId, allowedTenantIds);
      await this.center.validate(playlist.tenantId, nextUrl, nextDur);
    }
    if (NDI_ITEM_TYPES.has(nextType)) {
      if (!nextUrl) {
        throw new BadRequestException('Informe o nome da fonte NDI.');
      }
    } else if (LIVE_STREAM_TYPES.has(nextType) && !isPlayableIptvStreamUrl(nextUrl)) {
      throw new BadRequestException(
        'Canal não é transmissão válida. Use stream .m3u8 ou .ts.',
      );
    }

    const playback =
      dto.playbackMode != null || dto.repeatCount !== undefined || dto.repeatDurationSeconds !== undefined
        ? normalizePlaybackSettings({
            playbackMode: dto.playbackMode ?? item.playbackMode,
            repeatCount: dto.repeatCount !== undefined ? dto.repeatCount : item.repeatCount,
            repeatDurationSeconds:
              dto.repeatDurationSeconds !== undefined
                ? dto.repeatDurationSeconds
                : item.repeatDurationSeconds,
          })
        : null;
    return this.prisma.bostonTvPlaylistItem.update({
      where: { id: itemId },
      data: {
        ...(item.contentType === CENTER && (nextType !== CENTER || nextUrl !== item.url)
          ? { competitionGrants: { deleteMany: {} } } : {}),
        ...(dto.contentType != null ? { contentType: nextType } : {}),
        ...(dto.url != null ? { url: dto.url.trim() } : {}),
        ...(dto.durationSeconds !== undefined ? { durationSeconds: dto.durationSeconds } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(playback
          ? {
              playbackMode: playback.playbackMode,
              repeatCount: playback.repeatCount,
              repeatDurationSeconds: playback.repeatDurationSeconds,
            }
          : {}),
      },
    }).then(async (row) => {
      await this.bumpHallPlaylistChange(playlistId);
      return row;
    });
  }

  async deletePlaylistItem(
    playlistId: string,
    itemId: string,
    allowedTenantIds: string[] | null,
  ) {
    await this.ensurePlaylistScope(playlistId, allowedTenantIds);
    const item = await this.prisma.bostonTvPlaylistItem.findFirst({
      where: { id: itemId, playlistId },
    });
    if (!item) throw new NotFoundException('Item não encontrado');
    await this.prisma.bostonTvPlaylistItem.delete({ where: { id: itemId } });
    await this.bumpHallPlaylistChange(playlistId);
  }

  async createScreen(input: {
    tenantId: string;
    name: string;
    locationHint?: string;
    playlistId?: string | null;
    displayMode?: string;
    iptvChannelId?: string | null;
    hallSyncMode?: string;
    scheduleTimezone?: string;
    weeklySchedule?: unknown;
    allowedTenantIds: string[] | null,
  }) {
    this.assertTenant(input.allowedTenantIds, input.tenantId);

    const displayMode =
      input.displayMode?.trim() === 'iptv' ? 'iptv' : 'playlist';

    const hallSyncMode =
      displayMode === 'playlist'
        ? this.normalizeHallSyncMode(input.hallSyncMode)
        : BOSTON_TV_HALL_SYNC_FOLLOW;

    let playlistId: string | undefined;
    if (displayMode === 'playlist') {
      const resolved = await this.resolveScreenPlaylistBinding(
        input.tenantId,
        hallSyncMode,
        input.playlistId,
      );
      if (resolved.playlistId) {
        playlistId = resolved.playlistId;
      } else if (hallSyncMode === BOSTON_TV_HALL_SYNC_INDEPENDENT) {
        throw new BadRequestException(
          'Modo individual exige uma playlist na tela.',
        );
      }
    }

    let iptvChannelId: string | undefined;
    if (displayMode === 'iptv') {
      if (!input.iptvChannelId) {
        throw new BadRequestException('Selecione um canal IPTV para esta tela.');
      }
      const ch = await this.prisma.bostonTvIptvChannel.findFirst({
        where: {
          id: input.iptvChannelId,
          source: { tenantId: input.tenantId },
          enabledForSelection: true,
        },
      });
      if (!ch) {
        throw new BadRequestException(
          'Canal não liberado. Libere o canal na lista IPTV antes de usar na tela.',
        );
      }
      iptvChannelId = ch.id;
    }

    return this.prisma.bostonTvScreen.create({
      data: {
        tenantId: input.tenantId,
        name: input.name.trim(),
        locationHint: input.locationHint?.trim() ?? null,
        playerToken: this.newPlayerToken(),
        displayMode,
        hallSyncMode,
        ...(playlistId ? { playlistId } : {}),
        ...(iptvChannelId ? { iptvChannelId } : {}),
        scheduleTimezone:
          input.scheduleTimezone?.trim() || 'America/Sao_Paulo',
        ...(input.weeklySchedule !== undefined
          ? {
              weeklySchedule:
                input.weeklySchedule === null || input.weeklySchedule === ''
                  ? Prisma.JsonNull
                  : (this.parseWeekly(input.weeklySchedule) as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
  }

  async updateScreen(
    id: string,
    input: {
      name?: string;
      locationHint?: string | null;
      playlistId?: string | null;
      displayMode?: string;
      iptvChannelId?: string | null;
      hallSyncMode?: string;
      scheduleTimezone?: string;
      weeklySchedule?: unknown;
    },
    allowedTenantIds: string[] | null,
  ) {
    const scr = await this.ensureScreenScope(id, allowedTenantIds);

    const data: Prisma.BostonTvScreenUpdateInput = {};
    let nextDisplayMode = scr.displayMode;
    let nextHallSyncMode = this.normalizeHallSyncMode(scr.hallSyncMode);

    if (input.name != null) data.name = input.name.trim();
    if (input.locationHint !== undefined) {
      data.locationHint =
        input.locationHint === '' || input.locationHint === null
          ? null
          : input.locationHint.trim();
    }
    if (input.scheduleTimezone != null && input.scheduleTimezone.length > 0) {
      data.scheduleTimezone = input.scheduleTimezone.trim();
    }
    if (input.weeklySchedule !== undefined) {
      data.weeklySchedule = this.parseWeekly(input.weeklySchedule);
    }

    if (input.displayMode !== undefined) {
      const mode = input.displayMode.trim() === 'iptv' ? 'iptv' : 'playlist';
      data.displayMode = mode;
      nextDisplayMode = mode;
      if (mode === 'playlist') {
        data.iptvChannel = { disconnect: true };
      }
      if (mode === 'iptv') {
        data.playlist = { disconnect: true };
      }
    }

    if (input.hallSyncMode !== undefined && nextDisplayMode === 'playlist') {
      nextHallSyncMode = this.normalizeHallSyncMode(input.hallSyncMode);
      data.hallSyncMode = nextHallSyncMode;
    }

    if (input.playlistId !== undefined) {
      if (input.playlistId === null) {
        data.playlist = { disconnect: true };
      } else {
        const pl = await this.prisma.bostonTvPlaylist.findFirst({
          where: {
            id: input.playlistId,
            tenantId: scr.tenantId,
          },
        });
        if (!pl) throw new BadRequestException('Playlist inválida.');
        data.playlist = { connect: { id: pl.id } };
        data.displayMode = 'playlist';
        nextDisplayMode = 'playlist';
        data.iptvChannel = { disconnect: true };
      }
    }

    if (nextDisplayMode === 'playlist') {
      const resolved = await this.resolveScreenPlaylistBinding(
        scr.tenantId,
        nextHallSyncMode,
        input.playlistId !== undefined
          ? input.playlistId
          : scr.playlistId,
      );
      if (resolved.playlistId) {
        data.playlist = { connect: { id: resolved.playlistId } };
      } else if (nextHallSyncMode === BOSTON_TV_HALL_SYNC_INDEPENDENT) {
        throw new BadRequestException(
          'Modo individual exige uma playlist na tela.',
        );
      }
      data.hallSyncMode = nextHallSyncMode;
    }

    if (input.iptvChannelId !== undefined) {
      if (input.iptvChannelId === null) {
        data.iptvChannel = { disconnect: true };
      } else {
        const ch = await this.prisma.bostonTvIptvChannel.findFirst({
          where: {
            id: input.iptvChannelId,
            source: { tenantId: scr.tenantId },
            enabledForSelection: true,
          },
        });
        if (!ch) {
          throw new BadRequestException(
            'Canal não liberado. Libere o canal na lista IPTV antes de usar na tela.',
          );
        }
        data.iptvChannel = { connect: { id: ch.id } };
        data.displayMode = 'iptv';
        data.playlist = { disconnect: true };
      }
    }

    return this.prisma.bostonTvScreen.update({
      where: { id },
      data,
    });
  }

  async rotateScreenToken(
    id: string,
    allowedTenantIds: string[] | null,
  ) {
    await this.ensureScreenScope(id, allowedTenantIds);
    return this.prisma.bostonTvScreen.update({
      where: { id },
      data: { playerToken: this.newPlayerToken(), competitionGrants: { deleteMany: {} } },
    });
  }

  async deleteScreen(id: string, allowedTenantIds: string[] | null) {
    await this.ensureScreenScope(id, allowedTenantIds);
    await this.prisma.bostonTvScreen.delete({ where: { id } });
  }

  private assertTenant(
    allowed: string[] | null,
    tenantId: string,
  ) {
    if (allowed !== null && !allowed.includes(tenantId)) {
      throw new BadRequestException('Empresa não permitida.');
    }
  }

  private async ensurePlaylistScope(
    id: string,
    allowed: string[] | null,
  ) {
    const row = await this.prisma.bostonTvPlaylist.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('Playlist não encontrada');
    this.assertTenant(allowed, row.tenantId);
    return row;
  }

  private async ensureScreenScope(id: string, allowed: string[] | null) {
    const row = await this.prisma.bostonTvScreen.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Tela não encontrada');
    this.assertTenant(allowed, row.tenantId);
    return row;
  }

  async resetAllScreensToHall(
    tenantId: string,
    allowedTenantIds: string[] | null,
  ) {
    this.assertTenant(allowedTenantIds, tenantId);
    const channel = await this.requireHallChannelWithItems(tenantId);

    const result = await this.prisma.bostonTvScreen.updateMany({
      where: {
        tenantId,
        displayMode: 'playlist',
      },
      data: {
        hallSyncMode: BOSTON_TV_HALL_SYNC_FOLLOW,
        playlistId: channel.playlistId,
      },
    });

    return {
      updated: result.count,
      playlistId: channel.playlistId,
      playlistName: channel.playlist.name,
    };
  }

  private async resolveScreenPlaylistBinding(
    tenantId: string,
    hallSyncMode: string,
    requestedPlaylistId: string | null | undefined,
  ): Promise<{ playlistId?: string }> {
    const mode = this.normalizeHallSyncMode(hallSyncMode);
    if (mode === BOSTON_TV_HALL_SYNC_FOLLOW) {
      const channel = await this.hallChannelPlaylist(tenantId);
      if (channel?.playlistId) {
        await this.ensurePlaylistExistsForTenant(tenantId, channel.playlistId);
        return { playlistId: channel.playlistId };
      }
      if (requestedPlaylistId) {
        await this.ensurePlaylistExistsForTenant(tenantId, requestedPlaylistId);
        return { playlistId: requestedPlaylistId };
      }
      return {};
    }

    if (!requestedPlaylistId) return {};
    await this.ensurePlaylistExistsForTenant(tenantId, requestedPlaylistId);
    return { playlistId: requestedPlaylistId };
  }

  // ─── Canal Hall sincronizado ─────────────────────────────────────────────

  async bindHallChannel(
    tenantId: string,
    playlistId: string,
    allowedTenantIds: string[] | null,
  ) {
    this.assertTenant(allowedTenantIds, tenantId);
    await this.ensurePlaylistExistsForTenant(tenantId, playlistId);
    await this.prisma.bostonTvHallChannel.upsert({
      where: { tenantId },
      create: { tenantId, playlistId },
      update: {
        playlistId,
        epochAt: new Date(),
        isPaused: false,
        pausedElapsedMs: 0,
        playlistVersion: { increment: 1 },
      },
    });
    return this.getHallChannelState(tenantId, allowedTenantIds);
  }

  async ensureHallChannel(tenantId: string, playlistId: string) {
    await this.ensurePlaylistExistsForTenant(tenantId, playlistId);
    return this.prisma.bostonTvHallChannel.upsert({
      where: { tenantId },
      create: { tenantId, playlistId },
      update: { playlistId },
    });
  }

  async getHallChannelState(
    tenantId: string,
    allowedTenantIds: string[] | null,
  ) {
    this.assertTenant(allowedTenantIds, tenantId);

    let channel = await this.prisma.bostonTvHallChannel.findUnique({
      where: { tenantId },
      include: {
        playlist: {
          select: {
            id: true,
            name: true,
            repeatContinuously: true,
            items: { orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    });

    if (!channel) {
      return {
        configured: false as const,
        tenantId,
        message:
          'Escolha uma playlist e ative o BC HALL.',
      };
    }

    const syncItems = channel.playlist.items.map((it) => toHallSyncItem(it));

    return {
      configured: true as const,
      tenantId,
      playlistId: channel.playlistId,
      playlistName: channel.playlist.name,
      itemCount: channel.playlist.items.length,
      hallSync: this.computeHallSync(channel, syncItems, channel.playlist.repeatContinuously),
    };
  }

  async hallChannelPlay(tenantId: string, allowedTenantIds: string[] | null) {
    this.assertTenant(allowedTenantIds, tenantId);
    const channel = await this.requireHallChannel(tenantId);
    if (!channel.isPaused) return this.getHallChannelState(tenantId, allowedTenantIds);

    const now = new Date();
    await this.prisma.bostonTvHallChannel.update({
      where: { tenantId },
      data: {
        isPaused: false,
        epochAt: new Date(now.getTime() - channel.pausedElapsedMs),
        pausedElapsedMs: 0,
      },
    });
    return this.getHallChannelState(tenantId, allowedTenantIds);
  }

  async hallChannelPause(tenantId: string, allowedTenantIds: string[] | null) {
    this.assertTenant(allowedTenantIds, tenantId);
    const channel = await this.requireHallChannelWithItems(tenantId);
    if (channel.isPaused) return this.getHallChannelState(tenantId, allowedTenantIds);

    const syncItems = channel.playlist.items.map((it) => toHallSyncItem(it));
    const elapsed = hallElapsedMs(
      channel.epochAt,
      false,
      0,
    );

    await this.prisma.bostonTvHallChannel.update({
      where: { tenantId },
      data: {
        isPaused: true,
        pausedElapsedMs: elapsed,
      },
    });
    return this.getHallChannelState(tenantId, allowedTenantIds);
  }

  async hallChannelNext(tenantId: string, allowedTenantIds: string[] | null) {
    this.assertTenant(allowedTenantIds, tenantId);
    const channel = await this.requireHallChannelWithItems(tenantId);
    const syncItems = channel.playlist.items.map((it) => toHallSyncItem(it));
    if (syncItems.length === 0) {
      throw new BadRequestException('Playlist do BC HALL está vazia.');
    }

    const currentElapsed = hallElapsedMs(
      channel.epochAt,
      channel.isPaused,
      channel.pausedElapsedMs,
    );
    const nextElapsed = hallNextItemElapsedMs(
      syncItems,
      currentElapsed,
      channel.playlist.repeatContinuously,
    );
    const now = Date.now();

    if (channel.isPaused) {
      await this.prisma.bostonTvHallChannel.update({
        where: { tenantId },
        data: { pausedElapsedMs: nextElapsed },
      });
    } else {
      await this.prisma.bostonTvHallChannel.update({
        where: { tenantId },
        data: {
          epochAt: new Date(now - nextElapsed),
          pausedElapsedMs: 0,
        },
      });
    }
    return this.getHallChannelState(tenantId, allowedTenantIds);
  }

  async hallChannelRestart(tenantId: string, allowedTenantIds: string[] | null) {
    this.assertTenant(allowedTenantIds, tenantId);
    await this.requireHallChannel(tenantId);
    await this.prisma.bostonTvHallChannel.update({
      where: { tenantId },
      data: {
        epochAt: new Date(),
        isPaused: false,
        pausedElapsedMs: 0,
      },
    });
    return this.getHallChannelState(tenantId, allowedTenantIds);
  }

  private async buildHallSyncPayload(
    tenantId: string,
    playlistId: string,
    items: HallSyncItem[],
  ) {
    if (items.length === 0) return null;

    const channel = await this.prisma.bostonTvHallChannel.findFirst({
      where: { tenantId, playlistId },
    });
    if (!channel) return null;

    const playlist = await this.prisma.bostonTvPlaylist.findUnique({
      where: { id: playlistId },
      select: { repeatContinuously: true },
    });
    return this.computeHallSync(channel, items, playlist?.repeatContinuously ?? true);
  }

  private computeHallSync(
    channel: {
      epochAt: Date;
      isPaused: boolean;
      pausedElapsedMs: number;
      playlistVersion: number;
    },
    items: HallSyncItem[],
    repeatPlaylist = true,
  ) {
    const now = Date.now();
    const elapsed = hallElapsedMs(
      channel.epochAt,
      channel.isPaused,
      channel.pausedElapsedMs,
      now,
    );
    const { itemIndex, offsetMs } = hallPositionInLoop(items, elapsed, repeatPlaylist);
    const current = items[itemIndex] ?? items[0];
    const itemDuration = current ? effectiveItemDurationMs(current) : 0;
    const loopDuration = hallLoopDurationMs(items);
    return {
      serverNow: new Date(now).toISOString(),
      paused: channel.isPaused,
      playlistVersion: channel.playlistVersion,
      itemIndex,
      offsetMs: Number.isFinite(offsetMs) ? offsetMs : 0,
      loopIndex: repeatPlaylist && Number.isFinite(loopDuration) && loopDuration > 0 ? Math.floor(elapsed / loopDuration) : 0,
      itemDurationMs: Number.isFinite(itemDuration) ? itemDuration : 0,
      loopDurationMs: Number.isFinite(loopDuration) ? loopDuration : 0,
    };
  }

  private async bumpHallPlaylistChange(playlistId: string) {
    const channel = await this.prisma.bostonTvHallChannel.findFirst({
      where: { playlistId },
    });
    if (!channel) return;
    await this.prisma.bostonTvHallChannel.update({
      where: { id: channel.id },
      data: {
        playlistVersion: { increment: 1 },
        epochAt: new Date(),
        isPaused: false,
        pausedElapsedMs: 0,
      },
    });
  }

  private async requireHallChannel(tenantId: string) {
    const channel = await this.prisma.bostonTvHallChannel.findUnique({
      where: { tenantId },
    });
    if (!channel) {
      throw new NotFoundException(
        'BC HALL não configurado para esta empresa.',
      );
    }
    return channel;
  }

  private async requireHallChannelWithItems(tenantId: string) {
    const channel = await this.prisma.bostonTvHallChannel.findUnique({
      where: { tenantId },
      include: {
        playlist: { include: { items: { orderBy: { sortOrder: 'asc' } } } },
      },
    });
    if (!channel) {
      throw new NotFoundException(
        'BC HALL não configurado para esta empresa.',
      );
    }
    return channel;
  }

  private async ensurePlaylistExistsForTenant(
    tenantId: string,
    playlistId: string,
  ) {
    const pl = await this.prisma.bostonTvPlaylist.findFirst({
      where: { id: playlistId, tenantId },
    });
    if (!pl) throw new BadRequestException('Playlist inválida para esta empresa.');
  }
}

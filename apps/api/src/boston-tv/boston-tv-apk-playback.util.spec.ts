import {
  adaptPlaylistForInstalledApk,
  mp4DurationSecondsFromHeader,
  type InstalledApkItem,
} from './boston-tv-apk-playback.util';

function video(partial: Partial<InstalledApkItem> = {}): InstalledApkItem {
  return {
    id: 'vid',
    contentType: 'video_url',
    url: 'https://example.test/a.mp4',
    durationSeconds: null,
    playbackMode: 'infinite',
    sortOrder: 0,
    ...partial,
  };
}

describe('payload do APK instalado', () => {
  it('lê a duração do cabeçalho mvhd', () => {
    const bytes = new Uint8Array(32);
    bytes.set([0x6d, 0x76, 0x68, 0x64], 0);
    bytes[16] = 0;
    bytes[17] = 0;
    bytes[18] = 0x02;
    bytes[19] = 0x58;
    bytes[20] = 0;
    bytes[21] = 0;
    bytes[22] = 0x54;
    bytes[23] = 0xd8;
    expect(mp4DurationSecondsFromHeader(bytes)).toBeCloseTo(36.2, 5);
  });

  it('repete o vídeo infinito em duas faixas com a duração real', () => {
    const adapted = adaptPlaylistForInstalledApk({
      items: [video()],
      repeatContinuously: true,
      nowMs: 1_700_000_000_000,
      elapsedMs: 38_000,
      paused: false,
      playlistVersion: 4,
      probedSecondsByItemId: new Map([['vid', 36.2]]),
    });

    expect(adapted.items.map((item) => [item.id, item.durationSeconds])).toEqual([
      ['vid~0', 38],
      ['vid~1', 38],
    ]);
    expect(adapted.hallSync).toMatchObject({
      playlistVersion: 4,
      itemIndex: 1,
      offsetMs: 0,
      paused: false,
    });
  });

  it('não altera playlist sem vídeo', () => {
    const image: InstalledApkItem = {
      id: 'img',
      contentType: 'image_url',
      url: 'https://example.test/a.jpg',
      durationSeconds: 15000,
      playbackMode: 'once',
      sortOrder: 0,
    };
    const adapted = adaptPlaylistForInstalledApk({
      items: [image],
      repeatContinuously: true,
      nowMs: 0,
      elapsedMs: 0,
      paused: false,
      playlistVersion: 1,
    });
    expect(adapted.items).toEqual([image]);
    expect(adapted.hallSync).toBeNull();
  });

  it('um vídeo único com repetição da playlist também alterna o índice', () => {
    const adapted = adaptPlaylistForInstalledApk({
      items: [video({ playbackMode: 'once' })],
      repeatContinuously: true,
      nowMs: 0,
      elapsedMs: 0,
      paused: false,
      playlistVersion: 1,
    });
    expect(adapted.items).toHaveLength(2);
    expect(adapted.items[0].durationSeconds).toBe(120);
    expect(adapted.hallSync?.itemIndex).toBe(0);
  });
});

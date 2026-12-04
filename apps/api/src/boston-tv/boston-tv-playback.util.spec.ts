import {
  advancePlaylistIndex,
  itemPlaybackSlotMs,
  normalizePlaybackMode,
  normalizePlaybackSettings,
} from './boston-tv-playback.util';

describe('boston tv playback', () => {
  const image = {
    contentType: 'image_url',
    durationSeconds: 10,
    playbackMode: 'once' as const,
  };

  it('repete a playlist de um item sem duplicar entrada', () => {
    const step = advancePlaylistIndex(0, 1, true);
    expect(step).toEqual({ index: 0, stopped: false, wrapped: true });
  });

  it('para no último item quando a playlist não repete', () => {
    const step = advancePlaylistIndex(1, 2, false);
    expect(step).toEqual({ index: 1, stopped: true, wrapped: false });
  });

  it('avança uma vez e reinicia quando a playlist repete', () => {
    expect(advancePlaylistIndex(0, 2, true).index).toBe(1);
    expect(advancePlaylistIndex(1, 2, true)).toEqual({
      index: 0,
      stopped: false,
      wrapped: true,
    });
  });

  it('imagem uma vez usa a duração normal', () => {
    expect(itemPlaybackSlotMs(image)).toBe(10_000);
  });

  it('imagem em quantidade multiplica a duração', () => {
    expect(itemPlaybackSlotMs({ ...image, playbackMode: 'count', repeatCount: 3 })).toBe(30_000);
  });

  it('imagem por tempo usa a duração informada', () => {
    expect(
      itemPlaybackSlotMs({ ...image, playbackMode: 'duration', repeatDurationSeconds: 45 }),
    ).toBe(45_000);
  });

  it('loop infinito não agenda avanço', () => {
    expect(itemPlaybackSlotMs({ ...image, playbackMode: 'infinite' })).toBeNull();
  });

  it('normaliza modo desconhecido para uma vez', () => {
    expect(normalizePlaybackMode('nope')).toBe('once');
    expect(normalizePlaybackSettings({ playbackMode: 'count', repeatCount: 0 })).toEqual({
      playbackMode: 'count',
      repeatCount: 1,
      repeatDurationSeconds: null,
    });
  });
});

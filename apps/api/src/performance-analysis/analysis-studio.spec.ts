import { virtualClipBounds } from './analysis-virtual-clip.util';
import { parseStudioLayout, switchStudioMode } from '../../../web/src/lib/analysis-studio-layout';
import { virtualClipBounds as webClip } from '../../../web/src/lib/analysis-virtual-clip';

describe('Analysis Studio v2', () => {
  it('calcula o clipe virtual do gol e respeita a duração do vídeo', () => {
    const eventMs = (34 * 60 + 21) * 1000;
    const clip = virtualClipBounds(eventMs, 15000, 5000, 90 * 60 * 1000);
    expect(clip).toEqual({ startMs: (34 * 60 + 6) * 1000, endMs: (34 * 60 + 26) * 1000 });
    expect(webClip(eventMs, 15000, 5000, 90 * 60 * 1000)).toEqual(clip);
    expect(virtualClipBounds(2000, 15000, 5000, 4000)).toEqual({ startMs: 0, endMs: 4000 });
  });

  it('troca o modo e restaura o layout sem apagar o restante do estado', () => {
    const saved = parseStudioLayout(null);
    const next = switchStudioMode({ ...saved, leftWidth: 510, collapsedRight: true }, 'codeboard');
    expect(next.mode).toBe('codeboard');
    expect(next.leftWidth).toBe(510);
    expect(next.collapsedRight).toBe(true);
    expect(next.maximized).toBe('none');
    const restored = parseStudioLayout(JSON.stringify(next));
    expect(restored.mode).toBe('codeboard');
    expect(restored.leftWidth).toBe(510);
    expect(parseStudioLayout('{')).toEqual(saved);
  });
});

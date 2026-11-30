import { dragStudioDivider, parseStudioLayout, toggleStudioPanel } from '../../../web/src/lib/analysis-studio-layout';
import {
  clipShouldStop,
  displayedVideoRect,
  editClipBounds,
  eventsToCsv,
  filterStudioEvents,
  planTemplateApply,
  playerStatistics,
  tagCounts,
} from '../../../web/src/lib/analysis-studio-completion';

const event = {
  id: 'e1',
  tagId: 't1',
  tagLabel: 'Finalização',
  playerId: 'p1',
  playerName: 'Ana',
  outcome: 'certo',
  period: '1T',
  startMs: 1000,
  fieldX: 0.2,
  fieldY: 0.4,
};

describe('Analysis Studio 081', () => {
  it('arrasta as divisórias e recolhe cada painel sem zerar o layout', () => {
    const base = parseStudioLayout(null);
    const wider = dragStudioDivider(base, 'left', 80, { width: 1600, height: 900 });
    expect(wider.leftWidth).toBe(base.leftWidth + 80);
    expect(wider.mode).toBe(base.mode);
    const tags = toggleStudioPanel(wider, 'tags');
    expect(tags.collapsedPanels.tags).toBe(true);
    expect(tags.collapsedPanels.players).toBe(false);
    const saved = parseStudioLayout(JSON.stringify(tags));
    expect(saved.collapsedPanels.tags).toBe(true);
    expect(saved.leftWidth).toBe(wider.leftWidth);
  });

  it('para o clipe no fim e recusa intervalo invertido', () => {
    expect(clipShouldStop(26000, 26000)).toBe(true);
    expect(clipShouldStop(10000, 26000)).toBe(false);
    expect(editClipBounds({ startMs: 1000, endMs: 4000 }, { endMs: 90000 }, 50000)).toEqual({
      startMs: 1000,
      endMs: 50000,
    });
    expect(editClipBounds({ startMs: 1000, endMs: 4000 }, { startMs: 5000, endMs: 4000 }, 90000)).toEqual({
      error: 'O fim do clipe precisa ser depois do início.',
    });
  });

  it('filtra eventos, soma o atleta uma vez e não trata ação sem resultado como erro', () => {
    const rows = [
      event,
      { ...event, id: 'e2', outcome: null, tagLabel: 'Passe' },
      { ...event, id: 'e3', playerId: null, playerName: null, outcome: null, tagLabel: 'Cruzamento' },
    ];
    expect(filterStudioEvents(rows, { outcome: 'certo', period: '1T' })).toHaveLength(1);
    const stats = playerStatistics(rows);
    expect(stats).toHaveLength(1);
    expect(stats[0]?.total).toBe(2);
    expect(stats[0]?.incorrect).toBe(0);
    expect(stats[0]?.successPct).toBe(100);
    expect(tagCounts(rows).find((row) => row.tag === 'Cruzamento')?.total).toBe(1);
  });

  it('aplica modelo sem renomear tag que já tem evento e alinha o desenho na imagem', () => {
    const plan = planTemplateApply(
      [{ id: 't1', label: 'Finalização', sortOrder: 1, eventCount: 4 }],
      [{ id: 't1', label: 'Chute', sortOrder: 2, eventCount: 0, color: '#f00' }],
    );
    expect(plan.restyle[0]?.label).toBe('Finalização');
    expect(plan.restyle[0]?.color).toBe('#f00');
    const rect = displayedVideoRect({ width: 1600, height: 900 }, { width: 1920, height: 1080 });
    expect(rect.y).toBe(0);
    expect(rect.width).toBe(1600);
    expect(eventsToCsv([event], [{ eventId: 'e1', startMs: 0, endMs: 2000 }])).toContain('Finalização');
  });
});

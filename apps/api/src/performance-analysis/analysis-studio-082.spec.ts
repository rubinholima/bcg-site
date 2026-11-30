import { displayedVideoRect } from '../../../web/src/lib/analysis-studio-completion';
import {
  applyHandleDrag,
  applyLabelSelection,
  chartRows,
  clientToVideoNorm,
  eventsForChart,
  exportRowsOmitMedia,
  heatmapCounts,
  moveItem,
  nextQueueIndex,
  pointerToTimelineMs,
  resizeCircle,
  spatialPoints,
  teamTotals,
} from '../../../web/src/lib/analysis-studio-082';

describe('Analysis Studio 082', () => {
  it('reordena o quadro e converte o arrasto da timeline', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(pointerToTimelineMs({ clientX: 150, trackLeft: 100, trackWidth: 200, spanMs: 10000 })).toBe(2500);
    const moved = applyHandleDrag({ startMs: 1000, endMs: 4000 }, 'end', 90000, 8000);
    expect(moved).toEqual({ startMs: 1000, endMs: 8000 });
    expect(applyHandleDrag({ startMs: 1000, endMs: 4000 }, 'start', 5000, 8000)).toEqual({
      error: 'O fim do clipe precisa ser depois do início.',
    });
  });

  it('aplica etiqueta exclusiva sem apagar outro grupo', () => {
    const catalog = [
      { id: '1', name: 'Primeiro tempo', group: 'tempo', color: '#fff', shortcut: 'q', exclusive: true, archived: false, sort: 1 },
      { id: '2', name: 'Segundo tempo', group: 'tempo', color: '#fff', shortcut: 'w', exclusive: true, archived: false, sort: 2 },
      { id: '3', name: 'Ação correta', group: 'resultado', color: '#0f0', shortcut: 'e', exclusive: true, archived: false, sort: 3 },
    ];
    const next = applyLabelSelection(['Primeiro tempo', 'Ação correta'], catalog[1], catalog);
    expect(next).toEqual(['Ação correta', 'Segundo tempo']);
  });

  it('alinha o desenho na imagem e ignora a faixa preta', () => {
    const frame = displayedVideoRect({ width: 1600, height: 900 }, { width: 1920, height: 800 });
    expect(frame.y).toBeGreaterThan(0);
    expect(clientToVideoNorm({ x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }, frame)).toEqual({
      x: 0.5,
      y: 0.5,
    });
    expect(clientToVideoNorm({ x: 10, y: 10 }, frame)).toBeNull();
    expect(resizeCircle({ cx: 0.5, cy: 0.5, rx: 0.1, ry: 0.1 }, { x: 0.8, y: 0.7 }).rx).toBeCloseTo(0.3);
  });

  it('usa o mesmo conjunto no gráfico, no mapa e no total do time', () => {
    const events = [
      { id: 'e1', tagId: 't1', tagLabel: 'Passe', playerId: 'p1', playerName: 'Ana', outcome: 'certo', period: '1T', startMs: 1000, fieldZoneKey: 'esq_meio', fieldX: 0.2, fieldY: 0.4, destX: 0.6, destY: 0.5 },
      { id: 'e2', tagId: 't1', tagLabel: 'Passe', playerId: null, playerName: null, outcome: null, period: '1T', startMs: 70000, fieldZoneKey: null, fieldX: null, fieldY: null },
    ];
    const chart = { id: 'c1', title: 'Passes', type: 'bar' as const, tagId: 't1' };
    const matching = eventsForChart(events, chart);
    expect(chartRows(events, chart)[0]?.eventIds).toEqual(matching.map((event) => event.id));
    expect(teamTotals(events)).toMatchObject({ total: 2, correct: 1, incorrect: 0, unclassified: 1 });
    expect(heatmapCounts(events).esq_meio).toBe(1);
    expect(spatialPoints(events, ['t1'])).toEqual([{ id: 'e1', x: 0.2, y: 0.4, destX: 0.6, destY: 0.5 }]);
    expect(spatialPoints(events, [])).toEqual([]);
    expect(nextQueueIndex(0, 2)).toBe(1);
    expect(exportRowsOmitMedia([['e1', 'Passe', '0.2']])).toBe(true);
  });
});

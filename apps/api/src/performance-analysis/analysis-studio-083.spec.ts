import {
  adjustLineEnd,
  adjustPolygonVertex,
  adjustRect,
  analysisReportHtml,
  chartMarkup,
  freezeReview,
  readLabels,
  renameTemplate,
  reorderCollection,
  writeLabels,
} from '../../../web/src/lib/analysis-studio-083';

describe('Analysis Studio 083', () => {
  it('mantém etiqueta antiga em texto e grava a nova com grupo exclusivo', () => {
    const labels = readLabels(['geral::Primeiro tempo', { id: '2', name: 'Ação correta', group: 'resultado', exclusive: true, color: '#0f0', shortcut: 'e', archived: false, sort: 1 }]);
    expect(labels[0]?.name).toBe('Primeiro tempo');
    expect(labels[1]?.exclusive).toBe(true);
    expect(writeLabels(labels)[1]?.shortcut).toBe('e');
  });

  it('renomeia o modelo e reordena a coleção sem apagar o evento', () => {
    expect(renameTemplate([{ id: 't', name: 'Coletiva' }], 't', 'Pós-jogo')[0]?.name).toBe('Pós-jogo');
    const items = reorderCollection([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 2, 0);
    expect(items.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('ajusta seta, polígono, quadro congelado e o tipo do gráfico', () => {
    expect(adjustLineEnd({ x1: 0, y1: 0, x2: 1, y2: 1 }, 'end', { x: 0.4, y: 0.2 }).x2).toBe(0.4);
    expect(adjustLineEnd({ x1: 0, y1: 0, x2: 1, y2: 1 }, 'control', { x: 0.5, y: 0.1 }).cy).toBe(0.1);
    expect(adjustPolygonVertex([{ x: 0, y: 0 }, { x: 1, y: 1 }], 1, { x: 0.2, y: 0.3 })[1]).toEqual({ x: 0.2, y: 0.3 });
    expect(adjustRect({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.5, y: 0.4 }).w).toBeCloseTo(0.4);
    expect(freezeReview(1200)).toEqual({ seekMs: 1200, paused: true, showDrawing: true });
    expect(chartMarkup('pie', [{ name: 'Passe', total: 1 }, { name: 'Chute', total: 1 }])).toContain('data-chart="pie"');
    const html = analysisReportHtml({
      clubName: 'Boston City',
      title: 'Pós-jogo',
      analyst: 'Analista',
      date: '2026-11-30',
      filters: '1º tempo',
      observations: 'Pressão alta',
      charts: [{ title: 'Ações', type: 'donut', rows: [{ name: 'Passe', total: 2 }] }],
      zones: [{ zone: 'esq_meio', total: 2 }],
    });
    expect(html).toContain('Boston City');
    expect(html).toContain('data-chart="donut"');
    expect(html).not.toContain('http');
  });
});

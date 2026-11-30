import { parseFpfFixtureTable } from './fpf-fixture.parser';

export type FpfReportParse = {
  format: 'tabela' | 'desconhecido';
  season: string | null;
  fixtures: ReturnType<typeof parseFpfFixtureTable>['fixtures'];
  lineupSupported: false;
  players: [];
};

/** A súmula eletrônica pública não veio no handler consultado. Não inventa escalação. */
export function parseFpfMatchReport(text: string): FpfReportParse {
  const table = parseFpfFixtureTable(text);
  return {
    format: table.fixtures.length ? 'tabela' : 'desconhecido',
    season: table.season,
    fixtures: table.fixtures,
    lineupSupported: false,
    players: [],
  };
}

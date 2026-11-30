export type FpfFixtureRow = {
  matchNumber: string;
  dateLabel: string;
  timeLabel: string;
  home: string;
  away: string;
  groupNumber: string | null;
  venue: string | null;
  season: string;
  sourceKey: string;
};

export function parseFpfFixtureTable(text: string): { season: string | null; fixtures: FpfFixtureRow[] } {
  const season = text.match(/20\d{2}/)?.[0] ?? null;
  const fixtures: FpfFixtureRow[] = [];
  let groupNumber: string | null = null;
  let venue: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const group = line.match(/GRUPO\s+([^|]+)\|\s*(\d+)/i);
    if (group) {
      venue = group[1].trim();
      groupNumber = group[2];
      continue;
    }
    const match = line.match(/^\|\s*(\d+)\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*x\s*\|\s*([^|]+)\|/i);
    if (!match || !season) continue;
    const matchNumber = match[1];
    fixtures.push({
      matchNumber,
      dateLabel: match[2].trim(),
      timeLabel: match[3].trim(),
      home: match[4].trim(),
      away: match[5].trim(),
      groupNumber,
      venue,
      season,
      sourceKey: `fpf:${season}:jogo:${matchNumber}`,
    });
  }
  return { season, fixtures };
}

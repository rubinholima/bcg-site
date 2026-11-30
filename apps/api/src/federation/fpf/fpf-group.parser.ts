export type FpfGroupClub = { name: string; state: string; sourceKey: string };
export type FpfGroup = { number: number; city: string; sourceKey: string; clubs: FpfGroupClub[] };

export function clubSourceKey(name: string, state: string): string {
  return `${name} ${state}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function parseFpfGroupBulletin(text: string): FpfGroup[] {
  const groups: FpfGroup[] = [];
  let current: FpfGroup | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(/^GRUPO\s+(\d+)\s+(.+)$/i);
    if (header) {
      const number = Number(header[1]);
      current = {
        number,
        city: header[2].trim(),
        sourceKey: `grupo-${String(number).padStart(2, '0')}`,
        clubs: [],
      };
      groups.push(current);
      continue;
    }
    if (!current || /^GRUPOS\s+\d+/i.test(line) || /^F\s*E\s*D\s*E\s*R/i.test(line)) continue;
    const club = line.match(/^(.+?)\s+([A-Z]{2})$/);
    if (!club) continue;
    const name = club[1].trim();
    const state = club[2];
    current.clubs.push({ name, state, sourceKey: clubSourceKey(name, state) });
  }
  return groups;
}

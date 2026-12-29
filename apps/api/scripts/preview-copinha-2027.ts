// Prévia local determinística. Não carrega o Prisma, a aplicação ou credenciais.
import { COPINHA_2027_GROUP_BULLETIN } from '../src/federation/fpf/copinha-2027-bulletin';
import { parseFpfGroupBulletin } from '../src/federation/fpf/fpf-group.parser';
import { COPINHA_KEY, planCopinha } from '../src/federation/fpf/copinha-2027';

const groups = parseFpfGroupBulletin(COPINHA_2027_GROUP_BULLETIN).map((group) => ({
  ...group, id: group.sourceKey,
  clubs: group.clubs.map((club) => ({ ...club, id: club.sourceKey, groupId: group.sourceKey })),
}));
const input = {
  id: 'cmx3xy8vk0001p8bue95ohc9w', sourceKey: COPINHA_KEY, federation: 'fpf',
  season: '2027', groups, fixtures: [], provenance: null,
};
const first = planCopinha(input);
const { fixtures, token, ...summary } = first.preview;
const broadcasters: Record<string, number> = {};
const games = new Map<string, number>();
for (const row of fixtures) {
  broadcasters[row.broadcaster] = (broadcasters[row.broadcaster] ?? 0) + 1;
  for (const id of [row.homeClubId, row.awayClubId]) games.set(id, (games.get(id) ?? 0) + 1);
}
const persisted = {
  ...input,
  fixtures: first.creates.map((row) => ({ sourceKey: row.sourceKey, phase: 'group', ...row.fields })),
  groups: groups.map((group) => ({
    ...group,
    city: first.cityUpdates.find((row) => row.id === group.id)?.city ?? group.city,
    clubs: group.clubs.map((club) => ({ ...club, name: first.renames.get(club.id) ?? club.name })),
  })),
  provenance: { copinha: first.snapshot },
};
const again = planCopinha(persisted);
// Reproduz uma atualização sobre a publicação original, sem inventar datas.
const baseline = persisted.fixtures.map((row) => {
  const change = summary.corrections.find((item) => String(item.number) === row.matchNumber);
  if (!change) return row;
  const timeLabel = change.from.slice(6, 11);
  return { ...row, timeLabel, venue: change.from.split(' · ')[1],
    kickoffAt: new Date(row.dateLabel + 'T' + timeLabel + ':00-03:00') };
});
const revision = planCopinha({ ...persisted, fixtures: baseline });
if (revision.creates.length || revision.updates.length !== summary.corrections.length) {
  throw new Error('Divergência na conciliação das retificações.');
}
if (games.size !== 128 || [...games.values()].some((n) => n !== 3) ||
    again.preview.unchanged !== 192 || again.renames.size || again.cityUpdates.length) {
  throw new Error('A prévia não fechou as contagens ou não é idempotente.');
}
console.log(JSON.stringify(process.argv.includes('--fixtures') ? fixtures : {
  ...summary, broadcasters, repeatUnchanged: again.preview.unchanged, amendedExisting: revision.updates.length,
}, null, 2));

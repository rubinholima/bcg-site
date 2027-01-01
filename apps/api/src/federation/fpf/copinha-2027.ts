import { validateTransmissionUrl } from '../transmission-url';
import { createHash } from 'node:crypto';
import { clubSourceKey } from './fpf-group.parser';
import { PDF_SHA256, PDF_TABLE } from './copinha-2027-source';
import { isSupervisorMatchLocked, overlaySupervisorCopinhaFields, type MatchEditStatus } from '../../captacao/competition-match-edit.util';

export const COPINHA_KEY = 'fpf:copinha-sil:2027';
export const TABLE_URL = 'https://futebolpaulista.com.br/Repositorio/Noticia/33717/33717_15122026192424_0.pdf';
export const FPF_GAMES = 'https://www.futebolpaulista.com.br/Competicoes/Tabela.aspx?ano=2027&idCampeonato=75&idCategoria=45&nav=1';
export const FPF_REPORTS = FPF_GAMES.replace('Tabela.aspx', 'Sumulas.aspx');
const GROUP_12 = 'https://ge.globo.com/sp/tem-esporte/futebol/copa-sp-de-futebol-junior/noticia/2026/12/23/estadio-sede-da-copinha-alaga-e-fpf-muda-local-de-jogos-da-primeira-fase.ghtml';
const GROUP_32 = 'https://minutelab.com.br/competicoes/copa-sao-paulo-de-futebol-junior/2027';
const FFDF = 'https://www.ffdf.com.br/pt/noticias/view.php?q=1366';
const channels = new Map([['P', 'YouTube Paulistão'], ['C', 'CazéTV · YouTube'], ['R', 'Record'], ['A', 'Record · TV aberta']]);

// Retificações separadas da extração. As quatro da rodada 1 constam na tabela pública da FPF.
// Sem link individual confirmado, o canal não deve virar link para uma transmissão genérica.
const changes = new Map<number, [string, string]>([
  [23, ['15:00', FPF_GAMES]], [24, ['17:15', FPF_GAMES]],
  [87, ['15:00', GROUP_12]], [88, ['17:15', GROUP_12]],
  [151, ['15:00', GROUP_12]], [152, ['17:15', GROUP_12]],
  [63, ['10:00', FPF_GAMES]], [64, ['13:15', FPF_GAMES]],
  [127, ['10:00', GROUP_32]], [128, ['13:15', FFDF]],
]);

type Club = { id: string; groupId: string | null; name: string; state: string | null; sourceKey: string };
type Group = { id: string; sourceKey: string; city: string | null; clubs: Club[] };
type ScheduleFields = {
  matchNumber: string; groupId: string; kickoffAt: Date; dateLabel: string; timeLabel: string;
  venue: string; homeClubId: string; awayClubId: string; homeLabel: string; awayLabel: string; sourceUrl: string;
};
type Existing = { sourceKey: string; phase: string } & { [K in keyof ScheduleFields]: ScheduleFields[K] | null };
type Info = { round: number; city: string; broadcaster: string; transmissionUrl: string | null; correction: string | null };
type Match = { sourceKey: string; fields: ScheduleFields; info: Info; fixtureStatus?: MatchEditStatus };

// Canal verificado Paulistão. Chave da tabela 33717, edição, rodada e emissora
// conferidas em 29/12/2026. Uma retificação revisada tem precedência.
const broadcasts = new Map([
  ['fpf:2027:jogo:28', 'https://www.youtube.com/watch?v=dYWGJ3obqtM'],
  ['fpf:2027:jogo:37', 'https://www.youtube.com/watch?v=s46QfKzaFRE'],
]);

export function copinhaMetadata(provenance: unknown, key: string): Info | undefined {
  const stored = (provenance as { copinha?: { matches?: Record<string, Info> } } | null)?.copinha?.matches?.[key];
  if (!stored || stored.transmissionUrl || stored.correction || stored.broadcaster !== channels.get('P') || stored.round !== 1) return stored;
  return { ...stored, transmissionUrl: broadcasts.get(key) ?? null };
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function identity(value: string) {
  const state = value.slice(-2);
  check(/ [A-Z]{2}$/.test(value), 'Clube sem UF: ' + value);
  return clubSourceKey(value.slice(0, -3), state);
}

export type ScheduleCorrection = {
  number: number; date: string; time: string; venue: string; city: string; broadcaster: string;
  source: string; transmissionUrl: string;
};

function validatedCorrection(input: ScheduleCorrection): ScheduleCorrection {
  check(Number.isInteger(input.number) && input.number >= 1 && input.number <= 192, 'Jogo inválido.');
  const source = new URL(input.source);
  check(source.protocol === 'https:' && !source.username && !source.password && !source.port &&
    /^(www\.)?futebolpaulista\.com\.br$/.test(source.hostname) && source.pathname !== '/', 'Fonte FPF inválida.');
  const link = input.transmissionUrl.trim() ? validateTransmissionUrl(input.transmissionUrl) : '';
  check([input.city, input.venue, input.broadcaster].every((v) => v.trim().length && v.length < 200) &&
    /^2027-01-\d{2}$/.test(input.date), 'Dados da correção incompletos.');
  return { number: input.number, date: input.date, time: input.time, venue: input.venue.trim(), city: input.city.trim(),
    broadcaster: input.broadcaster.trim(), source: source.href, transmissionUrl: link };
}

export function planCopinha(input: {
  id: string; federation: string; sourceKey: string; season: string; updatedAt?: Date;
  groups: Group[]; fixtures: Existing[]; provenance: unknown;
}, correction?: ScheduleCorrection) {
  const reviewed: Record<string, ScheduleCorrection> = {};
  const previous = input.provenance as { copinha?: { reviewed?: Record<string, ScheduleCorrection> } } | null;
  for (const row of Object.values(previous?.copinha?.reviewed ?? {})) reviewed[row.number] = validatedCorrection(row);
  if (correction) {
    const proposed = validatedCorrection(correction);
    reviewed[proposed.number] = proposed;
  }
  check(input.federation === 'fpf' && input.season === '2027' && input.sourceKey === COPINHA_KEY,
    'Selecione a Copinha Sil 2027 já cadastrada.');
  check(input.groups.length === 32, 'A competição precisa dos 32 grupos do boletim.');
  const matches: Match[] = [];
  const numbers = new Set<number>();
  const clubs = new Set<string>();
  const renames = new Map<string, string>();
  const cities = new Map<string, string>();
  const corrections: Array<{ number: number; from: string; to: string; source: string }> = [];

  for (const block of PDF_TABLE.trim().split(/^# /m).filter(Boolean)) {
    const [header, ...rows] = block.trim().split('\n');
    const [index, sede, stadium] = header.split('|');
    const group = input.groups.find((g) => g.sourceKey === 'grupo-' + index.padStart(2, '0'));
    check(group && group.clubs.length === 4 && rows.length === 6 && sede && stadium, 'Grupo inválido: ' + index);
    const city = index === '12' ? 'Santana de Parnaíba' : sede.endsWith(' - CAPITAL') ? 'São Paulo' : sede;
    const venue = index === '12' ? 'Estádio Municipal Prefeito Gabriel Marques da Silva' : stadium;
    cities.set(group.id, city);
    const pairs = new Set<string>();
    const appearances = new Set<string>();
    const resolve = (label: string) => {
      const key = identity(label);
      const candidates = group.clubs.filter((c) =>
        c.groupId === group.id && c.state === label.slice(-2) && c.sourceKey === key &&
        clubSourceKey(c.name, c.state) === key);
      check(candidates.length === 1, 'Clube ausente ou ambíguo no grupo ' + index + ': ' + label);
      const club = candidates[0];
      clubs.add(club.id);
      if (/[\uE080-\uE08F]/.test(club.name)) renames.set(club.id, label.slice(0, -3));
      return club.id;
    };

    for (const line of rows) {
      const [number, date, originalTime, home, away, code] = line.split('|');
      const n = Number(number);
      const round = Math.ceil(n / 64);
      const broadcaster = channels.get(code);
      check(Number.isInteger(n) && n >= 1 && n <= 192 && !numbers.has(n) && broadcaster &&
        Math.floor(((n - 1) % 64) / 2) + 1 === Number(index), 'Número, grupo ou canal inválido: ' + number);
      numbers.add(n);
      const homeClubId = resolve(home);
      const awayClubId = resolve(away);
      check(homeClubId !== awayClubId, 'Adversários iguais: ' + number);
      pairs.add([homeClubId, awayClubId].sort().join('/'));
      for (const clubId of [homeClubId, awayClubId]) appearances.add(round + ':' + clubId);
      const change = changes.get(n);
      const revision = reviewed[n];
      const timeLabel = revision?.time ?? change?.[0] ?? originalTime;
      const location = revision?.venue ?? venue;
      const source = revision?.source ?? change?.[1] ?? null;
      check(/^\d{2}\/01$/.test(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(timeLabel), 'Data ou hora inválida: ' + number);
      const dateLabel = revision?.date ?? '2027-01-' + date.slice(0, 2);
      const kickoffAt = new Date(dateLabel + 'T' + timeLabel + ':00-03:00');
      check(Number.isFinite(kickoffAt.getTime()) && dateLabel >= '2027-01-02' && dateLabel <= (revision ? '2027-01-25' : '2027-01-11'), 'Data inválida: ' + number);
      if (source) corrections.push({ number: n, from: date + ' ' + originalTime + ' · ' + stadium,
        to: dateLabel + ' ' + timeLabel + ' · ' + location + ' · ' + (revision?.broadcaster ?? broadcaster), source });
      const sourceKey = 'fpf:2027:jogo:' + number;
      const baseFields = { matchNumber: String(number), groupId: group.id, kickoffAt, dateLabel, timeLabel, venue: location,
        homeClubId, awayClubId, homeLabel: home, awayLabel: away, sourceUrl: TABLE_URL };
      const baseInfo = { round, city: revision?.city ?? city, broadcaster: revision?.broadcaster ?? broadcaster,
        transmissionUrl: revision ? revision.transmissionUrl || null :
          code === 'P' && !source ? broadcasts.get(sourceKey) ?? null : null, correction: source };
      const overlay = overlaySupervisorCopinhaFields(input.provenance, sourceKey, baseFields, baseInfo);
      matches.push({
        sourceKey,
        fields: overlay.fields,
        info: overlay.info,
        fixtureStatus: overlay.status,
      });
    }
    check(pairs.size === 6 && appearances.size === 12, 'Confrontos ou rodadas inconsistentes no grupo ' + index);
  }
  check(numbers.size === 192 && clubs.size === 128 && cities.size === 32, 'Tabela incompleta.');
  const existing = new Map(input.fixtures.map((row) => [row.sourceKey, row]));
  check(existing.size === input.fixtures.length, 'Chaves de jogo duplicadas.');
  const official = new Set(matches.map((row) => row.sourceKey));
  for (const old of input.fixtures) {
    check((old.phase === 'knockout' && (!old.matchNumber || !numbers.has(Number(old.matchNumber)))) || official.has(old.sourceKey), 'Jogo fora do padrão. Concilie antes de importar: ' + old.sourceKey);
  }
  const creates: Match[] = [];
  const updates: Match[] = [];
  const metadata: Record<string, Info> = {};
  for (const game of matches) {
    const old = existing.get(game.sourceKey);
    const fields = game.fields;
    metadata[game.sourceKey] = game.info;
    if (!old) {
      creates.push(game);
      continue;
    }
    check(old.phase === 'group' && (!old.matchNumber || old.matchNumber === fields.matchNumber) &&
      (!old.homeClubId || old.homeClubId === fields.homeClubId) && (!old.awayClubId || old.awayClubId === fields.awayClubId),
      'Identidade divergente no jogo ' + fields.matchNumber + '. Revisão manual necessária.');
    const before = copinhaMetadata(input.provenance, game.sourceKey);
    if (old.kickoffAt?.getTime() !== fields.kickoffAt.getTime() ||
      (Object.keys(fields) as (keyof ScheduleFields)[]).some((key) => key !== 'kickoffAt' && fields[key] !== old[key]) ||
      (Object.keys(game.info) as (keyof Info)[]).some((key) => before?.[key] !== game.info[key])) updates.push(game);
  }
  const cityUpdates = input.groups.filter((group) => group.city !== cities.get(group.id))
    .map((group) => ({ id: group.id, city: cities.get(group.id)! }));
  const version = 'FPF 33717 · 15/12/2026 · ajustes de 23/12/2026';
  const snapshot = { version, sha256: PDF_SHA256, source: TABLE_URL, table: FPF_GAMES, reviewed, matches: metadata };
  const token = createHash('sha256').update(JSON.stringify([
    input.id, input.updatedAt, snapshot, creates, updates, [...renames], cityUpdates.sort((a, b) => a.id.localeCompare(b.id)),
  ])).digest('hex');
  return {
    creates, updates, renames, cityUpdates, snapshot,
    preview: {
      competitionId: input.id, version, token, total: matches.length, clubs: clubs.size, groups: cities.size,
      create: creates.length, update: updates.length, unchanged: matches.length - creates.length - updates.length,
      correctedNames: [...renames.values()], corrections, sourceUrl: TABLE_URL,
      fixtures: matches.map(({ fields, info }) => ({
        ...fields, ...info, competitionId: input.id, season: input.season, group: Math.floor(((Number(fields.matchNumber) - 1) % 64) / 2) + 1,
      })),
    },
  };
}

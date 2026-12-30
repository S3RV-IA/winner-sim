import { beforeAll, expect, it } from 'vitest';
import { db } from '../db/db';
import { isBanned, pendingBan } from './bans';
import { ensureGame } from './init';
import { resetMatch, setManualResult } from './simulate';
import type { Match, Player } from './types';

beforeAll(async () => {
  await ensureGame();
});

it('el expulsado se pierde el siguiente partido, también si ese partido se deshace y se repite', async () => {
  const league = await db.matches.where('compId').equals('1-league-esp').toArray();
  const [a, b, c] = league.filter((m) => m.homeId === 'esp-rma' || m.awayId === 'esp-rma').sort((x, y) => x.slot - y.slot);
  const star = (await db.players.where('teamId').equals('esp-rma').toArray()).filter((p) => p.role !== 'GK').sort((x, y) => y.ovr - x.ovr)[0];
  await db.players.update(star.id, { ban: { matchId: a.id, seasonId: 1, slot: a.slot } });
  const get = async () => (await db.players.get(star.id))!;
  const played = async (m: Match) => (await db.results.get(m.id))!.players.some((l) => l.id === star.id);

  await setManualResult(b.id, [1, 0]);
  expect(await played(b)).toBe(false);
  expect(pendingBan(await get())).toBe(false);
  expect(isBanned(await get(), c)).toBe(false);

  // Cambiar el resultado o deshacer ese partido no le levanta la sanción
  await setManualResult(b.id, [2, 2]);
  expect(await played(b)).toBe(false);
  await resetMatch(b.id);
  expect(pendingBan(await get())).toBe(true);
  await setManualResult(b.id, [0, 1]);
  expect(await played(b)).toBe(false);
  expect(isBanned(await get(), c)).toBe(false);
});

it('al deshacer el partido de la expulsión desaparece la sanción', async () => {
  const m = (await db.matches.where('compId').equals('1-league-eng').toArray()).find((x) => x.status === 'scheduled')!;
  await setManualResult(m.id, [1, 1]);
  const p = (await db.players.where('teamId').equals(m.homeId).first())!;
  await db.players.update(p.id, { ban: { matchId: m.id, seasonId: 1, slot: m.slot } });
  await resetMatch(m.id);
  expect((await db.players.get(p.id))!.ban).toBeUndefined();
});

it('una roja en el último partido se cumple al empezar la temporada siguiente', () => {
  const p = { ban: { matchId: 'x', seasonId: 1, slot: 300 } } as Player;
  expect(isBanned(p, { id: 'y', seasonId: 2, slot: 1 } as Match)).toBe(true);
  expect(isBanned(p, { id: 'z', seasonId: 1, slot: 299 } as Match)).toBe(false);
});

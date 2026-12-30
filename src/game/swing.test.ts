import { beforeAll, expect, it } from 'vitest';
import { db } from '../db/db';
import { ensureGame } from './init';
import { ensureRolled, rerollAll, rerollPlayer, rerollTeam, rollPlayerSwing, seasonPlayer } from './swing';
import type { Player } from './types';

beforeAll(async () => {
  await ensureGame();
});

const plain = <T extends { swing?: number }>(xs: T[]) => xs.map((x) => ({ ...x, swing: undefined }));

it('repite el sorteo de todos sin acumular ni tocar los niveles originales', async () => {
  const [teams, players] = [await db.teams.toArray(), await db.players.toArray()];
  for (let i = 0; i < 3; i++) await rerollAll();
  const [teams2, players2] = [await db.teams.toArray(), await db.players.toArray()];
  expect(teams2.map((t) => t.swing)).not.toEqual(teams.map((t) => t.swing));
  for (const t of teams2) expect([-5, 0, 3]).toContain(t.swing);
  expect(plain(teams2)).toEqual(plain(teams));
  expect(plain(players2)).toEqual(plain(players));
});

it('los jugadores van en consonancia con su equipo', () => {
  const share = (team: number) => {
    const xs = Array.from({ length: 20000 }, () => rollPlayerSwing(team));
    return { down: xs.filter((x) => x < 0).length / xs.length, up: xs.filter((x) => x > 0).length / xs.length, min: Math.min(...xs), max: Math.max(...xs) };
  };
  const bad = share(-5);
  expect(bad.down).toBeGreaterThan(0.65);
  expect(bad.up).toBeGreaterThan(0.08);
  expect(bad.up).toBeLessThan(0.16);
  expect([bad.min, bad.max]).toEqual([-5, 2]);
  const good = share(3);
  expect(good.down).toBeLessThan(0.1);
  expect(good.up).toBeGreaterThan(0.48);
  expect([good.min, good.max]).toEqual([-2, 4]);
});

it('repetir un equipo cambia su sorteo y el de su plantilla, sin afectar a los demás', async () => {
  const others = async () => [(await db.teams.toArray()).filter((t) => t.id !== 'esp-rma'), (await db.players.toArray()).filter((p) => p.teamId !== 'esp-rma')];
  const squad = async () => (await db.players.where('teamId').equals('esp-rma').toArray()).map((p) => p.swing);
  const before = await others();
  for (let i = 0; i < 10; i++) {
    const old = (await db.teams.get('esp-rma'))!.swing;
    const oldSquad = await squad();
    expect(await rerollTeam('esp-rma')).not.toBe(old);
    expect(await squad()).not.toEqual(oldSquad);
  }
  expect(await others()).toEqual(before);
});

it('repetir un jugador siempre lo cambia, y solo a él', async () => {
  const [p, mate] = await db.players.where('teamId').equals('esp-bar').toArray();
  for (let i = 0; i < 10; i++) {
    const old = (await db.players.get(p.id))!.swing;
    expect(await rerollPlayer(p.id)).not.toBe(old);
  }
  expect(await db.players.get(mate.id)).toEqual(mate);
});

it('aplica los puntos sobre el nivel original', () => {
  const st = { role: 'ST', ovr: 90, fin: 97, lng: 80, hea: 80, dri: 80, pas: 80, cre: 80, def: 30, gk: 5, pac: 88, swing: 4 } as Player;
  expect(seasonPlayer(st)).toMatchObject({ ovr: 94, fin: 99, dri: 84, pac: 88, gk: 5 });
  expect(seasonPlayer({ ...st, role: 'GK', gk: 88, swing: -3 })).toMatchObject({ ovr: 87, gk: 85, pac: 88 });
});

it('partidas anteriores: los jugadores se ajustan al sorteo que ya tenía su equipo', async () => {
  const teams = await db.teams.toArray();
  await db.players.toCollection().modify((p: Player) => { delete p.swing; });
  await ensureRolled(1);
  expect(await db.teams.toArray()).toEqual(teams);
  const players = await db.players.toArray();
  expect(players.every((p) => p.swing !== undefined)).toBe(true);
  await ensureRolled(1);
  expect(await db.players.toArray()).toEqual(players);
});

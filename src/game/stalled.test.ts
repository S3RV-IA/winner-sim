import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { canCloseSeason } from './endSeason';
import { ensureGame } from './init';
import { play, resumeStalled } from './simulate';

describe('simulación interrumpida', () => {
  beforeAll(async () => {
    await db.delete();
    await db.open();
    await ensureGame();
    await play({});
  }, 400000);

  it('termina las competiciones y crea las rondas que quedaron a medias', async () => {
    expect(await canCloseSeason(1)).toBe(true);
    // Corte justo después de guardar los partidos: la liga no se marcó como terminada
    // y la final de la Champions nunca se creó (semifinales jugadas, sin final)
    const league = (await db.competitions.get('1-league-esp'))!;
    await db.competitions.put({ ...league, status: 'active', championId: undefined, runnerUpId: undefined });
    const ucl = (await db.competitions.where('seasonId').equals(1).filter((c) => c.type === 'ucl').first())!;
    const last = ucl.rounds[ucl.rounds.length - 1].round;
    await db.matches.where('compId').equals(ucl.id).filter((m) => m.round === last).delete();
    await db.trophies.where('seasonId').equals(1).filter((t) => t.compId === ucl.id || t.compId === league.id).delete();
    await db.competitions.put({ ...ucl, status: 'active', championId: undefined, runnerUpId: undefined });
    expect(await canCloseSeason(1)).toBe(false);
    expect(await db.matches.where('status').equals('scheduled').count()).toBe(0);

    // La liga se cierra; la Champions recibe su final pendiente
    expect(await resumeStalled(1)).toBe(2);
    expect((await db.competitions.get(league.id))!.championId).toBeTruthy();
    const pending = await db.matches.where('status').equals('scheduled').toArray();
    expect(pending.map((m) => m.round)).toEqual([last]);

    await play({});
    expect(await canCloseSeason(1)).toBe(true);
    expect(await db.trophies.where('seasonId').equals(1).filter((t) => t.compId === ucl.id).count()).toBe(1);
  }, 400000);
});

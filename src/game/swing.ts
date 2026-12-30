import { db } from '../db/db';
import type { Team } from './types';

/** Puntos de nivel de una mala y de una buena temporada. */
export const SWING_DOWN = -5;
export const SWING_UP = 3;

/** Sorteo de una temporada: un tercio de mala, un tercio de buena y un tercio normal, igual para todos los clubes. */
export function rollSwing(random: () => number = Math.random): number {
  const x = random();
  return x < 1 / 3 ? SWING_DOWN : x < 2 / 3 ? SWING_UP : 0;
}

/** Sortea cómo llega cada equipo a la temporada nueva. Sustituye al sorteo anterior: no se acumula. */
export function rollSeason(teams: Iterable<Team>): void {
  for (const t of teams) t.swing = rollSwing();
}

/**
 * Partidas anteriores a esta función: si la temporada en curso todavía no ha empezado, se sortea ya;
 * si está empezada, no cambia nada hasta la siguiente.
 */
export async function rollIfUnplayed(seasonId: number): Promise<void> {
  const teams = await db.teams.toArray();
  if (teams.some((t) => t.swing !== undefined)) return;
  if (await db.matches.where('seasonId').equals(seasonId).filter((m) => m.status === 'played').count()) return;
  rollSeason(teams);
  await db.teams.bulkPut(teams);
}

/** Repite el sorteo de todos los equipos para la temporada en curso. Los partidos ya jugados no cambian. */
export async function rerollAll(): Promise<void> {
  await db.transaction('rw', db.teams, async () => {
    const teams = await db.teams.toArray();
    rollSeason(teams);
    await db.teams.bulkPut(teams);
  });
}

/** Repite el sorteo de un solo equipo. Siempre sale algo distinto a lo que tenía. */
export async function rerollTeam(teamId: string): Promise<number> {
  return db.transaction('rw', db.teams, async () => {
    const before = (await db.teams.get(teamId))?.swing;
    let swing = rollSwing();
    while (swing === before) swing = rollSwing();
    await db.teams.update(teamId, { swing });
    return swing;
  });
}

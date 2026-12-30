import { db } from '../db/db';
import type { Player, Team } from './types';

/** Puntos de nivel de una mala y de una buena temporada. */
export const SWING_DOWN = -5;
export const SWING_UP = 3;

/** Sorteo de una temporada: un tercio de mala, un tercio de buena y un tercio normal, igual para todos los clubes. */
export function rollSwing(random: () => number = Math.random): number {
  const x = random();
  return x < 1 / 3 ? SWING_DOWN : x < 2 / 3 ? SWING_UP : 0;
}

/** Reparto de los jugadores según la temporada de su equipo: probabilidad de bajar y de subir (el resto sigue igual) y máximo de puntos. */
interface PlayerOdds {
  down: number;
  up: number;
  maxDown: number;
  maxUp: number;
}
const BAD_TEAM: PlayerOdds = { down: 0.7, up: 0.12, maxDown: 5, maxUp: 2 };
const NORMAL_TEAM: PlayerOdds = { down: 0.25, up: 0.25, maxDown: 3, maxUp: 3 };
const GOOD_TEAM: PlayerOdds = { down: 0.07, up: 0.53, maxDown: 2, maxUp: 4 };

/** Sorteo de un jugador, coherente con el de su equipo: en los que bajan empeora la mayoría y en los que suben casi nadie. */
export function rollPlayerSwing(teamSwing: number, random: () => number = Math.random): number {
  const o = teamSwing < 0 ? BAD_TEAM : teamSwing > 0 ? GOOD_TEAM : NORMAL_TEAM;
  const x = random();
  if (x < o.down) return -(1 + Math.floor(random() * o.maxDown));
  if (x < o.down + o.up) return 1 + Math.floor(random() * o.maxUp);
  return 0;
}

/** Sortea a los jugadores según lo que le haya tocado a su equipo. */
function rollPlayers(teams: Iterable<Team>, players: Iterable<Player>): void {
  const swings = new Map([...teams].map((t) => [t.id, t.swing ?? 0]));
  for (const p of players) p.swing = rollPlayerSwing(swings.get(p.teamId) ?? 0);
}

/** Sortea cómo llegan los equipos y sus jugadores a la temporada nueva. Sustituye al sorteo anterior: no se acumula. */
export function rollSeason(teams: Iterable<Team>, players: Iterable<Player>): void {
  const list = [...teams];
  for (const t of list) t.swing = rollSwing();
  rollPlayers(list, players);
}

/**
 * Partidas anteriores a los sorteos. Equipos: si la temporada en curso no ha empezado se sortea ya; si está empezada,
 * nada cambia hasta la siguiente. Jugadores: si su equipo ya tiene sorteo, reciben el suyo para que sean coherentes.
 */
export async function ensureRolled(seasonId: number): Promise<void> {
  await db.transaction('rw', db.teams, db.players, db.matches, async () => {
    const [teams, players] = await Promise.all([db.teams.toArray(), db.players.toArray()]);
    if (teams.some((t) => t.swing !== undefined)) {
      if (players.some((p) => p.swing !== undefined)) return;
      rollPlayers(teams, players);
    } else {
      if (await db.matches.where('seasonId').equals(seasonId).filter((m) => m.status === 'played').count()) return;
      rollSeason(teams, players);
      await db.teams.bulkPut(teams);
    }
    await db.players.bulkPut(players);
  });
}

/** Repite el sorteo de todos los equipos y jugadores para la temporada en curso. Los partidos ya jugados no cambian. */
export async function rerollAll(): Promise<void> {
  await db.transaction('rw', db.teams, db.players, async () => {
    const [teams, players] = await Promise.all([db.teams.toArray(), db.players.toArray()]);
    rollSeason(teams, players);
    await db.teams.bulkPut(teams);
    await db.players.bulkPut(players);
  });
}

/** Repite el sorteo de un equipo, y con él el de sus jugadores. El del equipo siempre sale distinto a lo que tenía. */
export async function rerollTeam(teamId: string): Promise<number> {
  return db.transaction('rw', db.teams, db.players, async () => {
    const team = (await db.teams.get(teamId))!;
    const before = team.swing;
    do team.swing = rollSwing();
    while (team.swing === before);
    const squad = await db.players.where('teamId').equals(teamId).toArray();
    rollPlayers([team], squad);
    await db.teams.update(teamId, { swing: team.swing });
    await db.players.bulkPut(squad);
    return team.swing;
  });
}

/** Repite el sorteo de un solo jugador, según la temporada de su equipo. Siempre sale algo distinto a lo que tenía. */
export async function rerollPlayer(playerId: string): Promise<number> {
  return db.transaction('rw', db.teams, db.players, async () => {
    const p = (await db.players.get(playerId))!;
    const teamSwing = (await db.teams.get(p.teamId))?.swing ?? 0;
    let swing = rollPlayerSwing(teamSwing);
    while (swing === (p.swing ?? 0)) swing = rollPlayerSwing(teamSwing);
    await db.players.update(playerId, { swing });
    return swing;
  });
}

const clampAttr = (v: number) => Math.min(99, Math.max(1, v));

/** Jugador con el nivel de esta temporada: la media y sus cualidades, salvo la velocidad (y la portería en los de campo). */
export function seasonPlayer(p: Player): Player {
  const s = p.swing ?? 0;
  if (!s) return p;
  const v = (x: number) => clampAttr(x + s);
  if (p.role === 'GK') return { ...p, ovr: v(p.ovr), gk: v(p.gk), pas: v(p.pas), hea: v(p.hea) };
  return { ...p, ovr: v(p.ovr), fin: v(p.fin), lng: v(p.lng), hea: v(p.hea), dri: v(p.dri), pas: v(p.pas), cre: v(p.cre), def: v(p.def) };
}

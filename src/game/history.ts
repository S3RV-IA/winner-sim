import { db } from '../db/db';
import { computeStandings } from './standings';
import type { Competition, CompType, LeagueId, Match, StandingRow } from './types';

// ---------------------------------------------------------------------------
// Ligas: cada temporada de cada equipo y la clasificación histórica
// ---------------------------------------------------------------------------

/** Una temporada de un equipo en su liga. */
export interface LeagueSeason extends StandingRow {
  seasonId: number;
  position: number;
  /** Temporada en juego (todavía sin cerrar). */
  live: boolean;
}

/** Todas las temporadas de una liga: las cerradas (clasificación final guardada) y la actual si ya ha empezado. */
export async function leagueSeasons(leagueId: LeagueId): Promise<LeagueSeason[]> {
  const [archives, seasons] = await Promise.all([db.archives.toArray(), db.seasons.toArray()]);
  const out: LeagueSeason[] = [];
  for (const a of archives) {
    (a.tables[leagueId] ?? []).forEach((r, i) => out.push({ ...r, seasonId: a.seasonId, position: i + 1, live: false }));
  }
  const active = seasons.find((s) => s.status === 'active');
  if (active && !archives.some((a) => a.seasonId === active.id)) {
    const comp = await db.competitions.where('seasonId').equals(active.id).filter((c) => c.type === 'league' && c.leagueId === leagueId).first();
    if (comp) {
      const matches = await db.matches.where('compId').equals(comp.id).toArray();
      if (matches.some((m) => m.status === 'played')) {
        computeStandings(comp.teams, matches, leagueId).forEach((r, i) => out.push({ ...r, seasonId: active.id, position: i + 1, live: true }));
      }
    }
  }
  return out;
}

/** Totales de un equipo en todas las temporadas de su liga. */
export interface AllTimeRow {
  teamId: string;
  seasons: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
  best: number;
  /** Veces campeón (por la clasificación; los títulos retirados por sanción se ven en el palmarés). */
  firsts: number;
}

export function allTimeTable(rows: LeagueSeason[]): AllTimeRow[] {
  const by = new Map<string, AllTimeRow>();
  for (const r of rows) {
    const t = by.get(r.teamId) ?? { teamId: r.teamId, seasons: 0, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0, best: 99, firsts: 0 };
    t.seasons++;
    t.played += r.played;
    t.won += r.won;
    t.drawn += r.drawn;
    t.lost += r.lost;
    t.gf += r.gf;
    t.ga += r.ga;
    t.points += r.points;
    t.best = Math.min(t.best, r.position);
    if (r.position === 1 && !r.live) t.firsts++;
    by.set(r.teamId, t);
  }
  return [...by.values()].sort((a, b) => b.points - a.points || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf);
}

// ---------------------------------------------------------------------------
// Eliminatorias: hasta dónde llegó cada equipo en cada edición
// ---------------------------------------------------------------------------

/** Rondas de una competición en orden, sin «(ida)/(vuelta)»; las jornadas de liga son la «Fase de liga». */
function stagesOf(comp: Competition): string[] {
  const names: string[] = [];
  for (const r of comp.rounds) {
    const name = r.kind === 'league' ? 'Fase de liga' : r.label.replace(/ \((ida|vuelta)\)$/, '');
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Resumen de un equipo en una competición: veces que cayó en cada ronda, finales y títulos. */
export interface KnockoutRow {
  teamId: string;
  /** Veces que cayó en cada ronda (la final se reparte en «Campeón» y «Subcampeón»). */
  stages: Record<string, number>;
  played: number;
  missed: number;
}

export interface KnockoutHistory {
  /** Columnas en orden: rondas, Subcampeón y Campeón. */
  columns: string[];
  editions: number;
  rows: KnockoutRow[];
}

/**
 * Historial de una competición (`type`, y la liga si es nacional) en todas las temporadas terminadas.
 * `pool` son los equipos que se cuentan aunque nunca hayan participado (los de esa liga en copas y supercopas).
 */
export async function knockoutHistory(type: CompType, leagueId: LeagueId | undefined, pool: string[]): Promise<KnockoutHistory> {
  const comps = (await db.competitions.filter((c) => c.type === type && c.leagueId === leagueId && c.status === 'finished').toArray()).sort(
    (a, b) => a.seasonId - b.seasonId,
  );
  const columns: string[] = [];
  const rows = new Map<string, KnockoutRow>();
  const row = (id: string) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { teamId: id, stages: {}, played: 0, missed: 0 }));
    return r;
  };
  for (const id of pool) row(id);

  for (const comp of comps) {
    const stages = stagesOf(comp);
    for (const s of stages.filter((x) => x !== 'Final')) if (!columns.includes(s)) columns.push(s);
    const matches: Match[] = await db.matches.where('compId').equals(comp.id).toArray();
    // Ronda más avanzada que jugó cada participante
    const furthest = new Map<string, number>();
    for (const m of matches) {
      const info = comp.rounds.find((r) => r.round === m.round);
      if (!info) continue;
      const stage = stages.indexOf(info.kind === 'league' ? 'Fase de liga' : info.label.replace(/ \((ida|vuelta)\)$/, ''));
      for (const t of [m.homeId, m.awayId]) furthest.set(t, Math.max(furthest.get(t) ?? -1, stage));
    }
    for (const t of comp.teams) {
      const r = row(t);
      r.played++;
      const stage = stages[furthest.get(t) ?? 0];
      // La final se cuenta como título o subcampeonato (el campeón respeta las sanciones)
      const key = stage === 'Final' ? (comp.championId === t ? 'Campeón' : 'Subcampeón') : stage;
      r.stages[key] = (r.stages[key] ?? 0) + 1;
    }
  }
  for (const r of rows.values()) r.missed = comps.length - r.played;
  const order = [...columns, 'Subcampeón', 'Campeón'];
  // De mejor a peor: títulos, finales, y así hacia atrás por las rondas
  const sorted = [...rows.values()].sort((a, b) => {
    for (let i = order.length - 1; i >= 0; i--) {
      const d = (b.stages[order[i]] ?? 0) - (a.stages[order[i]] ?? 0);
      if (d) return d;
    }
    return b.played - a.played;
  });
  return { columns: order, editions: comps.length, rows: sorted };
}

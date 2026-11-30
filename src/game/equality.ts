import { db } from '../db/db';
import type { Team } from './types';

/**
 * Modo igualdad: todos los equipos pasan a un mismo nivel según su peso histórico (60 los grandes,
 * 55 los de historia mediana y 50 el resto). Los niveles reales se guardan para recuperarlos al desactivarlo.
 */
const BIG = [
  'eng-liv', 'eng-mun', 'eng-che', 'eng-ars', 'eng-mci',
  'esp-rma', 'esp-bar', 'esp-atm',
  'ger-mun', 'ger-dor',
  'ita-juv', 'ita-mil', 'ita-int',
  'fra-psg', 'fra-om',
  'por-por', 'por-ben', 'por-scp',
];
const HISTORIC = [
  'eng-tot', 'eng-new', 'eng-avl', 'eng-eve', 'eng-lee', 'eng-nfo',
  'esp-sev', 'esp-val', 'esp-ath', 'esp-rso', 'esp-bet', 'esp-vil', 'esp-dep',
  'ger-lev', 'ger-ham', 'ger-bre', 'ger-mon', 'ger-sch', 'ger-stu', 'ger-fra', 'ger-kol',
  'ita-rom', 'ita-laz', 'ita-nap', 'ita-fio', 'ita-tor', 'ita-bol', 'ita-ata',
  'fra-ol', 'fra-asm', 'fra-lil', 'fra-nic',
  'por-bra', 'por-vsc',
];

export const equalityLevel = (teamId: string) => (BIG.includes(teamId) ? 60 : HISTORIC.includes(teamId) ? 55 : 50);

/** Niveles reales de cada equipo mientras el modo igualdad está activo. */
export type SavedLevels = Record<string, Pick<Team, 'att' | 'ctl' | 'def' | 'ovr' | 'momentum'>>;

export async function equalitySaved(): Promise<SavedLevels | undefined> {
  return (await db.meta.get('equality'))?.value as SavedLevels | undefined;
}

/** Activa o desactiva el modo igualdad. La racha de los equipos no se toca. */
export async function setEqualityMode(on: boolean): Promise<void> {
  await db.transaction('rw', db.teams, db.meta, async () => {
    const saved = await equalitySaved();
    const teams = await db.teams.toArray();
    if (on && !saved) {
      const levels: SavedLevels = {};
      for (const t of teams) levels[t.id] = { att: t.att, ctl: t.ctl, def: t.def, ovr: t.ovr, momentum: t.momentum };
      await db.meta.put({ key: 'equality', value: levels });
      await db.teams.bulkPut(teams.map((t) => equalized(t)));
    } else if (!on && saved) {
      await db.teams.bulkPut(teams.map((t) => (saved[t.id] ? { ...t, ...saved[t.id] } : t)));
      await db.meta.delete('equality');
    }
  });
}

/** El equipo con el nivel del modo igualdad: ataque, control y defensa iguales y sin momento acumulado. */
export function equalized(t: Team): Team {
  const level = equalityLevel(t.id);
  return { ...t, att: level, ctl: level, def: level, ovr: level, momentum: 0 };
}

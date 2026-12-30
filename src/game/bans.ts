import type { Match, Player } from './types';

/** Le queda un partido de sanción por cumplir. */
export const pendingBan = (p: Player) => !!p.ban && !p.ban.servedIn;

/** No puede jugar este partido: es el primero de su equipo tras la expulsión (o aquel en el que ya cumplió, si se repite). */
export function isBanned(p: Player, m: Match): boolean {
  if (!p.ban) return false;
  if (p.ban.servedIn) return p.ban.servedIn === m.id;
  // Una roja en el último partido se cumple en el primero de la temporada siguiente
  return m.seasonId > p.ban.seasonId || (m.seasonId === p.ban.seasonId && m.slot > p.ban.slot);
}

/** Tras jugarse el partido, da por cumplida la sanción. Devuelve si ha cambiado algo. */
export function serveBan(p: Player, m: Match): boolean {
  if (!pendingBan(p) || !isBanned(p, m)) return false;
  p.ban = { ...p.ban!, servedIn: m.id };
  return true;
}

/** Al deshacer o cambiar un partido: quita la sanción que nació en él y deja pendiente la que se cumplió en él. Devuelve si ha cambiado algo. */
export function liftBans(p: Player, matchId: string): boolean {
  if (p.ban?.matchId === matchId) p.ban = undefined;
  else if (p.ban?.servedIn === matchId) p.ban = { ...p.ban, servedIn: undefined };
  else return false;
  return true;
}

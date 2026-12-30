import { beforeAll, expect, it } from 'vitest';
import { db } from '../db/db';
import { ensureGame } from './init';
import { rerollAll, rerollTeam } from './swing';

beforeAll(async () => {
  await ensureGame();
});

it('repite el sorteo de todos sin acumular ni tocar el nivel habitual', async () => {
  const before = await db.teams.toArray();
  for (let i = 0; i < 5; i++) await rerollAll();
  const after = await db.teams.toArray();
  expect(after.map((t) => t.swing)).not.toEqual(before.map((t) => t.swing));
  for (const t of after) expect([-5, 0, 3]).toContain(t.swing);
  const rest = (ts: typeof before) => ts.map((t) => ({ ...t, swing: undefined }));
  expect(rest(after)).toEqual(rest(before));
});

it('repite el de un equipo: siempre cambia y no afecta a los demás', async () => {
  const others = async () => (await db.teams.toArray()).filter((t) => t.id !== 'esp-rma');
  const before = await others();
  for (let i = 0; i < 20; i++) {
    const old = (await db.teams.get('esp-rma'))!.swing;
    const now = await rerollTeam('esp-rma');
    expect(now).not.toBe(old);
    expect((await db.teams.get('esp-rma'))!.swing).toBe(now);
  }
  expect(await others()).toEqual(before);
});

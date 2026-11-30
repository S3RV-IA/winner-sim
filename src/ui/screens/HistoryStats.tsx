import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../db/db';
import { allTimeTable, knockoutHistory, leagueSeasons, type LeagueSeason } from '../../game/history';
import type { CompType, LeagueId } from '../../game/types';
import { AppBar, Crest, Tabs, useUrlParam } from '../common';
import { CUP_NAMES, SUPERCUP_NAMES } from '../../game/defaults';
import { EURO_TITLES, FLAGS } from '../labels';
import { useWorld } from '../world';

type View = 'league' | 'cups';
type Metric = 'points' | 'position' | 'won' | 'gf' | 'ga' | 'gd';
const METRICS: [Metric, string][] = [
  ['points', 'Puntos'],
  ['position', 'Posición'],
  ['won', 'Victorias'],
  ['gf', 'Goles a favor'],
  ['ga', 'Goles en contra'],
  ['gd', 'Diferencia'],
];
const metricOf = (r: LeagueSeason, m: Metric) => (m === 'position' ? r.position : m === 'gd' ? r.gf - r.ga : r[m]);
/** En posición y goles en contra, menos es mejor. */
const lowerIsBetter = (m: Metric) => m === 'position' || m === 'ga';

/** Estadísticas de toda la partida: clasificación histórica de cada liga, comparador por temporadas y eliminatorias. */
export function HistoryStats() {
  const [viewParam, setView] = useUrlParam('view');
  const view = (viewParam as View) || 'league';
  return (
    <div className="screen">
      <AppBar title="Estadísticas históricas" subtitle="Todas las temporadas de la partida" back>
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { id: 'league', label: 'Ligas', icon: 'table' },
            { id: 'cups', label: 'Eliminatorias', icon: 'bracket' },
          ]}
        />
      </AppBar>
      <div className="content">{view === 'league' ? <LeagueHistory /> : <CupHistory />}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function LeagueHistory() {
  const { leagues, teams } = useWorld();
  const [leagueParam, setLeague] = useUrlParam('league');
  const league = (leagueParam as LeagueId) || 'esp';
  const [metricParam, setMetric] = useUrlParam('metric');
  const metric = (metricParam as Metric) || 'points';
  const [pickedParam, setPicked] = useUrlParam('teams');
  const rows = useLiveQuery(() => leagueSeasons(league), [league]);
  const seasons = useLiveQuery(() => db.seasons.toArray());
  const table = useMemo(() => (rows ? allTimeTable(rows) : []), [rows]);
  if (!rows || !seasons) return null;

  // Equipos del comparador: los elegidos o, si no hay, los tres mejores de la historia
  const picked = pickedParam ? pickedParam.split(',').filter((id) => table.some((r) => r.teamId === id)) : table.slice(0, 3).map((r) => r.teamId);
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-4);
    setPicked(next.join(','));
  };
  const seasonIds = [...new Set(rows.map((r) => r.seasonId))].sort((a, b) => b - a);
  const label = (id: number) => seasons.find((s) => s.id === id)?.label ?? '';
  const cell = (seasonId: number, teamId: string) => rows.find((r) => r.seasonId === seasonId && r.teamId === teamId);
  const total = (teamId: string) => {
    const mine = rows.filter((r) => r.teamId === teamId);
    if (!mine.length) return '—';
    const sum = mine.reduce((s, r) => s + metricOf(r, metric), 0);
    return metric === 'position' ? (sum / mine.length).toFixed(1).replace('.', ',') : sum;
  };

  return (
    <>
      <div className="chips">
        {leagues.map((l) => (
          <button key={l.id} className={`chip ${league === l.id ? 'active' : ''}`} onClick={() => setLeague(l.id)}>
            {FLAGS[l.id]} {l.name}
          </button>
        ))}
      </div>

      {!seasonIds.length ? (
        <div className="card empty">Todavía no se ha jugado ninguna jornada de esta liga.</div>
      ) : (
        <>
          <div className="section-title">Comparar por temporadas</div>
          <div className="chips">
            {METRICS.map(([m, l]) => (
              <button key={m} className={`chip ${metric === m ? 'active' : ''}`} onClick={() => setMetric(m)}>
                {l}
              </button>
            ))}
          </div>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table compact">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', paddingLeft: 12 }}>Temporada</th>
                  {picked.map((id) => (
                    <th key={id}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '6px 0' }}>
                        <Crest team={teams.get(id)} size={22} />
                        <span className="ellipsis" style={{ maxWidth: 64 }}>{teams.get(id)?.short}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {seasonIds.map((sid) => {
                  const values = picked.map((id) => cell(sid, id)).map((r) => (r ? metricOf(r, metric) : null));
                  const present = values.filter((v): v is number => v !== null);
                  const best = present.length ? (lowerIsBetter(metric) ? Math.min(...present) : Math.max(...present)) : null;
                  const live = rows.some((r) => r.seasonId === sid && r.live);
                  return (
                    <tr key={sid}>
                      <td className="team" style={{ paddingLeft: 12 }}>
                        {label(sid)}
                        {live && <span className="small muted"> · en juego</span>}
                      </td>
                      {values.map((v, i) => (
                        <td key={picked[i]} className={`tnum ${v !== null && v === best && present.length > 1 ? 'bold' : ''}`} style={v !== null && v === best && present.length > 1 ? { color: 'var(--win)' } : undefined}>
                          {v === null ? '—' : metric === 'position' ? `${v}.º` : v}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                <tr>
                  <td className="team bold" style={{ paddingLeft: 12 }}>{metric === 'position' ? 'Media' : 'Total'}</td>
                  {picked.map((id) => (
                    <td key={id} className="tnum bold">
                      {total(id)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="small muted" style={{ margin: '6px 4px 0' }}>
            Toca un equipo en la clasificación histórica para añadirlo o quitarlo del comparador (hasta 4).
          </div>

          <div className="section-title">Clasificación histórica</div>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table compact">
              <thead>
                <tr>
                  <th>#</th>
                  <th style={{ textAlign: 'left' }}>Equipo</th>
                  <th title="Temporadas">T</th>
                  <th>PJ</th>
                  <th>G</th>
                  <th>E</th>
                  <th>P</th>
                  <th>GF</th>
                  <th>GC</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {table.map((r, i) => (
                  <tr key={r.teamId} onClick={() => toggle(r.teamId)} style={{ cursor: 'pointer', background: picked.includes(r.teamId) ? 'var(--surface-2)' : undefined }}>
                    <td className="pos tnum">{i + 1}</td>
                    <td className="team">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Crest team={teams.get(r.teamId)} size={18} />
                        <span className="ellipsis" style={{ maxWidth: 82 }}>{teams.get(r.teamId)?.short}</span>
                      </span>
                    </td>
                    <td className="tnum">{r.seasons}</td>
                    <td className="tnum">{r.played}</td>
                    <td className="tnum">{r.won}</td>
                    <td className="tnum">{r.drawn}</td>
                    <td className="tnum">{r.lost}</td>
                    <td className="tnum">{r.gf}</td>
                    <td className="tnum">{r.ga}</td>
                    <td className="tnum bold">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="small muted" style={{ margin: '6px 4px 0' }}>
            T: temporadas jugadas. Incluye la temporada en juego.
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

/** Abreviaturas de las rondas para que la tabla quepa en el móvil. */
const SHORT: Record<string, string> = { 'Fase de liga': 'Liga', Playoff: 'PO', Octavos: '8.º', Cuartos: '4.º', Semifinales: 'SF', Subcampeón: 'F', Campeón: '🏆' };

function CupHistory() {
  const { leagues, teams } = useWorld();
  const [compParam, setComp] = useUrlParam('comp');
  const key = compParam || 'ucl';
  const options: [string, string][] = [
    ...(Object.entries(EURO_TITLES) as [string, string][]),
    ...leagues.flatMap((l) => [
      [`cup-${l.id}`, `${FLAGS[l.id]} ${CUP_NAMES[l.id]}`] as [string, string],
      [`supercup-${l.id}`, `${FLAGS[l.id]} ${SUPERCUP_NAMES[l.id]}`] as [string, string],
    ]),
  ];
  const [type, leagueId] = key.includes('-') ? (key.split('-') as [CompType, LeagueId]) : [key as CompType, undefined];
  const history = useLiveQuery(
    () => knockoutHistory(type, leagueId, leagueId ? leagues.find((l) => l.id === leagueId)?.teams ?? [] : []),
    [key],
  );

  return (
    <>
      <div className="chips">
        {options.map(([k, name]) => (
          <button key={k} className={`chip ${key === k ? 'active' : ''}`} onClick={() => setComp(k)}>
            {name}
          </button>
        ))}
      </div>
      {history && (
        <>
          <div className="section-title">
            {options.find((o) => o[0] === key)?.[1]} · {history.editions} {history.editions === 1 ? 'edición' : 'ediciones'}
          </div>
          {!history.editions ? (
            <div className="card empty">Todavía no ha terminado ninguna edición.</div>
          ) : (
            <>
              <div className="card" style={{ overflowX: 'auto' }}>
                <table className="table compact">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', paddingLeft: 12 }}>Equipo</th>
                      <th title="Participaciones">Part.</th>
                      <th title="No participó">No</th>
                      {history.columns.map((c) => (
                        <th key={c} title={c}>
                          {SHORT[c] ?? c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {history.rows
                      .filter((r) => r.played > 0 || leagueId)
                      .map((r) => (
                        <tr key={r.teamId}>
                          <td className="team" style={{ paddingLeft: 12 }}>
                            <Link to={`/t/${r.teamId}?tab=trophies`} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Crest team={teams.get(r.teamId)} size={18} />
                              <span className="ellipsis" style={{ maxWidth: 82 }}>{teams.get(r.teamId)?.short}</span>
                            </Link>
                          </td>
                          <td className="tnum">{r.played}</td>
                          <td className="tnum muted">{r.missed || '·'}</td>
                          {history.columns.map((c) => (
                            <td key={c} className={`tnum ${c === 'Campeón' ? 'bold' : ''}`}>
                              {r.stages[c] || '·'}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="small muted" style={{ margin: '6px 4px 0' }}>
                Veces que cayó en cada ronda.{' '}
                {history.columns
                  .filter((c) => SHORT[c])
                  .map((c) => `${SHORT[c]}: ${c === 'Fase de liga' ? 'fase de liga' : c === 'Subcampeón' ? 'final perdida' : c === 'Campeón' ? 'campeón' : c.toLowerCase()}`)
                  .join(' · ')}
                . No: ediciones en las que no participó.
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

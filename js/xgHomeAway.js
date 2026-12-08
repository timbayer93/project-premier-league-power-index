/*
  xgHomeAway.js
  The "Home / Away" layout of the Expected Goals tab: a barbell chart with one
  row per team.

  Each row is a bar from the team's AWAY value to its HOME value, per match:
    - the home end carries the club's badge, on a circle
    - the away end is a black bar
    - the values are written beside each end
  The Offense | Defense toggle switches between xG created and xG conceded.
  Rows are sorted by the home value: highest first for xG created, lowest first
  for xG conceded (so the best defence is at the top).

  A thicker grey line marks the league average (every team's matches in the
  window, home and away together), drawn behind the bars. Gridlines run every
  0.25, and the axis is shown above and below the chart.

  It uses the same window as the scatter and the table (the Last N / This
  season only filters), but never leaves a team's best and worst match out.
  A home or away average rests on only about half the window's matches, so it
  needs a longer window than the other layouts to be reliable: the page says so.

  It is plain HTML and CSS (positions are percentages of the track), so it
  stays crisp at any width and draws the same whether or not it is on screen.

  expectedGoals.js builds each team's numbers with buildHomeAway() and passes
  the teams to renderXgHomeAway().
*/

import { crestHtml } from './utils.js';

/* ---------- data ---------- */

const average = (matches, getValue) =>
  matches.length ? matches.reduce((total, m) => total + getValue(m), 0) / matches.length : null;

/**
 * One team's home and away numbers over the window (`windowMatches`, any order).
 * A value is null when the team has no match of that kind in the window.
 */
export function buildHomeAway(windowMatches) {
  const home = windowMatches.filter((m) => m.is_home);
  const away = windowMatches.filter((m) => !m.is_home);

  const total = (matches, getValue) => matches.reduce((sum, m) => sum + getValue(m), 0);

  return {
    homeMatches: home.length,
    awayMatches: away.length,
    // Totals over all of the window's matches, for the league average.
    matches: windowMatches.length,
    createdTotal: total(windowMatches, (m) => m.xg),
    concededTotal: total(windowMatches, (m) => m.opponent.xg),
    created:  { home: average(home, (m) => m.xg),          away: average(away, (m) => m.xg) },
    conceded: { home: average(home, (m) => m.opponent.xg), away: average(away, (m) => m.opponent.xg) },
  };
}

/** "17–19", or "18" when they are all the same. */
export function rangeText(values) {
  if (values.length === 0) return '–';
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? `${low}` : `${low}–${high}`;
}

/* ---------- drawing ---------- */

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

// How far from a marker its value is written (px): past the badge's edge, past the bar's edge.
const BADGE_RADIUS = 13;
const HOME_LABEL_OFFSET = BADGE_RADIUS + 5;
const AWAY_LABEL_OFFSET = 8;

const TICK_STEP = 0.25;

/** Where the ticks go, and the two values the track runs between. */
function trackScale(values) {
  const steps = 1 / TICK_STEP;
  let low = values.length ? Math.floor((Math.min(...values) - 0.1) * steps) / steps : 0;
  let high = values.length ? Math.ceil((Math.max(...values) + 0.1) * steps) / steps : 2;
  if (high - low < 1) high = low + 1;

  const ticks = [];
  for (let t = low; t <= high + 1e-9; t += TICK_STEP) ticks.push(Number(t.toFixed(2)));

  return { ticks, percent: (value) => ((value - low) / (high - low)) * 100 };
}

/** The ticks that are whole halves (1.00, 1.50) get a stronger line and always a label. */
const isMajorTick = (tick) => Math.abs(tick * 2 - Math.round(tick * 2)) < 1e-9;

/** A value written to one side of a marker. `offset` is a CSS length: how far from the marker. */
function valueLabel(percent, side, offset, text) {
  const position = side === 'right' ? `left:calc(${percent.toFixed(2)}% + ${offset})` : `right:calc(${(100 - percent).toFixed(2)}% + ${offset})`;
  return `<span class="xgha-val" style="${position}">${text}</span>`;
}

/**
 * Draws the chart into `container`.
 *   teams        { team_id, team, team_short, homeAway } for each team
 *   teamsLookup  team_id -> team, for the badges
 *   measure      'created' | 'conceded'
 *
 * Returns { homeMatches, awayMatches, leagueAverage }: the number of home and away matches
 * behind each team's numbers (so the page can say how much data this rests on), and the
 * league average that the grey line marks (null if there are no matches).
 */
export function renderXgHomeAway(container, teams, teamsLookup, measure) {
  const rows = teams.map((team) => ({
    team,
    home: team.homeAway[measure].home,
    away: team.homeAway[measure].away,
  }));

  // Highest home value first for xG created; lowest first for xG conceded (the best defence on top).
  const direction = measure === 'created' ? -1 : 1;
  const complete = rows.filter((r) => isNumber(r.home) && isNumber(r.away)).sort((a, b) => direction * (a.home - b.home));
  const incomplete = rows.filter((r) => !(isNumber(r.home) && isNumber(r.away)));

  // The league average: every team's matches in the window, home and away together.
  const totalKey = measure === 'created' ? 'createdTotal' : 'concededTotal';
  const leagueMatches = teams.reduce((sum, t) => sum + t.homeAway.matches, 0);
  const leagueAverage = leagueMatches ? teams.reduce((sum, t) => sum + t.homeAway[totalKey], 0) / leagueMatches : null;

  const { ticks, percent } = trackScale([...complete.flatMap((r) => [r.home, r.away]), ...(isNumber(leagueAverage) ? [leagueAverage] : [])]);

  const nameCell = (team) =>
    `<div class="xgha-name" title="${team.team}"><span class="team-name-full">${team.team}</span><span class="team-name-short">${team.team_short}</span></div>`;

  // One layer behind all the rows holds the gridlines and the league average, so they run
  // unbroken from the top axis to the bottom one.
  const gridlines = ticks.map((t) =>
    `<span class="xgha-grid${isMajorTick(t) ? '' : ' xgha-grid--minor'}" style="left:${percent(t).toFixed(2)}%"></span>`).join('');
  const leagueLine = isNumber(leagueAverage)
    ? `<span class="xgha-league" style="left:${percent(leagueAverage).toFixed(2)}%" title="League average: ${leagueAverage.toFixed(2)}"></span>`
    + `<span class="xgha-league-label" style="left:${percent(leagueAverage).toFixed(2)}%">League avg ${leagueAverage.toFixed(2)}</span>`
    : '';
  const underlay = `<div class="xgha-underlay" aria-hidden="true"><div></div><div class="xgha-track">${gridlines}${leagueLine}</div></div>`;

  const tickLabels = ticks.map((t) =>
    `<span class="xgha-tick${isMajorTick(t) ? '' : ' xgha-tick--minor'}" style="left:${percent(t).toFixed(2)}%">${t.toFixed(2)}</span>`).join('');
  const tickMarks = ticks.map((t) => `<span class="xgha-mark" style="left:${percent(t).toFixed(2)}%"></span>`).join('');
  const axisName = '<div class="xgha-name"><span class="team-name-full">xG per match</span><span class="team-name-short">xG</span></div>';

  const topAxis = `<div class="xgha-row xgha-axis xgha-axis--top">${axisName}<div class="xgha-track">${tickLabels}</div></div>`;
  const bottomAxis = `<div class="xgha-row xgha-axis xgha-axis--bottom">${axisName}<div class="xgha-track"><span class="xgha-axisline"></span>${tickMarks}${tickLabels}</div></div>`;

  const measureText = measure === 'created' ? 'xG created' : 'xG conceded';

  const barbell = ({ team, home, away }) => {
    const homePercent = percent(home);
    const awayPercent = percent(away);
    const homeIsRight = home >= away; // the home end is on the right when the team's value is higher at home

    // When the two values are close the badge sits over the away bar and part of the way past it,
    // so the away value is moved out just far enough to clear the badge (the gap is a share of the track).
    const gap = Math.abs(homePercent - awayPercent);
    const awayOffset = `max(${AWAY_LABEL_OFFSET}px, calc(${BADGE_RADIUS + 4}px - ${gap.toFixed(2)}%))`;
    const summary = `${team.team}: ${measureText} per match, home ${home.toFixed(2)}, away ${away.toFixed(2)}`
                  + ` (${team.homeAway.homeMatches} home and ${team.homeAway.awayMatches} away matches)`;

    return `
      <div class="xgha-row" title="${summary}" aria-label="${summary}">
        ${nameCell(team)}
        <div class="xgha-track">
          <span class="xgha-bar" style="left:${Math.min(homePercent, awayPercent).toFixed(2)}%;width:${Math.abs(homePercent - awayPercent).toFixed(2)}%"></span>
          <span class="xgha-away" style="left:${awayPercent.toFixed(2)}%"></span>
          <span class="xgha-home" style="left:${homePercent.toFixed(2)}%">${crestHtml(team.team_id, teamsLookup)}</span>
          ${valueLabel(homePercent, homeIsRight ? 'right' : 'left', `${HOME_LABEL_OFFSET}px`, home.toFixed(2))}
          ${valueLabel(awayPercent, homeIsRight ? 'left' : 'right', awayOffset, away.toFixed(2))}
        </div>
      </div>`;
  };

  const missing = ({ team }) => `
    <div class="xgha-row xgha-row--missing">
      ${nameCell(team)}
      <div class="xgha-track"><span class="xgha-none">needs at least one home and one away match</span></div>
    </div>`;

  container.innerHTML = `<div class="xgha-body">${underlay}${topAxis}${complete.map(barbell).join('')}${incomplete.map(missing).join('')}${bottomAxis}</div>`;

  return {
    homeMatches: teams.map((t) => t.homeAway.homeMatches),
    awayMatches: teams.map((t) => t.homeAway.awayMatches),
    leagueAverage,
  };
}

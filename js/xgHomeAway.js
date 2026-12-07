/*
  xgHomeAway.js
  The "Home / Away" layout of the Expected Goals tab: a barbell chart with one
  row per team.

  Each row is a bar from the team's AWAY value to its HOME value, per match:
    - the home end carries the club's badge, on a circle
    - the away end is a black bar
    - the values are written beside each end
  The Offense | Defense toggle switches between xG created and xG conceded.
  Rows are sorted by the home value, highest first.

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

  return {
    homeMatches: home.length,
    awayMatches: away.length,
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

/** Where the ticks go, and the two values the track runs between. */
function trackScale(values) {
  let low = values.length ? Math.floor((Math.min(...values) - 0.1) * 2) / 2 : 0;
  let high = values.length ? Math.ceil((Math.max(...values) + 0.1) * 2) / 2 : 2;
  if (high - low < 1) high = low + 1;

  const ticks = [];
  for (let t = low; t <= high + 1e-9; t += 0.5) ticks.push(t);

  return { ticks, percent: (value) => ((value - low) / (high - low)) * 100 };
}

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
 * Returns { homeMatches, awayMatches }: the number of home and away matches
 * behind each team's numbers, so the page can say how much data this rests on.
 */
export function renderXgHomeAway(container, teams, teamsLookup, measure) {
  const rows = teams.map((team) => ({
    team,
    home: team.homeAway[measure].home,
    away: team.homeAway[measure].away,
  }));

  const complete = rows.filter((r) => isNumber(r.home) && isNumber(r.away)).sort((a, b) => b.home - a.home);
  const incomplete = rows.filter((r) => !(isNumber(r.home) && isNumber(r.away)));

  const { ticks, percent } = trackScale(complete.flatMap((r) => [r.home, r.away]));
  const gridlines = ticks.map((t) => `<span class="xgha-grid" style="left:${percent(t).toFixed(2)}%"></span>`).join('');

  const nameCell = (team) =>
    `<div class="xgha-name" title="${team.team}"><span class="team-name-full">${team.team}</span><span class="team-name-short">${team.team_short}</span></div>`;

  const axis = `
    <div class="xgha-row xgha-axis">
      <div class="xgha-name"><span class="team-name-full">xG per match</span><span class="team-name-short">xG</span></div>
      <div class="xgha-track">${ticks.map((t) => `<span class="xgha-tick" style="left:${percent(t).toFixed(2)}%">${t.toFixed(1)}</span>`).join('')}</div>
    </div>`;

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
          ${gridlines}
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

  container.innerHTML = axis + complete.map(barbell).join('') + incomplete.map(missing).join('');

  return {
    homeMatches: teams.map((t) => t.homeAway.homeMatches),
    awayMatches: teams.map((t) => t.homeAway.awayMatches),
  };
}

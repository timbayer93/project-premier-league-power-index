/*
  xgSmallMultiples.js
  The "Small multiples" layout of the Expected Goals tab: one small chart per
  team, each showing the team's 10-match moving average of xG created (green)
  and xG conceded (orange) over up to its last 3 seasons.

  Above each chart: the team's rank by xG difference this season, its crest and
  3-letter name, and that xG difference per match.

  Rules
  - History is the team's unbroken run of seasons (see keepConsecutiveSeasons in
    leagueData.js). A promoted team has no earlier history, so its moving
    average starts afresh when it arrives.
  - A dashed vertical line marks the start of every season, and every chart
    shows the same ones, even a promoted team's, which has no matches in the
    earlier seasons. The lines come from the league's seasons (the team with
    the most matches), except where a team has matches in a season: there its
    own start is used, so the line sits right against its data. (The oldest
    season of a full chart starts at the left edge and needs no line.)
  - The latest value of each line is written at its end, to one decimal, in the
    line's colour. If the two would overlap they are moved apart.
  - A moving average built from fewer than MIN_MATCHES_IN_AVERAGE matches is
    left out (an average of 1-4 matches is mostly noise), so a promoted team's
    line starts a few matches into its first season.
  - Every chart uses the same scales, so lines can be compared from one team to
    the next: one y scale for all of them, and one x scale with each team's
    latest match at the right-hand edge (so the seasons line up).
  - Plain SVG, sized by its viewBox: it needs no chart library and draws the
    same whether or not it is on screen.

  expectedGoals.js builds each team's data with buildSmallMultiple() and passes
  the teams, best first, to renderXgSmallMultiples().
*/

import { TREND_WINDOW, crestHtml, rollingAverages } from './utils.js';

export const SMALL_MULTIPLE_SEASONS = 3;   // seasons shown, at most
export const MIN_MATCHES_IN_AVERAGE = 5;   // fewer than this and a point is left out

/* ---------- chart geometry (SVG units; the chart scales to fit its box) ---------- */

const WIDTH = 260;
const HEIGHT = 128;
const MARGIN = { top: 8, right: 26, bottom: 18, left: 26 }; // the right margin holds the end labels
const END_LABEL_GAP = 11; // least vertical distance between the two end labels
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;

/* ---------- data ---------- */

/**
 * One team's chart data. `matches` is the team's history, most recent first
 * (the same list expectedGoals.js uses for everything else).
 *
 * Returns { count, points, seasonStarts }:
 *   count         how many of the team's matches fall in the seasons shown
 *   points        oldest first: { index, season, gw, xgFor, xgAgainst }, where `index`
 *                 is the match's position among those `count` matches (0 = oldest).
 *                 Averages built from too few matches are not included.
 *   seasonStarts  oldest first: { index, season } for the first match of each season shown
 */
export function buildSmallMultiple(matches) {
  const seasonsShown = [...new Set(matches.map((m) => m.season))].slice(0, SMALL_MULTIPLE_SEASONS);
  const shown = matches.filter((m) => seasonsShown.includes(m.season)); // still most recent first
  const count = shown.length;

  // The moving averages also look back past the first match shown (to earlier
  // seasons, if the team has them), so the first points are full 10-match averages.
  const olderMatches = matches.length - count;
  const xgFor = rollingAverages(matches, (m) => m.xg, count);
  const xgAgainst = rollingAverages(matches, (m) => m.opponent.xg, count);

  const oldestFirst = [...shown].reverse();
  const points = [];
  const seasonStarts = [];

  oldestFirst.forEach((match, index) => {
    if (index === 0 || match.season !== oldestFirst[index - 1].season) seasonStarts.push({ index, season: match.season });

    const matchesInAverage = Math.min(TREND_WINDOW, olderMatches + index + 1);
    const usable = Number.isFinite(xgFor[index]) && Number.isFinite(xgAgainst[index]);
    if (matchesInAverage >= MIN_MATCHES_IN_AVERAGE && usable) {
      points.push({ index, season: match.season, gw: match.gw, xgFor: xgFor[index], xgAgainst: xgAgainst[index] });
    }
  });

  return { count, points, seasonStarts };
}

/* ---------- drawing ---------- */

/** +0.86 / −0.12 / 0.00 (a real minus sign, as in the table). */
export function formatXgDifference(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '–';
  const rounded = Number(value.toFixed(2));
  if (rounded === 0) return '0.00';
  return rounded > 0 ? `+${rounded.toFixed(2)}` : `−${Math.abs(rounded).toFixed(2)}`;
}

/** "26/27" for season 26. */
const seasonText = (season) => `${season}/${season + 1}`;

/** The scales shared by every chart. */
function sharedScales(teams) {
  const values = teams.flatMap((t) => t.multiple.points.flatMap((p) => [p.xgFor, p.xgAgainst]));
  const longest = Math.max(1, ...teams.map((t) => t.multiple.count));

  // y: round out to the nearest 0.5, and make sure there is a sensible range to draw.
  let yMin = values.length ? Math.floor(Math.min(...values) * 2) / 2 : 0;
  let yMax = values.length ? Math.ceil(Math.max(...values) * 2) / 2 : 2;
  if (yMax - yMin < 1) yMax = yMin + 1;

  const ticks = [];
  for (let t = yMin; t <= yMax + 1e-9; t += 0.5) ticks.push(t);

  const step = PLOT_WIDTH / Math.max(1, longest - 1); // the width of one match

  // The team with the most matches: its seasons are the league's seasons.
  const reference = teams.reduce((best, t) => (t.multiple.count > best.multiple.count ? t : best), teams[0]);

  return {
    ticks,
    step,
    reference,
    // x: a team's latest match is always at the right-hand edge.
    x: (team, index) => MARGIN.left + (longest - team.multiple.count + index) * step,
    y: (value) => MARGIN.top + PLOT_HEIGHT - ((value - yMin) / (yMax - yMin)) * PLOT_HEIGHT,
  };
}

const polyline = (team, scales, key, color) => {
  const points = team.multiple.points.map((p) => `${scales.x(team, p.index).toFixed(1)},${scales.y(p[key]).toFixed(1)}`);
  return `<polyline class="xgm-line" points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>`;
};

const endDot = (team, scales, key, color) => {
  const last = team.multiple.points[team.multiple.points.length - 1];
  return `<circle cx="${scales.x(team, last.index).toFixed(1)}" cy="${scales.y(last[key]).toFixed(1)}" r="2.3" fill="${color}"/>`;
};

/** The latest value of each line, at the end of the line, in its colour. Kept apart if they would overlap. */
function endLabels(team, scales, colors) {
  const last = team.multiple.points[team.multiple.points.length - 1];
  const [upper, lower] = [
    { value: last.xgFor, color: colors.for, y: scales.y(last.xgFor) },
    { value: last.xgAgainst, color: colors.against, y: scales.y(last.xgAgainst) },
  ].sort((a, b) => a.y - b.y); // the higher label (smaller y) first

  if (lower.y - upper.y < END_LABEL_GAP) {
    const push = (END_LABEL_GAP - (lower.y - upper.y)) / 2;
    upper.y -= push;
    lower.y += push;
  }

  // Keep both inside the plot, still apart.
  const top = MARGIN.top + 4;
  const bottom = HEIGHT - MARGIN.bottom - 1;
  if (upper.y < top) { upper.y = top; lower.y = Math.max(lower.y, top + END_LABEL_GAP); }
  if (lower.y > bottom) { lower.y = bottom; upper.y = Math.min(upper.y, bottom - END_LABEL_GAP); }

  const x = (WIDTH - MARGIN.right + 5).toFixed(1);
  return [upper, lower]
    .map((l) => `<text class="xgm-value" x="${x}" y="${(l.y + 3.5).toFixed(1)}" fill="${l.color}">${l.value.toFixed(1)}</text>`)
    .join('');
}

/** The SVG for one team. */
function chartSvg(team, scales, colors) {
  const { points, seasonStarts } = team.multiple;
  const title = `${team.team}: 10-match moving average of xG created (green) and conceded (orange)`;

  const grid = scales.ticks.map((tick) => {
    const y = scales.y(tick).toFixed(1);
    return `<line class="xgm-grid" x1="${MARGIN.left}" x2="${WIDTH - MARGIN.right}" y1="${y}" y2="${y}"/>`
         + `<text class="xgm-tick" x="${MARGIN.left - 4}" y="${(Number(y) + 3).toFixed(1)}" text-anchor="end">${tick.toFixed(1)}</text>`;
  }).join('');

  if (points.length < 2) {
    return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${title}"><title>${title}</title>${grid}`
         + `<text class="xgm-empty" x="${WIDTH / 2}" y="${HEIGHT / 2}" text-anchor="middle">Not enough matches yet</text></svg>`;
  }

  // Where each season starts: half a match before its first match. Every chart shows every season the
  // league has: from the team's own matches where it has some, otherwise from the reference team's
  // (so a promoted team still gets the lines and labels of the seasons before it arrived).
  const startX = (owner, index) => scales.x(owner, index) - scales.step / 2;
  const starts = new Map(scales.reference.multiple.seasonStarts.map((s) => [s.season, startX(scales.reference, s.index)]));
  for (const own of seasonStarts) starts.set(own.season, startX(team, own.index));
  const seasonsAcross = [...starts.entries()].sort((a, b) => a[1] - b[1]); // [season, x], oldest first

  // A full chart's oldest season starts at (or within a match or two of) the left edge, where a line
  // would only sit on the axis, so that one gets no line; its label sits at the edge instead.
  const MIN_DISTANCE_FROM_EDGE = 4;
  const dividers = seasonsAcross.filter(([, x]) => x >= MARGIN.left + MIN_DISTANCE_FROM_EDGE).map(([, x]) =>
    `<line class="xgm-divider" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${MARGIN.top}" y2="${HEIGHT - MARGIN.bottom}"/>`
  ).join('');

  // A season label under the start of each season.
  const labels = seasonsAcross.map(([season, startPosition]) => {
    const x = Math.max(MARGIN.left, startPosition) + 2;
    const crowded = x + 30 > WIDTH - MARGIN.right; // the newest season is short: keep its label inside the chart
    return `<text class="xgm-season" x="${(crowded ? WIDTH - MARGIN.right : x).toFixed(1)}" y="${HEIGHT - 4}" text-anchor="${crowded ? 'end' : 'start'}">${seasonText(season)}</text>`;
  }).join('');

  const last = points[points.length - 1];
  const summary = `${title}. Latest: ${last.xgFor.toFixed(2)} for, ${last.xgAgainst.toFixed(2)} against.`;

  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${summary}"><title>${summary}</title>`
       + grid + dividers + labels
       + polyline(team, scales, 'xgAgainst', colors.against) + polyline(team, scales, 'xgFor', colors.for)
       + endDot(team, scales, 'xgAgainst', colors.against) + endDot(team, scales, 'xgFor', colors.for)
       + endLabels(team, scales, colors)
       + '</svg>';
}

/**
 * Draws one chart per team into `container`.
 *   teams        best first: { team_id, team, team_short, rank, xgd, multiple }
 *                (rank and xgd are null for a team with no matches this season)
 *   teamsLookup  team_id -> team, for the crests
 *   colors       { for, against }
 */
export function renderXgSmallMultiples(container, teams, teamsLookup, colors) {
  const scales = sharedScales(teams);

  container.innerHTML = teams.map((team) => `
    <div class="xg-multiple">
      <div class="xg-multiple-head">
        <span class="xg-multiple-rank" title="Rank by xG difference per match this season">${team.rank ?? '–'}</span>
        ${crestHtml(team.team_id, teamsLookup)}
        <span class="xg-multiple-name" title="${team.team}"><span class="team-name-full">${team.team}</span><span class="team-name-short">${team.team_short}</span></span>
        <span class="xg-multiple-xgd" title="xG difference per match this season">${formatXgDifference(team.xgd)}</span>
      </div>
      ${chartSvg(team, scales, colors)}
    </div>`).join('');
}

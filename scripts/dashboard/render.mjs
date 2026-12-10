// The dashboard page: the model from model.mjs -> one self-contained HTML document (inline CSS and SVG, no scripts,
// fonts or network). Every string that came from results.json or history.json goes through esc() or attr().
import { DEFECT_STATUS, VERDICT } from './model.mjs';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** HTML-escapes any value for text or a quoted attribute. */
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);
/** A URL for an href: only http(s) and relative links survive, so results.json cannot inject javascript: URLs. */
export const safeHref = url => {
  const u = String(url ?? '').trim();
  return /^https?:\/\//i.test(u) || (u !== '' && !/^[^/?#]*:/.test(u)) ? esc(u) : '';
};

export function formatDuration(ms) {
  const s = Math.max(0, ms ?? 0) / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} m ${String(Math.round(s % 60)).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`;
}
const formatTime = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso ?? '')
    : d
        .toISOString()
        .replace('T', ' ')
        .replace(/\.\d+Z$/, ' UTC');
};
const shortSha = sha => String(sha ?? '').slice(0, 7);
const pct = (n, d) => (d > 0 ? `${((100 * n) / d).toFixed(1)}%` : 'n/a');
const link = (href, text, extra = '') => (safeHref(href) ? `<a href="${safeHref(href)}"${extra}>${esc(text)}</a>` : esc(text));

/** A link into the Playwright HTML report for one test: by test id when the JSON report kept it, else a search. */
export function reportLink(reportHref, t) {
  if (t.testId) return `${reportHref}#?testId=${encodeURIComponent(t.testId)}`;
  return `${reportHref}#?q=${encodeURIComponent(`p:${t.project} ${t.file}`)}`;
}

const ICON = { good: '✓', warn: '!', bad: '✕', info: 'i' };
const badge = (kind, text) => `<span class="badge ${kind}"><span aria-hidden="true">${ICON[kind]}</span> ${esc(text)}</span>`;
const DEFECT_KIND = { [DEFECT_STATUS.open]: 'warn', [DEFECT_STATUS.changed]: 'bad', [DEFECT_STATUS.fixed]: 'bad', [DEFECT_STATUS.notRun]: 'info' };
const VERDICT_KIND = { [VERDICT.passed]: 'good', [VERDICT.failed]: 'bad', [VERDICT.incomplete]: 'warn' };

// ------------------------------------------------------------------------------------------------ charts

const CHART = { width: 520, height: 210, left: 52, right: 10, top: 10, bottom: 26 };

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v);
}

function yAxis(max, fmt, plotH) {
  return [0, 0.5, 1]
    .map(f => {
      const y = CHART.top + plotH - f * plotH;
      return `<line class="grid" x1="${CHART.left}" x2="${CHART.width - CHART.right}" y1="${y}" y2="${y}"/><text class="tick" x="${CHART.left - 6}" y="${y + 4}" text-anchor="end">${esc(fmt(max * f))}</text>`;
    })
    .join('');
}

function xLabels(history, x, plotH) {
  const n = history.length;
  const every = Math.max(1, Math.ceil(n / 8));
  return history
    .map((r, i) =>
      i % every === 0 || i === n - 1
        ? `<text class="tick" x="${x(i)}" y="${CHART.top + plotH + 18}" text-anchor="middle">${esc(formatTime(r.timestamp).slice(5, 10))}</text>`
        : '',
    )
    .join('');
}

/**
 * SVG coordinates rounded to 0.1 px. Besides smaller markup, this matters for safety: a raw float such as
 * 433.66666666666663 holds a long digit run that can pass the Luhn check, and the secret scan that runs over the
 * published site would then "redact" a chart coordinate and break the drawing.
 */
const tidySvg = svg => svg.replace(/\d+\.\d{2,}/g, m => String(Math.round(Number(m) * 10) / 10));

function trendChart(history) {
  const plotW = CHART.width - CHART.left - CHART.right;
  const plotH = CHART.height - CHART.top - CHART.bottom;
  const max = niceMax(Math.max(...history.map(r => r.counts.passed + r.counts.knownDefects + r.counts.unexpected)));
  const slot = plotW / history.length;
  const barW = Math.max(3, Math.min(28, slot - 4));
  const x = i => CHART.left + slot * i + slot / 2;
  const bars = history
    .map((r, i) => {
      const c = r.counts;
      let y = CHART.top + plotH;
      const seg = (value, cls) => {
        if (!value) return '';
        const h = Math.max(3, (value / max) * plotH); // a single failure stays visible beside hundreds of passes
        y -= h;
        return `<rect class="${cls}" x="${x(i) - barW / 2}" y="${y}" width="${barW}" height="${h}"/>`;
      };
      const tip = `${formatTime(r.timestamp)} · ${shortSha(r.commit) || 'no commit'}${r.ref ? ` (${r.ref})` : ''} · ${r.verdict ?? ''}\n${c.passed} passed · ${c.knownDefects} known defects · ${c.unexpected} unexpected · ${c.flaky} flaky · ${c.skipped} skipped`;
      return `<g class="bar"><title>${esc(tip)}</title><rect class="hit" x="${CHART.left + slot * i}" y="${CHART.top}" width="${slot}" height="${plotH}"/>${seg(c.passed, 's-pass')}${seg(c.knownDefects, 's-known')}${seg(c.unexpected, 's-bad')}</g>`;
    })
    .join('');
  return tidySvg(`<svg class="chart" viewBox="0 0 ${CHART.width} ${CHART.height}" role="img" aria-labelledby="trend-title trend-desc">
<title id="trend-title">Outcomes per run</title><desc id="trend-desc">Stacked bars for the last ${history.length} runs: passed, known defects and unexpected failures. The history table below lists the same numbers.</desc>
<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="s-bad-fill"/><line x1="0" y1="0" x2="0" y2="6" class="hatch-line"/></pattern></defs>
${yAxis(max, v => String(Math.round(v)), plotH)}${bars}${xLabels(history, x, plotH)}</svg>`);
}

function durationChart(history) {
  const plotW = CHART.width - CHART.left - CHART.right;
  const plotH = CHART.height - CHART.top - CHART.bottom;
  const longest = Math.max(...history.map(r => r.durationMs ?? 0));
  const unit = longest >= 120_000 ? 60_000 : 1000;
  const max = niceMax(longest / unit) * unit;
  const tick = v => `${+(v / unit).toFixed(1)} ${unit === 1000 ? 's' : 'min'}`;
  const slot = plotW / history.length;
  const x = i => CHART.left + slot * i + slot / 2;
  const y = r => CHART.top + plotH - ((r.durationMs ?? 0) / max) * plotH;
  const path = history.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(' ');
  const points = history
    .map(
      (r, i) =>
        `<g class="point"><title>${esc(`${formatTime(r.timestamp)} · ${shortSha(r.commit) || 'no commit'} · ${formatDuration(r.durationMs)}`)}</title><circle class="hit" cx="${x(i)}" cy="${y(r)}" r="10"/><circle class="dot" cx="${x(i)}" cy="${y(r)}" r="4"/></g>`,
    )
    .join('');
  return tidySvg(`<svg class="chart" viewBox="0 0 ${CHART.width} ${CHART.height}" role="img" aria-labelledby="dur-title dur-desc">
<title id="dur-title">Run duration</title><desc id="dur-desc">Wall-clock duration of each of the last ${history.length} runs. The history table below lists the same numbers.</desc>
${yAxis(max, tick, plotH)}<path class="line" d="${path}"/>${points}${xLabels(history, x, plotH)}</svg>`);
}

// ------------------------------------------------------------------------------------------------ sections

function table(caption, head, rows, empty, numeric = [], emptyKind = 'info') {
  if (!rows.length) return `<p class="empty">${badge(emptyKind, empty)}</p>`;
  return `<div class="scroll"><table><caption>${esc(caption)}</caption><thead><tr>${head.map((h, i) => `<th scope="col"${numeric.includes(i) ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.join('')}</tr>`).join('')}</tbody></table></div>`;
}
const td = (html, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${html}</td>`;
const num = n => td(esc(n), 'num');

function kpis(run, setupFailed) {
  const c = run.counts;
  const ran = c.expected + c.unexpected + c.flaky;
  const tiles = [
    ['Expected outcomes', c.expected, `of ${ran} that ran`, ''],
    ['Passed', c.passed, '', c.passed ? 'good' : ''],
    ['Known defects', c.knownDefects, 'expected failures', c.knownDefects ? 'warn' : ''],
    ['Unexpected failures', c.unexpected, setupFailed ? 'setup failed' : '', c.unexpected ? 'bad' : ran ? 'good' : ''],
    ['Flaky', c.flaky, '', c.flaky ? 'warn' : ''],
    ['Skipped', c.skipped, '', ''],
    ['Duration', formatDuration(run.durationMs), 'wall clock', ''],
    ['Pass rate', pct(c.expected, ran), 'outcomes as expected', ''],
  ];
  return `<ul class="kpis" aria-label="Key figures">${tiles
    .map(
      ([label, value, note, kind]) =>
        `<li class="kpi${kind ? ' k-' + kind : ''}"><span class="kpi-label">${kind ? `<span aria-hidden="true" class="kpi-icon">${ICON[kind]}</span> ` : ''}${esc(label)}</span><span class="kpi-value">${esc(value)}</span>${note ? `<span class="kpi-note">${esc(note)}</span>` : ''}</li>`,
    )
    .join('')}</ul>`;
}

function verdictBanner(model) {
  const { run, setupFailed, globalErrors } = model;
  const kind = VERDICT_KIND[run.verdict];
  const why =
    run.verdict === VERDICT.incomplete
      ? 'No test results were found for this run.'
      : run.verdict === VERDICT.failed
        ? [
            setupFailed ? 'The setup project failed, so the product suites did not run.' : '',
            run.counts.unexpected ? `${run.counts.unexpected} unexpected ${run.counts.unexpected === 1 ? 'outcome' : 'outcomes'}.` : '',
            globalErrors.length ? `${globalErrors.length} error(s) outside any test.` : '',
          ]
            .filter(Boolean)
            .join(' ')
        : 'Every outcome was as expected.';
  return `<section class="verdict v-${kind}" aria-labelledby="verdict-h"><h2 id="verdict-h"><span aria-hidden="true" class="v-icon">${ICON[kind]}</span> Run ${esc(run.verdict)}</h2>
<p>${esc(why)}</p>
<p class="rule">Rule: a run fails on any unexpected outcome or a failed setup. Known defects failing for their documented reason do not fail it; a known defect that changed or got fixed does.</p></section>`;
}

function trendSection(history) {
  const legend = `<ul class="legend" aria-label="Legend"><li><span class="sw s-pass" aria-hidden="true"></span>Passed</li><li><span class="sw s-known" aria-hidden="true"></span>Known defects</li><li><span class="sw sw-bad" aria-hidden="true"></span>Unexpected (hatched)</li></ul>`;
  if (history.length < 2)
    return `<section aria-labelledby="trend-h"><h2 id="trend-h">Trend</h2><p class="empty">${badge('info', 'The trend appears after the second published run. This is the first one in the history.')}</p></section>`;
  const rows = [...history]
    .reverse()
    .map(r => [
      td(r.runUrl ? link(r.runUrl, formatTime(r.timestamp)) : esc(formatTime(r.timestamp))),
      td(`<code>${esc(shortSha(r.commit))}</code>`),
      td(esc(r.ref)),
      td(r.verdict ? badge(VERDICT_KIND[r.verdict] ?? 'info', r.verdict) : ''),
      num(r.counts.passed),
      num(r.counts.knownDefects),
      num(r.counts.unexpected),
      num(r.counts.flaky),
      num(r.counts.skipped),
      td(esc(formatDuration(r.durationMs)), 'num'),
    ]);
  return `<section aria-labelledby="trend-h"><h2 id="trend-h">Trend over the last ${history.length} runs</h2>
<div class="charts"><figure><figcaption>Outcomes per run</figcaption>${legend}${trendChart(history)}</figure>
<figure><figcaption>Duration per run</figcaption>${durationChart(history)}</figure></div>
<details><summary>History table</summary>${table('Published runs, newest first', ['Run', 'Commit', 'Branch', 'Verdict', 'Passed', 'Known defects', 'Unexpected', 'Flaky', 'Skipped', 'Duration'], rows, 'No runs', [4, 5, 6, 7, 8, 9])}</details></section>`;
}

function projectSection(run) {
  const rows = Object.entries(run.projects).map(([name, p]) => [
    td(`<strong>${esc(name)}</strong>`),
    num(p.passed),
    num(p.knownDefects),
    td(p.unexpected ? badge('bad', p.unexpected) : esc(0), 'num'),
    num(p.flaky),
    num(p.skipped),
    td(esc(formatDuration(p.durationMs)), 'num'),
  ]);
  return `<section aria-labelledby="proj-h"><h2 id="proj-h">By project</h2>${table(
    'Outcomes per Playwright project (duration is the sum of test times)',
    ['Project', 'Passed', 'Known defects', 'Unexpected', 'Flaky', 'Skipped', 'Test time'],
    rows,
    'No projects ran',
    [1, 2, 3, 4, 5, 6],
  )}</section>`;
}

function defectSection(model, reportHref) {
  const rows = model.knownDefects.map(d => [
    td(`<strong>${esc(d.id)}</strong>`),
    td(esc(d.severity)),
    td(`${esc(d.title)}<div class="sub">${link(reportLink(reportHref, d.test), d.test.title)} · ${esc(d.test.project)}</div>`),
    td(badge(DEFECT_KIND[d.status] ?? 'info', d.status)),
  ]);
  return `<section aria-labelledby="def-h"><h2 id="def-h">Known defects</h2>${table(
    'Known product defects and how each behaved in this run',
    ['Defect', 'Severity', 'Defect and test', 'Today'],
    rows,
    'No known-defect test ran in this run',
  )}</section>`;
}

function failureSection(model, reportHref) {
  const rows = model.failures.map(t => [
    td(`${link(reportLink(reportHref, t), t.title)}<div class="sub"><code>${esc(t.file)}</code></div>`),
    td(esc(t.project)),
    td(t.outcome === 'flaky' ? badge('warn', 'flaky') : badge('bad', t.status)),
    td(`<code class="err">${esc(t.error)}</code>`),
  ]);
  const global = model.globalErrors.length
    ? `<ul class="errors">${model.globalErrors.map(e => `<li>${badge('bad', 'error outside tests')} <code class="err">${esc(e)}</code></li>`).join('')}</ul>`
    : '';
  return `<section aria-labelledby="fail-h"><h2 id="fail-h">Failures</h2>${global}${table(
    'Unexpected and flaky outcomes',
    ['Test', 'Project', 'Outcome', 'First line of the error'],
    rows,
    'None: no unexpected or flaky outcome',
    [],
    model.tests.some(t => t.outcome !== 'skipped') ? 'good' : 'info',
  )}</section>`;
}

function slowestSection(model, reportHref) {
  const rows = model.slowest.map(t => [
    td(`${link(reportLink(reportHref, t), t.title)}<div class="sub"><code>${esc(t.file)}</code></div>`),
    td(esc(t.project)),
    td(esc(formatDuration(t.durationMs)), 'num'),
  ]);
  return `<section aria-labelledby="slow-h"><h2 id="slow-h">Slowest ${model.slowest.length || ''} tests</h2>${table('Slowest tests in this run', ['Test', 'Project', 'Duration'], rows, 'No test ran', [2])}</section>`;
}

const CSS = `
:root{color-scheme:light dark;--bg:#f9f9f9;--surface:#fff;--ink:#191919;--ink2:#5c5c5c;--line:#e2e2e2;--accent:#1f63b8;
--good:#0aac23;--warn:#fbb315;--bad:#dc3c3d;--good-ink:#006c10;--warn-ink:#7a4f00;--bad-ink:#b0201f;
--good-bg:#e7f6ea;--warn-bg:#fff4d6;--bad-bg:#fdeaea;--info-bg:#e9f0fa;--info-ink:#1f4f8f;--hatch:#7a1212}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0b;--surface:#191919;--ink:#efefef;--ink2:#a8a8a8;--line:#333;--accent:#6ea8f0;
--good-ink:#53c556;--warn-ink:#fbb315;--bad-ink:#ff8a85;--good-bg:#10291a;--warn-bg:#2d2410;--bad-bg:#331617;--info-bg:#152238;--info-ink:#9cc3f5;--hatch:#ffd0d0}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:var(--accent)}a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
code{font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.wrap{max-width:1180px;margin:0 auto;padding:24px 20px 40px}
header{display:flex;flex-wrap:wrap;gap:8px 24px;align-items:baseline;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:16px}
header h1{font-size:22px;margin:0}
.subtitle{color:var(--ink2);margin:2px 0 0;font-size:14px}
.meta{display:flex;flex-wrap:wrap;gap:4px 18px;margin:12px 0 0;padding:0;list-style:none;font-size:14px;color:var(--ink2)}
.meta strong{color:var(--ink);font-weight:600}
.links{display:flex;flex-wrap:wrap;gap:8px}
.links a{display:inline-block;padding:6px 12px;border:1px solid var(--line);border-radius:6px;background:var(--surface);text-decoration:none;font-weight:600;font-size:14px}
.links a:hover{border-color:var(--accent)}
section{margin-top:28px}
h2{font-size:18px;margin:0 0 12px}
.verdict{border-radius:8px;padding:14px 18px;border-left:6px solid}
.verdict h2{font-size:22px;margin:0 0 4px}
.verdict p{margin:2px 0}.verdict .rule{color:var(--ink2);font-size:14px}
.v-good{background:var(--good-bg);border-color:var(--good)}.v-good h2{color:var(--good-ink)}
.v-bad{background:var(--bad-bg);border-color:var(--bad)}.v-bad h2{color:var(--bad-ink)}
.v-warn{background:var(--warn-bg);border-color:var(--warn)}.v-warn h2{color:var(--warn-ink)}
.v-icon{display:inline-grid;place-items:center;width:1.3em;height:1.3em;border-radius:50%;border:2px solid currentColor;font-size:.8em}
.kpis{list-style:none;padding:0;margin:16px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px}
.kpi{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:10px 14px;display:flex;flex-direction:column;border-top:4px solid var(--line)}
.k-good{border-top-color:var(--good)}.k-warn{border-top-color:var(--warn)}.k-bad{border-top-color:var(--bad)}
.kpi-label{font-size:13px;color:var(--ink2)}.kpi-value{font-size:26px;font-weight:650;font-variant-numeric:tabular-nums}
.kpi-note{font-size:12px;color:var(--ink2)}
.k-good .kpi-icon{color:var(--good-ink)}.k-warn .kpi-icon{color:var(--warn-ink)}.k-bad .kpi-icon{color:var(--bad-ink)}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:14px}
figure{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
figcaption{font-weight:600;font-size:14px}
.chart{width:100%;height:auto;display:block}
.grid{stroke:var(--line);stroke-width:1}.tick{fill:var(--ink2);font-size:12px;font-variant-numeric:tabular-nums}
.s-pass{fill:var(--good)}.s-known{fill:var(--warn)}.s-bad{fill:url(#hatch)}.s-bad-fill{fill:var(--bad)}.hatch-line{stroke:var(--hatch);stroke-width:2;opacity:.55}
.bar rect:not(.hit){stroke:var(--surface);stroke-width:1}
.hit{fill:transparent}.bar:hover .hit,.point:hover .hit{fill:var(--line);opacity:.5}
.line{fill:none;stroke:var(--accent);stroke-width:2}.dot{fill:var(--accent);stroke:var(--surface);stroke-width:2}
.legend{list-style:none;padding:0;margin:4px 0 6px;display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ink2)}
.legend li{display:flex;align-items:center;gap:6px}
.sw{display:inline-block;width:12px;height:12px;border-radius:2px}
.sw.s-pass{background:var(--good)}.sw.s-known{background:var(--warn)}
.sw-bad{background:repeating-linear-gradient(45deg,var(--bad) 0 3px,var(--hatch) 3px 4px)}
details{margin-top:12px}summary{cursor:pointer;font-weight:600;color:var(--accent)}
.scroll{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:14px}
caption{text-align:left;padding:10px 12px 4px;color:var(--ink2);font-size:13px}
th,td{padding:8px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}
tbody tr:last-child td{border-bottom:0}
th{font-size:12px;text-transform:uppercase;letter-spacing:.03em;color:var(--ink2);font-weight:600}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.sub{color:var(--ink2);font-size:13px;margin-top:2px;overflow-wrap:anywhere}
.err{white-space:pre-wrap;overflow-wrap:anywhere}
.badge{display:inline-flex;gap:4px;align-items:center;white-space:nowrap;padding:1px 8px;border-radius:999px;font-size:13px;font-weight:600}
.badge.good{background:var(--good-bg);color:var(--good-ink)}.badge.warn{background:var(--warn-bg);color:var(--warn-ink)}
.badge.bad{background:var(--bad-bg);color:var(--bad-ink)}.badge.info{background:var(--info-bg);color:var(--info-ink)}
.empty{margin:0}.errors{list-style:none;padding:0;margin:0 0 10px}
footer{margin-top:36px;padding-top:14px;border-top:1px solid var(--line);color:var(--ink2);font-size:13px}
@media (max-width:600px){.wrap{padding:16px 12px 32px}.kpi-value{font-size:22px}th,td{padding:6px 8px}.scroll table{min-width:600px}}
@media (forced-colors:active){.badge,.kpi,.verdict{border:1px solid CanvasText}}
`;

/**
 * The page. options: { title, subtitle?, reportHref, summaryHref, commitUrl?, generatedAt? }.
 * history: the merged history (oldest first, this run last).
 */
export function renderDashboard(model, history, options) {
  const { run } = model;
  const commit = run.commit ? (options.commitUrl ? link(options.commitUrl, shortSha(run.commit)) : esc(shortSha(run.commit))) : 'not given';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(options.title)}: ${esc(run.verdict)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header>
<div><h1>${esc(options.title)}</h1>${options.subtitle ? `<p class="subtitle">${esc(options.subtitle)}</p>` : ''}
<ul class="meta" aria-label="Run details"><li>Run <strong><time datetime="${esc(run.timestamp)}">${esc(formatTime(run.timestamp))}</time></strong></li><li>Commit <strong><code>${commit}</code></strong></li><li>Branch <strong>${esc(run.ref || 'not given')}</strong></li></ul></div>
<nav class="links" aria-label="Reports">${run.runUrl ? link(run.runUrl, 'CI run') : ''}${link(options.reportHref, 'Full Playwright report')}${link(options.summaryHref, 'summary.md')}</nav>
</header>
<main>
${verdictBanner(model)}
${kpis(run, model.setupFailed)}
${trendSection(history)}
${projectSection(run)}
${defectSection(model, options.reportHref)}
${failureSection(model, options.reportHref)}
${slowestSection(model, options.reportHref)}
</main>
<footer><p>Evidence is redacted and secret-scanned before publishing.${options.generatedAt ? ` Page generated ${esc(formatTime(options.generatedAt))}.` : ''}</p></footer>
</div>
</body>
</html>
`;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCountyFileName,
  parseCandidateHtml,
  parseOutlineHtml
} from '../src/cec-scraper.mjs';
import { COUNTIES, COUNTY_MAP } from '../src/counties.mjs';
import { createAppServer } from '../server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SAMPLE_TC_HTML = `
<div id="vote-table-header">
  <div class="vote-table-header-title">
    <img src="../assets/img/search.png" alt="" /> <b>臺北市 直轄市長選舉 候選人得票數</b>
  </div>
  <div class="vote-table-header-subtitle">
    <div class="bullet"><img src="../assets/img/nav.gif" />應選人數: 1</div>
    <div class="emph-right bullet"><img src="../assets/img/nav.gif" />已送投票所數/總投票所數: 110/1790</div>
  </div>
</div>
<div id="vote-table-content">
  <table class="tablesaw">
    <thead>
      <tr>
        <th>號次</th>
        <th>姓名</th>
        <th>性別</th>
        <th>得票數</th>
        <th>得票率%</th>
        <th>推薦之政黨</th>
        <th>當選註記</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>3</td>
        <td>沈伯洋</td>
        <td>男</td>
        <td class="numeric">35,791</td>
        <td class="numeric percentage">47.07</td>
        <td>民主進步黨</td>
        <td></td>
      </tr>
      <tr>
        <td>5</td>
        <td>蔣萬安</td>
        <td>男</td>
        <td class="numeric">39,828</td>
        <td class="numeric percentage">52.38</td>
        <td>中國國民黨</td>
        <td><img src="../assets/img/elected.png" alt="當選" /></td>
      </tr>
      <tr>
        <td>2</td>
        <td>林志成</td>
        <td>男</td>
        <td class="numeric">46</td>
        <td class="numeric percentage">0.06</td>
        <td>無黨籍及未經政黨推薦</td>
        <td></td>
      </tr>
    </tbody>
  </table>
</div>
<div id="vote-table-footer">
  <div class="vote-table-footer-right">
    <span>資料更新時間:&nbsp;11/28 18:05</span>
  </div>
</div>
`;

const SAMPLE_SC_HTML = `
<div id="vote-table-content">
  <table class="tablesaw">
    <thead>
      <tr>
        <th>行政區</th>
        <th>選舉人數</th>
        <th>投票數</th>
        <th>有效票數</th>
        <th>無效票數</th>
        <th>投票率%</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>總計</td>
        <td class="numeric">106,847</td>
        <td class="numeric">76,625</td>
        <td class="numeric">76,043</td>
        <td class="numeric">582</td>
        <td class="numeric percentage">71.71</td>
      </tr>
    </tbody>
  </table>
</div>
`;

test('counties registry contains all 22 Taiwan municipalities and counties', () => {
  assert.equal(COUNTIES.length, 22);
  assert.equal(buildCountyFileName('63000'), '63000000000000000.html');
  assert.equal(COUNTY_MAP.get('09007')?.name, '連江縣');
});

test('parseCandidateHtml parses stations, timestamp, sorting, and elected marker', () => {
  const taipei = COUNTY_MAP.get('63000');
  const result = parseCandidateHtml(SAMPLE_TC_HTML, taipei);

  assert.equal(result.title, '臺北市 直轄市長選舉 候選人得票數');
  assert.equal(result.seats, 1);
  assert.equal(result.reportedStations, 110);
  assert.equal(result.totalStations, 1790);
  assert.equal(result.progressPct, 6.1);
  assert.equal(result.updatedAt, '11/28 18:05');
  assert.equal(result.candidates.length, 3);

  assert.equal(result.candidates[0].name, '蔣萬安');
  assert.equal(result.candidates[0].votes, 39828);
  assert.equal(result.candidates[0].voteRate, 52.38);
  assert.equal(result.candidates[0].partyColor, 'kmt');
  assert.equal(result.candidates[0].elected, true);

  assert.equal(result.candidates[1].name, '沈伯洋');
  assert.equal(result.candidates[1].partyColor, 'dpp');
  assert.equal(result.candidates[1].elected, false);

  assert.equal(result.candidates[2].name, '林志成');
  assert.equal(result.candidates[2].partyColor, 'ind');
});

test('parseOutlineHtml parses turnout and vote totals', () => {
  const outline = parseOutlineHtml(SAMPLE_SC_HTML);
  assert.deepEqual(outline, {
    electors: 106847,
    ballotsCast: 76625,
    validVotes: 76043,
    invalidVotes: 582,
    turnoutRate: 71.71
  });
});

test('HTTP server serves /api/counties, static assets, and rejects path traversal', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const countiesRes = await fetch(`${base}/api/counties`);
    assert.equal(countiesRes.status, 200);
    const countiesJson = await countiesRes.json();
    assert.equal(countiesJson.counties.length, 22);

    const emptyResultsRes = await fetch(`${base}/api/results?counties=`);
    assert.equal(emptyResultsRes.status, 200);
    const emptyJson = await emptyResultsRes.json();
    assert.deepEqual(emptyJson.counties, []);

    const indexRes = await fetch(`${base}/`);
    assert.equal(indexRes.status, 200);
    const indexText = await indexRes.text();
    assert.ok(indexText.includes('115年地方公職人員選舉'));

    const traversalRes = await fetch(`${base}/../package.json`);
    assert.ok([403, 404].includes(traversalRes.status));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('frontend exposes all 6 toggleable CEC columns and avoids party truncation', async () => {
  const html = await fs.readFile(path.join(__dirname, '../public/index.html'), 'utf8');
  const css = await fs.readFile(path.join(__dirname, '../public/styles.css'), 'utf8');

  for (const key of ['number', 'name', 'gender', 'votes', 'voteRate', 'party']) {
    assert.ok(html.includes(`data-col-key="${key}"`), `Missing column key ${key}`);
  }
  assert.ok(html.includes('id="column-reset-btn"'));
  assert.ok(!html.includes('compact-toggle'));
  assert.ok(!css.includes('text-overflow: ellipsis'));
});

test('static snapshot files exist with all 22 counties', async () => {
  const countiesData = JSON.parse(
    await fs.readFile(path.join(__dirname, '../public/data/counties.json'), 'utf8')
  );
  const latestData = JSON.parse(
    await fs.readFile(path.join(__dirname, '../public/data/latest.json'), 'utf8')
  );
  assert.equal(countiesData.counties.length, 22);
  assert.equal(latestData.counties.length, 22);
  assert.ok(latestData.fetchedAt);
});

test('frontend defaults to Cloudflare Worker, removes source button, and worker enforces strict cache + CORS', async () => {
  const html = await fs.readFile(path.join(__dirname, '../public/index.html'), 'utf8');
  const appJs = await fs.readFile(path.join(__dirname, '../public/app.js'), 'utf8');
  const workerJs = await fs.readFile(path.join(__dirname, '../cloudflare/worker.js'), 'utf8');

  assert.ok(!html.includes('api-settings-btn'));
  assert.ok(!html.includes('api-settings-modal'));
  assert.ok(!html.includes('outline-toggle'));
  assert.ok(html.includes('id="refresh-interval-select"'));
  assert.ok(html.includes('<option value="3" selected>3 分鐘</option>'));
  assert.ok(html.includes('<option value="10">10 分鐘</option>'));
  assert.ok(appJs.includes('DEFAULT_REFRESH_MINUTES = 3'));
  assert.ok(appJs.includes("const DEFAULT_WORKER_URL = 'https://cec-election-proxy.miruru8487.workers.dev'"));
  assert.ok(appJs.includes('MANUAL_REFRESH_COOLDOWN_SEC'));
  assert.ok(workerJs.includes("'https://miruruuu.github.io'"));
  assert.ok(!workerJs.includes("'Access-Control-Allow-Origin': '*'"));
  assert.ok(!workerJs.includes("url.searchParams.get('force')"));
  assert.ok(workerJs.includes('MAX_CONCURRENCY = 3'));
  assert.ok(workerJs.includes('if (cached)'));
});

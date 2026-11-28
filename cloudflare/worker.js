/**
 * Cloudflare Worker (Free Tier compatible, zero dependencies)
 * Deploy this script on https://dash.cloudflare.com/ -> Workers & Pages
 * to enable true 60-second live scraping from GitHub Pages.
 */

const CEC_BASE_URL = 'https://vote.cec.gov.tw/2026-local/zh-TW';
const CACHE_TTL_MS = 45_000;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_CONCURRENCY = 3;
const SUBREQUEST_BUDGET = 46;

const COUNTIES = [
  { code: '63000', name: '臺北市', region: '六都', typeLabel: '直轄市長' },
  { code: '65000', name: '新北市', region: '六都', typeLabel: '直轄市長' },
  { code: '68000', name: '桃園市', region: '六都', typeLabel: '直轄市長' },
  { code: '66000', name: '臺中市', region: '六都', typeLabel: '直轄市長' },
  { code: '67000', name: '臺南市', region: '六都', typeLabel: '直轄市長' },
  { code: '64000', name: '高雄市', region: '六都', typeLabel: '直轄市長' },
  { code: '10017', name: '基隆市', region: '北部', typeLabel: '市長' },
  { code: '10018', name: '新竹市', region: '北部', typeLabel: '市長' },
  { code: '10004', name: '新竹縣', region: '北部', typeLabel: '縣長' },
  { code: '10002', name: '宜蘭縣', region: '北部', typeLabel: '縣長' },
  { code: '10005', name: '苗栗縣', region: '中部', typeLabel: '縣長' },
  { code: '10007', name: '彰化縣', region: '中部', typeLabel: '縣長' },
  { code: '10008', name: '南投縣', region: '中部', typeLabel: '縣長' },
  { code: '10009', name: '雲林縣', region: '中部', typeLabel: '縣長' },
  { code: '10020', name: '嘉義市', region: '南部', typeLabel: '市長' },
  { code: '10010', name: '嘉義縣', region: '南部', typeLabel: '縣長' },
  { code: '10013', name: '屏東縣', region: '南部', typeLabel: '縣長' },
  { code: '10015', name: '花蓮縣', region: '東部', typeLabel: '縣長' },
  { code: '10014', name: '臺東縣', region: '東部', typeLabel: '縣長' },
  { code: '10016', name: '澎湖縣', region: '離島', typeLabel: '縣長' },
  { code: '09020', name: '金門縣', region: '離島', typeLabel: '縣長' },
  { code: '09007', name: '連江縣', region: '離島', typeLabel: '縣長' }
];
const REGION_ORDER = ['六都', '北部', '中部', '南部', '東部', '離島'];
const COUNTY_MAP = new Map(COUNTIES.map((c) => [c.code, c]));
const memoryCache = new Map();

const ALLOWED_ORIGINS = new Set([
  'https://miruruuu.github.io',
  'http://127.0.0.1:3000',
  'http://localhost:3000'
]);

function isOriginAllowed(origin) {
  return Boolean(origin && ALLOWED_ORIGINS.has(origin));
}

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    Vary: 'Origin'
  };
  if (isOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(data, status = 200, origin = '') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin)
    }
  });
}

function cleanHtmlText(htmlFragment) {
  if (!htmlFragment) return '';
  return htmlFragment
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber(str) {
  if (typeof str === 'number') return str;
  const cleaned = String(str || '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseHtmlTable(html) {
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const headers = [];
  if (theadMatch) {
    for (const m of theadMatch[1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)) {
      headers.push(cleanHtmlText(m[1]));
    }
  }
  const rows = [];
  if (tbodyMatch) {
    for (const tr of tbodyMatch[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [];
      for (const td of tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)) {
        const raw = td[1];
        const altMatch = raw.match(/alt\s*=\s*["']([^"']+)["']/i);
        cells.push({ text: cleanHtmlText(raw), alt: altMatch ? altMatch[1].trim() : '' });
      }
      if (cells.length > 0) rows.push(cells);
    }
  }
  return { headers, rows };
}

function getPartyColorKey(partyName) {
  const p = String(partyName || '');
  if (p.includes('民主進步黨')) return 'dpp';
  if (p.includes('中國國民黨')) return 'kmt';
  if (p.includes('台灣民眾黨') || p.includes('臺灣民眾黨')) return 'tpp';
  if (p.includes('時代力量')) return 'npp';
  if (p.includes('台灣基進') || p.includes('臺灣基進')) return 'tsp';
  if (p.includes('新黨')) return 'np';
  if (p.includes('親民黨')) return 'pfp';
  if (p.includes('無黨籍')) return 'ind';
  return 'other';
}

function parseCandidateHtml(html, county) {
  const titleMatch = html.match(/class="vote-table-header-title"[\s\S]*?<b>([\s\S]*?)<\/b>/i);
  const title = titleMatch ? cleanHtmlText(titleMatch[1]) : `${county.name} ${county.typeLabel}選舉`;
  const seatsMatch = html.match(/應選人數:\s*(\d+)/);
  const seats = seatsMatch ? Number(seatsMatch[1]) : 1;
  const stationsMatch = html.match(/已送投票所數\/總投票所數:\s*([\d,]+)\s*\/\s*([\d,]+)/);
  const reportedStations = stationsMatch ? parseNumber(stationsMatch[1]) : 0;
  const totalStations = stationsMatch ? parseNumber(stationsMatch[2]) : 0;
  const progressPct = totalStations > 0 ? Math.round((reportedStations / totalStations) * 1000) / 10 : 0;
  const timeMatch = html.match(/資料更新時間:\s*(?:&nbsp;|\s)*([^<\n]+)/);
  const updatedAt = timeMatch ? cleanHtmlText(timeMatch[1]) : '';

  const { headers, rows } = parseHtmlTable(html);
  const colIndex = {
    number: headers.findIndex((h) => h.includes('號次')),
    name: headers.findIndex((h) => h.includes('姓名')),
    gender: headers.findIndex((h) => h.includes('性別')),
    votes: headers.findIndex((h) => h.includes('得票數')),
    voteRate: headers.findIndex((h) => h.includes('得票率')),
    party: headers.findIndex((h) => h.includes('政黨')),
    mark: headers.findIndex((h) => h.includes('當選') || h.includes('註記'))
  };

  const candidates = rows.map((cells) => {
    const get = (idx) => (idx >= 0 && cells[idx] ? cells[idx].text : '');
    const getAlt = (idx) => (idx >= 0 && cells[idx] ? cells[idx].alt : '');
    const markText = get(colIndex.mark);
    const markAlt = getAlt(colIndex.mark);
    const nameAlt = getAlt(colIndex.name);
    const elected =
      markText.includes('*') ||
      markText.includes('◎') ||
      markText.includes('當選') ||
      markAlt.includes('當選') ||
      nameAlt.includes('當選');
    const number = parseNumber(get(colIndex.number));
    const votes = parseNumber(get(colIndex.votes));
    const voteRate = parseFloat(get(colIndex.voteRate).replace(/%/g, '')) || 0;
    const party = get(colIndex.party) || '無黨籍及未經政黨推薦';
    return {
      number,
      name: get(colIndex.name),
      gender: get(colIndex.gender),
      votes,
      voteRate,
      party,
      partyColor: getPartyColorKey(party),
      elected
    };
  });

  candidates.sort((a, b) => (b.votes - a.votes) || (a.number - b.number));
  const totalCandidateVotes = candidates.reduce((sum, c) => sum + c.votes, 0);
  return { title, seats, reportedStations, totalStations, progressPct, updatedAt, totalCandidateVotes, candidates };
}

function parseOutlineHtml(html) {
  const { headers, rows } = parseHtmlTable(html);
  if (rows.length === 0) return null;
  const colIndex = {
    area: headers.findIndex((h) => h.includes('行政區')),
    electors: headers.findIndex((h) => h.includes('選舉人數')),
    ballotsCast: headers.findIndex((h) => h.includes('投票數')),
    validVotes: headers.findIndex((h) => h.includes('有效票')),
    invalidVotes: headers.findIndex((h) => h.includes('無效票')),
    turnoutRate: headers.findIndex((h) => h.includes('投票率'))
  };
  const totalRow = rows.find((r) => colIndex.area >= 0 && r[colIndex.area]?.text === '總計') || rows[0];
  const get = (idx) => (idx >= 0 && totalRow[idx] ? totalRow[idx].text : '');
  return {
    electors: parseNumber(get(colIndex.electors)),
    ballotsCast: parseNumber(get(colIndex.ballotsCast)),
    validVotes: parseNumber(get(colIndex.validVotes)),
    invalidVotes: parseNumber(get(colIndex.invalidVotes)),
    turnoutRate: parseFloat(get(colIndex.turnoutRate).replace(/%/g, '')) || 0
  };
}

async function fetchText(url, budget, allowRetry = true) {
  let lastErr;
  const maxAttempts = allowRetry ? 2 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (budget && budget.remaining <= 0) {
      throw lastErr || new Error('Subrequest budget exhausted');
    }
    if (budget) budget.remaining -= 1;
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TaiwanElectionMonitor/1.0)',
          Accept: 'text/html,*/*'
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        if (res.status >= 500 && attempt + 1 < maxAttempts) {
          lastErr = err;
          continue;
        }
        throw err;
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt + 1 >= maxAttempts) break;
    }
  }
  throw lastErr;
}

async function fetchCounty(code, { includeOutline = true, budget = null }) {
  const county = COUNTY_MAP.get(code);
  const key = `${code}:${includeOutline ? '1' : '0'}`;
  const cached = memoryCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }
  const file = `${code}000000000000.html`;
  const tcUrl = `${CEC_BASE_URL}/TC/${file}`;
  const scUrl = `${CEC_BASE_URL}/SC/${file}`;
  try {
    const [tcRes, scRes] = await Promise.allSettled([
      fetchText(tcUrl, budget, true),
      includeOutline ? fetchText(scUrl, budget, false) : Promise.resolve(null)
    ]);
    if (tcRes.status !== 'fulfilled') throw tcRes.reason;
    const parsed = parseCandidateHtml(tcRes.value, county);
    const outline = scRes.status === 'fulfilled' && scRes.value
      ? parseOutlineHtml(scRes.value)
      : (cached?.data?.outline ?? null);
    const data = {
      code: county.code,
      name: county.name,
      region: county.region,
      typeLabel: county.typeLabel,
      sourceUrl: tcUrl,
      fetchedAt: new Date().toISOString(),
      cached: false,
      error: null,
      ...parsed,
      outline
    };
    memoryCache.set(key, { ts: Date.now(), data });
    return data;
  } catch (err) {
    if (cached) {
      return {
        ...cached.data,
        cached: true,
        stale: true,
        error: err.message
      };
    }
    return {
      code: county.code,
      name: county.name,
      region: county.region,
      typeLabel: county.typeLabel,
      sourceUrl: tcUrl,
      fetchedAt: new Date().toISOString(),
      cached: false,
      error: err.message,
      title: `${county.name} ${county.typeLabel}選舉`,
      seats: 1,
      reportedStations: 0,
      totalStations: 0,
      progressPct: 0,
      updatedAt: '',
      totalCandidateVotes: 0,
      candidates: [],
      outline: null
    };
  }
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (origin && !isOriginAllowed(origin)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, origin);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    const url = new URL(request.url);
    if (url.pathname === '/api/counties') {
      return jsonResponse({ counties: COUNTIES, regions: REGION_ORDER }, 200, origin);
    }

    if (url.pathname === '/api/results') {
      const codes = [...new Set(
        (url.searchParams.get('counties') || '')
          .split(',')
          .map((s) => s.trim())
          .filter((c) => COUNTY_MAP.has(c))
      )];
      const includeOutline = url.searchParams.get('outline') !== '0';

      const results = new Array(codes.length);
      const budget = { remaining: SUBREQUEST_BUDGET };
      let cursor = 0;
      async function worker() {
        while (cursor < codes.length) {
          const i = cursor++;
          results[i] = await fetchCounty(codes[i], { includeOutline, budget });
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(MAX_CONCURRENCY, codes.length) }, () => worker())
      );

      return jsonResponse({
        fetchedAt: new Date().toISOString(),
        count: results.length,
        counties: results
      }, 200, origin);
    }

    return jsonResponse({ status: 'ok', endpoints: ['/api/counties', '/api/results?counties=63000'] }, 200, origin);
  }
};

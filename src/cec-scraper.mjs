import { COUNTIES, COUNTY_MAP } from './counties.mjs';

const CEC_BASE_URL = 'https://vote.cec.gov.tw/2026-local/zh-TW';
const CACHE_TTL_MS = 50_000;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_CONCURRENCY = 4;

const cache = new Map();
const inflight = new Map();

/**
 * Decode common HTML entities and collapse whitespace.
 */
export function cleanHtmlText(htmlFragment) {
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

/**
 * Parse a formatted integer string like "39,828" into a number.
 */
export function parseNumber(str) {
  if (typeof str === 'number') return str;
  const cleaned = String(str || '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Extract table headers and rows from a CEC HTML fragment.
 */
export function parseHtmlTable(html) {
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);

  const headers = [];
  if (theadMatch) {
    const thMatches = theadMatch[1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi);
    for (const m of thMatches) {
      headers.push(cleanHtmlText(m[1]));
    }
  }

  const rows = [];
  if (tbodyMatch) {
    const trMatches = tbodyMatch[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const tr of trMatches) {
      const cells = [];
      const tdMatches = tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi);
      for (const td of tdMatches) {
        const raw = td[1];
        const altMatch = raw.match(/alt\s*=\s*["']([^"']+)["']/i);
        const text = cleanHtmlText(raw);
        cells.push({ text, alt: altMatch ? altMatch[1].trim() : '' });
      }
      if (cells.length > 0) rows.push(cells);
    }
  }

  return { headers, rows };
}

/**
 * Map a political party name to a normalized CSS color token.
 */
export function getPartyColorKey(partyName) {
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

/**
 * Parse a CEC TC (Candidate Votes) HTML fragment into structured data.
 */
export function parseCandidateHtml(html, county) {
  const titleMatch = html.match(/class="vote-table-header-title"[\s\S]*?<b>([\s\S]*?)<\/b>/i);
  const title = titleMatch ? cleanHtmlText(titleMatch[1]) : `${county.name} ${county.typeLabel}選舉`;

  const seatsMatch = html.match(/應選人數:\s*(\d+)/);
  const seats = seatsMatch ? Number(seatsMatch[1]) : 1;

  const stationsMatch = html.match(/已送投票所數\/總投票所數:\s*([\d,]+)\s*\/\s*([\d,]+)/);
  const reportedStations = stationsMatch ? parseNumber(stationsMatch[1]) : 0;
  const totalStations = stationsMatch ? parseNumber(stationsMatch[2]) : 0;
  const progressPct = totalStations > 0
    ? Math.round((reportedStations / totalStations) * 1000) / 10
    : 0;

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

  // Sort by votes descending, tie-break by ballot number ascending
  candidates.sort((a, b) => (b.votes - a.votes) || (a.number - b.number));

  const totalCandidateVotes = candidates.reduce((sum, c) => sum + c.votes, 0);

  return {
    title,
    seats,
    reportedStations,
    totalStations,
    progressPct,
    updatedAt,
    totalCandidateVotes,
    candidates
  };
}

/**
 * Parse a CEC SC (Election Outline) HTML fragment into turnout stats.
 */
export function parseOutlineHtml(html) {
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

/**
 * Build the 17-digit CEC serial filename for a county.
 */
export function buildCountyFileName(countyCode) {
  return `${countyCode}000000000000.html`;
}

async function fetchText(url, allowRetry = true) {
  let lastErr;
  const maxAttempts = allowRetry ? 2 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TaiwanElectionMonitor/1.0)',
          Accept: 'text/html,*/*'
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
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

/**
 * Fetch and parse one county's live data with caching and in-flight deduplication.
 */
export async function fetchCountyResult(countyCode, { force = false, includeOutline = true } = {}) {
  const county = COUNTY_MAP.get(countyCode);
  if (!county) {
    throw new Error(`Unknown county code: ${countyCode}`);
  }

  const cacheKey = `${countyCode}:${includeOutline ? '1' : '0'}`;
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (!force && cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  if (inflight.has(cacheKey)) {
    return inflight.get(cacheKey);
  }

  const fileName = buildCountyFileName(countyCode);
  const tcUrl = `${CEC_BASE_URL}/TC/${fileName}`;
  const scUrl = `${CEC_BASE_URL}/SC/${fileName}`;

  const task = (async () => {
    try {
      const [tcResult, scResult] = await Promise.allSettled([
        fetchText(tcUrl, true),
        includeOutline ? fetchText(scUrl, false) : Promise.resolve(null)
      ]);

      if (tcResult.status !== 'fulfilled') {
        throw tcResult.reason;
      }

      const parsed = parseCandidateHtml(tcResult.value, county);
      const outline = scResult.status === 'fulfilled' && scResult.value
        ? parseOutlineHtml(scResult.value)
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

      cache.set(cacheKey, { fetchedAtMs: Date.now(), data });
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
    } finally {
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, task);
  return task;
}

/**
 * Fetch multiple counties with bounded concurrency.
 */
export async function fetchCountiesResults(countyCodes, options = {}) {
  const validCodes = countyCodes.filter((c) => COUNTY_MAP.has(c));
  const ordered = validCodes.length > 0 ? validCodes : [];
  const results = new Array(ordered.length);
  let cursor = 0;

  async function worker() {
    while (cursor < ordered.length) {
      const idx = cursor++;
      results[idx] = await fetchCountyResult(ordered[idx], options);
    }
  }

  const workers = Array.from(
    { length: Math.min(MAX_CONCURRENCY, ordered.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

export function getAllCounties() {
  return COUNTIES;
}

export function clearScraperCache() {
  cache.clear();
}

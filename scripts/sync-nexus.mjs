// Reads the public file list for one Nexus mod through Nexus's GraphQL endpoint and writes nexus.json.
// No API key is used. We only read metadata and link back to Nexus; no files are downloaded or rehosted.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DOMAIN = 'dungeonsiegeii';
const MOD_ID = 183;
const ENDPOINT = 'https://api.nexusmods.com/v2/graphql';
const PAGE = `https://www.nexusmods.com/${DOMAIN}/mods/${MOD_ID}`;

async function gql(query, variables) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'Application-Name': 'DS2RA Archive',
      'Application-Version': '1.0.0',
      'User-Agent': 'DS2RA-Archive/1.0.0 (+https://github.com/Partakithware/DS2RA)'
    },
    body: JSON.stringify({ query, variables })
  });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`); }
  return { status: r.status, ...j };
}

// If Nexus rejects a field name we guessed, drop that field and retry (up to 6 times).
async function adaptive(build, fields, variables) {
  fields = [...fields];
  for (let i = 0; i < 6; i++) {
    const res = await gql(build(fields.join(' ')), variables);
    if (!res.errors) return res.data;
    const bad = res.errors.map(e => (e.message.match(/[Ff]ield\s+['"`](\w+)['"`]/) || [])[1]).filter(f => f && fields.includes(f));
    if (!bad.length) throw new Error('Nexus GraphQL error: ' + JSON.stringify(res.errors));
    console.warn('Dropping unknown field(s):', bad.join(', '));
    fields = fields.filter(f => !bad.includes(f));
  }
  throw new Error('Could not build a working query.');
}

const clean = h => String(h || '')
  .replace(/<\/(p|li|div|h\d)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const oneLine = h => clean(h).replace(/\s*\n\s*/g, ' ');
const day = t => {
  if (t == null || t === '') return '';
  const n = Number(t);
  const d = Number.isFinite(n) ? new Date(n * (n > 1e12 ? 1 : 1000)) : new Date(t);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
};

// 1. Game id for the domain
const g = await adaptive(f => `query($d:String!){ game(domainName:$d){ ${f} } }`, ['id'], { d: DOMAIN });
const gameId = g.game && g.game.id;
if (!gameId) throw new Error('Could not find the game id for ' + DOMAIN);

// 2. Files for the mod
const FIELDS = ['fileId', 'name', 'version', 'description', 'category', 'changelogText', 'date'];
const data = await adaptive(
  f => `query($m:ID!,$g:ID!){ modFiles(modId:$m, gameId:$g){ ${f} } }`,
  FIELDS, { m: String(MOD_ID), g: String(gameId) }
);
const files = data.modFiles || [];
if (!files.length) throw new Error('Nexus returned no files; leaving nexus.json unchanged.');

const items = [];
const seen = new Set();
const logSeen = new Set();

// Nexus keeps renamed or re-uploaded files as separate entries. Same version + date + description = one release.
for (const f of [...files].sort((a, b) => Number(b.fileId) - Number(a.fileId))) {
  const cat = String(f.category || 'MAIN').toUpperCase();
  const version = f.version || '';
  const date = day(f.date);
  const description = oneLine(f.description);
  const key = [version, date, description].join('|');
  if (seen.has(key)) continue;
  seen.add(key);
  items.push({
    type: 'release',
    title: oneLine(f.name) || `Version ${version}`,
    version,
    channel: ['OLD_VERSION', 'ARCHIVED'].includes(cat) ? 'archive' : 'stable',
    date,
    description,
    tags: [cat.toLowerCase().replace(/_/g, ' '), 'nexus'],
    links: [
      { label: 'Download on Nexus', url: `${PAGE}?tab=files&file_id=${f.fileId}` },
      { label: 'Mod page', url: PAGE }
    ]
  });
  // One changelog entry per version, taken from the file's own changelog text.
  const lines = clean(f.changelogText).split('\n').map(s => s.trim()).filter(Boolean);
  if (lines.length && version && !logSeen.has(version)) {
    logSeen.add(version);
    items.push({ type: 'changelog', title: 'Dungeon Siege 2 Remastered', version, date, changed: lines });
  }
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nexus.json');
await writeFile(out, JSON.stringify({ source: PAGE, items }, null, 2) + '\n');
console.log(`Wrote ${items.length} items to nexus.json`);

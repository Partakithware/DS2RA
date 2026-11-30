// Pulls files and changelogs for the Nexus mod and writes nexus.json.
// Runs in GitHub Actions with the NEXUS_API_KEY secret. Never put the key in the site itself.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DOMAIN = 'dungeonsiegeii';
const MOD_ID = 183;

const KEY = process.env.NEXUS_API_KEY;
if (!KEY) { console.error('NEXUS_API_KEY is not set.'); process.exit(1); }

const BASE = `https://api.nexusmods.com/v1/games/${DOMAIN}/mods/${MOD_ID}`;
const PAGE = `https://www.nexusmods.com/${DOMAIN}/mods/${MOD_ID}`;

async function api(p) {
  const r = await fetch(BASE + p, {
    headers: { apikey: KEY, accept: 'application/json', 'Application-Name': 'DS2R Archive', 'Application-Version': '1.0' }
  });
  if (!r.ok) throw new Error(`Nexus ${p} returned HTTP ${r.status}`);
  return r.json();
}
const day = t => new Date(t * 1000).toISOString().slice(0, 10);
const clean = h => String(h || '')
  .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ').trim();

const [mod, filesRes, logs] = await Promise.all([
  api('.json'),
  api('/files.json'),
  api('/changelogs.json').catch(() => ({}))
]);

const files = filesRes.files || [];
const items = [];

// Nexus keeps renamed or re-uploaded files as separate entries. If two entries have the
// same version, date and description, treat them as one release and keep the newest.
const seen = new Set();
for (const f of [...files].sort((a, b) => b.file_id - a.file_id)) {
  const cat = String(f.category_name || 'MAIN').toUpperCase();
  const version = f.mod_version || f.version || '';
  const date = f.uploaded_timestamp ? day(f.uploaded_timestamp) : '';
  const description = clean(f.description);
  const key = [version, date, description].join('|');
  if (seen.has(key)) continue;
  seen.add(key);
  items.push({
    type: 'release',
    title: clean(f.name) || f.file_name,
    version,
    channel: ['OLD_VERSION', 'ARCHIVED'].includes(cat) ? 'archive' : 'stable',
    date,
    description,
    tags: [cat.toLowerCase().replace(/_/g, ' '), 'nexus'],
    links: [
      { label: 'Download on Nexus', url: `${PAGE}?tab=files&file_id=${f.file_id}` },
      { label: 'Mod page', url: PAGE }
    ]
  });
}

for (const [version, notes] of Object.entries(logs || {})) {
  const match = files.find(f => f.mod_version === version || f.version === version);
  const changed = (Array.isArray(notes) ? notes : [notes]).map(clean).filter(Boolean);
  if (!changed.length) continue;
  items.push({
    type: 'changelog',
    title: clean(mod.name) || 'Nexus release',
    version,
    date: match && match.uploaded_timestamp ? day(match.uploaded_timestamp) : '',
    changed
  });
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nexus.json');
await writeFile(out, JSON.stringify({ source: PAGE, items }, null, 2) + '\n');
console.log(`Wrote ${items.length} items to nexus.json`);

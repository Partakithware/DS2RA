// Reads the public file list, mod description and gallery images for one Nexus mod and writes nexus.json.
// The changelog is NOT taken from Nexus: the site reads CHANGELOG.txt from the repository root instead.
// No API key is used. We only read metadata and link back to Nexus; no files are downloaded or rehosted
// (gallery images are linked from Nexus's own image servers).
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DOMAIN = 'dungeonsiegeii';
const MOD_ID = 183;
const ENDPOINT = process.env.NEXUS_ENDPOINT || 'https://api.nexusmods.com/v2/graphql';
const PAGE = `https://www.nexusmods.com/${DOMAIN}/mods/${MOD_ID}`;

async function gql(query, variables) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'Application-Name': 'DS2RA',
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
if (!gameId) gameId = 2078;

// 2. Files for the mod
const FIELDS = ['fileId', 'name', 'version', 'description', 'category', 'date'];
const data = await adaptive(
  f => `query($m:ID!,$g:ID!){ modFiles(modId:$m, gameId:$g){ ${f} } }`,
  FIELDS, { m: String(MOD_ID), g: String(gameId) }
);
const files = data.modFiles || [];
if (!files.length) throw new Error('Nexus returned no files; leaving nexus.json unchanged.');

const items = [];
const seen = new Set();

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
}

// 3. Mod description and gallery images (best effort). Both come from one call to Nexus's v3 REST API, whose
// "get mod" endpoint needs no credential for public mods and returns description (raw BBCode), primary_image and
// gallery_images (see https://api.nexusmods.com/openapi.yaml). If this step fails, the release sync above is
// unaffected and the description and screenshots already in nexus.json are kept.
const warn = m => console.log(`::warning::${m}`);
const V3 = process.env.NEXUS_V3_BASE || 'https://api.nexusmods.com/v3';

async function fetchMod() {
  const headers = {
    accept: 'application/json',
    'Application-Name': 'DS2RA',
    'Application-Version': '1.0.0',
    'User-Agent': 'DS2RA-Archive/1.0.0 (+https://github.com/Partakithware/DS2RA)'
  };
  if (process.env.NEXUS_API_KEY) headers.apikey = process.env.NEXUS_API_KEY; // optional; not needed for public mods
  const r = await fetch(`${V3}/games/${DOMAIN}/mods/${MOD_ID}`, { headers });
  const text = await r.text();
  if (!r.ok) throw new Error(`v3 mod request returned HTTP ${r.status}: ${text.slice(0, 200)}`);
  let body; try { body = JSON.parse(text); } catch { throw new Error('v3 mod response was not JSON: ' + text.slice(0, 200)); }
  const mod = body && body.data;
  if (!mod) throw new Error('v3 mod response had no data field');
  console.log(`v3 mod "${mod.name}": description ${mod.description ? mod.description.length + ' chars' : 'none'}, ${(mod.gallery_images || []).length} gallery image(s), primary image ${mod.primary_image ? 'yes' : 'no'}`);
  return mod;
}

// The mod page's description, kept as Nexus's raw BBCode. index.html escapes it and turns the BBCode into HTML.
function descriptionOf(mod) {
  const bbcode = String(mod.description || '').replace(/\r\n?/g, '\n').trim();
  if (!bbcode) return null;
  const o = { type: 'description', title: oneLine(mod.name) || 'Dungeon Siege 2 Remastered' };
  const author = oneLine(mod.author) || oneLine(mod.uploader && mod.uploader.name);
  if (author) o.author = author;
  if (mod.version) o.version = String(mod.version);
  o.url = PAGE;
  o.bbcode = bbcode;
  return o;
}

function galleryOf(mod) {
  const ok = u => typeof u === 'string' && /^https?:\/\//.test(u);
  const pick = i => ({ image: i.url, thumb: ok(i.large_thumbnail_url) ? i.large_thumbnail_url : i.thumbnail_url });
  const imgs = (mod.gallery_images || []).filter(i => i && ok(i.url)).map(i => ({ ...pick(i), title: oneLine(i.title) }));
  // The mod's main picture goes first when the gallery does not already include it.
  const base = u => String(u || '').split('?')[0].split('/').pop();
  const pri = mod.primary_image;
  if (pri && ok(pri.url) && !imgs.some(i => base(i.image) === base(pri.url))) imgs.unshift({ ...pick(pri), title: '' });

  const seenImg = new Set();
  return imgs.filter(i => !seenImg.has(i.image) && seenImg.add(i.image)).map(i => {
    const o = { type: 'screenshot' };
    if (i.title) o.title = i.title;
    o.image = i.image;
    if (ok(i.thumb)) o.thumb = i.thumb;
    return o;
  });
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nexus.json');
let old = [];
try { old = JSON.parse(await readFile(out, 'utf8')).items || []; } catch { /* first run or unreadable: nothing to keep */ }

let mod = null;
try { mod = await fetchMod(); } catch (e) { warn('Nexus mod lookup (description and gallery) failed: ' + e.message); }

// 3. Mod description via GraphQL (best effort).
let description = null;
try {
  const modRes = await adaptive(
    f => `query($ids:[CompositeIdInput!]!){ legacyMods(ids:$ids){ nodes{ ${f} } } }`,
    ['name', 'description', 'summary', 'version', 'author'],
    { ids: [{ gameId: Number(gameId), modId: Number(MOD_ID) }] }
  );
  const mod = modRes.legacyMods && modRes.legacyMods.nodes && modRes.legacyMods.nodes[0];
  const rawDesc = mod ? String(mod.description || mod.summary || '').replace(/\r\n?/g, '\n').trim() : '';
  if (rawDesc) {
    description = {
      type: 'description',
      title: oneLine(mod.name) || 'Dungeon Siege 2 Remastered',
      url: PAGE,
      bbcode: rawDesc
    };
    const author = oneLine(mod.author);
    if (author) description.author = author;
    if (mod.version) description.version = String(mod.version);
  }
} catch (e) {
  warn('Nexus GraphQL description lookup failed: ' + e.message);
}

if (!description) {
  description = old.find(i => i.type === 'description') || null;
  warn(description ? 'No description came back from Nexus; keeping the one already in nexus.json.' : 'No description came back from Nexus.');
}

let gallery = [];
if (mod) { try { gallery = galleryOf(mod); } catch (e) { warn('Could not read the gallery: ' + e.message); } }
if (!gallery.length) {
  gallery = old.filter(i => i.type === 'screenshot');
  warn(`No gallery images came back from Nexus; keeping the ${gallery.length} already in nexus.json.`);
}

if (description) items.unshift(description);
items.push(...gallery);

await writeFile(out, JSON.stringify({ source: PAGE, items }, null, 2) + '\n');
console.log(`Wrote ${items.length} items to nexus.json (description ${description ? 'yes' : 'no'}, ${gallery.length} gallery image(s))`);
// Reads the public file list and gallery images for one Nexus mod through Nexus's GraphQL endpoint and writes nexus.json.
// No API key is used. We only read metadata and link back to Nexus; no files are downloaded or rehosted
// (gallery images are linked from Nexus's own image servers).
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DOMAIN = 'dungeonsiegeii';
const MOD_ID = 183;
const ENDPOINT = process.env.NEXUS_ENDPOINT || 'https://api.nexusmods.com/v2/graphql';
const PAGE = `https://www.nexusmods.com/${DOMAIN}/mods/${MOD_ID}`;

async function gql(query, variables) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'Application-Name': 'DS2RA',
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

// 3. Gallery images (best effort). The gallery is not in the GraphQL API; it comes from Nexus's v3 REST API, whose
// "get mod" endpoint needs no credential for public mods and returns primary_image and gallery_images
// (see https://api.nexusmods.com/openapi.yaml). If this step fails, the release sync above is unaffected and the
// screenshots already in nexus.json are kept.
const warn = m => console.log(`::warning::${m}`);
const V3 = process.env.NEXUS_V3_BASE || 'https://api.nexusmods.com/v3';

async function fetchGallery() {
  const headers = {
    accept: 'application/json',
    'Application-Name': 'DS2RA',
    'Application-Version': '1.0.0',
    'User-Agent': 'DS2RA-Archive/1.0.0 (+https://github.com/Partakithware/DS2RA)'
  };
  if (process.env.NEXUS_API_KEY) headers.apikey = process.env.NEXUS_API_KEY; // optional; not needed for public mods
  const r = await fetch(`${V3}/games/${DOMAIN}/mods/${MOD_ID}`, { headers });
  const text = await r.text();
  if (!r.ok) throw new Error(`v3 mod request returned HTTP ${r.status}: ${text.slice(0, 200)}`);
  let body; try { body = JSON.parse(text); } catch { throw new Error('v3 mod response was not JSON: ' + text.slice(0, 200)); }
  const mod = body && body.data;
  if (!mod) throw new Error('v3 mod response had no data field');
  console.log(`v3 mod "${mod.name}": ${(mod.gallery_images || []).length} gallery image(s), primary image ${mod.primary_image ? 'yes' : 'no'}`);

  const ok = u => typeof u === 'string' && /^https?:\/\//.test(u);
  const pick = i => ({ image: i.url, thumb: ok(i.large_thumbnail_url) ? i.large_thumbnail_url : i.thumbnail_url });
  const imgs = (mod.gallery_images || []).filter(i => i && ok(i.url)).map(i => ({ ...pick(i), title: oneLine(i.title) }));
  // The mod's main picture goes first when the gallery does not already include it.
  const base = u => String(u || '').split('?')[0].split('/').pop();
  const pri = mod.primary_image;
  if (pri && ok(pri.url) && !imgs.some(i => base(i.image) === base(pri.url))) imgs.unshift({ ...pick(pri), title: '' });

  const seenImg = new Set();
  return imgs.filter(i => !seenImg.has(i.image) && seenImg.add(i.image)).map(i => {
    const o = { type: 'screenshot' };
    if (i.title) o.title = i.title;
    o.image = i.image;
    if (ok(i.thumb)) o.thumb = i.thumb;
    return o;
  });
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nexus.json');
let gallery = [];
try { gallery = await fetchGallery(); } catch (e) { warn('Nexus gallery lookup failed: ' + e.message); }
if (!gallery.length) {
  try {
    const old = JSON.parse(await readFile(out, 'utf8'));
    gallery = (old.items || []).filter(i => i.type === 'screenshot');
    warn(`No gallery images came back from Nexus; keeping the ${gallery.length} already in nexus.json.`);
  } catch { warn('No gallery images came back from Nexus.'); }
}
items.push(...gallery);

await writeFile(out, JSON.stringify({ source: PAGE, items }, null, 2) + '\n');
console.log(`Wrote ${items.length} items to nexus.json (${gallery.length} gallery image(s))`);

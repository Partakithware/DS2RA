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

// 3. Gallery images (best effort). The gallery field names are not documented anywhere we can rely on, so we ask the
// schema what the Mod type offers, build a query from that, and fall back to a list of likely names. If anything
// fails, the release sync above is unaffected and the screenshots already in nexus.json are kept.
const warn = m => console.log(`::warning::${m}`);
const TREF = 'kind name ofType{kind name ofType{kind name ofType{kind name ofType{kind name}}}}';
const fmtType = t => t.kind === 'NON_NULL' ? fmtType(t.ofType) + '!' : t.kind === 'LIST' ? '[' + fmtType(t.ofType) + ']' : t.name;
const leafOf = t => { while (t && t.ofType) t = t.ofType; return t; };
const hasList = t => { while (t) { if (t.kind === 'LIST') return true; t = t.ofType; } return false; };
const needsArg = f => (f.args || []).some(a => a.type && a.type.kind === 'NON_NULL' && a.defaultValue == null);

async function typeFields(name) {
  const r = await gql(`query{ __type(name:"${name}"){ fields{ name args{ name defaultValue type{ ${TREF} } } type{ ${TREF} } } } }`);
  if (r.errors || !r.data || !r.data.__type) return null;
  return r.data.__type.fields;
}

// Picks which sub-fields to request for an image-like type.
function pickImageFields(fields) {
  const ok = fields.filter(f => !needsArg(f) && leafOf(f.type) && leafOf(f.type).kind === 'SCALAR');
  const names = ok.map(f => f.name);
  const first = list => list.find(n => names.includes(n));
  const url = first(['url', 'fullUrl', 'originalUrl', 'imageUrl', 'pictureUrl', 'src', 'full', 'original'])
    || names.find(n => /url/i.test(n) && !/thumb|blur/i.test(n));
  if (!url) return null;
  return {
    url,
    thumb: first(['thumbnailLargeUrl', 'thumbnailUrl', 'thumbUrl', 'thumbnail']),
    title: first(['title', 'caption', 'name', 'description', 'alt'])
  };
}

// Looks at the schema and returns candidate selections like { field:'images', nodes:false, pick:{url,thumb,title} }.
async function discoverCandidates() {
  const modFields = await typeFields('Mod');
  if (!modFields) return null;
  console.log('Mod fields:', modFields.map(f => f.name).join(', '));
  const rank = f => /gallery/i.test(f.name) ? 0 : /^images?$/i.test(f.name) ? 1 : 2;
  const cands = modFields
    .filter(f => /image|gallery|screenshot|picture|media/i.test(f.name) && !needsArg(f) && leafOf(f.type).kind === 'OBJECT')
    .sort((a, b) => rank(a) - rank(b));
  const out = [];
  for (const f of cands) {
    const tf = await typeFields(leafOf(f.type).name);
    if (!tf) continue;
    let nodes = false, elemFields = tf;
    if (!hasList(f.type)) {
      const n = tf.find(x => x.name === 'nodes' && hasList(x.type));
      if (!n) continue;
      nodes = true;
      elemFields = (await typeFields(leafOf(n.type).name)) || [];
    }
    const pick = pickImageFields(elemFields);
    console.log(`Image candidate Mod.${f.name}${nodes ? '.nodes' : ''}:`, pick ? JSON.stringify(pick) : 'no usable url field');
    if (pick) out.push({ field: f.name, nodes, pick });
  }
  return out;
}

const FALLBACKS = [
  { field: 'images', pick: { url: 'url', thumb: 'thumbnailUrl', title: 'title' } },
  { field: 'images', pick: { url: 'url', thumb: 'thumbnailUrl' } },
  { field: 'images', pick: { url: 'url' } },
  { field: 'galleryImages', pick: { url: 'url', thumb: 'thumbnailUrl' } },
  { field: 'galleryImages', pick: { url: 'url' } },
  { field: 'gallery', pick: { url: 'url', thumb: 'thumbnailUrl' } },
  { field: 'modImages', pick: { url: 'url', thumb: 'thumbnailUrl' } }
].map(c => ({ nodes: false, ...c }));

async function modArgTypes() {
  const q = await typeFields('Query');
  const mod = q && q.find(f => f.name === 'mod');
  const t = n => { const a = mod && mod.args.find(x => x.name === n); return a ? fmtType(a.type) : 'ID!'; };
  return { m: t('modId'), g: t('gameId') };
}

async function fetchGallery() {
  let cands = null;
  try { cands = await discoverCandidates(); } catch (e) { console.warn('Schema lookup failed:', e.message); }
  if (!cands || !cands.length) {
    console.warn('Using fallback gallery field names (schema lookup gave nothing).');
    cands = FALLBACKS;
  }
  const types = await modArgTypes();
  const val = (type, v) => /Int/.test(type) ? Number(v) : String(v);
  const vars = { m: val(types.m, MOD_ID), g: val(types.g, gameId) };
  for (const c of cands) {
    const sub = [c.pick.url, c.pick.thumb, c.pick.title].filter(Boolean).join(' ');
    const sel = `${c.field}{ ${c.nodes ? 'nodes{ ' + sub + ' }' : sub} }`;
    for (const primary of ['pictureUrl thumbnailUrl', '']) {
      const res = await gql(`query($m:${types.m},$g:${types.g}){ mod(modId:$m, gameId:$g){ ${primary} ${sel} } }`, vars);
      if (res.errors || !res.data || !res.data.mod) continue;
      const m = res.data.mod;
      let list = m[c.field];
      if (c.nodes && list) list = list.nodes;
      if (!Array.isArray(list) || !list.length) continue;
      console.log(`Gallery found via Mod.${c.field}: ${list.length} image(s)`);
      const imgs = list.map(i => ({
        image: i && i[c.pick.url],
        thumb: i && c.pick.thumb ? i[c.pick.thumb] : '',
        title: i && c.pick.title ? oneLine(i[c.pick.title]) : ''
      })).filter(i => typeof i.image === 'string' && /^https?:\/\//.test(i.image));
      // The mod's main picture goes first when the gallery does not already include it.
      const base = u => String(u || '').split('?')[0].split('/').pop();
      if (m.pictureUrl && /^https?:\/\//.test(m.pictureUrl) && !imgs.some(i => base(i.image) === base(m.pictureUrl))) {
        imgs.unshift({ image: m.pictureUrl, thumb: m.thumbnailUrl || '', title: '' });
      }
      const seenImg = new Set();
      return imgs.filter(i => !seenImg.has(i.image) && seenImg.add(i.image)).map(i => {
        const o = { type: 'screenshot' };
        if (i.title) o.title = i.title;
        o.image = i.image;
        if (i.thumb && /^https?:\/\//.test(i.thumb)) o.thumb = i.thumb;
        return o;
      });
    }
  }
  return [];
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

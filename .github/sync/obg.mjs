/* Daily copy of the projects on OBG Connect (obgconnect.ae, the company's public project site) into config/obgprojects.
   Only the public project pages listed in its sitemap are read. Sold and Sold Out projects are left out. */
const BASE = 'https://obgconnect.ae';
const get = async u => { const r = await fetch(u, {headers: {'User-Agent': 'LeadDesk/1.0 (project list for an OBG broker)'}}); if (!r.ok) throw new Error(r.status + ' ' + u.replace(BASE, '')); return r.text(); };
const unesc = t => t.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const pNum = v => { const m = String(v || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); if (!m) return 0; return Math.round(+m[1] * ({k: 1e3, m: 1e6, b: 1e9}[(m[2] || '').toLowerCase()] || 1)); };
const pDone = v => { const t = String(v || ''), q = t.match(/q([1-4])\D*(20\d\d)/i), y = t.match(/(20\d\d)/); if (/ready/i.test(t)) return Date.now() - 864e5;
  if (q) return Date.UTC(+q[2], +q[1] * 3 - 1, 28); const d = Date.parse('1 ' + t); if (!isNaN(d)) return d; return y ? Date.UTC(+y[1], 11, 31) : null; };
const pBeds = v => { const t = String(v || ''), out = new Set(); if (/studio/i.test(t)) out.add(0); for (const m of t.matchAll(/(\d)\s*-?\s*BR/gi)) out.add(+m[1]); for (const m of t.matchAll(/(\d)\s*(?:,|&|and)/g)) if (/BR/i.test(t)) out.add(+m[1]); return [...out].filter(b => b <= 8).sort((a, b) => a - b); };

export function parseProject(html, slug){
  const t = unesc(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const g = re => ((t.match(re) || [])[1] || '').trim();
  const name = g(/Projects \/ (.+?) \1 /);
  if (!name) return null;
  const loc = g(new RegExp('Projects / ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' (.+?) · by'));
  const [area, region] = loc.split(/\s*,\s*/);
  const bro = (html.match(/href="(\/api\/public\/dl\/[\w-]+)"[^>]*>(?:(?!<\/a>)[\s\S]){0,300}?Project Brochure/) || [])[1] || '';
  const mix = g(/Unit mix (.+?) Handover/), hand = g(/Handover (.+?) Payment plan/), plan = g(/Handover .+? Payment plan (.+?) (?:Service charge|Status)/);
  return {id: 'obg-' + slug, name: name.slice(0, 80), dev: g(/Developer (.+?) (?:Legal entity|Address|Community|Floors|Total|RERA)/).slice(0, 60), area: (area || '').slice(0, 60), region: (region || 'Dubai').slice(0, 40),
    min: pNum(g(/Price from AED ([\d.,]+\s*[KMB]?)/i)), cur: 'AED', sale: g(/Status (.+?) Developer/).slice(0, 30), done: pDone(hand), img: `${BASE}/api/public/cover/${slug}?w=800`,
    bro: bro ? BASE + bro : `${BASE}/projects/${slug}`, page: `${BASE}/projects/${slug}`, beds: pBeds(mix), mix: mix.slice(0, 60), plan: plan.slice(0, 40), post: /post/i.test(plan), obg: true};
}

export async function syncObg({root, sync, set, notes, now}){
  const day = new Date(now + 4 * 3600e3).toISOString().slice(0, 10);
  if (sync.obgDay === day && !process.env.COACH_FORCE) return;
  const ref = root.collection('config').doc('obgprojects'), cur = (await ref.get()).data() || {};
  const old = new Map((cur.items || []).map(p => [p.id, p]));
  const slugs = [...new Set([...(await get(BASE + '/sitemap.xml')).matchAll(/\/projects\/([a-z0-9-]+)</g)].map(m => m[1]))];
  const items = []; let sold = 0, bad = 0;
  for (const slug of slugs) {
    try { const p = parseProject(await get(`${BASE}/projects/${slug}`), slug); if (!p) { bad++; continue; }
      if (/\bsold\b/i.test(p.sale)) { sold++; continue; }                                  /* only projects still for sale */
      p.seen = (old.get(p.id) || {}).seen || (old.size ? now : now - 30 * 864e5); items.push(p);
    } catch (e) { bad++; }
    await new Promise(r => setTimeout(r, 800));
  }
  if (!items.length && slugs.length) throw new Error('no project could be read');
  await ref.set({items, at: now});
  set.obgDay = day; set.obgCount = items.length;
  notes.push(`OBG Connect: ${items.length} projects for sale (${sold} sold left out${bad ? ', ' + bad + ' not read' : ''})`);
}

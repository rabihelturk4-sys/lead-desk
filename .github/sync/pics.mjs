/* Saves a copy of each project's cover picture into pimg/ on the Lead Desk site, so the app can attach the picture
   to a WhatsApp message (phones can only share pictures that come from the app's own site). New pictures only. */
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
const {FIREBASE_SERVICE_ACCOUNT, LEADDESK_UID} = process.env;
export const picName = id => String(id).replace(/[^a-z0-9-]/gi, '_').slice(0, 80) + '.jpg';
(async () => {
  if (!FIREBASE_SERVICE_ACCOUNT) return;
  const admin = (await import('firebase-admin')).default;
  if (!admin.apps.length) admin.initializeApp({credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT))});
  const fs = admin.firestore();
  const uids = LEADDESK_UID ? [LEADDESK_UID.trim()] : (await fs.collection('users').listDocuments()).map(d => d.id);
  const dir = new URL('../../pimg/', import.meta.url); mkdirSync(dir, {recursive: true});
  let saved = 0, failed = 0;
  for (const uid of uids) {
    const items = [];
    for (const doc of ['obgprojects', 'myprojects', 'projects']) items.push(...(((await fs.doc(`users/${uid}/config/${doc}`).get()).data() || {}).items || []));
    for (const p of items) {
      if (!p.img || !/^https:\/\//.test(p.img) || saved >= 60) continue;
      const f = new URL(picName(p.id), dir); if (existsSync(f)) continue;
      try {
        const r = await fetch(p.img.replace(/([?&])w=\d+/, '$1w=1000')); if (!r.ok || !/image\//.test(r.headers.get('content-type') || '')) throw 0;
        const b = Buffer.from(await r.arrayBuffer()); if (b.length > 1.5e6 || b.length < 2000) throw 0;
        writeFileSync(f, b); saved++;
      } catch (e) { failed++; }
    }
  }
  console.log(`::notice::Project pictures: ${saved} new saved${failed ? ', ' + failed + ' could not be saved' : ''}.`);
})();

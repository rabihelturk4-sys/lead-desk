/* Sends the emails Lead Desk puts in users/{uid}/outbox (e.g. the email after "No answer") from your Zoho mailbox,
   with your business card (config/card) attached. Runs with the Bitrix check every few minutes. */
async function main(){
  const {FIREBASE_SERVICE_ACCOUNT, ZOHO_EMAIL, ZOHO_APP_PASSWORD} = process.env;
  if (!FIREBASE_SERVICE_ACCOUNT) return;
  const admin = (await import('firebase-admin')).default, nodemailer = (await import('nodemailer')).default;
  admin.initializeApp({credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT))});
  const fs = admin.firestore();
  let uid = (process.env.LEADDESK_UID || '').trim();
  if (!uid) { const users = await fs.collection('users').listDocuments(); if (users.length !== 1) throw new Error('Found ' + users.length + ' Lead Desk users – set the LEADDESK_UID secret.'); uid = users[0].id; }
  const root = fs.collection('users').doc(uid), syncRef = root.collection('config').doc('sync');
  const pending = (await root.collection('outbox').where('status', '==', 'pending').get()).docs;
  if (!pending.some(d => !(d.data().sendAt > Date.now()))) { console.log('::notice::No emails due.'); return; }
  const cfg = (await root.collection('config').doc('main').get()).data() || {}, priv = (await root.collection('config').doc('private').get()).data() || {};
  /* SMS the browser could not send directly: send them through textbee (your Android phone) */
  for (const d of pending.filter(d => d.data().kind === 'sms')) {
    const m = d.data();
    if (!priv.textbeeKey || !priv.textbeeDevice) { await d.ref.update({status: 'error', error: 'textbee key or device missing'}); continue; }
    try {
      const r = await fetch(`https://api.textbee.dev/api/v1/gateway/devices/${encodeURIComponent(priv.textbeeDevice)}/send-sms`, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-api-key': priv.textbeeKey}, body: JSON.stringify({recipients: [m.to], message: m.text})});
      if (!r.ok) throw new Error('textbee ' + r.status + ' ' + (await r.text()).slice(0, 120));
      await d.ref.update({status: 'sent', sentAt: Date.now()});
    } catch (e) { await d.ref.update({status: (m.tries || 0) >= 2 ? 'error' : 'pending', tries: (m.tries || 0) + 1, error: String(e.message || e)}); }
  }
  if (!ZOHO_EMAIL || !ZOHO_APP_PASSWORD) { console.log('::notice::Secrets ZOHO_EMAIL and ZOHO_APP_PASSWORD are not set yet – no emails sent.'); return; }
  const card = (await root.collection('config').doc('card').get()).data();
  const attachments = [];
  if (card && card.data) { const m = String(card.data).match(/^data:([^;]+);base64,(.*)$/); if (m) attachments.push({filename: card.name || 'business-card.jpg', content: Buffer.from(m[2], 'base64'), contentType: m[1]}); }
  if (!attachments.length) { try { const {readFile} = await import('node:fs/promises'); attachments.push({filename: 'Rabih El Turk - One Broker Group.jpg', content: await readFile(new URL('../../card.jpg', import.meta.url)), contentType: 'image/jpeg'}); } catch (e) {} }   /* the OBG card in the app */
  const {mailHosts} = await import('./mailhost.mjs'); const MH = await mailHosts(ZOHO_EMAIL); const port = process.env.ZOHO_SMTP_HOST ? 465 : MH.smtpPort;
  const mail = nodemailer.createTransport({host: (process.env.ZOHO_SMTP_HOST || MH.smtp).trim(), port, secure: port === 465, auth: {user: ZOHO_EMAIL.trim(), pass: ZOHO_APP_PASSWORD.trim()}});
  const oldCo = t => String(t || '').replace(/RTI Real Estate/g, 'One Broker Group').replace(/rtouficelturk@rtirealestate\.ae/gi, 'rabihtoufic@obg.ae').replace(/1511, 15th Floor, Concord Tower,? (Dubai )?Media City/g, 'Office 37, 16th Floor, Al Habtoor Business Tower, Dubai Marina');   /* emails queued before the move */
  let sent = 0, lastErr = '';
  for (const d of pending) {
    const m = d.data(); if (m.kind === 'sms') continue;
    if (m.sendAt && m.sendAt > Date.now()) continue;                                   /* scheduled for later */
    if (m.leadId && m.kind !== 'invite_email') {
      const l = (await root.collection('leads').doc(m.leadId).get()).data();
      if (l && l.unsub) { await d.ref.update({status: 'cancelled', error: 'client asked to stop'}); continue; }           /* replied "stop": nothing more is sent */
      if (m.kind === 'followup_email' && (!l || (l.lastAt || 0) > m.createdAt + 60e3 || ['closed', 'lost', 'meeting'].includes(l.stage))) { await d.ref.update({status: 'cancelled'}); continue; }   /* not needed if you were in touch since */
    }
    try {
      await mail.sendMail({from: {name: (/one\s*broker|\bobg\b|\brti\b|manager|consultant|relationship|sales/i.test(cfg.myName || '') ? 'Rabih El Turk' : cfg.myName || 'Rabih El Turk') + ' | One Broker Group', address: ZOHO_EMAIL.trim()}, to: m.to, subject: oldCo(m.subject), text: oldCo(m.text),
        attachments: m.kind === 'na_email' || !m.kind ? attachments : [], ...(m.ics ? {icalEvent: {method: 'REQUEST', filename: 'invite.ics', content: m.ics}} : {})});
      await d.ref.update({status: 'sent', sentAt: Date.now()});
      if (m.leadId) await root.collection('leads').doc(m.leadId).update({history: admin.firestore.FieldValue.arrayUnion({t: Date.now(), k: 'note', txt: 'Email sent automatically to ' + m.to + ': ' + m.subject})}).catch(() => {});
      sent++;
    } catch (e) {
      lastErr = String(e.message || e);
      await d.ref.update({status: (m.tries || 0) >= 2 ? 'error' : 'pending', tries: (m.tries || 0) + 1, error: lastErr});
      if (/auth|login|535|credentials/i.test(lastErr)) break;   /* wrong password: stop, try again next run */
    }
  }
  await syncRef.set({mailRun: Date.now(), mailSent: sent, mailError: lastErr}, {merge: true});
  console.log(`::notice::Mail account: ${MH.kind}${/@rtirealestate\.ae$/i.test(ZOHO_EMAIL.trim()) ? ' (old RTI address)' : ''}. Emails sent: ${sent}.` + (lastErr ? ' Problem: ' + lastErr : ''));
}
main().catch(e => { console.log('::error::' + (e.message || e)); process.exit(1); });

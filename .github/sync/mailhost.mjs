/* Picks the mail server from the email's domain (its MX record): Google, Microsoft 365 or Zoho. */
import {resolveMx} from 'node:dns/promises';
export async function mailHosts(email){
  const dom = String(email || '').trim().split('@')[1] || '';
  let mx = '';
  try { mx = (await resolveMx(dom)).sort((a, b) => a.priority - b.priority).map(r => r.exchange).join(' ').toLowerCase(); } catch (e) {}
  if (/google|gmail/.test(mx) || /gmail\.com$/i.test(dom)) return {kind: 'Google', smtp: 'smtp.gmail.com', imap: 'imap.gmail.com', smtpPort: 465};
  if (/outlook|microsoft|office365/.test(mx)) return {kind: 'Microsoft 365', smtp: 'smtp.office365.com', imap: 'outlook.office365.com', smtpPort: 587};
  if (/zoho/.test(mx)) return {kind: 'Zoho', smtp: 'smtppro.zoho.com', imap: 'imappro.zoho.com', smtpPort: 465};
  return {kind: 'unknown (' + (mx.split(' ')[0] || 'no MX') + ')', smtp: 'smtp.gmail.com', imap: 'imap.gmail.com', smtpPort: 465};
}

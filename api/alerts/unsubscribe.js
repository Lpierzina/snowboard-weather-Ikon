import { kv, recordKey, subscriberSetKey, unsubscribeTokenKey } from '../_lib/alerts.js';

const page = (title, message, form = '') => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title} | Powder Chase</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071522;color:#f4f9fc;font:16px system-ui}.card{width:min(520px,calc(100% - 40px));padding:32px;border:1px solid #3d6678;border-radius:16px;background:#102c3d}h1{margin-top:0}p{color:#b7cad6}button,a{display:inline-block;border:0;border-radius:8px;padding:12px 18px;background:#82e9ff;color:#032331;font-weight:800;text-decoration:none}</style>
<main class="card"><h1>${title}</h1><p>${message}</p>${form}</main></html>`;

async function findRecord(token) {
  const id = await kv(['GET', unsubscribeTokenKey(token)]);
  if (!id) return null;
  const raw = await kv(['GET', recordKey(id)]);
  return raw ? JSON.parse(raw) : null;
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  try {
    const token = String(request.method === 'POST' ? request.body?.token || '' : request.query?.token || '');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return response.status(400).send(page('Invalid link', 'This unsubscribe link is invalid.'));
    if (request.method === 'GET') {
      return response.status(200).send(page(
        'Stop Powder Chase Alerts?',
        'This will stop all Powder Chase Alerts for this email address or phone number.',
        `<form method="post"><input type="hidden" name="token" value="${token}"><button type="submit">Unsubscribe</button></form>`
      ));
    }
    if (request.method !== 'POST') return response.status(405).send(page('Method not allowed', 'This request is not supported.'));
    const record = await findRecord(token);
    if (!record) return response.status(200).send(page('Already unsubscribed', 'No active alerts were found for this link.'));
    await kv(['SREM', subscriberSetKey, record.id]);
    await kv(['DEL', recordKey(record.id)]);
    await kv(['DEL', unsubscribeTokenKey(token)]);
    return response.status(200).send(page('Alerts stopped', 'You have been unsubscribed from Powder Chase Alerts.', '<a href="/">Back to Powder Chase</a>'));
  } catch {
    return response.status(500).send(page('Unable to unsubscribe', 'Please try again in a moment.'));
  }
}


import { kv, recordKey, subscriberSetKey, tokenKey, unsubscribeTokenKey } from '../_lib/alerts.js';

const page = (title, message, form = '') => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title} | Powder Chase</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071522;color:#f4f9fc;font:16px system-ui}.card{width:min(520px,calc(100% - 40px));padding:32px;border:1px solid #3d6678;border-radius:16px;background:#102c3d}h1{margin-top:0}p{color:#b7cad6}button,a{display:inline-block;border:0;border-radius:8px;padding:12px 18px;background:#82e9ff;color:#032331;font-weight:800;text-decoration:none}</style>
<main class="card"><h1>${title}</h1><p>${message}</p>${form}</main></html>`;

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const token = String(request.method === 'POST' ? request.body?.token || '' : request.query?.token || '');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return response.status(400).send(page('Invalid link', 'This confirmation link is invalid or expired.'));
    if (request.method === 'GET') {
      return response.status(200).send(page(
        'Confirm Powder Chase Alerts',
        'Confirm that you want forecast alerts for your selected favorite resorts.',
        `<form method="post"><input type="hidden" name="token" value="${token}"><button type="submit">Confirm alerts</button></form>`
      ));
    }
    if (request.method !== 'POST') return response.status(405).send(page('Method not allowed', 'This request is not supported.'));
    const id = await kv(['GET', tokenKey(token)]);
    if (!id) return response.status(400).send(page('Link expired', 'This confirmation link has expired. Return to Powder Chase to sign up again.'));
    const raw = await kv(['GET', recordKey(id)]);
    if (!raw) return response.status(400).send(page('Link expired', 'This signup is no longer available.'));
    const record = JSON.parse(raw);
    record.status = 'active';
    record.confirmedAt = new Date().toISOString();
    await kv(['SET', recordKey(id), JSON.stringify(record)]);
    await kv(['SADD', subscriberSetKey, id]);
    await kv(['SET', unsubscribeTokenKey(record.unsubscribeToken), id]);
    await kv(['DEL', tokenKey(token)]);
    return response.status(200).send(page('Alerts confirmed', 'You will receive a Powder Chase Alert when a selected resort crosses your snowfall threshold.', '<a href="/">Back to Powder Chase</a>'));
  } catch {
    return response.status(500).send(page('Unable to confirm', 'Alerts could not be confirmed right now. Please try again.'));
  }
}


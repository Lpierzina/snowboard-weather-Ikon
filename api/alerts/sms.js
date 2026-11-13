import crypto from 'node:crypto';
import {
  kv, recordKey, subscriberId, subscriberSetKey, unsubscribeTokenKey
} from '../_lib/alerts.js';

function validTwilioSignature(request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const signature = request.headers['x-twilio-signature'];
  if (!token || !signature) return false;
  const protocol = request.headers['x-forwarded-proto'] || 'https';
  const host = request.headers['x-forwarded-host'] || request.headers.host;
  let payload = `${protocol}://${host}${request.url}`;
  const body = request.body || {};
  for (const key of Object.keys(body).sort()) payload += `${key}${body[key]}`;
  const expected = crypto.createHmac('sha1', token).update(payload).digest('base64');
  const actualBuffer = Buffer.from(String(signature));
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/xml; charset=utf-8');
  if (request.method !== 'POST' || !validTwilioSignature(request)) {
    return response.status(403).send('<Response></Response>');
  }
  const command = String(request.body?.Body || '').trim().toUpperCase();
  const from = String(request.body?.From || '').trim();
  if (['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'].includes(command) && from) {
    const id = subscriberId('sms', from);
    const raw = await kv(['GET', recordKey(id)]);
    if (raw) {
      const record = JSON.parse(raw);
      await kv(['SREM', subscriberSetKey, id]);
      await kv(['DEL', recordKey(id)]);
      await kv(['DEL', unsubscribeTokenKey(record.unsubscribeToken)]);
    }
  }
  return response.status(200).send('<Response></Response>');
}


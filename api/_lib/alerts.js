import crypto from 'node:crypto';
import { ALERT_RESORTS } from './resorts.js';

const PREFIX = 'powder-chase:alerts';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+[1-9]\d{7,14}$/;

function required(name) {
  const value = process.env[name];
  if (!value) throw Object.assign(new Error('Powder Chase Alerts are not configured yet'), { status: 503 });
  return value;
}

export async function kv(command) {
  const url = required('KV_REST_API_URL').replace(/\/$/, '');
  const token = required('KV_REST_API_TOKEN');
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  if (!response.ok) throw new Error(`Alert storage returned ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error('Alert storage rejected the request');
  return body.result;
}

export function validateSubscription(body) {
  const channel = body?.channel === 'sms' ? 'sms' : body?.channel === 'email' ? 'email' : null;
  const contact = String(body?.contact || '').trim();
  const resorts = [...new Set(Array.isArray(body?.resorts) ? body.resorts : [])]
    .filter(id => ALERT_RESORTS.has(id))
    .slice(0, 12);
  const thresholdInches = [2, 6, 12].includes(Number(body?.thresholdInches)) ? Number(body.thresholdInches) : 6;
  if (!channel || !contact || !resorts.length) {
    throw Object.assign(new Error('Choose a delivery method and at least one favorite resort'), { status: 400 });
  }
  if (channel === 'email' && !emailPattern.test(contact)) {
    throw Object.assign(new Error('Enter a valid email address'), { status: 400 });
  }
  if (channel === 'sms' && !phonePattern.test(contact)) {
    throw Object.assign(new Error('Enter a mobile number in international format, such as +12065551234'), { status: 400 });
  }
  return {
    channel,
    contact: channel === 'email' ? contact.toLowerCase() : contact,
    resorts,
    thresholdInches
  };
}

export function subscriberId(channel, contact) {
  return crypto.createHash('sha256').update(`${channel}:${contact}`).digest('hex');
}

export const randomToken = () => crypto.randomBytes(24).toString('base64url');
export const recordKey = id => `${PREFIX}:subscriber:${id}`;
export const tokenKey = token => `${PREFIX}:token:${token}`;
export const unsubscribeTokenKey = token => `${PREFIX}:unsubscribe:${token}`;
export const subscriberSetKey = `${PREFIX}:subscribers`;

export async function rateLimit(ip) {
  const window = Math.floor(Date.now() / (15 * 60 * 1000));
  const key = `${PREFIX}:rate:${crypto.createHash('sha256').update(String(ip || 'unknown')).digest('hex')}:${window}`;
  const count = Number(await kv(['INCR', key]));
  if (count === 1) await kv(['EXPIRE', key, 900]);
  if (count > 5) throw Object.assign(new Error('Too many signup attempts. Try again later.'), { status: 429 });
}

export function siteUrl(request) {
  const configured = process.env.PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, '');
  const deployment = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (deployment) return `https://${deployment}`.replace(/\/$/, '');
  const host = request.headers.host || 'localhost:3000';
  return `${host.startsWith('localhost') ? 'http' : 'https'}://${host}`;
}

const htmlEscape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

async function sendEmail(to, subject, text, html) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${required('RESEND_API_KEY')}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: required('ALERT_FROM_EMAIL'),
      to: [to],
      subject,
      text,
      html
    })
  });
  if (!response.ok) throw new Error(`Email delivery returned ${response.status}`);
}

async function sendSms(to, body) {
  const accountSid = required('TWILIO_ACCOUNT_SID');
  const authToken = required('TWILIO_AUTH_TOKEN');
  const params = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) params.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
  else params.set('From', required('TWILIO_FROM_NUMBER'));
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params
  });
  if (!response.ok) throw new Error(`Text delivery returned ${response.status}`);
}

export async function sendConfirmation(record, confirmationUrl) {
  const resortNames = record.resorts.map(id => ALERT_RESORTS.get(id)?.name).filter(Boolean).join(', ');
  if (record.channel === 'email') {
    const safeUrl = htmlEscape(confirmationUrl);
    await sendEmail(
      record.contact,
      'Confirm your Powder Chase Alerts',
      `Confirm alerts for ${resortNames}: ${confirmationUrl}\n\nYou will only receive an alert when the forecast crosses your threshold.`,
      `<h1>Confirm Powder Chase Alerts</h1><p>Get storm alerts for ${htmlEscape(resortNames)} when ${record.thresholdInches}+ inches are forecast.</p><p><a href="${safeUrl}">Confirm alerts</a></p><p>If you did not request this, ignore this message.</p>`
    );
    return;
  }
  await sendSms(
    record.contact,
    `Powder Chase: confirm ${record.thresholdInches}"+ alerts for ${resortNames}: ${confirmationUrl} Reply STOP to opt out.`
  );
}

export async function sendPowderAlert(record, resort, snowfallInches, unsubscribeUrl) {
  const amount = snowfallInches.toFixed(1);
  if (record.channel === 'email') {
    await sendEmail(
      record.contact,
      `Powder alert: ${amount}" forecast at ${resort.name}`,
      `${amount}" of snow is forecast in the next 72 hours at ${resort.name}. Check current mountain, road, and avalanche conditions before travel.\n\nUnsubscribe: ${unsubscribeUrl}`,
      `<h1>Powder Chase Alert</h1><p><strong>${amount}&quot;</strong> of snow is forecast in the next 72 hours at <strong>${htmlEscape(resort.name)}</strong>.</p><p>Check current mountain, road, and avalanche conditions before travel.</p><p><a href="${htmlEscape(unsubscribeUrl)}">Unsubscribe from Powder Chase Alerts</a></p>`
    );
    return;
  }
  await sendSms(
    record.contact,
    `Powder Chase: ${amount}" forecast in 72h at ${resort.name}. Check mountain/road/avalanche reports. Stop alerts: ${unsubscribeUrl} Reply STOP to opt out.`
  );
}


import {
  kv, randomToken, rateLimit, recordKey, sendConfirmation, siteUrl,
  subscriberId, tokenKey, validateSubscription
} from '../_lib/alerts.js';

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Method not allowed' });
  }
  try {
    await rateLimit(request.headers['x-forwarded-for']?.split(',')[0] || request.socket?.remoteAddress);
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    if (body?.website) return response.status(202).json({ message: 'Check your inbox to confirm your alerts.' });
    const input = validateSubscription(body);
    const id = subscriberId(input.channel, input.contact);
    const confirmationToken = randomToken();
    const unsubscribeToken = randomToken();
    const record = {
      ...input,
      id,
      status: 'pending',
      unsubscribeToken,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      lastAlertAt: null,
      lastAlertResort: null
    };
    await kv(['SET', recordKey(id), JSON.stringify(record), 'EX', 604800]);
    await kv(['SET', tokenKey(confirmationToken), id, 'EX', 604800]);
    const confirmationUrl = `${siteUrl(request)}/api/alerts/confirm?token=${encodeURIComponent(confirmationToken)}`;
    await sendConfirmation(record, confirmationUrl);
    return response.status(202).json({
      message: `Check your ${input.channel === 'sms' ? 'phone' : 'inbox'} to confirm your Powder Chase Alerts.`
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    return response.status(status).json({
      error: status >= 500 && status !== 503 ? 'Unable to create alerts right now' : error.message
    });
  }
}


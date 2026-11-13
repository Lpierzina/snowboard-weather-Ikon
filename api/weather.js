import { getWeather } from './_lib/weather.js';

export default async function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const endpoint = Array.isArray(request.query.endpoint) ? request.query.endpoint[0] : request.query.endpoint;
    const result = await getWeather(endpoint || 'forecast', request.query);
    response.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=86400');
    response.setHeader('X-Powder-Chase-Source', endpoint === 'met' ? 'met-norway' : 'open-meteo');
    response.setHeader('X-Powder-Chase-Cache', result.stale ? 'stale' : 'fresh');
    return response.status(200).json(result.value);
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 502;
    return response.status(status).json({ error: status === 502 ? 'Weather providers are temporarily unavailable' : error.message });
  }
}


/* Powder Chase v4 — resilient multi-provider resort forecasts and alerts. */
import { formatElevation, formatFreezingLevel, formatSnow, formatTemperature, formatVisibility, formatWind } from './units.js';
import { aggregateByLocalDay, consolidateModels, currentSnowDepth, summarizeForecast, summarizeRecentSnow } from './forecast-aggregation.js';
import { calculatePowderScore, snowQualityAssessment } from './powder-score.js';
import { reliabilityScore } from './forecast-uncertainty.js';
import { elevationStatus } from './elevation-forecast.js';
import { fetchElevationForecast, fetchEnsembleTotals, fetchForecastBatch, fetchModelComparison, fetchSeasonSnowfall } from './weather-provider.js';
import { RESORT_IMAGES } from './resort-images.js';
import { ELEVATION_DATA_SOURCE, RESORT_METADATA } from './resort-metadata.js';
import { spiderPoints, stokeSpiderAxes } from './stoke-spider.js';
import { resortForecastLinks } from './powder-hound/content.js';

const RESORTS = [
  {id:'revelstoke',name:'Revelstoke Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:50.96,lon:-118.16,elevation:1770,ikon:true,base:true},
  {id:'kicking-horse',name:'Kicking Horse',place:'British Columbia, Canada',region:'canada',lat:51.30,lon:-117.05,elevation:1900,ikon:false,base:false},
  {id:'red',name:'RED Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:49.10,lon:-117.85,elevation:1630,ikon:true,base:true},
  {id:'panorama',name:'Panorama Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:50.46,lon:-116.24,elevation:1700,ikon:true,base:true},
  {id:'sunshine',name:'Banff Sunshine',place:'Alberta, Canada',region:'canada',lat:51.08,lon:-115.77,elevation:2200,ikon:true,base:true},
  {id:'lake-louise',name:'Lake Louise Ski Resort',place:'Alberta, Canada',region:'canada',lat:51.44,lon:-116.16,elevation:2100,ikon:true,base:true},
  {id:'whistler',name:'Whistler Blackcomb',place:'British Columbia, Canada',region:'canada',lat:50.09,lon:-122.95,elevation:1650,ikon:false,base:false},
  {id:'crystal',name:'Crystal Mountain',place:'Washington, United States',region:'us',lat:46.94,lon:-121.50,elevation:1660,ikon:true,base:true},
  {id:'bachelor',name:'Mt. Bachelor Ski Resort',place:'Oregon, United States',region:'us',lat:43.98,lon:-121.69,elevation:2180,ikon:true,base:true},
  {id:'schweitzer',name:'Schweitzer',place:'Idaho, United States',region:'us',lat:48.37,lon:-116.62,elevation:1640,ikon:true,base:true},
  {id:'jackson',name:'Jackson Hole Mountain Resort',place:'Wyoming, United States',region:'us',lat:43.59,lon:-110.85,elevation:2500,ikon:true,base:false},
  {id:'bigsky',name:'Big Sky Resort',place:'Montana, United States',region:'us',lat:45.28,lon:-111.40,elevation:2400,ikon:true,base:true},
  {id:'bridger-bowl',name:'Bridger Bowl',place:'Montana, United States',region:'us',lat:45.82,lon:-110.90,elevation:2260,ikon:false,base:false},
  {id:'snowbird',name:'Snowbird',place:'Utah, United States',region:'us',lat:40.58,lon:-111.65,elevation:2600,ikon:true,base:true},
  {id:'alta',name:'Alta Ski Area',place:'Utah, United States',region:'us',lat:40.59,lon:-111.64,elevation:2700,ikon:true,base:false},
  {id:'solitude',name:'Solitude Mountain Resort',place:'Utah, United States',region:'us',lat:40.62,lon:-111.59,elevation:2700,ikon:true,base:true},
  {id:'brighton',name:'Brighton Resort',place:'Utah, United States',region:'us',lat:40.60,lon:-111.58,elevation:2700,ikon:true,base:true},
  {id:'steamboat',name:'Steamboat',place:'Colorado, United States',region:'us',lat:40.46,lon:-106.80,elevation:2500,ikon:true,base:true},
  {id:'winterpark',name:'Winter Park',place:'Colorado, United States',region:'us',lat:39.89,lon:-105.76,elevation:2950,ikon:true,base:true},
  {id:'copper',name:'Copper Mountain',place:'Colorado, United States',region:'us',lat:39.50,lon:-106.15,elevation:3000,ikon:true,base:true},
  {id:'aspensnowmass',name:'Aspen Snowmass',place:'Colorado, United States',region:'us',lat:39.20,lon:-106.95,elevation:2800,ikon:true,base:true},
  {id:'wolf-creek',name:'Wolf Creek Ski Area',place:'Colorado, United States',region:'us',lat:37.47,lon:-106.79,elevation:3384,ikon:false,base:false},
  {id:'mammoth',name:'Mammoth Mountain',place:'California, United States',region:'us',lat:37.63,lon:-119.03,elevation:2900,ikon:true,base:true},
  {id:'palisades',name:'Palisades Tahoe',place:'California, United States',region:'us',lat:39.20,lon:-120.24,elevation:2400,ikon:true,base:true},
  {id:'bigbear',name:'Big Bear Mountain Resort',place:'California, United States',region:'us',lat:34.23,lon:-116.89,elevation:2300,ikon:true,base:true},
  {id:'sunrise',name:'Sunrise Park Resort',place:'Arizona, United States',region:'us',lat:33.97,lon:-109.56,elevation:3100,ikon:false,base:false},
  {id:'snowbowl',name:'Arizona Snowbowl',place:'Arizona, United States',region:'us',lat:35.33,lon:-111.71,elevation:2850,ikon:false,base:false},
  {id:'taos',name:'Taos Ski Valley',place:'New Mexico, United States',region:'us',lat:36.59,lon:-105.45,elevation:2900,ikon:true,base:true},
  {id:'niseko',name:'Niseko United',place:'Hokkaido, Japan',region:'japan',lat:42.84,lon:140.69,elevation:700,ikon:true,base:true},
  {id:'arai',name:'Lotte Arai Resort',place:'Niigata, Japan',region:'japan',lat:36.99,lon:138.18,elevation:950,ikon:true,base:true},
  {id:'furano',name:'Furano Ski Resort',place:'Hokkaido, Japan',region:'japan',lat:43.33,lon:142.36,elevation:700,ikon:true,base:true},
  {id:'zermatt',name:'Zermatt Matterhorn',place:'Valais, Switzerland',region:'europe',lat:45.98,lon:7.77,elevation:2600,ikon:true,base:true},
  {id:'chamonix',name:'Chamonix Mont-Blanc',place:'Haute-Savoie, France',region:'europe',lat:45.92,lon:6.87,elevation:2000,ikon:true,base:true},
  {id:'thredbo',name:'Thredbo',place:'New South Wales, Australia',region:'other',lat:-36.50,lon:148.30,elevation:1800,ikon:true,base:true},
  {id:'sunvalley',name:'Sun Valley',place:'Idaho, United States',region:'us',lat:43.68,lon:-114.41,elevation:2500,ikon:true,base:false},
  {id:'snowbasin',name:'Snowbasin Resort',place:'Utah, United States',region:'us',lat:41.21,lon:-111.86,elevation:2300,ikon:true,base:false},
  {id:'deervalley',name:'Deer Valley Resort',place:'Utah, United States',region:'us',lat:40.62,lon:-111.49,elevation:2700,ikon:true,base:false},
  {id:'arapahoe',name:'Arapahoe Basin',place:'Colorado, United States',region:'us',lat:39.64,lon:-105.87,elevation:3300,ikon:true,base:false},
  {id:'eldora',name:'Eldora Mountain Resort',place:'Colorado, United States',region:'us',lat:39.94,lon:-105.59,elevation:2900,ikon:true,base:false},
  {id:'june',name:'June Mountain',place:'California, United States',region:'us',lat:37.76,lon:-119.09,elevation:2700,ikon:true,base:false},
  {id:'alyerska',name:'Alyeska Resort',place:'Alaska, United States',region:'us',lat:60.97,lon:-149.10,elevation:550,ikon:true,base:false},
  {id:'snowshoe',name:'Snowshoe Mountain',place:'West Virginia, United States',region:'us',lat:38.41,lon:-79.99,elevation:1350,ikon:true,base:true},
  {id:'sugarbush',name:'Sugarbush Resort',place:'Vermont, United States',region:'us',lat:44.14,lon:-72.90,elevation:900,ikon:true,base:false},
  {id:'stratton',name:'Stratton Mountain',place:'Vermont, United States',region:'us',lat:43.11,lon:-72.91,elevation:850,ikon:true,base:false},
  {id:'killington',name:'Killington',place:'Vermont, United States',region:'us',lat:43.63,lon:-72.80,elevation:1100,ikon:true,base:false},
  {id:'tremblant',name:'Mont Tremblant',place:'Québec, Canada',region:'canada',lat:46.21,lon:-74.59,elevation:650,ikon:true,base:false},
  {id:'sunpeaks',name:'Sun Peaks Resort',place:'British Columbia, Canada',region:'canada',lat:50.89,lon:-119.89,elevation:1800,ikon:true,base:false},
  {id:'cypress',name:'Cypress Mountain',place:'British Columbia, Canada',region:'canada',lat:49.40,lon:-123.20,elevation:1100,ikon:true,base:false},
  {id:'apppi',name:'APPI Kogen',place:'Iwate, Japan',region:'japan',lat:40.00,lon:140.97,elevation:1100,ikon:true,base:false},
  {id:'shigakogen',name:'Shiga Kogen',place:'Nagano, Japan',region:'japan',lat:36.71,lon:138.50,elevation:1700,ikon:true,base:false},
  {id:'madarao',name:'Madarao Mountain Resort',place:'Nagano, Japan',region:'japan',lat:36.85,lon:138.29,elevation:1000,ikon:true,base:false},
  {id:'grandvalira',name:'Grandvalira Resorts',place:'Andorra',region:'europe',lat:42.54,lon:1.72,elevation:2100,ikon:true,base:false},
  {id:'kitzbuhel',name:'Kitzbühel',place:'Tyrol, Austria',region:'europe',lat:47.44,lon:12.39,elevation:1500,ikon:true,base:false},
  {id:'dolomiti',name:'Dolomiti Superski',place:'Dolomites, Italy',region:'europe',lat:46.54,lon:11.72,elevation:2000,ikon:true,base:false}
].map(resort => ({
  ...resort,
  timezone: null,
  officialWebsite: RESORT_METADATA[resort.id].website,
  elevations: {
    base: { lat: resort.lat, lon: resort.lon, elevation: RESORT_METADATA[resort.id].baseM, verified: true },
    mid: { lat: resort.lat, lon: resort.lon, elevation: resort.elevation, verified: false },
    summit: { lat: resort.lat, lon: resort.lon, elevation: RESORT_METADATA[resort.id].summitM, verified: true }
  }
}));

const $ = selector => document.querySelector(selector);
const esc = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const byId = id => RESORTS.find(resort => resort.id === id);
const periodLabel = hours => hours === 168 ? '7 days' : `${hours} hours`;
const dateLabel = (date, timezone) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: timezone || 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const shortDateLabel = date => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const state = {
  hours: 72, region: 'all', pass: 'all', query: '', sort: 'score', units: localStorage.getItem('powder-chase-units') === 'metric' ? 'metric' : 'us',
  elevation: 'mid', mapMode: 'snow', forecasts: new Map(), agreements: new Map(), failed: new Set(), loading: true, detailController: null
};
let map = null;
let markerLayer = null;
let lastBoundsKey = '';
let lastAlertFavoritesKey = '';
let favorites;
try { favorites = new Set(JSON.parse(localStorage.getItem('powder-chase-favorites') || '[]')); } catch { favorites = new Set(); }

function evaluation(resort, hours = state.hours, forecast = state.forecasts.get(resort.id), reliability = null) {
  const summary = summarizeForecast(forecast, hours);
  if (!summary) return null;
  const quality = snowQualityAssessment(summary, resort.elevations.mid.elevation);
  const score = calculatePowderScore({
    snowfallCm: summary.snowfallCm,
    qualityScore: quality.score,
    maximumWindKmh: summary.maximumWindKmh,
    observedSnowCm: null,
    averageVisibilityM: summary.averageVisibilityM,
    reliabilityScore: reliability
  });
  return { summary, quality, score };
}

function bestDay(resort, forecast = state.forecasts.get(resort.id)) {
  const days = aggregateByLocalDay(forecast, forecast?.timezone || 'UTC').slice(0, 7).map(day => {
    const quality = snowQualityAssessment(day.summary, resort.elevations.mid.elevation);
    const score = calculatePowderScore({
      snowfallCm: day.summary.snowfallCm,
      qualityScore: quality.score,
      maximumWindKmh: day.summary.maximumWindKmh,
      observedSnowCm: null,
      averageVisibilityM: day.summary.averageVisibilityM,
      reliabilityScore: null
    });
    return { ...day, quality, score };
  }).filter(day => Number.isFinite(day.score.score));
  return days.sort((a, b) => b.score.score - a.score.score || a.date.localeCompare(b.date))[0] || null;
}

function filtered() {
  const matches = RESORTS.filter(resort =>
    (state.region === 'all' || state.region === resort.region) &&
    (state.pass === 'all' || (state.pass === 'ikon' ? resort.ikon : resort.base)) &&
    `${resort.name} ${resort.place}`.toLowerCase().includes(state.query.toLowerCase())
  );
  return matches.sort((a, b) => {
    if (state.sort === 'name') return a.name.localeCompare(b.name);
    const ea = evaluation(a);
    const eb = evaluation(b);
    if (!ea) return 1;
    if (!eb) return -1;
    if (state.sort === 'snow' || state.sort === 'storm') return eb.summary.snowfallCm - ea.summary.snowfallCm || a.name.localeCompare(b.name);
    if (state.sort === 'day') return (bestDay(b)?.score.score || -1) - (bestDay(a)?.score.score || -1) || a.name.localeCompare(b.name);
    if (state.sort === 'agreement') {
      const aa = state.agreements.get(a.id);
      const ab = state.agreements.get(b.id);
      if (!aa && !ab) return a.name.localeCompare(b.name);
      if (!aa) return 1;
      if (!ab) return -1;
      return aa.relativeSpread - ab.relativeSpread || a.name.localeCompare(b.name);
    }
    return eb.score.score - ea.score.score || eb.summary.snowfallCm - ea.summary.snowfallCm || a.name.localeCompare(b.name);
  });
}

function scoreMarkup(score) {
  if (!score || !Number.isFinite(score.score)) return '<div class="score unavailable"><b>—</b><span>Score unavailable</span></div>';
  return `<div class="score score-${Math.floor(score.score / 20)}" role="img" aria-label="Powder Chase Score ${score.score} out of 100"><b>${score.score}</b><span>/ 100<br>${esc(score.label)}</span></div>`;
}

function stokeSpiderMarkup({ seasonSnowCm, forecastSnowCm, snowDepthCm, recent7dCm }) {
  const axes = stokeSpiderAxes({ seasonSnowCm, forecastSnowCm, snowDepthCm, recent7dCm }, state.hours);
  const points = spiderPoints(axes);
  const pointList = points.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const circles = points.filter(point => point.available)
    .map(point => `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="5"></circle>`)
    .join('');
  const rings = [29, 58, 86, 115]
    .map(radius => `<polygon points="150,${150 - radius} ${150 + radius},150 150,${150 + radius} ${150 - radius},150"></polygon>`)
    .join('');
  const available = axes.filter(axis => axis.ratio !== null).length;
  const aria = `Stoke Spider: season snowfall ${formatSnow(seasonSnowCm, state.units)}, forecast ${formatSnow(forecastSnowCm, state.units)}, snow depth ${formatSnow(snowDepthCm, state.units)}, last 7 days ${formatSnow(recent7dCm, state.units)}`;
  return `<section class="stoke-card">
    <div class="stoke-head"><div><div class="kicker">Conditions at a glance</div><h3>STOKE SPIDER</h3></div><span>${available}/4 metrics</span></div>
    <div class="stoke-chart">
      <div class="stoke-axis stoke-top"><small>SEASON SNOWFALL</small><b>${formatSnow(seasonSnowCm, state.units)}</b></div>
      <div class="stoke-axis stoke-right"><small>FORECAST · ${periodLabel(state.hours)}</small><b>${formatSnow(forecastSnowCm, state.units)}</b></div>
      <div class="stoke-axis stoke-bottom"><small>SNOW DEPTH</small><b>${formatSnow(snowDepthCm, state.units)}</b></div>
      <div class="stoke-axis stoke-left"><small>LAST 7 DAYS</small><b>${formatSnow(recent7dCm, state.units)}</b></div>
      <svg viewBox="0 0 300 300" role="img" aria-label="${esc(aria)}">
        <g class="stoke-grid">${rings}<line x1="150" y1="35" x2="150" y2="265"></line><line x1="35" y1="150" x2="265" y2="150"></line></g>
        <polygon class="stoke-area" points="${pointList}"></polygon>
        <g class="stoke-points">${circles}</g>
        <circle class="stoke-center" cx="150" cy="150" r="4"></circle>
      </svg>
    </div>
    <p>Shape compares each value with a fixed metric-specific display range. It is a quick conditions summary, not a safety or snow-quality rating.</p>
  </section>`;
}

function card(resort, index) {
  const result = evaluation(resort);
  const day = bestDay(resort);
  const summary = result?.summary;
  const forecast = state.forecasts.get(resort.id);
  const recent24 = summarizeRecentSnow(forecast, 24);
  const recent7d = summarizeRecentSnow(forecast, 168);
  const depth = currentSnowDepth(forecast);
  const image = RESORT_IMAGES[resort.id];
  return `<article class="card">
    <div class="card-top powder-art"><img src="${image.src}" alt="${esc(image.alt)}" loading="lazy" width="960" height="640"><span class="rank">#${index + 1} · ${state.sort === 'name' ? 'RESORT' : 'POWDER RANK'}</span>${resort.ikon ? '<span class="ikon">IKON DESTINATION</span>' : ''}<a class="photo-credit" href="${image.source}" target="_blank" rel="noopener" title="${esc(image.credit)} · ${esc(image.license)}">Photo: ${esc(image.credit)} · ${esc(image.license)} ↗</a></div>
    <div class="card-body"><h3>${esc(resort.name)}</h3><div class="location">⌖ ${esc(resort.place)}</div>
      <div class="score-row">${scoreMarkup(result?.score)}<div><div class="metric-label">Forecast next ${periodLabel(state.hours)}</div><div class="big-num">${summary ? formatSnow(summary.snowfallCm, state.units).replace(' ', '<span class="unit"> ') + '</span>' : '—'}</div></div></div>
      <div class="snow-report" aria-label="Modeled recent snow conditions">
        <span><small>FRESH · 24 HRS</small><b>${formatSnow(recent24, state.units)}</b></span>
        <span><small>LAST 7 DAYS</small><b>${formatSnow(recent7d, state.units)}</b></span>
        <span><small>MID-MTN DEPTH</small><b>${formatSnow(depth, state.units)}</b></span>
      </div>
      <div class="forecast-grid">
        <span><small>BEST DAY</small><b>${day ? dateLabel(day.date, state.forecasts.get(resort.id)?.timezone).split(',')[0] : 'Unavailable'}</b></span>
        <span><small>TEMP</small><b>${formatTemperature(summary?.averageTemperatureC, state.units)}</b></span>
        <span><small>PEAK WIND</small><b>${formatWind(summary?.maximumWindKmh, state.units)}</b></span>
        <span><small>ELEVATION</small><b>Mid · ${formatElevation(resort.elevation, state.units)}</b></span>
      </div>
      <div class="data-note">${result?.score.partial ? `Partial score · ${result.score.coverage}% data completeness` : 'Full score inputs available'} · ${summary ? esc(forecast.model) : 'Forecast unavailable'}</div>
      <div class="mini-divider"></div><div class="card-foot"><button class="more" data-detail="${resort.id}">View mountain intelligence ↗</button><button class="fav ${favorites.has(resort.id) ? 'saved' : ''}" aria-label="${favorites.has(resort.id) ? 'Remove' : 'Save'} ${esc(resort.name)}" data-fav="${resort.id}">${favorites.has(resort.id) ? '★' : '☆'}</button></div>
    </div></article>`;
}

function status() {
  const loaded = state.forecasts.size;
  const failed = state.failed.size;
  const fallback = [...state.forecasts.values()].filter(forecast => forecast?.model?.startsWith('MET Norway')).length;
  const element = $('#status');
  element.classList.toggle('error', loaded === 0 && !state.loading);
  element.querySelector('span:last-child').textContent = state.loading
    ? `Updating forecasts · ${loaded + failed}/${RESORTS.length} mountains`
    : loaded === 0 ? 'Forecast service unavailable — refresh to retry'
      : failed ? `Updated ${loaded} resorts · ${failed} unavailable`
        : fallback ? `Forecasts online · ${fallback} using independent backup` : `Live forecasts · ${loaded} mountains`;
}

function render() {
  const matches = filtered();
  $('#result-count').textContent = `${matches.length} mountains · ${periodLabel(state.hours)} · ${state.elevation}-mountain`;
  $('#cards').innerHTML = matches.length ? matches.map(card).join('') : '<div class="empty"><strong>No mountains found</strong>Try a different location or pass filter.</div>';
  $('#unit-us').classList.toggle('active', state.units === 'us');
  $('#unit-metric').classList.toggle('active', state.units === 'metric');
  status();
  renderFavorites();
  renderMap();
}

function renderFavorites() {
  const list = [...favorites].map(byId).filter(Boolean);
  $('#watchlist').innerHTML = list.length ? list.map(resort => {
    const result = evaluation(resort);
    return `<div class="watch-card"><strong>${esc(resort.name)}</strong><div class="small">${esc(resort.place)}</div>${scoreMarkup(result?.score)}<div class="small">${result ? formatSnow(result.summary.snowfallCm, state.units) : 'Forecast unavailable'} next ${periodLabel(state.hours)}</div><button data-detail="${resort.id}">View forecast →</button> &nbsp; <button data-fav="${resort.id}">Remove ★</button></div>`;
  }).join('') : '<div class="empty"><strong>Your mountain lineup starts here.</strong>Tap ☆ on a resort to save it.</div>';
  renderAlertResorts(list);
}

function renderAlertResorts(list) {
  const key = list.map(resort => resort.id).sort().join('|');
  if (key === lastAlertFavoritesKey) return;
  lastAlertFavoritesKey = key;
  $('#alert-resorts').innerHTML = list.length
    ? list.map(resort => `<label><input type="checkbox" name="resorts" value="${resort.id}" checked> ${esc(resort.name)}</label>`).join('')
    : '<span class="small">Save at least one mountain with ☆ before creating an alert.</span>';
}

async function subscribeAlerts(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const message = $('#alert-message');
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);
  const payload = {
    channel: data.get('channel'),
    contact: data.get('contact'),
    thresholdInches: Number(data.get('thresholdInches')),
    resorts: data.getAll('resorts'),
    website: data.get('website')
  };
  message.classList.remove('error');
  message.textContent = 'Creating your alert…';
  button.disabled = true;
  try {
    const response = await fetch('/api/alerts/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Unable to create an alert right now');
    message.textContent = body.message;
    form.querySelector('[name="consent"]').checked = false;
  } catch (error) {
    message.classList.add('error');
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function updateAlertContact(channel) {
  const input = $('#alert-contact');
  const sms = channel === 'sms';
  input.type = sms ? 'tel' : 'email';
  input.autocomplete = sms ? 'tel' : 'email';
  input.placeholder = sms ? '+12065551234' : 'you@example.com';
  $('#alert-contact-label').textContent = sms ? 'Mobile number · include country code' : 'Email address';
}

function mapDisplay(resort) {
  const result = evaluation(resort);
  if (!result) return { label: '—', className: 'empty-pin' };
  if (state.mapMode === 'score') {
    const score = result.score.score;
    return { label: Number.isFinite(score) ? String(score) : '—', className: Number.isFinite(score) ? `score-pin score-${Math.floor(score / 20)}` : 'empty-pin' };
  }
  if (state.mapMode === 'agreement') {
    const agreement = state.agreements.get(resort.id);
    if (!agreement) return { label: '—', className: 'empty-pin' };
    const className = agreement.relativeSpread <= .35 ? 'score-pin score-4' : agreement.relativeSpread <= .8 ? 'score-pin score-2' : 'score-pin score-0';
    return { label: `${Math.round(agreement.relativeSpread * 100)}%`, className };
  }
  const inches = result.summary.snowfallCm / 2.54;
  const className = inches >= 12 ? 'epic' : inches >= 6 ? 'heavy' : inches >= 2 ? 'good' : '';
  return { label: formatSnow(result.summary.snowfallCm, state.units), className };
}

function initMap() {
  if (typeof L === 'undefined') {
    $('#map').innerHTML = '<div class="map-fallback"><div><strong>Map assets unavailable</strong><p>The leaderboard still works.</p></div></div>';
    return;
  }
  $('#map').innerHTML = '';
  map = L.map('map', { scrollWheelZoom: false, worldCopyJump: true }).setView([43, -105], 3);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 18 }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  renderMap();
}

function renderMap() {
  const items = filtered();
  $('#map-count').textContent = `${items.length} markers · ${state.mapMode === 'agreement' ? 'agreement requires an opened mountain comparison' : periodLabel(state.hours)}`;
  document.querySelectorAll('[data-map-mode]').forEach(button => button.classList.toggle('active', button.dataset.mapMode === state.mapMode));
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();
  for (const resort of items) {
    const display = mapDisplay(resort);
    const icon = L.divIcon({ className: '', html: `<div class="map-pin ${display.className}">${display.label}</div>`, iconSize: [58, 30], iconAnchor: [29, 15] });
    const marker = L.marker([resort.lat, resort.lon], { icon, title: resort.name }).addTo(markerLayer);
    const result = evaluation(resort);
    marker.bindPopup(`<strong>${esc(resort.name)}</strong><br>${esc(resort.place)}<br><b>${result ? `${formatSnow(result.summary.snowfallCm, state.units)} forecast · score ${result.score.score}` : 'Forecast unavailable'}</b><br><button type="button" data-detail="${resort.id}">View details ↗</button>`);
  }
  const key = `${state.region}|${state.pass}|${state.query}`;
  if (items.length && key !== lastBoundsKey) {
    map.fitBounds(L.latLngBounds(items.map(resort => [resort.lat, resort.lon])).pad(.22), { maxZoom: items.length === 1 ? 9 : 7, animate: false });
    lastBoundsKey = key;
  }
}

function contributionMarkup(score) {
  const names = { snowfall: 'Fresh snowfall', quality: 'Snow quality', wind: 'Wind', observed: 'Recent observed snow', visibility: 'Visibility', reliability: 'Reliability' };
  return Object.entries(names).map(([key, label]) => {
    const value = score.contributions[key];
    return `<li><span>${label}</span><b>${value ? `${value.points.toFixed(1)} / ${value.max.toFixed(1)}` : 'Unavailable'}</b></li>`;
  }).join('');
}

async function showDetail(id) {
  const resort = byId(id);
  if (!resort) return;
  state.detailController?.abort();
  state.detailController = new AbortController();
  const signal = state.detailController.signal;
  $('#detail-title').textContent = resort.name;
  $('#detail-location').textContent = resort.place;
  $('#detail').showModal();
  await renderDetail(resort, state.elevation, signal);
}

async function renderDetail(resort, level, signal) {
  const status = elevationStatus(resort, level);
  const selector = `<div class="elevation-tabs" role="tablist">${['base', 'mid', 'summit'].map(name => {
    const available = elevationStatus(resort, name).available;
    return `<button type="button" data-elevation="${name}" data-resort="${resort.id}" class="seg ${name === level ? 'active' : ''}" ${available ? '' : 'disabled'}>${name.toUpperCase()}</button>`;
  }).join('')}</div>`;
  if (!status.available) {
    $('#detail-body').innerHTML = `${selector}<div class="insight">Verified ${level}-mountain elevation data unavailable. No elevation-specific forecast has been generated.</div>`;
    return;
  }
  $('#detail-body').innerHTML = `${selector}<div class="loading"></div><p class="small">Loading elevation and model intelligence…</p>`;
  try {
    const forecast = level === 'mid' ? state.forecasts.get(resort.id) : await fetchElevationForecast(resort, level, signal);
    const [models, ensembleTotals, season] = await Promise.all([
      fetchModelComparison(resort, level, state.hours, signal),
      fetchEnsembleTotals(resort, level, state.hours, signal),
      fetchSeasonSnowfall(resort, forecast, signal, undefined, status.point)
    ]);
    const modelRows = models.map(model => ({ model, summary: summarizeForecast(model, state.hours) })).filter(item => item.summary);
    const consolidated = consolidateModels(modelRows);
    const { uncertaintyFromTotals } = await import('./forecast-uncertainty.js');
    const uncertainty = uncertaintyFromTotals(ensembleTotals.length ? ensembleTotals : modelRows.map(item => item.summary.snowfallCm));
    if (uncertainty) {
      state.agreements.set(resort.id, uncertainty);
      renderMap();
    }
    const result = evaluation(resort, state.hours, forecast, reliabilityScore(uncertainty));
    const days = aggregateByLocalDay(forecast, forecast?.timezone || 'UTC').slice(0, 7);
    const maxSnow = Math.max(1, ...days.map(day => day.summary.snowfallCm));
    const best = bestDay(resort, forecast);
    const recent24 = summarizeRecentSnow(forecast, 24);
    const recent7d = summarizeRecentSnow(forecast, 168);
    const depth = currentSnowDepth(forecast);
    const bars = days.map(day => `<div class="bar-wrap"><b>${formatSnow(day.summary.snowfallCm, state.units)}</b><div class="bar" style="height:${Math.max(3, Math.round(day.summary.snowfallCm / maxSnow * 110))}px"></div><div>${dateLabel(day.date, forecast?.timezone).split(',')[0]}</div></div>`).join('');
    const modelTable = modelRows.length ? modelRows.map(item => `<tr><th>${esc(item.model.model)}</th><td>${formatSnow(item.summary.snowfallCm, state.units)}</td><td>${formatElevation(item.model.elevationM, state.units)}</td><td>${periodLabel(state.hours)}</td></tr>`).join('') : '<tr><td colspan="4">Model comparison unavailable.</td></tr>';
    const uncertaintyMarkup = uncertainty
      ? `<div class="uncertainty"><div><small>EXPECTED</small><b>${formatSnow(uncertainty.median, state.units)}</b></div><div><small>POSSIBLE RANGE</small><b>${formatSnow(uncertainty.p10, state.units)} – ${formatSnow(uncertainty.p90, state.units)}</b></div><div><small>FORECAST AGREEMENT</small><b>${uncertainty.agreement}</b></div></div>`
      : '<div class="insight">Forecast uncertainty unavailable.</div>';
    const explanation = best ? bestDayExplanation(best) : 'Not enough data to recommend a day.';
    const mappedForecast = resortForecastLinks[resort.id];
    const avalancheLink = resort.region === 'us'
      ? mappedForecast
        ? `<div class="warn-note"><b>Nearby backcountry forecast · ${esc(mappedForecast.label)}</b><p>This resort is near the linked forecast region, but a resort pin is not a zone boundary. Confirm your exact location, issue time and validity with the issuing center.</p><a href="${esc(mappedForecast.url)}" target="_blank" rel="noopener">Check nearby official forecast ↗</a></div>`
        : '<div class="warn-note"><b>Choose the correct backcountry zone.</b><p>This resort cannot be mapped to one official zone with enough confidence. Use the national map and select your actual travel location.</p><a href="https://avalanche.org/" target="_blank" rel="noopener">Open the official U.S. forecast map ↗</a></div>'
      : '';
    $('#detail-body').innerHTML = `${selector}
      <div class="detail-hero">${scoreMarkup(result?.score)}<div><div class="kicker">${level} mountain · ${formatElevation(status.point.elevation, state.units)}</div><h3>${result?.score.label || 'Score unavailable'}</h3><p>${result?.quality.explanation || ''}</p></div></div>
      <div class="modal-stats">
        <div class="modal-stat"><span class="small">Forecast snowfall</span><b>${formatSnow(result?.summary.snowfallCm, state.units)}</b></div>
        <div class="modal-stat"><span class="small">Fresh · last 24 hours</span><b>${formatSnow(recent24, state.units)}</b><span>Modeled estimate</span></div>
        <div class="modal-stat"><span class="small">Fresh · last 7 days</span><b>${formatSnow(recent7d, state.units)}</b><span>Modeled estimate</span></div>
        <div class="modal-stat"><span class="small">${level[0].toUpperCase() + level.slice(1)} snow depth</span><b>${formatSnow(depth, state.units)}</b><span>Modeled at ${formatElevation(status.point.elevation, state.units)}</span></div>
        <div class="modal-stat"><span class="small">Season snowfall${season ? ` · since ${shortDateLabel(season.startDate)}` : ''}</span><b>${formatSnow(season?.snowfallCm, state.units)}</b><span>Modeled estimate</span></div>
        <div class="modal-stat"><span class="small">Temperature</span><b>${formatTemperature(result?.summary.averageTemperatureC, state.units)}</b></div>
        <div class="modal-stat"><span class="small">Wind / gusts</span><b>${formatWind(result?.summary.maximumWindKmh, state.units)}</b><span>${formatWind(result?.summary.maximumGustKmh, state.units)}</span></div>
        <div class="modal-stat"><span class="small">Visibility</span><b>${formatVisibility(result?.summary.averageVisibilityM, state.units)}</b><span>Freezing: ${formatFreezingLevel(result?.summary.averageFreezingLevelM, state.units)}</span></div>
      </div>
      ${stokeSpiderMarkup({ seasonSnowCm: season?.snowfallCm, forecastSnowCm: result?.summary.snowfallCm, snowDepthCm: depth, recent7dCm: recent7d })}
      <div class="detail-columns"><section><div class="kicker">Best day to ride</div><div class="insight"><strong>${best ? dateLabel(best.date, forecast?.timezone) : 'Unavailable'} · ${best?.score.score ?? '—'} / 100</strong><p>${explanation}</p></div></section>
      <section><details><summary>Why this score?</summary><ul class="contributions">${result ? contributionMarkup(result.score) : ''}</ul><p class="small">${result?.score.partial ? `Partial score normalized across available components; ${result.score.coverage}% of configured input weight is present.` : ''}</p></details></section></div>
      <div class="kicker">Daily snow accumulation</div><div class="bar-chart">${bars}</div>
      <div class="kicker">Forecast uncertainty</div>${uncertaintyMarkup}
      <div class="kicker">Model comparison</div><div class="table-scroll"><table class="model-table"><thead><tr><th>Model</th><th>Snowfall</th><th>Elevation</th><th>Period</th></tr></thead><tbody>${modelTable}</tbody></table></div>
      ${consolidated ? `<p class="small">Combined model forecast: <b>${formatSnow(consolidated.snowfallCm, state.units)}</b></p>` : ''}
      <div class="observed-grid"><div><div class="kicker">${level} mountain conditions</div><strong>${formatSnow(recent24, state.units)} fresh on ${formatSnow(depth, state.units)} depth</strong><p>${formatSnow(recent7d, state.units)} in the last 7 days${season ? ` · ${formatSnow(season.snowfallCm, state.units)} since ${shortDateLabel(season.startDate)}` : ''}. These are model estimates, not measurements.</p></div><div><div class="kicker">Official resort report</div><strong>Snow base not reported.</strong><p>Resorts may not publish base depth until opening. <a href="${esc(resort.officialWebsite)}" target="_blank" rel="noopener">Check the official resort report ↗</a></p></div></div>
      <p class="provenance">${status.disclosure} Forecast fetched ${new Date(forecast.generatedAt).toLocaleString()}. Terrain elevations from <a href="${ELEVATION_DATA_SOURCE.url}" target="_blank" rel="noopener">${ELEVATION_DATA_SOURCE.name}</a>; broad multi-mountain destinations use their mapped skiable range.</p>
      <div class="warn-note"><b>Plan safely.</b> Powder Chase scores measure modeled ride conditions only. They are not avalanche danger ratings and do not make terrain safe.</div>
      ${avalancheLink}`;
  } catch (error) {
    if (error.name !== 'AbortError') $('#detail-body').innerHTML = `${selector}<div class="insight">Advanced forecast unavailable: ${esc(error.message)}</div>`;
  }
}

function bestDayExplanation(day) {
  const parts = [];
  if (day.summary.snowfallCm >= 15) parts.push('significant new snow is forecast');
  else if (day.summary.snowfallCm > 2.5) parts.push('fresh snow is forecast');
  if (day.summary.maximumWindKmh < 40) parts.push('winds remain comparatively manageable');
  else parts.push('strong wind remains a concern');
  if (day.summary.averageVisibilityM < 1500) parts.push('visibility may be poor');
  const explanation = parts.length ? parts.join(', ') : 'it has the strongest balanced daily score';
  return `${explanation[0].toUpperCase()}${explanation.slice(1)}.`;
}

function initSnowfall() {
  const snowfield = $('.snowfall');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    snowfield.replaceChildren();
    return;
  }
  const flakes = document.createDocumentFragment();
  for (let index = 0; index < 58; index += 1) {
    const flake = document.createElement('span');
    const size = 1 + Math.random() * 3.8;
    const duration = 10 + Math.random() * 12;
    const wind = 25 + Math.random() * 95;
    const gust = amount => wind * amount + (Math.random() - 0.5) * 45;
    flake.className = 'snowflake';
    flake.style.setProperty('--left', `${Math.random() * 100}%`);
    flake.style.setProperty('--size', `${size}px`);
    flake.style.setProperty('--opacity', 0.2 + Math.random() * 0.58);
    flake.style.setProperty('--blur', `${Math.max(0, 1.5 - size) * 0.35}px`);
    flake.style.setProperty('--duration', `${duration}s`);
    flake.style.setProperty('--delay', `${-Math.random() * duration}s`);
    flake.style.setProperty('--sway-one', `${gust(0.2)}px`);
    flake.style.setProperty('--sway-two', `${gust(0.5)}px`);
    flake.style.setProperty('--sway-three', `${gust(0.76)}px`);
    flake.style.setProperty('--drift', `${gust(1)}px`);
    flakes.append(flake);
  }
  snowfield.replaceChildren(flakes);
}

function bind() {
  $('#search').addEventListener('input', event => { state.query = event.target.value.trim(); render(); });
  $('#region').addEventListener('change', event => { state.region = event.target.value; render(); });
  $('#pass').addEventListener('change', event => { state.pass = event.target.value; render(); });
  $('#sort').addEventListener('change', event => { state.sort = event.target.value; render(); });
  document.addEventListener('click', event => {
    const period = event.target.closest('[data-hours]');
    if (period) {
      state.hours = Number(period.dataset.hours);
      document.querySelectorAll('[data-hours]').forEach(button => button.classList.toggle('active', Number(button.dataset.hours) === state.hours));
      render();
      return;
    }
    const unit = event.target.closest('[data-units]');
    if (unit) {
      state.units = unit.dataset.units;
      localStorage.setItem('powder-chase-units', state.units);
      render();
      return;
    }
    const mode = event.target.closest('[data-map-mode]');
    if (mode) { state.mapMode = mode.dataset.mapMode; renderMap(); return; }
    const save = event.target.closest('[data-fav]');
    if (save) {
      favorites.has(save.dataset.fav) ? favorites.delete(save.dataset.fav) : favorites.add(save.dataset.fav);
      localStorage.setItem('powder-chase-favorites', JSON.stringify([...favorites]));
      render();
      return;
    }
    const detail = event.target.closest('[data-detail]');
    if (detail) { showDetail(detail.dataset.detail); return; }
    const elevation = event.target.closest('[data-elevation]');
    if (elevation) {
      state.elevation = elevation.dataset.elevation;
      renderDetail(byId(elevation.dataset.resort), state.elevation, state.detailController.signal);
    }
  });
  $('#ikon-cta').addEventListener('click', () => { $('#pass').value = 'ikon'; state.pass = 'ikon'; render(); $('#finder').scrollIntoView({ behavior: 'smooth' }); });
  $('#close-dialog').addEventListener('click', () => { state.detailController?.abort(); $('#detail').close(); });
  $('#detail').addEventListener('click', event => { if (event.target === $('#detail')) { state.detailController?.abort(); $('#detail').close(); } });
  $('#alert-channel').addEventListener('change', event => updateAlertContact(event.target.value));
  $('#alert-form').addEventListener('submit', subscribeAlerts);
}

async function fetchChunk(chunk) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const forecasts = await fetchForecastBatch(chunk, controller.signal);
    forecasts.forEach((forecast, index) => {
      if (forecast) {
        state.forecasts.set(chunk[index].id, forecast);
        state.failed.delete(chunk[index].id);
        chunk[index].timezone = forecast.timezone;
      } else {
        state.failed.add(chunk[index].id);
      }
    });
  } catch (error) {
    chunk.forEach(resort => state.failed.add(resort.id));
    console.warn('Forecast group unavailable:', error.message);
  } finally {
    clearTimeout(timeout);
    render();
  }
}

async function load() {
  state.loading = true;
  render();
  const chunks = [];
  for (let index = 0; index < RESORTS.length; index += 5) chunks.push(RESORTS.slice(index, index + 5));
  for (let index = 0; index < chunks.length; index += 3) await Promise.all(chunks.slice(index, index + 3).map(fetchChunk));
  state.loading = false;
  render();
}

initSnowfall();
bind();
render();
load();
initMap();

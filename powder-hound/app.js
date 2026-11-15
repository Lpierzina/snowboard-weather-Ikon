import {
  dogSpotlight,
  forecastCenters,
  lessons,
  officialResources,
  reviews,
  snowLayers,
  videos
} from './content.js';
import { setupSlopeSimulator } from './slope-simulator.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function setupNavigation() {
  const button = $('.menu-button');
  const nav = $('#main-nav');
  const closeMenu = (restoreFocus = false) => {
    nav.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus();
  };
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('open', open);
  });
  nav.addEventListener('click', event => {
    if (event.target.closest('a')) closeMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('open')) closeMenu(true);
  });
}

function setupSnow() {
  const container = $('.snow');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) {
    $('.pause').hidden = true;
    return;
  }
  const mobile = matchMedia('(max-width: 620px)').matches;
  const count = mobile ? 24 : 76;
  const random = (min, max) => min + Math.random() * (max - min);
  container.innerHTML = Array.from({ length: count }, (_, index) => {
    const foreground = index < count * .28;
    const size = foreground ? random(5, 13) : random(1.5, 4);
    return `<i class="flake ${foreground ? '' : 'fine'}" style="--x:${random(0, 100)}%;--s:${size}px;--o:${random(.3, .9)};--b:${foreground ? random(0, 1.5) : 0}px;--d:${random(7, 18)}s;--delay:${random(-18, 0)}s;--drift:${random(-90, 100)}px"></i>`;
  }).join('');
  $('.pause').addEventListener('click', event => {
    const paused = document.body.classList.toggle('snow-paused');
    event.currentTarget.setAttribute('aria-pressed', String(paused));
    event.currentTarget.textContent = paused ? 'Resume snowfall' : 'Pause snowfall';
  });
}

function renderResources() {
  $('#official-resources').innerHTML = officialResources.map(resource =>
    `<a href="${resource.url}" target="_blank" rel="noopener">${esc(resource.label)} ↗</a>`
  ).join('');
}

function centerCard(center) {
  return `<article class="center-card">
    <div class="kicker">${esc(center.states)} / ${esc(center.region)}</div>
    <h3>${esc(center.name)}</h3>
    <p>${esc(center.note)}</p>
    <a href="${center.url}" target="_blank" rel="noopener">Open official center ↗</a>
  </article>`;
}

function renderCenters(query = '') {
  const normalized = query.trim().toLowerCase();
  const matches = forecastCenters.filter(center =>
    `${center.name} ${center.region} ${center.states} ${center.note}`.toLowerCase().includes(normalized)
  );
  $('#forecast-centers').innerHTML = matches.length
    ? matches.map(centerCard).join('')
    : `<div class="empty"><strong>No verified center matches that search.</strong><br>Use the <a class="source" href="https://avalanche.org/" target="_blank" rel="noopener">Avalanche.org forecast map ↗</a> to choose the correct zone.</div>`;
}

let selectedLayer = 0;
function renderLayerDetail() {
  const layer = snowLayers[selectedLayer];
  $('#layer-detail').innerHTML = `<div class="kicker">${esc(layer.depth)} deep</div><h3>${esc(layer.name)}</h3>
    <dl><dt>Grain</dt><dd>${esc(layer.grain)}</dd><dt>Relative hardness</dt><dd>${esc(layer.hardness)}</dd></dl>
    <p>${esc(layer.why)}</p>`;
}

function selectLayer(index, focus = false) {
  selectedLayer = (index + snowLayers.length) % snowLayers.length;
  document.querySelectorAll('.layer').forEach((element, layerIndex) => {
    const selected = layerIndex === selectedLayer;
    element.setAttribute('aria-selected', String(selected));
    element.tabIndex = selected ? 0 : -1;
    if (selected && focus) element.focus();
  });
  renderLayerDetail();
}

function renderProfile() {
  const weights = [18, 30, 5, 20, 37];
  $('#snow-profile').innerHTML = snowLayers.map((layer, index) =>
    `<button type="button" class="layer" role="option" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-layer="${index}" style="--color:${layer.color};--weight:${weights[index]}">
      <span>${esc(layer.name)}</span><small>${esc(layer.depth)}</small>
    </button>`
  ).join('');
  $('#snow-profile').addEventListener('click', event => {
    const layer = event.target.closest('[data-layer]');
    if (layer) selectLayer(Number(layer.dataset.layer));
  });
  $('#snow-profile').addEventListener('keydown', event => {
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (keys[event.key]) {
      event.preventDefault();
      selectLayer(selectedLayer + keys[event.key], true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectLayer(0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectLayer(snowLayers.length - 1, true);
    }
  });
  renderLayerDetail();
}

function renderLessons() {
  $('#lessons').innerHTML = lessons.map((lesson, index) => `<details class="lesson" ${index === 0 ? 'open' : ''}>
    <summary>${esc(lesson.title)}</summary>
    <p>${esc(lesson.summary)}</p>
    <ul>${lesson.points.map(point => `<li>${esc(point)}</li>`).join('')}</ul>
    ${lesson.notebook ? `<div class="notebook" aria-label="Sample field notebook">${lesson.notebook.map(line => esc(line)).join('<br>')}</div>` : ''}
    <div class="lesson-meta"><a class="source" href="${lesson.sourceUrl}" target="_blank" rel="noopener">Source: ${esc(lesson.source)} ↗</a><span>Last reviewed: ${esc(lesson.lastReviewed)}</span><span class="${lesson.review.includes('pending') ? 'pending' : ''}">${esc(lesson.review)}</span></div>
  </details>`).join('');
}

function videoCard(video) {
  return `<article class="video-card">
    <div class="video-stage" data-video="${esc(video.id)}" style="background-image:url('https://i.ytimg.com/vi/${esc(video.id)}/hqdefault.jpg')">
      ${video.embed
        ? `<button class="play" type="button" aria-label="Play ${esc(video.title)}">▶</button>`
        : `<a class="play" href="${video.sourceUrl}" target="_blank" rel="noopener" aria-label="Watch ${esc(video.title)} at its source">↗</a>`}
    </div>
    <div class="video-copy"><div class="kicker">${esc(video.creator)}</div><h3>${esc(video.title)}</h3><p><strong>Watch for:</strong> ${esc(video.prompt)}</p>
    <a href="${video.sourceUrl}" target="_blank" rel="noopener">Watch at source ↗</a>${video.educationUrl ? ` · <a href="${video.educationUrl}" target="_blank" rel="noopener">Education page ↗</a>` : ''}</div>
  </article>`;
}

function renderVideos() {
  $('#video-grid').innerHTML = videos.map(videoCard).join('');
  $('#video-grid').addEventListener('click', event => {
    const button = event.target.closest('button.play');
    if (!button) return;
    const stage = button.closest('[data-video]');
    const video = videos.find(item => item.id === stage.dataset.video);
    if (!video?.embed) return;
    stage.innerHTML = `<iframe class="video-frame" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&cc_load_policy=1" title="${esc(video.title)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    stage.querySelector('iframe').focus();
  });
}

function renderDog() {
  const target = $('#dog-feature');
  if (!dogSpotlight || dogSpotlight.status === 'empty') {
    target.innerHTML = '<div class="dog-empty center-card"><strong>No spotlight is published this week.</strong><p>We only publish verified profiles with permission and credited material.</p></div>';
    return;
  }
  target.innerHTML = `<div class="dog-layout">
    <div class="dog-media video-stage" data-video="${esc(dogSpotlight.video.id)}" style="background-image:url('https://i.ytimg.com/vi/${esc(dogSpotlight.video.id)}/hqdefault.jpg')"><button class="play dog-play" type="button" aria-label="Play ${esc(dogSpotlight.video.title)}">▶</button></div>
    <article class="dog-card"><div class="kicker">Credited patrol-program feature</div><h2>${esc(dogSpotlight.title)}</h2>
      <div class="fact"><span>Home mountain</span><strong>${esc(dogSpotlight.homeMountain)}</strong></div>
      <div class="fact"><span>Patrol team</span><strong>${esc(dogSpotlight.patrolTeam)}</strong></div>
      <p>${esc(dogSpotlight.story)}</p>
      <p><a class="source" href="${dogSpotlight.video.url}" target="_blank" rel="noopener">${esc(dogSpotlight.video.title)} · ${esc(dogSpotlight.video.creator)} ↗</a></p>
      ${dogSpotlight.nominationUrl ? `<a class="btn secondary" href="${dogSpotlight.nominationUrl}">Nominate a Powder Hound</a>` : ''}
    </article></div>`;
  $('.dog-play').addEventListener('click', event => {
    const stage = event.currentTarget.closest('[data-video]');
    stage.innerHTML = `<iframe class="video-frame" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(dogSpotlight.video.id)}?autoplay=1&start=19&cc_load_policy=1" title="${esc(dogSpotlight.video.title)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    stage.querySelector('iframe').focus();
  });
}

function activeOffer(offer) {
  return offer?.retailer && offer.url && offer.terms && offer.expires && Date.parse(offer.expires) > Date.now();
}

function renderReviews() {
  $('#reviews').innerHTML = reviews.map((review, index) => `<article class="review">
    <span class="badge">${esc(review.type)}</span><div class="kicker" style="margin-top:12px">${esc(review.category)}</div><h3>${esc(review.title)}</h3>
    <dl><dt>What we tested</dt><dd>${esc(review.tested)}</dd><dt>Not tested</dt><dd>${esc(review.notTested)}</dd><dt>Who it’s for</dt><dd>${esc(review.forWhom)}</dd><dt>Tradeoffs</dt><dd>${esc(review.tradeoff)}</dd><dt>Review date</dt><dd>${esc(review.reviewed)}</dd></dl>
    ${activeOffer(review.offer) ? `<button class="offer-toggle" type="button" aria-expanded="false" aria-controls="offer-${index}">Show optional partner offer</button><div class="offer" id="offer-${index}" hidden><a href="${review.offer.url}" rel="sponsored noopener" target="_blank">Get ${esc(review.offer.label)} at ${esc(review.offer.retailer)} ↗</a><p>Powder Chase may earn a commission if you buy through this link. ${esc(review.offer.terms)}</p></div>` : ''}
  </article>`).join('');
  $('#reviews').addEventListener('click', event => {
    const toggle = event.target.closest('.offer-toggle');
    if (!toggle) return;
    const offer = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!offer) return;
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    offer.hidden = !open;
  });
}

setupNavigation();
setupSnow();
renderResources();
renderCenters();
$('#forecast-search').addEventListener('input', event => renderCenters(event.target.value));
renderProfile();
renderLessons();
setupSlopeSimulator();
renderVideos();
renderDog();
renderReviews();

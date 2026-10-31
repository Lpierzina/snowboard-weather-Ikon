/* Powder Chase — static, no-key Open-Meteo resort forecast client.
 * IKON tags are indicative destination discovery, not pass access verification.
 */
'use strict';
const RESORTS = [
  {id:'revelstoke',name:'Revelstoke Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:50.96,lon:-118.16,elevation:1770,ikon:true,base:true},
  {id:'kicking-horse',name:'Kicking Horse',place:'British Columbia, Canada',region:'canada',lat:51.30,lon:-117.05,elevation:1900,ikon:false,base:false},
  {id:'red',name:'RED Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:49.10,lon:-117.85,elevation:1630,ikon:true,base:true},
  {id:'panorama',name:'Panorama Mountain Resort',place:'British Columbia, Canada',region:'canada',lat:50.46,lon:-116.24,elevation:1700,ikon:true,base:true},
  {id:'sunshine',name:'Banff Sunshine',place:'Alberta, Canada',region:'canada',lat:51.08,lon:-115.77,elevation:2200,ikon:true,base:true},
  {id:'lake-louise',name:'Lake Louise Ski Resort',place:'Alberta, Canada',region:'canada',lat:51.44,lon:-116.16,elevation:2100,ikon:true,base:true},
  {id:'whistler',name:'Whistler Blackcomb',place:'British Columbia, Canada',region:'canada',lat:50.09,lon:-122.95,elevation:1650,ikon:false,base:false},
  {id:'crystal',name:'Crystal Mountain',place:'Washington, United States',region:'us',lat:46.94,lon:-121.50,elevation:1660,ikon:true,base:true},
  {id:'bachelor',name:'Mt. Bachelor',place:'Oregon, United States',region:'us',lat:43.98,lon:-121.69,elevation:2180,ikon:true,base:true},
  {id:'schweitzer',name:'Schweitzer',place:'Idaho, United States',region:'us',lat:48.37,lon:-116.62,elevation:1640,ikon:true,base:true},
  {id:'jackson',name:'Jackson Hole Mountain Resort',place:'Wyoming, United States',region:'us',lat:43.59,lon:-110.85,elevation:2500,ikon:true,base:false},
  {id:'bigsky',name:'Big Sky Resort',place:'Montana, United States',region:'us',lat:45.28,lon:-111.40,elevation:2400,ikon:true,base:true},
  {id:'snowbird',name:'Snowbird',place:'Utah, United States',region:'us',lat:40.58,lon:-111.65,elevation:2600,ikon:true,base:true},
  {id:'alta',name:'Alta Ski Area',place:'Utah, United States',region:'us',lat:40.59,lon:-111.64,elevation:2700,ikon:true,base:false},
  {id:'solitude',name:'Solitude Mountain Resort',place:'Utah, United States',region:'us',lat:40.62,lon:-111.59,elevation:2700,ikon:true,base:true},
  {id:'brighton',name:'Brighton Resort',place:'Utah, United States',region:'us',lat:40.60,lon:-111.58,elevation:2700,ikon:true,base:true},
  {id:'steamboat',name:'Steamboat',place:'Colorado, United States',region:'us',lat:40.46,lon:-106.80,elevation:2500,ikon:true,base:true},
  {id:'winterpark',name:'Winter Park',place:'Colorado, United States',region:'us',lat:39.89,lon:-105.76,elevation:2950,ikon:true,base:true},
  {id:'copper',name:'Copper Mountain',place:'Colorado, United States',region:'us',lat:39.50,lon:-106.15,elevation:3000,ikon:true,base:true},
  {id:'aspensnowmass',name:'Aspen Snowmass',place:'Colorado, United States',region:'us',lat:39.20,lon:-106.95,elevation:2800,ikon:true,base:true},
  {id:'mammoth',name:'Mammoth Mountain',place:'California, United States',region:'us',lat:37.63,lon:-119.03,elevation:2900,ikon:true,base:true},
  {id:'palisades',name:'Palisades Tahoe',place:'California, United States',region:'us',lat:39.20,lon:-120.24,elevation:2400,ikon:true,base:true},
  {id:'bigbear',name:'Big Bear Mountain Resort',place:'California, United States',region:'us',lat:34.23,lon:-116.89,elevation:2300,ikon:true,base:true},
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
];
// Broadly varying landscape assets; remote imagery is decorative and not purported to depict exact resorts.
const IMAGES = [
 'https://images.unsplash.com/photo-1454496522488-7a8e488e860b?auto=format&fit=crop&w=700&q=75',
 'https://images.unsplash.com/photo-1517299321609-52687d1bc55a?auto=format&fit=crop&w=700&q=75',
 'https://images.unsplash.com/photo-1486911278844-a81c5267e227?auto=format&fit=crop&w=700&q=75',
 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=700&q=75',
 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=700&q=75'
];
const $=s=>document.querySelector(s);
const state={hours:72,region:'all',pass:'all',query:'',sort:'snow',forecasts:new Map(),failed:new Set(),loading:true};
let map=null,markerLayer=null,lastBoundsKey='';
let favorites;
try{favorites=new Set(JSON.parse(localStorage.getItem('powder-chase-favorites')||'[]'))}catch{favorites=new Set()}
const fmt=n=>Number.isFinite(n)?n.toFixed(1):'—';
const inches=cm=>cm/2.54;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byId=id=>RESORTS.find(r=>r.id===id);
function summary(r,hours=state.hours){
 const data=state.forecasts.get(r.id);
 if(!data)return null;
 const now=Date.now()/1000;
 const rows=data.filter(x=>x.time>=now-3600&&x.time<now+hours*3600);
 if(!rows.length)return null;
 const snow=rows.reduce((a,b)=>a+(b.snow||0),0);
 const peak=rows.reduce((a,b)=>b.snow>a.snow?b:a,rows[0]);
 const maxWind=Math.max(...rows.map(x=>x.wind||0));
 const avgTemp=rows.reduce((a,b)=>a+b.temp,0)/rows.length;
 const daily=new Map();
 for(const row of rows){const key=new Date(row.time*1000).toISOString().slice(0,10);const val=daily.get(key)||{snow:0,wind:0,count:0};val.snow+=row.snow;val.wind+=row.wind;val.count++;daily.set(key,val)}
 const best=[...daily.entries()].map(([date,d])=>({date,snow:d.snow,wind:d.wind/d.count,score:d.snow-Math.max(0,d.wind-25)*.1})).sort((a,b)=>b.score-a.score)[0];
 return {snow,inches:inches(snow),peak,maxWind,avgTemp,best,daily:[...daily.entries()]};
}
function filtered(){
 const results=RESORTS.filter(r=>(state.region==='all'||state.region===r.region)&&(state.pass==='all'||(state.pass==='ikon'?r.ikon:r.base))&&(r.name+' '+r.place).toLowerCase().includes(state.query.toLowerCase()));
 results.sort((a,b)=>{
  if(state.sort==='name')return a.name.localeCompare(b.name);
  const sa=summary(a),sb=summary(b);
  if(!sa)return 1;if(!sb)return -1;
  return state.sort==='day'?(sb.best?.score||0)-(sa.best?.score||0):sb.snow-sa.snow;
 });
 return results;
}
function status(){
 const loaded=state.forecasts.size,failed=state.failed.size,total=RESORTS.length;
 const el=$('#status');
 el.classList.toggle('error',loaded===0&&!state.loading);
 const msg=state.loading?`Updating forecasts · ${loaded+failed}/${total} mountains`:
  loaded===0?'Forecast service unavailable — retry by refreshing':
  failed?`Updated ${loaded} resorts · ${failed} unavailable`:`Live forecasts · ${loaded} mountains`;
 el.querySelector('span:last-child').textContent=msg;
}
function card(r,i){
 const s=summary(r);const img=IMAGES[Math.abs(RESORTS.indexOf(r))%IMAGES.length];
 return `<article class="card"><div class="card-top"><img src="${img}" alt="Snowy mountain landscape (illustrative)" loading="lazy" onerror="this.style.display='none'"><span class="rank">#${i+1} · ${state.sort==='name'?'RESORT':'POWDER RANK'}</span>${r.ikon?'<span class="ikon">IKON DESTINATION</span>':''}</div><div class="card-body"><h3>${esc(r.name)}</h3><div class="location">⌖ ${esc(r.place)}</div><div class="metric-row"><div><div class="metric-label">Next ${state.hours===168?'7 days':state.hours+' hours'}</div><div class="big-num">${s?fmt(s.inches):'—'}<span class="unit"> in</span></div></div><div class="weather-chip">${s?'<b>'+Math.round(s.avgTemp)+'°C</b><br>'+Math.round(s.maxWind)+' km/h peak wind':'Forecast<br>unavailable'}</div></div><div class="mini-divider"></div><div class="card-foot"><button class="more" data-detail="${r.id}">View mountain forecast ↗</button><button class="fav ${favorites.has(r.id)?'saved':''}" aria-label="${favorites.has(r.id)?'Remove':'Save'} ${esc(r.name)}" data-fav="${r.id}">${favorites.has(r.id)?'★':'☆'}</button></div></div></article>`;
}
function render(){
 const matches=filtered();
 $('#result-count').textContent=`${matches.length} mountains · ${state.hours===168?'7-day':state.hours+'-hour'} forecast`;
 $('#cards').innerHTML=matches.length?matches.map(card).join(''):'<div class="empty"><strong>No mountains found</strong>Try a different location or pass filter.</div>';
 status();renderFavorites();renderMap();
}
function mapColor(inch){
 if(inch==null)return 'empty-pin';
 if(inch>=12)return 'epic';
 if(inch>=6)return 'heavy';
 if(inch>=2)return 'good';
 return '';
}
function initMap(){
 if(typeof L==='undefined'){
  $('#map').innerHTML='<div class="map-fallback"><div><strong>Map tiles are unavailable</strong><p>The forecast leaderboard above still works. Check your connection or content blocker to load the interactive map.</p></div></div>';
  return;
 }
 $('#map').innerHTML='';
 map=L.map('map',{scrollWheelZoom:false,worldCopyJump:true}).setView([43,-105],3);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
  attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom:18
 }).addTo(map);
 markerLayer=L.layerGroup().addTo(map);
 renderMap();
}
function renderMap(){
 const items=filtered();
 $('#map-count').textContent=items.length+' mountain markers · '+(state.hours===168?'7-day':state.hours+'-hour')+' forecast';
 if(!map||!markerLayer)return;
 markerLayer.clearLayers();
 for(const r of items){
  const s=summary(r),inch=s?.inches??null;
  const cls=mapColor(inch);
  const label=inch==null?'—':fmt(inch);
  const icon=L.divIcon({className:'',html:'<div class="map-pin '+cls+'">'+label+' <span>in</span></div>',iconSize:[46,30],iconAnchor:[23,15]});
  const marker=L.marker([r.lat,r.lon],{icon,title:r.name}).addTo(markerLayer);
  marker.bindPopup('<strong>'+esc(r.name)+'</strong><br>'+esc(r.place)+'<br><b>'+(inch==null?'Forecast unavailable':fmt(inch)+' in predicted snow')+'</b><br><button type="button" data-detail="'+r.id+'">View mountain forecast ↗</button>');
 }
 const key=state.region+'|'+state.pass+'|'+state.query;
 if(items.length&&key!==lastBoundsKey){
  const bounds=L.latLngBounds(items.map(r=>[r.lat,r.lon]));
  map.fitBounds(bounds.pad(.22),{maxZoom:items.length===1?9:7,animate:false});
  lastBoundsKey=key;
 }
}
function renderFavorites(){
 const list=[...favorites].map(byId).filter(Boolean);
 $('#watchlist').innerHTML=list.length?list.map(r=>{const s=summary(r);return `<div class="watch-card"><strong>${esc(r.name)}</strong><div class="small">${esc(r.place)}</div><div><span class="big-num" style="font-size:34px">${s?fmt(s.inches):'—'}</span> <span class="small">in next ${state.hours===168?'7 days':state.hours+'h'}</span></div><button data-detail="${r.id}">View forecast →</button> &nbsp; <button data-fav="${r.id}" aria-label="Remove saved resort">Remove ★</button></div>`}).join(''):'<div class="empty"><strong>Your mountain lineup starts here.</strong>Tap ☆ on a resort to save it to your watchlist.</div>';
}
function showDetail(id){
 const r=byId(id);if(!r)return;
 const data=state.forecasts.get(id);
 const summaries=[24,48,72,168].map(h=>summary(r,h));
 $('#detail-title').textContent=r.name;$('#detail-location').textContent=r.place;
 if(!data){$('#detail-body').innerHTML='<div class="insight">A forecast is not available for this mountain. Please refresh to retry.</div>';$('#detail').showModal();return}
 const seven=summary(r,168);
 const forecast=seven?.daily||[];
 const max=Math.max(1,...forecast.map(([,d])=>d.snow));
 const best=seven?.best;
 const bars=forecast.slice(0,7).map(([day,d])=>`<div class="bar-wrap"><b>${fmt(inches(d.snow))} in</b><div class="bar" style="height:${Math.max(3,Math.round(d.snow/max*110))}px"></div><div>${new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'})}</div></div>`).join('');
 $('#detail-body').innerHTML=`<div class="modal-stats">${summaries.map((s,i)=>`<div class="modal-stat"><span class="small">${[24,48,72,168][i]===168?'7 days':[24,48,72][i]+' hours'}</span><b>${s?fmt(s.inches):'—'} in</b></div>`).join('')}</div>
 <div class="kicker">7-day snowfall outlook</div><div class="bar-chart">${bars}</div>
 <div class="insight"><strong>❄ Best upcoming powder window</strong><div>${best?`${new Date(best.date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'})}: ${fmt(inches(best.snow))} in forecast. Our simple score favors fresh snow and penalizes strong average winds.`:'Not enough forecast data to select a day.'}</div></div>
 <p class="small">Forecast generated from Open-Meteo hourly model values near approximately ${r.elevation} m mountain elevation. Daily bars use UTC calendar days for comparison. Resort snowpack, lift operations, road conditions and avalanche hazards are not provided.</p>
 <div class="actions"><a class="btn primary" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name+', '+r.place)}" target="_blank" rel="noopener">See mountain map ↗</a>${r.ikon?'<a class="btn secondary" href="https://www.ikonpass.com/en/shop-passes/ikon-pass" target="_blank" rel="noopener">Verify IKON pass access ↗</a>':''}</div>`;
 $('#detail').showModal();
}
function bind(){
 $('#search').addEventListener('input',e=>{state.query=e.target.value.trim();render()});
 $('#region').addEventListener('change',e=>{state.region=e.target.value;render()});
 $('#pass').addEventListener('change',e=>{state.pass=e.target.value;render()});
 $('#sort').addEventListener('change',e=>{state.sort=e.target.value;render()});
 document.querySelectorAll('[data-hours]').forEach(el=>el.addEventListener('click',()=>{
  state.hours=Number(el.dataset.hours);document.querySelectorAll('[data-hours]').forEach(b=>b.classList.toggle('active',b===el));render();
 }));
 document.addEventListener('click',e=>{
  const save=e.target.closest('[data-fav]');if(save){const id=save.dataset.fav;if(favorites.has(id))favorites.delete(id);else favorites.add(id);try{localStorage.setItem('powder-chase-favorites',JSON.stringify([...favorites]))}catch{}render();return}
  const details=e.target.closest('[data-detail]');if(details)showDetail(details.dataset.detail);
 });
 $('#ikon-cta').addEventListener('click',()=>{$('#pass').value='ikon';state.pass='ikon';render();$('#finder').scrollIntoView({behavior:'smooth'})});
 $('#close-dialog').addEventListener('click',()=>$('#detail').close());
 $('#detail').addEventListener('click',e=>{if(e.target===$('#detail'))$('#detail').close()});
}
async function fetchChunk(chunk){
 const qs=new URLSearchParams({
  latitude:chunk.map(r=>r.lat).join(','),longitude:chunk.map(r=>r.lon).join(','),
  hourly:'snowfall,temperature_2m,wind_speed_10m',forecast_days:'8',
  timeformat:'unixtime',timezone:'GMT',wind_speed_unit:'kmh'
 });
 const ctl=new AbortController();const timeout=setTimeout(()=>ctl.abort(),17000);
 try{
  const res=await fetch('https://api.open-meteo.com/v1/forecast?'+qs,{signal:ctl.signal});
  if(!res.ok)throw Error('Weather API returned '+res.status);
  const body=await res.json();const results=Array.isArray(body)?body:[body];
  if(results.length!==chunk.length)throw Error('Unexpected forecast response size');
  results.forEach((obj,i)=>{
   const h=obj.hourly;
   if(!h||!Array.isArray(h.time)||!Array.isArray(h.snowfall))throw Error('Incomplete forecast data');
   const points=h.time.map((time,j)=>({time:Number(time),snow:Math.max(0,Number(h.snowfall[j])||0),temp:Number(h.temperature_2m[j])||0,wind:Number(h.wind_speed_10m[j])||0}));
   state.forecasts.set(chunk[i].id,points);
  });
 }catch(e){chunk.forEach(r=>state.failed.add(r.id));console.warn('Forecast unavailable for a group:',e.message)}
 finally{clearTimeout(timeout);render()}
}
async function load(){
 state.loading=true;render();
 const chunks=[];for(let i=0;i<RESORTS.length;i+=5)chunks.push(RESORTS.slice(i,i+5));
 // Bounded concurrency to avoid overwhelming a no-key public forecast service.
 for(let i=0;i<chunks.length;i+=3)await Promise.all(chunks.slice(i,i+3).map(fetchChunk));
 state.loading=false;render();
}
bind();render();load();
initMap();

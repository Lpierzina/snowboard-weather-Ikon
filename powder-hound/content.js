export const reviewedOn = '2026-11-15';

export const forecastCenters = [
  { name: 'Alaska Avalanche Information Center', region: 'Alaska', states: 'AK', url: 'https://alaskasnow.org/', note: 'Statewide directory and regional resources' },
  { name: 'Chugach National Forest Avalanche Information Center', region: 'Southcentral Alaska', states: 'AK', url: 'https://www.cnfaic.org/', note: 'Chugach and Kenai forecast zones' },
  { name: 'Northwest Avalanche Center', region: 'Washington & northern Oregon', states: 'WA, OR', url: 'https://nwac.us/avalanche-forecast/', note: 'Choose the official forecast zone' },
  { name: 'Wallowa Avalanche Center', region: 'Northeast Oregon', states: 'OR', url: 'https://www.wallowaavalanchecenter.org/', note: 'Wallowa Mountains' },
  { name: 'Sierra Avalanche Center', region: 'Central Sierra Nevada', states: 'CA, NV', url: 'https://www.sierraavalanchecenter.org/forecasts/avalanche', note: 'Lake Tahoe region' },
  { name: 'Eastern Sierra Avalanche Center', region: 'Eastern Sierra Nevada', states: 'CA', url: 'https://www.esavalanche.org/forecasts/', note: 'Confirm the bulletin applies to your Eastern Sierra location' },
  { name: 'Idaho Panhandle Avalanche Center', region: 'Idaho Panhandle', states: 'ID, MT, WA', url: 'https://www.idahopanhandleavalanche.org/forecasts', note: 'Choose the official forecast zone' },
  { name: 'Sawtooth Avalanche Center', region: 'Central Idaho', states: 'ID', url: 'https://www.sawtoothavalanche.com/forecasts/avalanche', note: 'Sawtooth, Boise and Salmon River zones' },
  { name: 'Gallatin National Forest Avalanche Center', region: 'Southwest Montana', states: 'MT', url: 'https://www.mtavalanche.com/forecast', note: 'Choose the official forecast zone' },
  { name: 'Bridger-Teton Avalanche Center', region: 'Western Wyoming', states: 'WY', url: 'https://bridgertetonavalanchecenter.org/forecasts/', note: 'Teton, Togwotee, Snake River and Salt River/Wyoming zones' },
  { name: 'Utah Avalanche Center', region: 'Utah', states: 'UT', url: 'https://utahavalanchecenter.org/forecast', note: 'Choose one of Utah’s official regional forecasts' },
  { name: 'Colorado Avalanche Information Center', region: 'Colorado', states: 'CO', url: 'https://avalanche.state.co.us/', note: 'Select the exact forecast zone on the official map' },
  { name: 'Taos Avalanche Center', region: 'Northern New Mexico', states: 'NM', url: 'https://taosavalanchecenter.org/', note: 'Sangre de Cristo Mountains' },
  { name: 'Kachina Peaks Avalanche Center', region: 'Northern Arizona', states: 'AZ', url: 'https://kachinapeaks.org/', note: 'San Francisco Peaks' },
  { name: 'Mount Washington Avalanche Center', region: 'Presidential Range', states: 'NH', url: 'https://www.mountwashingtonavalanchecenter.org/', note: 'Mount Washington area' }
];

export const officialResources = [
  { label: 'U.S. forecast map', url: 'https://avalanche.org/' },
  { label: 'Avalanche education', url: 'https://avalanche.org/avalanche-education/' },
  { label: 'Find a course', url: 'https://avalanche.org/avalanche-courses/' },
  { label: 'Incident archive', url: 'https://avalanche.org/avalanche-accidents/' }
];

export const resortForecastLinks = {
  alta: { label: 'Salt Lake', url: 'https://utahavalanchecenter.org/forecast/salt-lake' },
  snowbird: { label: 'Salt Lake', url: 'https://utahavalanchecenter.org/forecast/salt-lake' },
  solitude: { label: 'Salt Lake', url: 'https://utahavalanchecenter.org/forecast/salt-lake' },
  brighton: { label: 'Salt Lake', url: 'https://utahavalanchecenter.org/forecast/salt-lake' }
};

export const snowLayers = [
  { id: 'new', name: 'New snow', depth: '0–18 cm', grain: 'Precipitation particles', hardness: 'Fist (very soft)', color: '#dff9ff', why: 'Recent snow can form its own problem or add load to older weak snow. Wind can move it into deeper drifts.' },
  { id: 'slab', name: 'Cohesive slab', depth: '18–48 cm', grain: 'Rounded grains', hardness: 'One finger', color: '#82e9ff', why: 'A connected, cohesive layer can transmit a fracture. A slab is especially concerning when it rests above weaker snow.' },
  { id: 'crust', name: 'Crust', depth: '48–53 cm', grain: 'Melt-freeze crust', hardness: 'Knife (very hard)', color: '#7898a9', why: 'A crust can be a strong bed surface. Weak grains may form above or below it, so its position matters.' },
  { id: 'weak', name: 'Weak layer', depth: '53–73 cm', grain: 'Faceted crystals', hardness: 'Fist (very soft)', color: '#c6ff7c', why: 'Angular, poorly bonded grains may collapse under a slab. This illustration is not evidence about any real slope.' },
  { id: 'base', name: 'Older base', depth: '73–110 cm', grain: 'Rounded grains', hardness: 'Pencil', color: '#315266', why: 'Older snow can be relatively strong here, but real profiles vary over very short distances.' }
];

export const lessons = [
  {
    id: 'forecast', title: 'How to read an avalanche forecast', summary: 'Start with the date and zone. Then connect danger rating, avalanche problems, elevation and aspect—none of those pieces stands alone.',
    points: ['Confirm the bulletin covers your exact location and travel time.', 'Read each avalanche problem: where it exists, how likely it is, and expected size.', 'Use elevation and aspect diagrams to understand the terrain described—not as a slope-level verdict.'],
    source: 'Avalanche.org — Avalanche Basics', sourceUrl: 'https://avalanche.org/avalanche-education/', review: 'Editorially reviewed'
  },
  {
    id: 'pit', title: 'How a snow pit is dug and logged', summary: 'Trained observers choose a low-exposure practice site outside avalanche paths and runouts, expose a clean wall, and record layers—not a universal answer.',
    points: ['Choose a representative practice site where digging does not expose the group to avalanche terrain.', 'Mark layer boundaries and log depth, grain form and size, hardness, moisture and notable crusts.', 'Record location, elevation, aspect, slope angle, weather and time in a field notebook.'],
    notebook: ['10:20 · 2,480 m · NE · 24° practice site', '0–18 cm · new snow · F · dry', '18–48 cm · rounded grains · 1F · dry', '48–53 cm · crust · K', '53–73 cm · facets · F · dry'],
    source: 'Avalanche Canada — observation acronyms', sourceUrl: 'https://avalanche.ca/mountain-information-network/acronyms', review: 'Field technique — qualified educator review pending'
  },
  {
    id: 'layer', title: 'What’s in a snow layer?', summary: 'Observers describe grain shape and size, hand hardness, moisture, crusts and weak layers to build a picture of the snowpack.',
    points: ['Hand hardness ranges from fist-soft snow to knife-hard layers.', 'A cohesive slab can bridge across and load a weaker layer below.', 'Layer structure is one observation at one place and time.'],
    source: 'Avalanche Canada — observation acronyms', sourceUrl: 'https://avalanche.ca/mountain-information-network/acronyms', review: 'Field technique — qualified educator review pending'
  },
  {
    id: 'limits', title: 'What a snow pit can’t tell you', summary: 'Compression and extended column tests are trained skills. One test describes one small location; a reassuring result does not clear a nearby slope.',
    points: ['Snowpack structure can change across aspect, elevation and even a few meters.', 'Test results require context and careful technique.', 'Never use this example profile to make a travel decision.'],
    source: 'Avalanche.org — Find a Course', sourceUrl: 'https://avalanche.org/avalanche-courses/', review: 'Field technique — qualified educator review pending'
  },
  {
    id: 'terrain', title: 'Terrain traps, red flags & rescue practice', summary: 'Consequences rise in gullies, below cliffs and in trees. Connected slopes and runouts can expose you even when you are not on the steepest pitch.',
    points: ['Recent avalanches, cracking and collapsing are direct warning signs.', 'Identify overhead hazard and where debris could collect.', 'Practice companion rescue with a transceiver, probe and shovel, then take a formal course.'],
    source: 'Avalanche.org — Avalanche Basics and Courses', sourceUrl: 'https://avalanche.org/avalanche-education/', review: 'Editorially reviewed'
  }
].map(lesson => ({ ...lesson, lastReviewed: reviewedOn }));

export const videos = [
  { id: 'r46IPOfeso8', title: 'Know Before You Go', creator: 'Curated · film featured by Avalanche.org', sourceUrl: 'https://www.youtube.com/watch?v=r46IPOfeso8', educationUrl: 'https://avalanche.org/avalanche-education/', prompt: 'Notice how terrain, weather and the group’s decisions interact. Captions are available in the player.', embed: true },
  { id: 'mBZ73eLTxdY', title: 'Avalanche Accident in the Western Uintas', creator: 'Utah Avalanche Center', sourceUrl: 'https://www.youtube.com/watch?v=mBZ73eLTxdY', prompt: 'Look for where the slide starts, the terrain connected to it, and where debris collects.', embed: true }
];

export const dogSpotlight = {
  status: 'credited-feature',
  title: 'Inside Mt. Bachelor’s avalanche dog program',
  homeMountain: 'Mt. Bachelor, Oregon',
  patrolTeam: 'Mt. Bachelor Ski Patrol avalanche dog program',
  story: 'Oregon Field Guide follows working dogs, handlers and a new puppy through mountain travel and burial-search drills. This is credited editorial coverage, not a Powder Chase interview or patrol credential.',
  video: { id: '1AQnKO50Ea0', title: 'Meet the avalanche rescue dogs of Mount Bachelor', creator: 'Oregon Public Broadcasting · Oregon Field Guide', url: 'https://www.youtube.com/watch?v=1AQnKO50Ea0&t=19s' },
  photo: null,
  nominationUrl: null
};

export const reviews = [
  { category: 'Transceivers', title: 'Three-antenna avalanche transceivers', type: 'Buyer’s guide', tested: 'We have not field-tested specific models for this guide.', notTested: 'Range, search-strip performance, battery life and multi-burial handling.', forWhom: 'Riders choosing a current three-antenna unit and committing to regular practice.', tradeoff: 'Interfaces differ; familiarity and partner practice matter more than a feature checklist.', reviewed: reviewedOn, offer: null },
  { category: 'Probes', title: 'Probe length, markings & assembly', type: 'Specs overview', tested: 'No comparative field test has been completed.', notTested: 'Assembly speed with gloves, cable durability and long-term bend resistance.', forWhom: 'Backcountry travelers building a complete companion-rescue kit.', tradeoff: 'Longer probes add some weight but offer more usable depth and snow-depth context.', reviewed: reviewedOn, offer: null },
  { category: 'Shovels', title: 'Metal rescue shovels', type: 'Buyer’s guide', tested: 'No timed excavation test has been completed.', notTested: 'Blade durability, shaft fit and excavation speed in set-up debris.', forWhom: 'Every member of a backcountry group.', tradeoff: 'Larger blades move more snow but can tire the user faster; compact tools pack more easily.', reviewed: reviewedOn, offer: null },
  { category: 'Airbags', title: 'Avalanche airbag systems', type: 'Specs overview', tested: 'We have not deployed or field-tested the systems in this overview.', notTested: 'Deployment reliability, refill logistics, travel handling and pack durability.', forWhom: 'Trained riders evaluating an additional tool—not a substitute for terrain choices or rescue gear.', tradeoff: 'Added weight, cost, maintenance and travel constraints vary by system.', reviewed: reviewedOn, offer: null }
];


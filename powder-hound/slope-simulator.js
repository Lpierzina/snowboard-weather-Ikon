const NO_RELEASE_NOTE = 'No release in this demo does not mean a real slope is safe.';

const stages = {
  hold: ['inspect', 'hold'],
  stop: ['load', 'local-failure', 'short-fracture', 'stopped'],
  release: ['load', 'local-failure', 'propagate', 'release', 'settled']
};

export const slopeScenes = {
  'bonded|none|none': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `These bonded layers hold in this fictional scene; there is no buried weak layer beneath the slab to illustrate this dry-slab mechanism. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Try the Buried weak layer snowpack, then run the demo again.'
  },
  'bonded|fresh|none': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `The fresh surface layer is highlighted, but these bonded layers hold in this fictional scene. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Keep the fresh snowfall and switch the snowpack to a Buried weak layer.'
  },
  'bonded|wind|none': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `The wind-drifted pocket is highlighted, but this specific bonded profile has no buried weak layer beneath the slab. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Keep the wind-drifted pocket and switch the snowpack to a Buried weak layer.'
  },
  'bonded|none|rider': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `The simulated load is highlighted, but these bonded layers hold in this fictional scene. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Keep the simulated rider load and switch to a Buried weak layer.'
  },
  'bonded|fresh|rider': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `Fresh snow and the simulated load are visible, but this specific bonded profile holds. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Switch to a Buried weak layer to compare the same added snow and trigger.'
  },
  'bonded|wind|rider': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `The drift and simulated load are highlighted, but this specific bonded profile holds. Other avalanche mechanisms are outside this lesson. ${NO_RELEASE_NOTE}`,
    tryNext: 'Choose the Slab releases preset to compare an authored weak-layer scene.'
  },
  'weak|none|none': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `A buried weak layer is present, but no new load or added trigger is shown in this scene. This is one authored example, not a stability judgment. ${NO_RELEASE_NOTE}`,
    tryNext: 'Add the scripted wind-drifted pocket and run the demo again.'
  },
  'weak|fresh|none': {
    outcome: 'hold', stages: stages.hold,
    title: 'No release shown',
    explanation: `The scripted fresh snowfall is highlighted, and no release is shown in this particular scene. This does not imply that fresh snowfall cannot trigger a slab. ${NO_RELEASE_NOTE}`,
    tryNext: 'Keep no added trigger, then switch to a wind-drifted pocket.'
  },
  'weak|wind|none': {
    outcome: 'release', stages: stages.release,
    title: 'Slab releases in this demo',
    explanation: 'In this authored wind-loading scene, a local weak-layer failure spreads beneath the cohesive slab. The crown opens only after the fracture travels, and the older base stays in place. Wind loading can matter without a rider trigger, but it does not guarantee a release.',
    tryNext: 'Switch Added snow to Fresh snowfall to compare these two scripted lessons.'
  },
  'weak|none|rider': {
    outcome: 'stop', stages: stages.stop,
    title: 'Crack starts, then stops',
    explanation: 'The simulated load creates a local failure in the buried weak layer. The short fracture stops before spreading beneath the slab, so the slab does not move.',
    tryNext: 'Keep the same snowpack and trigger, then add a wind-drifted pocket.'
  },
  'weak|fresh|rider': {
    outcome: 'stop', stages: stages.stop,
    title: 'Crack starts, then stops',
    explanation: 'In this scripted fresh-snow scene, a local weak-layer failure starts beneath the simulated load, then stops. The slab stays in place; this is not a claim that fresh snowfall cannot trigger a slab.',
    tryNext: 'Keep the same snowpack and trigger, then switch to a wind-drifted pocket.'
  },
  'weak|wind|rider': {
    outcome: 'release', stages: stages.release,
    title: 'Slab releases in this demo',
    explanation: 'The simulated load marks a local weak-layer failure. The crack travels along the buried weak layer; then the crown opens, the cohesive slab moves downslope, and debris settles while the older base remains.',
    tryNext: 'Remove the simulated rider load to compare the authored wind-loading scene.'
  }
};

export const slopePresets = {
  bonded: { snowpack: 'bonded', added: 'none', trigger: 'none' },
  stops: { snowpack: 'weak', added: 'fresh', trigger: 'rider' },
  releases: { snowpack: 'weak', added: 'wind', trigger: 'rider' }
};

const labels = {
  snowpack: { bonded: 'Bonded layers', weak: 'Cohesive slab over a buried weak layer' },
  added: { none: 'None', fresh: 'Fresh snowfall', wind: 'Wind-drifted pocket' },
  trigger: { none: 'No added trigger', rider: 'Simulated rider load' }
};

export function getSlopeScene(settings) {
  return slopeScenes[`${settings.snowpack}|${settings.added}|${settings.trigger}`];
}

function settingsFromForm(form) {
  return Object.fromEntries(new FormData(form));
}

function sameSettings(a, b) {
  return a && b && ['snowpack', 'added', 'trigger'].every(key => a[key] === b[key]);
}

const settingKeys = ['snowpack', 'added', 'trigger'];

const stageDetails = {
  inspect: { label: 'Conditions shown', caption: 'The selected surface and snowpack are highlighted.' },
  'wind-load': { label: 'Wind load builds', caption: 'The tapered wind-loaded pocket adds weight above the slab.' },
  load: { label: 'Load applied', caption: 'The simulated rider load reaches the snowpack at the marked point.' },
  'local-failure': { label: 'Weak layer fractures', caption: 'A local fracture appears in the buried weak layer.' },
  'short-fracture': { label: 'Local fracture', caption: 'A short fracture starts beneath the marked load.' },
  stopped: { label: 'Crack stops', caption: 'The crack arrests and the slab stays in place.' },
  propagate: { label: 'Crack spreads', caption: 'The buried fracture travels along the weak layer before the crown opens.' },
  release: { label: 'Slab releases', caption: 'The slab moves as one piece, breaks into chunks, and leaves a settling powder plume.' },
  hold: { label: 'No release', caption: 'No slab movement is shown in this fictional demo.' }
};

function getPlaybackStages(settings, scene) {
  if (scene.outcome === 'release') {
    return [
      settings.trigger === 'rider' ? 'load' : 'wind-load',
      'local-failure',
      'propagate',
      'release'
    ];
  }
  if (scene.outcome === 'stop') return ['load', 'short-fracture', 'stopped'];
  return [settings.trigger === 'rider' ? 'load' : 'inspect', 'hold'];
}

function comparisonSuggestion(settings) {
  return settings.added === 'wind'
    ? { added: 'none', label: 'Try without the wind drift' }
    : { added: 'wind', label: 'Try with a wind-loaded pocket' };
}

export function setupSlopeSimulator() {
  const root = document.querySelector('[data-slope-simulator]');
  if (!root) return;

  const form = root.querySelector('.slope-controls');
  const terrain = root.querySelector('.slope-terrain');
  const runButton = root.querySelector('[data-action="run"]');
  const replayButton = root.querySelector('[data-action="replay"]');
  const resetButton = root.querySelector('[data-action="reset"]');
  const nextButton = root.querySelector('[data-action="next"]');
  const pauseButton = root.querySelector('[data-action="pause"]');
  const compareButton = root.querySelector('[data-action="compare"]');
  const result = root.querySelector('.slope-result');
  const comparison = root.querySelector('.run-comparison');
  const status = root.querySelector('.slope-status');
  const stageStrip = root.querySelector('.stage-strip');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaults = { ...slopePresets.bonded };
  let timerId = null;
  let playbackId = 0;
  let activeRun = null;
  let lastCompleted = null;
  let previousRun = null;

  const stopPlayback = () => {
    playbackId += 1;
    clearTimeout(timerId);
    timerId = null;
    activeRun = null;
    runButton.hidden = false;
    pauseButton.hidden = true;
    nextButton.hidden = true;
  };

  const setStage = (stage, index = -1) => {
    terrain.dataset.stage = stage || 'idle';
    const detail = stageDetails[stage];
    root.querySelector('.stage-label').textContent = detail?.caption || 'Ready to run';
    [...stageStrip.children].forEach((item, itemIndex) => {
      item.classList.toggle('is-active', itemIndex === index);
      item.classList.toggle('is-complete', itemIndex < index);
      if (itemIndex === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
  };

  const renderStageStrip = stages => {
    stageStrip.style.setProperty('--stage-count', stages.length);
    stageStrip.innerHTML = stages.map((stage, index) =>
      `<li data-stage-item="${stage}"><span>${index + 1}</span>${stageDetails[stage].label}</li>`
    ).join('');
  };

  const updateIllustration = settings => {
    terrain.dataset.snowpack = settings.snowpack;
    terrain.dataset.added = settings.added;
    terrain.dataset.trigger = settings.trigger;
    renderStageStrip(getPlaybackStages(settings, getSlopeScene(settings)));
    setStage('idle');
  };

  const clearDisplayedResult = ({ preserveHistory = true } = {}) => {
    stopPlayback();
    result.hidden = true;
    result.innerHTML = '';
    replayButton.hidden = true;
    compareButton.hidden = true;
    comparison.hidden = true;
    comparison.innerHTML = '';
    status.textContent = '';
    if (!preserveHistory) {
      lastCompleted = null;
      previousRun = null;
    }
  };

  const renderComparison = current => {
    if (!previousRun || sameSettings(previousRun.settings, current.settings)) return;
    const rows = settingKeys.map(key => {
      const changed = previousRun.settings[key] !== current.settings[key];
      const heading = key === 'added' ? 'Added snow' : key[0].toUpperCase() + key.slice(1);
      return `<tr class="${changed ? 'changed' : ''}"><th scope="row">${heading}${changed ? '<em>Changed</em>' : ''}</th><td>${labels[key][previousRun.settings[key]]}</td><td>${labels[key][current.settings[key]]}</td></tr>`;
    }).join('');
    comparison.innerHTML = `<div class="kicker">Completed demo comparison</div><h3>Previous run / Current run</h3><div class="comparison-table-wrap"><table><thead><tr><th>Setting</th><th>Previous run</th><th>Current run</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">Result</th><td>${previousRun.scene.title}</td><td>${current.scene.title}</td></tr></tfoot></table></div>`;
    comparison.hidden = false;
  };

  const completeRun = run => {
    if (!activeRun || run.id !== activeRun.id) return;
    clearTimeout(timerId);
    timerId = null;
    activeRun = null;
    runButton.hidden = true;
    pauseButton.hidden = true;
    nextButton.hidden = true;
    result.innerHTML = `<div class="result-tag result-${run.scene.outcome}">${run.scene.title}</div><p>${run.scene.explanation}</p><div class="result-links"><a href="#forecasts">Check your official avalanche forecast</a><a href="https://avalanche.org/avalanche-courses/" target="_blank" rel="noopener">Find formal training ↗</a><a href="https://avalanche.org/avalanche-encyclopedia/avalanche/avalanche-release/slab-avalanche-release/" target="_blank" rel="noopener">How slab release works ↗</a></div>`;
    result.hidden = false;
    replayButton.hidden = false;
    if (lastCompleted && !sameSettings(lastCompleted.settings, run.settings)) {
      previousRun = lastCompleted;
    }
    lastCompleted = run;
    if (previousRun && !sameSettings(previousRun.settings, run.settings)) {
      compareButton.hidden = true;
      renderComparison(run);
    } else {
      const suggestion = comparisonSuggestion(run.settings);
      compareButton.textContent = suggestion.label;
      compareButton.dataset.added = suggestion.added;
      compareButton.hidden = false;
    }
    status.textContent = `${run.scene.title}. ${run.scene.explanation}`;
  };

  const stageDuration = stage => ({
    'local-failure': 2400,
    'short-fracture': 2200,
    propagate: 2400,
    release: 3600
  }[stage] || 2200);

  const scheduleNext = run => {
    clearTimeout(timerId);
    if (reducedMotion || run.paused) return;
    const stage = run.stages[run.index];
    timerId = setTimeout(() => {
      if (!activeRun || activeRun.id !== run.id) return;
      if (run.index === run.stages.length - 1) completeRun(run);
      else showStage(run, run.index + 1);
    }, stageDuration(stage));
  };

  const showStage = (run, index) => {
    if (!activeRun || run.id !== activeRun.id) return;
    run.index = index;
    setStage(run.stages[index], index);
    nextButton.textContent = index === run.stages.length - 1 ? 'Show result' : 'Step through';
    status.textContent = `${stageDetails[run.stages[index]].label}. ${stageDetails[run.stages[index]].caption}`;
    scheduleNext(run);
  };

  const runDemo = settings => {
    stopPlayback();
    result.hidden = true;
    result.innerHTML = '';
    replayButton.hidden = true;
    compareButton.hidden = true;
    comparison.hidden = true;
    status.textContent = '';
    const scene = getSlopeScene(settings);
    const run = {
      id: playbackId,
      settings: { ...settings },
      scene,
      stages: getPlaybackStages(settings, scene),
      index: 0,
      paused: false
    };
    activeRun = run;
    runButton.hidden = true;
    pauseButton.hidden = reducedMotion;
    pauseButton.textContent = 'Pause';
    nextButton.hidden = false;
    renderStageStrip(run.stages);
    showStage(run, 0);
  };

  const applySettings = (settings, options) => {
    Object.entries(settings).forEach(([name, value]) => {
      form.elements[name].value = value;
    });
    clearDisplayedResult(options);
    updateIllustration(settings);
  };

  form.addEventListener('change', () => {
    clearDisplayedResult();
    updateIllustration(settingsFromForm(form));
    root.querySelectorAll('[data-preset]').forEach(button => button.setAttribute('aria-pressed', 'false'));
  });

  root.querySelector('.preset-list').addEventListener('click', event => {
    const button = event.target.closest('[data-preset]');
    if (!button) return;
    applySettings(slopePresets[button.dataset.preset]);
    root.querySelectorAll('[data-preset]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  });

  runButton.addEventListener('click', () => runDemo(settingsFromForm(form)));
  replayButton.addEventListener('click', () => runDemo(lastCompleted?.settings || settingsFromForm(form)));
  resetButton.addEventListener('click', () => {
    applySettings(defaults, { preserveHistory: false });
    root.querySelectorAll('[data-preset]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preset === 'bonded')));
  });
  nextButton.addEventListener('click', () => {
    if (!activeRun) return;
    if (activeRun.index === activeRun.stages.length - 1) completeRun(activeRun);
    else showStage(activeRun, activeRun.index + 1);
  });
  pauseButton.addEventListener('click', () => {
    if (!activeRun) return;
    activeRun.paused = !activeRun.paused;
    pauseButton.textContent = activeRun.paused ? 'Resume' : 'Pause';
    if (activeRun.paused) clearTimeout(timerId);
    else scheduleNext(activeRun);
  });
  compareButton.addEventListener('click', () => {
    if (!lastCompleted) return;
    const nextSettings = { ...lastCompleted.settings, added: compareButton.dataset.added };
    applySettings(nextSettings);
    root.querySelectorAll('[data-preset]').forEach(button => button.setAttribute('aria-pressed', 'false'));
  });

  updateIllustration(defaults);
}

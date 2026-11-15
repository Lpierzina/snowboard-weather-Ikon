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

export function setupSlopeSimulator() {
  const root = document.querySelector('[data-slope-simulator]');
  if (!root) return;

  const form = root.querySelector('.slope-controls');
  const terrain = root.querySelector('.slope-terrain');
  const runButton = root.querySelector('[data-action="run"]');
  const replayButton = root.querySelector('[data-action="replay"]');
  const resetButton = root.querySelector('[data-action="reset"]');
  const nextButton = root.querySelector('[data-action="next"]');
  const result = root.querySelector('.slope-result');
  const status = root.querySelector('.slope-status');
  const previousToggle = root.querySelector('[data-action="previous"]');
  const previousPanel = root.querySelector('.previous-run');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaults = { ...slopePresets.bonded };
  let timerIds = [];
  let playbackId = 0;
  let activeRun = null;
  let lastCompleted = null;
  let previousRun = null;
  let stageIndex = -1;

  const clearTimers = () => {
    playbackId += 1;
    timerIds.forEach(clearTimeout);
    timerIds = [];
    activeRun = null;
    stageIndex = -1;
    runButton.disabled = false;
    nextButton.hidden = true;
  };

  const setStage = stage => {
    terrain.dataset.stage = stage || 'idle';
    root.querySelector('.stage-label').textContent = {
      idle: 'Ready to run',
      inspect: 'Inspecting the selected features',
      hold: 'The layers hold in this example',
      load: 'Load reaches the slab',
      'local-failure': 'Local weak-layer failure',
      'short-fracture': 'A short crack forms',
      stopped: 'The crack stops; the slab stays in place',
      propagate: 'The fracture travels along the weak layer',
      release: 'The crown opens and the slab moves',
      settled: 'Debris settles; the older base stays in place'
    }[stage || 'idle'];
  };

  const updateIllustration = settings => {
    terrain.dataset.snowpack = settings.snowpack;
    terrain.dataset.added = settings.added;
    terrain.dataset.trigger = settings.trigger;
    setStage('idle');
  };

  const clearDisplayedResult = () => {
    clearTimers();
    result.hidden = true;
    replayButton.hidden = true;
    previousToggle.hidden = true;
    previousToggle.setAttribute('aria-expanded', 'false');
    previousPanel.hidden = true;
    status.textContent = '';
  };

  const renderPrevious = current => {
    if (!previousRun || sameSettings(previousRun.settings, current.settings)) {
      previousToggle.hidden = true;
      previousPanel.hidden = true;
      return;
    }
    const rows = ['snowpack', 'added', 'trigger'].map(key => {
      const changed = previousRun.settings[key] !== current.settings[key];
      return `<li class="${changed ? 'changed' : ''}"><span>${key === 'added' ? 'Added snow' : key[0].toUpperCase() + key.slice(1)}</span><strong>${labels[key][previousRun.settings[key]]}</strong>${changed ? '<em>Changed</em>' : ''}</li>`;
    }).join('');
    previousPanel.innerHTML = `<div class="kicker">Previous completed run</div><ul>${rows}</ul><p><strong>${previousRun.scene.title}.</strong> ${previousRun.scene.explanation}</p>`;
    previousToggle.hidden = false;
  };

  const completeRun = run => {
    if (!activeRun || run.id !== activeRun.id) return;
    activeRun = null;
    runButton.disabled = false;
    nextButton.hidden = true;
    result.innerHTML = `<div class="result-tag result-${run.scene.outcome}">${run.scene.title}</div><p>${run.scene.explanation}</p><p><strong>Try next:</strong> ${run.scene.tryNext}</p><div class="result-links"><a href="#forecasts">Check your official avalanche forecast</a><a href="https://avalanche.org/avalanche-courses/" target="_blank" rel="noopener">Find formal training ↗</a><a href="https://avalanche.org/avalanche-encyclopedia/avalanche/avalanche-release/slab-avalanche-release/" target="_blank" rel="noopener">How slab release works ↗</a></div>`;
    result.hidden = false;
    replayButton.hidden = false;
    if (lastCompleted && !sameSettings(lastCompleted.settings, run.settings)) previousRun = lastCompleted;
    lastCompleted = run;
    renderPrevious(run);
    status.textContent = `${run.scene.title}. ${run.scene.explanation}`;
  };

  const showStage = run => {
    if (!activeRun || run.id !== activeRun.id) return;
    stageIndex += 1;
    setStage(run.scene.stages[stageIndex]);
    if (stageIndex === run.scene.stages.length - 1) {
      if (reducedMotion) {
        nextButton.textContent = 'Show result';
      } else {
        timerIds.push(setTimeout(() => completeRun(run), 650));
      }
    } else if (reducedMotion) {
      nextButton.textContent = 'Next stage';
    }
  };

  const runDemo = settings => {
    clearTimers();
    result.hidden = true;
    replayButton.hidden = true;
    previousToggle.hidden = true;
    previousPanel.hidden = true;
    status.textContent = '';
    const scene = getSlopeScene(settings);
    const run = { id: playbackId, settings: { ...settings }, scene };
    activeRun = run;
    runButton.disabled = true;
    if (reducedMotion) {
      nextButton.hidden = false;
      showStage(run);
      return;
    }
    const stageInterval = scene.stages.length === 2 ? 2400 : 800;
    scene.stages.forEach((stage, index) => {
      timerIds.push(setTimeout(() => {
        if (!activeRun || run.id !== activeRun.id) return;
        stageIndex = index;
        setStage(stage);
        if (index === scene.stages.length - 1) timerIds.push(setTimeout(() => completeRun(run), 650));
      }, index * stageInterval));
    });
  };

  const applySettings = settings => {
    Object.entries(settings).forEach(([name, value]) => {
      form.elements[name].value = value;
    });
    clearDisplayedResult();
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
    lastCompleted = null;
    previousRun = null;
    applySettings(defaults);
    root.querySelectorAll('[data-preset]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preset === 'bonded')));
  });
  nextButton.addEventListener('click', () => {
    if (!activeRun) return;
    if (stageIndex === activeRun.scene.stages.length - 1) completeRun(activeRun);
    else showStage(activeRun);
  });
  previousToggle.addEventListener('click', () => {
    const open = previousToggle.getAttribute('aria-expanded') !== 'true';
    previousToggle.setAttribute('aria-expanded', String(open));
    previousPanel.hidden = !open;
  });

  updateIllustration(defaults);
}

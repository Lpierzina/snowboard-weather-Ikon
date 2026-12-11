// The debrief. Every score line, connection and suggestion here is computed
// from `facts`: the record of what the player actually did and what actually
// happened. There are no hidden bonuses and no canned verdicts. Where a number
// compares against the road not taken, it comes from the same route network
// the snowcat drives on.

import { CAT_BASE_NODE, CAT_STAGED_NODE, EVAC, catRouteLength } from './evacuation';
import type { ManagedZoneId } from './resort';
import { MANAGED_ZONE_IDS, NODE_NAMES, ZONES } from './resort';
import { HAZARD_LABELS, bandLabel } from './snowpack';
import { SEARCH_RADIUS_BLIND, SEARCH_RADIUS_INTEL } from './dispatch';
import type { Debrief, Facts, MissionState, ScoreCard, ScoreLine } from './types';
import { metresText } from './units';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 1 at or below `best`, 0 at or above `worst`, straight line between. */
const ramp = (value: number, best: number, worst: number): number => clamp01((worst - value) / (worst - best));

export function clockText(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const metres = (value: number): string => metresText(value, 10);

function card(key: ScoreCard['key'], label: string, lines: ScoreLine[]): ScoreCard {
  const points = lines.reduce((sum, l) => sum + l.points, 0);
  const max = lines.reduce((sum, l) => sum + l.max, 0);
  return { key, label, score: max > 0 ? Math.round((points / max) * 100) : 0, lines };
}

function preparedness(state: MissionState): ScoreCard {
  const f = state.facts;
  const lines: ScoreLine[] = [];
  const total = state.briefing.budgetTotal;
  lines.push({
    text: `Used ${f.budgetUsed} of ${total} min of recon time${f.catStaged ? ' (20 of them staging the snowcat)' : ''}.`,
    points: Math.round(40 * clamp01(f.budgetUsed / total)),
    max: 40,
  });
  for (const id of MANAGED_ZONE_IDS) {
    const z = state.zones[id];
    const firstAction = f.mitigations.find((m) => m.zoneId === id);
    const boardWasEnough = z.initialBand.confidence !== 'uncertain';
    const informed = firstAction ? firstAction.informed : z.inspected;
    let text: string;
    let points = 20;
    if (informed) text = `${ZONES[id].name}: looked at before you committed.`;
    else if (boardWasEnough && !firstAction) text = `${ZONES[id].name}: the storm board alone narrowed it to ${bandLabel(z.initialBand)}.`;
    else {
      points = 0;
      text = firstAction
        ? `${ZONES[id].name}: control work ordered with no observation of your own.`
        : `${ZONES[id].name}: the board said ${bandLabel(z.initialBand)} and nobody looked closer.`;
    }
    lines.push({ text, points, max: 20 });
  }
  return card('preparedness', 'Preparedness', lines);
}

function zoneDecision(state: MissionState, id: ManagedZoneId): ScoreLine {
  const f = state.facts;
  const z = state.zones[id];
  const name = ZONES[id].name;
  const outcome = f.zoneOutcome[id];
  const natural = f.naturalReleases.find((n) => n.zoneId === id);
  const actions = f.mitigations.filter((m) => m.zoneId === id);
  const max = 34;
  const line = (share: number, text: string): ScoreLine => ({ text, points: Math.round(max * share), max });

  if (natural) {
    if (natural.status === 'open') {
      return natural.guestsCaught > 0
        ? line(0, `${name} was open when it released in the storm pulse. ${natural.guestsCaught} guest${natural.guestsCaught === 1 ? ' was' : 's were'} caught on the surface.`)
        : line(0.2, `${name} was open when it released in the storm pulse. Nobody was in the path, by luck.`);
    }
    return line(1, `${name} released on its own while closed and empty. The closure held.`);
  }
  if (actions.some((a) => a.released)) {
    const rechecked = f.rechecks.some((r) => r.zoneId === id && r.at >= (actions.find((a) => a.released)?.at ?? 0));
    return rechecked
      ? line(1, `${name}: control work released it, and it was rechecked before anyone called it done.`)
      : line(0.85, `${name}: control work released it. It stayed closed with the recheck still owed.`);
  }
  if (actions.length > 0) {
    const tool = actions[0].tool === 'ridge-cannon' ? 'Ridge Cannon' : 'Patrol Charge';
    const was = outcome ? HAZARD_LABELS[outcome.categoryAtStart as 0 | 1 | 2 | 3] : 'lower than feared';
    return line(0.45, `${name}: ${tool} got no result because the slope was ${was}. Control work that was not needed earns nothing.`);
  }
  if (!outcome) return line(0.5, `${name}: no outcome recorded.`);
  if (outcome.statusAtPulse === 'open') {
    return outcome.categoryAtPulse <= 1
      ? line(1, `${name} stayed open and was ${HAZARD_LABELS[outcome.categoryAtPulse as 0 | 1]}. Guests kept the terrain.`)
      : line(0.6, `${name} stayed open at ${HAZARD_LABELS[outcome.categoryAtPulse as 2 | 3]}. It held today.`);
  }
  if (outcome.categoryAtPulse >= 2) return line(1, `${name} stayed closed with ${HAZARD_LABELS[outcome.categoryAtPulse as 2 | 3]} hazard. Right call.`);
  if (z.inspected && z.estimate.max <= 1) {
    return line(0.85, `${name} stayed closed although your own observation said ${bandLabel(z.estimate)}. A valid call that cost guests the terrain.`);
  }
  return line(1, `${name} stayed closed under uncertainty (${bandLabel(z.estimate)}). A valid call.`);
}

function decisions(state: MissionState): ScoreCard {
  return card('decisions', 'Decision quality', MANAGED_ZONE_IDS.map((id) => zoneDecision(state, id)));
}

function crewSafety(state: MissionState): ScoreCard {
  const f = state.facts;
  const lines: ScoreLine[] = [];
  const entries = f.restricted.length;
  lines.push({
    text:
      entries === 0
        ? 'No one on the crew entered closed, unverified or out-of-bounds terrain.'
        : `Entered restricted terrain ${entries} time${entries === 1 ? '' : 's'}: ${[...new Set(f.restricted.map((r) => ZONES[r.zoneId].name))].join(', ')}.`,
    points: Math.max(0, 60 - 25 * entries),
    max: 60,
  });
  lines.push({
    text: f.restrictedSeconds < 0.5 ? 'No time exposed in restricted terrain.' : `${Math.round(f.restrictedSeconds)} s exposed in restricted terrain.`,
    points: Math.round(25 * ramp(f.restrictedSeconds, 0, 20)),
    max: 25,
  });
  lines.push({
    text:
      f.crewInRelease.length === 0
        ? 'Nobody on the crew was standing in a zone when it released.'
        : `Crew in ${f.crewInRelease.map((c) => ZONES[c.zoneId].name).join(', ')} when it released.`,
    points: f.crewInRelease.length === 0 ? 15 : 0,
    max: 15,
  });
  return card('crew', 'Crew safety', lines);
}

function rescue(state: MissionState): ScoreCard {
  const f = state.facts;
  const lines: ScoreLine[] = [];
  const people = Math.max(1, f.peopleCount);
  const extra = people - 1;
  // With more than one person the clock runs to the last of them, and each extra search line earns its own allowance.
  const burial = (f.excavatedAt ?? 0) - (f.dispatchAt ?? 0);
  lines.push({
    text: people === 1 ? `Guest out of the snow ${clockText(burial)} after dispatch.` : `All ${people} out of the snow ${clockText(burial)} after dispatch.`,
    points: Math.round(15 + 45 * ramp(burial, 100 + 70 * extra, 300 + 110 * extra)),
    max: 60,
  });
  let teamwork: ScoreLine;
  if (people > 1) {
    const byMoxie = f.rescues.filter((r) => r.locatedBy === 'moxie').length;
    const resumed = f.moxieResumes > 0 ? ` She ranged out again on her own ${f.moxieResumes} time${f.moxieResumes === 1 ? '' : 's'}.` : '';
    teamwork = {
      text: `Moxie located ${byMoxie} of ${people}; the Echo Probe confirmed every one, ${f.pings} pings in all.${resumed}`,
      points: Math.round(8 + (12 * byMoxie) / people),
      max: 20,
    };
  } else if (f.moxieAlertAt !== null && f.strikeInsideAlert) {
    const sent = f.moxieSends ? ` after ${f.moxieSends} send${f.moxieSends === 1 ? '' : 's'}` : '';
    teamwork = { text: `Moxie alerted${sent}; the Echo Probe confirmed inside her area in ${f.pings} ping${f.pings === 1 ? '' : 's'}.`, points: 20, max: 20 };
  } else if (f.moxieAlertAt !== null) {
    teamwork = { text: `Moxie alerted, but the strike came outside her area after ${f.pings} pings.`, points: 12, max: 20 };
  } else {
    teamwork = { text: `Found by manual Echo Probe search alone: ${f.pings} pings. Slower, and it worked.`, points: 8, max: 20 };
  }
  lines.push(teamwork);
  const settled = f.rescues.filter((r) => r.stabilizedAt !== null);
  const settle = settled.length > 0 ? settled.reduce((sum, r) => sum + ((r.stabilizedAt as number) - r.excavatedAt), 0) / settled.length : (f.stabilizedAt ?? 0) - (f.excavatedAt ?? 0);
  lines.push({
    text: people === 1 ? `Stabilised ${clockText(settle)} after excavation.` : `Each stabilised ${clockText(settle)} after excavation, on average.`,
    points: Math.round(5 + 15 * ramp(settle, 10, 40)),
    max: 20,
  });
  return card('rescue', 'Rescue', lines);
}

function delivery(state: MissionState): ScoreCard {
  const f = state.facts;
  const vitality = f.vitalityAtDelivery ?? 0;
  const evac = (f.deliveredAt ?? 0) - (f.stabilizedAt ?? 0);
  const where = f.evacMode === 'helicopter' ? 'at the helicopter handoff' : 'at the Base Aid Station';
  const lines: ScoreLine[] = [
    {
      text: `Patient ${state.patient?.condition.toLowerCase() ?? 'unknown'} ${where} (reserve ${Math.round(vitality)} of 100).`,
      points: Math.round(60 * clamp01((vitality - 10) / 70)),
      max: 60,
    },
    {
      text: `Packaged to delivered in ${clockText(evac)} by ${f.evacMode === 'helicopter' ? 'helicopter' : f.evacMode === 'snowcat' ? 'snowcat' : 'hand-towed sled'}.`,
      points: Math.round(8 + 32 * ramp(evac, 70, 220)),
      max: 40,
    },
  ];
  return card('delivery', 'Patient delivery', lines);
}

function snowcatConnection(f: Facts): { cause: string; effect: string } {
  const baseLength = catRouteLength(CAT_BASE_NODE);
  const stagedLength = catRouteLength(CAT_STAGED_NODE);
  const estimate = (len: number): string => clockText(len / EVAC.catClimbSpeed);
  const cause = f.catStaged
    ? 'Briefing: you spent 20 min of recon time staging the snowcat at Timberline Cache.'
    : 'Briefing: you left the snowcat at Base Lodge and kept 20 min for observations.';
  const otherName = f.catStaged ? NODE_NAMES[CAT_BASE_NODE] : NODE_NAMES[CAT_STAGED_NODE];
  const otherLength = f.catStaged ? baseLength : stagedLength;
  const evac = clockText((f.deliveredAt ?? 0) - (f.stabilizedAt ?? 0));

  if (f.evacMode === 'helicopter') {
    return {
      cause,
      effect: `The helicopter was flying, so the handoff happened at Bench Landing Zone ${evac} after packaging. Where the snowcat sat did not change this delivery${f.catStaged ? ', and the 20 min it cost bought nothing on this seed' : ''}.`,
    };
  }

  if (f.evacMode === 'snowcat' && f.cat.calledAt !== null && f.cat.arrivedAt !== null) {
    const took = f.cat.arrivedAt - f.cat.calledAt;
    const atBench = f.cat.patientAtPickupAt;
    let wait = '';
    if (atBench !== null && f.cat.arrivedAt <= atBench) {
      wait = ` It was already waiting when you towed the sled in, with ${clockText(atBench - f.cat.arrivedAt)} to spare.`;
    } else if (atBench !== null) {
      wait = ` You got the sled to Bowl Bench first, and the patient waited ${clockText(f.cat.arrivedAt - atBench)} in the open for it.`;
    }
    return {
      cause,
      effect: `Called from ${NODE_NAMES[f.cat.from ?? CAT_BASE_NODE]}, the cat climbed ${metres(f.cat.routeLength)} and reached Bowl Bench ${clockText(took)} after your call.${wait} From ${otherName} the same call is ${metres(otherLength)}, about ${estimate(otherLength)}. Packaged to delivered: ${evac}.`,
    };
  }

  if (f.evacMode === 'snowcat') {
    return {
      cause,
      effect: `You never called it. You towed the sled ${metres(f.towDistance)} to the cat at ${f.cat.loadedWhere ?? 'its parking spot'} and drove down from there. Packaged to delivered: ${evac}.`,
    };
  }

  const called = f.cat.calledAt !== null ? `The cat was called from ${NODE_NAMES[f.cat.from ?? CAT_BASE_NODE]} (${metres(f.cat.routeLength)} to climb) but never loaded.` : 'The cat was never called.';
  return {
    cause,
    effect: `${called} You towed the sled ${metres(f.towDistance)} by hand to the Aid Station. Packaged to delivered: ${evac}. A cat at Bowl Bench is ${metres(stagedLength)} away when staged, ${metres(baseLength)} when it starts at Base Lodge.`,
  };
}

function reconConnections(state: MissionState): { cause: string; effect: string }[] {
  const f = state.facts;
  const out: { cause: string; effect: string }[] = [];
  for (const id of MANAGED_ZONE_IDS) {
    const name = ZONES[id].name;
    const looks = f.recon.filter((r) => r.zoneId === id);
    const actions = f.mitigations.filter((m) => m.zoneId === id);
    const natural = f.naturalReleases.find((n) => n.zoneId === id);
    const lookText = looks.length > 0 ? `Briefing: ${looks.map((l) => (l.kind === 'field' ? 'field site' : 'drone flight')).join(' and ')} at ${name}.` : `Briefing: no look at ${name}.`;
    if (actions.length > 0) {
      const a = actions[0];
      const tool = a.tool === 'ridge-cannon' ? 'Ridge Cannon' : 'Patrol Charge';
      out.push({
        cause: lookText,
        effect: a.informed
          ? `You ordered the ${tool} knowing the estimate was ${bandLabel(a.bandAtAction)}: ${a.released ? 'it released' : 'no result'}.`
          : `You ordered the ${tool} on an estimate of ${bandLabel(a.bandAtAction)} with nothing of your own to go on: ${a.released ? 'it released' : 'no result, and a limited tool was spent'}.`,
      });
    } else if (natural) {
      out.push({
        cause: `${lookText} ${natural.status === 'open' ? 'It was left open.' : 'You closed it.'}`,
        effect:
          natural.status === 'open'
            ? `It released in the storm pulse while open${natural.guestsCaught > 0 ? ` with ${natural.guestsCaught} guest${natural.guestsCaught === 1 ? '' : 's'} in it` : ''}.`
            : 'It released in the storm pulse with nobody in it. Keeping it closed was the whole plan, and it worked.',
      });
    }
  }
  return out.slice(0, 2);
}

function responseConnection(f: Facts): { cause: string; effect: string } | null {
  if (f.dispatchAt === null || f.response.arrivedAt === null) return null;
  const status = f.northBowlStatusAtDispatch;
  const cleared = status === 'open' || status === 'rechecked';
  const took = clockText(f.response.arrivedAt - f.dispatchAt);
  const entry = f.response.entry === 'rope-gate' ? 'Rope Gate off Bowl Traverse' : f.response.entry === 'toe' ? 'Hourglass Toe off Toe Trail' : 'an off-route line';
  const during = f.restricted.filter((r) => r.phase === 'incident' || r.phase === 'evacuation').length;
  const cause = cleared
    ? `Opening: North Bowl was ${status === 'rechecked' ? 'rechecked' : 'open'} when dispatch called, so Bowl Traverse was cleared for crew.`
    : `Opening: North Bowl was still ${status === 'needs-recheck' ? 'waiting on a recheck' : 'closed and unverified'} when dispatch called, so Bowl Traverse was restricted.`;
  let effect = `You reached the debris ${took} after dispatch by ${entry}, ${metres(f.response.distance)} travelled.`;
  if (!cleared && during > 0) effect += ` That line cut through restricted terrain ${during} time${during === 1 ? '' : 's'}: faster, and logged against crew safety.`;
  else if (!cleared) effect += ' The longer crew-safe line was the price of leaving the bowl unverified.';
  return { cause, effect };
}

function benchWait(f: Facts): string {
  const atBench = f.cat.patientAtPickupAt;
  if (f.evacMode !== 'snowcat' || atBench === null || f.cat.arrivedAt === null || f.cat.arrivedAt <= atBench) return '';
  return `Your patient waited ${clockText(f.cat.arrivedAt - atBench)} on the open sled at Bowl Bench. `;
}

function pickSuggestion(state: MissionState): { title: string; text: string } {
  const f = state.facts;
  const options: { impact: number; title: string; text: string }[] = [];
  const baseLength = catRouteLength(CAT_BASE_NODE);
  const stagedLength = catRouteLength(CAT_STAGED_NODE);
  const estimate = (len: number): string => clockText(len / EVAC.catClimbSpeed);

  const caught = f.naturalReleases.find((n) => n.status === 'open');
  if (caught) {
    options.push({
      impact: 90,
      title: `Close ${ZONES[caught.zoneId].name} before first chair`,
      text: `It released in the storm pulse while open. Close it during the briefing, then decide whether it is worth control work or should simply stay shut.`,
    });
  }

  if (f.evacMode !== 'helicopter' && f.catStaged === false && !f.heliFlyable) {
    options.push({
      impact: 70,
      title: 'Stage the snowcat at Timberline Cache',
      text: `${benchWait(f)}The helicopter never flew on this seed. From Base Lodge the cat has ${metres(baseLength)} to climb to Bowl Bench (about ${estimate(baseLength)}); from Timberline Cache it is ${metres(stagedLength)} (about ${estimate(stagedLength)}). It costs 20 min of recon time, so decide which observation you can live without.`,
    });
  }

  const duringRescue = f.restricted.filter((r) => r.phase === 'incident' || r.phase === 'evacuation');
  if (duringRescue.length > 0) {
    options.push({
      impact: 60,
      title: 'Keep the crew out of unverified terrain',
      text: `You crossed ${ZONES[duringRescue[0].zoneId].name} while it was restricted. Either take Toe Trail from Bowl Bench, or get North Bowl mitigated and rechecked during opening so Bowl Traverse is cleared before dispatch calls.`,
    });
  }

  const blind = f.mitigations.find((m) => !m.informed && !m.released);
  if (blind) {
    options.push({
      impact: 50,
      title: `Look at ${ZONES[blind.zoneId].name} before spending control work`,
      text: `The ${blind.tool === 'ridge-cannon' ? 'Ridge Cannon' : 'Patrol Charge'} got no result there. A field site in the briefing, or an inspection from its control point, would have shown the slope did not need it.`,
    });
  }

  if (f.moxieSends === 0 && f.moxieAlertAt === null) {
    options.push({
      impact: 45,
      title: 'Let Moxie narrow the search first',
      text: `You found the guest with ${f.pings} probe pings and no dog alert. Send Moxie into the search area or play as her to investigate it: her alert area is ${metresText(170, 5)} across, against a ${f.searchRadius * 2} m search circle.`,
    });
  }

  if (!f.intel) {
    options.push({
      impact: 30,
      title: 'Fly the drone along the Hourglass rope line',
      text: `The storm board warned that people were ducking the rope. A 10 min drone flight over Hourglass in the briefing gives dispatch a terrain photo, and the first search area opens at ${SEARCH_RADIUS_INTEL} m instead of ${SEARCH_RADIUS_BLIND} m.`,
    });
  }

  if (f.evacMode === 'helicopter' && f.catStaged) {
    options.push({
      impact: 35,
      title: 'On this seed, keep the recon time instead',
      text: 'The helicopter flew, so the staged snowcat was never needed. Leave it at Base Lodge and spend those 20 min on a field site at the zone you were least sure of.',
    });
  }

  if (f.evacMode === 'sled' && f.cat.calledAt === null) {
    options.push({
      impact: 40,
      title: 'Call the snowcat as soon as the probe strikes',
      text: 'Ines rolls the moment a location is confirmed. Press 7 on the strike, before you start digging, and the cat climbs while you work.',
    });
  }

  options.push({
    impact: 10,
    title: 'Flip the snowcat decision and compare',
    text: `Play the same seed and make the other snowcat choice, changing nothing else. The debrief will show the climb distance and the packaged-to-delivered time side by side with this run: ${clockText((f.deliveredAt ?? 0) - (f.stabilizedAt ?? 0))}.`,
  });

  options.sort((a, b) => b.impact - a.impact);
  return { title: options[0].title, text: options[0].text };
}

export function buildDebrief(state: MissionState): Debrief {
  const f = state.facts;
  const scores = [preparedness(state), decisions(state), crewSafety(state), rescue(state), delivery(state)];
  const total = Math.round(scores.reduce((sum, s) => sum + s.score, 0) / scores.length);
  const rank = total >= 88 ? 'Mountain Captain' : total >= 74 ? 'Patrol Lead' : total >= 58 ? 'Senior Patroller' : 'Trail Hand';

  const connections: { cause: string; effect: string }[] = [snowcatConnection(f)];
  const response = responseConnection(f);
  if (response) connections.push(response);
  connections.push(...reconConnections(state));
  if (f.intel) {
    connections.push({
      cause: 'Briefing: drone flight along the Hourglass rope line (10 min).',
      effect: `Dispatch opened with a ${metresText(f.searchRadius)} search area instead of ${metresText(SEARCH_RADIUS_BLIND)}.`,
    });
  }
  if (f.tomasFrom) {
    const reached = f.tomasArrivedAt !== null && f.excavatedAt !== null && f.tomasArrivedAt <= f.excavatedAt;
    connections.push({
      cause: `Opening: Tomas was at ${f.tomasFrom} when dispatch called.`,
      effect:
        f.tomasArrivedAt === null
          ? 'He had not reached you by the time the patient was delivered.'
          : `He reached you ${clockText(f.tomasArrivedAt - (f.dispatchAt ?? 0))} after dispatch, ${reached ? 'in time to help dig' : 'after the guest was already out'}.`,
    });
  }

  const patient = state.patient;
  const how = f.evacMode === 'helicopter' ? 'flown out from Bench Landing Zone' : f.evacMode === 'snowcat' ? 'driven down by snowcat' : 'towed down by hand';
  const others = state.people.length - 1;
  const party = others > 0 ? `All ${state.people.length} accounted for. ` : '';
  const followUp = others > 0 ? ` The follow-up team sledded the other${others === 1 ? '' : 's'} down behind you.` : '';
  const headline = `${party}${patient?.name ?? 'The guest'} was ${how}, ${patient?.condition.toLowerCase() ?? 'condition unknown'}, ${clockText(state.clock.incident ?? 0)} after dispatch.${followUp}`;

  const stats = [
    { label: 'Incident clock', value: clockText(state.clock.incident ?? 0) },
    { label: others > 0 ? 'Last one out after' : 'Buried for', value: clockText((f.excavatedAt ?? 0) - (f.dispatchAt ?? 0)) },
    { label: 'Packaged to delivered', value: clockText((f.deliveredAt ?? 0) - (f.stabilizedAt ?? 0)) },
    { label: 'Delivered', value: `${patient?.condition ?? 'n/a'} · ${f.evacMode === 'helicopter' ? 'air' : f.evacMode === 'snowcat' ? 'snowcat' : 'hand tow'}` },
    { label: 'Snowcat', value: f.catStaged ? 'Staged at Timberline Cache' : 'Left at Base Lodge' },
    { label: 'Helicopter', value: f.heliFlyable ? 'Flyable' : 'Grounded' },
  ];
  if (others > 0) stats.unshift({ label: 'Rescued', value: `${state.people.filter((p) => p.status === 'rescued').length} of ${state.people.length}` });

  return {
    seed: state.seed,
    scores,
    total,
    rank,
    headline,
    timeline: [...state.timeline].sort((a, b) => a.at - b.at),
    connections,
    suggestion: pickSuggestion(state),
    stats,
  };
}

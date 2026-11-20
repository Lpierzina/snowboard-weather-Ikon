// The tour debrief. A tour ends on a headcount, so that is what leads: who rode
// into Base Lodge, who was handed off at the Base Aid Station, and what the
// Lead's line, pace and regroup stops had to do with it.
//
// Nothing here rewards speed. The descent time is never read. An incident can
// only cost points: a rescue done well earns back part of what the incident
// lost, never more than a run where nobody needed rescuing.

import { clockText } from './scoring';
import type { Debrief, MissionState, ScoreCard, ScoreLine, TourDebrief, TourGuest, TourIncidentRecord, TourState } from './types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const ramp = (value: number, best: number, worst: number): number => clamp01((worst - value) / (worst - best));
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function card(key: ScoreCard['key'], label: string, lines: ScoreLine[]): ScoreCard {
  const points = lines.reduce((sum, l) => sum + l.points, 0);
  const max = lines.reduce((sum, l) => sum + l.max, 0);
  return { key, label, score: max > 0 ? Math.round((points / max) * 100) : 0, lines };
}

const INCIDENT_WORDS: Record<TourIncidentRecord['kind'], string> = {
  lost: 'lost off the line',
  injury: 'hurt',
  'tree-well': 'in a tree well',
  avalanche: 'caught in a slide',
};

function slide(t: TourState): TourIncidentRecord | undefined {
  return t.incidents.find((i) => i.kind === 'avalanche');
}

function planCard(t: TourState): ScoreCard {
  const lines: ScoreLine[] = [];
  const plan = t.stats.plan;
  const regroups = plan?.regroupPoints.length ?? 0;
  lines.push({
    text: plan
      ? `Marked line: ${t.stats.preset}${t.stats.edited ? ', adjusted' : ''}. ${Math.round(plan.length / 10) * 10} m with ${plural(regroups, 'regroup point')} before the lodge.`
      : 'The group never left Summit Station.',
    points: Math.round(30 * clamp01(regroups / 4)),
    max: 30,
  });
  const marked = plan?.notesMarked ?? 0;
  const total = plan?.notesTotal ?? t.guideNotes.length;
  lines.push({
    text: marked === total ? `Every hazard in the guide's notes was marked before the group dropped in (${marked} of ${total}).` : `${marked} of ${total} hazards from the guide's notes were marked before the group dropped in.`,
    points: Math.round(40 * (total > 0 ? marked / total : 1)),
    max: 40,
  });

  const inKestrel = !!plan && plan.zones.includes('kestrel-chutes');
  const released = slide(t);
  let text: string;
  let share: number;
  if (released) {
    text = 'Kestrel Chutes released with the group on it. It had not been tested with the Ridge Cannon.';
    share = 0;
  } else if (!plan) {
    text = 'No terrain decision was put to the test.';
    share = 0.5;
  } else if (inKestrel && plan.kestrelControl === 'cannon-no-result') {
    text = 'Kestrel Chutes: Ridge Cannon got no result, Tomas rechecked it, and it was opened for the group.';
    share = 1;
  } else if (inKestrel && plan.kestrelControl === 'cannon-release') {
    text = 'Kestrel Chutes: the Ridge Cannon released it, it was rechecked, and the line stayed clear of the debris.';
    share = 1;
  } else if (inKestrel) {
    text = 'Kestrel Chutes was opened on a recheck alone. It held today, but nothing had tested it.';
    share = 0.7;
  } else if (plan.kestrelControl === 'cannon-release') {
    text = 'The Ridge Cannon released Kestrel Chutes, and you took the group another way.';
    share = 1;
  } else if (plan.kestrelControl === 'none') {
    text = 'Kestrel Chutes stayed closed and the group went round it. A valid call that cost the guests the chutes.';
    share = 0.75;
  } else {
    text = 'Kestrel Chutes was worked on, then left out of the line. A valid call that cost the guests the chutes.';
    share = 0.8;
  }
  lines.push({ text, points: Math.round(30 * share), max: 30 });
  return card('plan', 'The plan', lines);
}

function paceCard(t: TourState): ScoreCard {
  const lines: ScoreLine[] = [];
  const st = t.stats;
  const gathered = st.regroupsGathered.length;
  const skipped = st.regroupsSkipped.length;
  const stops = gathered + skipped;
  lines.push({
    text:
      stops === 0
        ? 'The group was never brought together at a regroup point on the way down.'
        : skipped === 0
          ? `The whole group gathered at every regroup point you stopped at (${gathered}).`
          : `The whole group gathered at ${gathered} of ${stops} regroup points. You moved on early from ${st.regroupsSkipped.join(', ')}.`,
    points: stops === 0 ? 0 : Math.round(40 * (gathered / stops) * clamp01(gathered / 3)),
    max: 40,
  });
  lines.push({
    text: st.strungOutSeconds < 1 ? 'Nobody was left strung out behind their place in the line.' : `Someone was strung out well behind the group for ${Math.round(st.strungOutSeconds)} s.`,
    points: Math.round(30 * ramp(st.strungOutSeconds, 0, 40)),
    max: 30,
  });
  lines.push({
    text:
      st.powderTurns === 0
        ? 'The group never rode open powder together.'
        : `The group rode together through the chutes and the glades for ${Math.round(st.flowSeconds)} s, linking ${plural(st.powderTurns, 'turn')} in the powder.`,
    points: Math.round(30 * clamp01(st.flowSeconds / 14)),
    max: 30,
  });
  return card('pace', 'Pace and flow', lines);
}

/** Guests who were hurt, buried or dropped into a tree well, whatever happened to them afterwards. */
function harmed(t: TourState): number {
  return t.guests.filter((g) => g.incident !== null && g.incident !== 'lost').length;
}

function groupCard(t: TourState): ScoreCard {
  const lines: ScoreLine[] = [];
  const st = t.stats;
  const strayed = t.incidents.filter((i) => i.kind !== 'avalanche').reduce((sum, i) => sum + i.guestIds.length, 0);
  lines.push({
    text:
      st.warnings === 0 && strayed === 0
        ? 'Nobody strayed, stopped or fell behind far enough to worry Moxie.'
        : strayed === 0
          ? `${plural(st.warnings, 'time')} a guest started to go wrong, and each time they were back with the group before it became an incident${st.callBacks > 0 ? ` (${plural(st.callBacks, 'call')} from you)` : ''}.`
          : `${plural(strayed, 'guest')} went from a warning to an incident before anyone reached them.`,
    points: Math.round(25 * (strayed === 0 ? 1 : 0.25)),
    max: 25,
  });
  const hurt = harmed(t);
  lines.push({
    text: hurt === 0 ? 'Nobody on the tour was hurt.' : `${plural(hurt, 'guest')} ${hurt === 1 ? 'was' : 'were'} hurt, buried or pulled out of a tree well.`,
    points: hurt === 0 ? 25 : 0,
    max: 25,
  });
  lines.push({
    text: st.falls === 0 ? 'Nobody was pushed past what they could ride.' : `${plural(st.falls, 'fall')} from guests rushing to catch up.`,
    points: Math.max(0, 10 - 5 * st.falls),
    max: 10,
  });
  lines.push({
    text: st.closedSeconds < 0.5 ? 'The group stayed out of closed terrain.' : `The tour spent ${Math.round(st.closedSeconds)} s in closed terrain.`,
    points: Math.round(20 * ramp(st.closedSeconds, 0, 10)),
    max: 20,
  });
  const mood = t.guests.reduce((sum, g) => sum + g.mood, 0) / Math.max(1, t.guests.length);
  lines.push({
    text: mood > 0.75 ? 'The guests finished the day grinning.' : mood > 0.5 ? 'The guests finished the day content.' : 'The guests finished the day rattled.',
    points: Math.round(20 * clamp01((mood - 0.2) / 0.65)),
    max: 20,
  });
  return card('group', 'Group care', lines);
}

function responseCard(t: TourState): ScoreCard {
  if (t.incidents.length === 0) {
    return card('response', 'Response', [{ text: 'Nobody needed finding or rescuing. That is the best outcome there is.', points: 100, max: 100 }]);
  }
  const lines: ScoreLine[] = [];
  const n = t.incidents.length;
  let hold = 0;
  let speed = 0;
  let longest = 0;
  const unheld: string[] = [];
  for (const i of t.incidents) {
    if (i.heldAt !== null && i.holdDelay !== null) hold += ramp(i.holdDelay, 2, 12);
    else unheld.push(i.names[0]);
    const took = (i.resolvedAt ?? i.at) - i.at;
    longest = Math.max(longest, took);
    speed += ramp(took, 150 + 60 * (i.guestIds.length - 1), 480 + 120 * (i.guestIds.length - 1));
  }
  lines.push({
    text:
      unheld.length === 0
        ? `The rest of the group was told where to wait ${n === 1 ? 'when Moxie alerted' : 'each time Moxie alerted'}.`
        : `Nobody told the group where to wait when ${unheld.join(' and ')} went missing. They stopped on their own.`,
    points: Math.round((25 * hold) / n),
    max: 25,
  });
  lines.push({
    text: `${n === 1 ? 'The search and rescue' : 'The longest search and rescue'} took ${clockText(longest)} from Moxie's alert to everyone being found or handed over.`,
    points: Math.round((35 * speed) / n),
    max: 35,
  });
  const out = t.guests.filter((g) => g.status === 'handed-off').length;
  const back = t.guests.filter((g) => g.incident === 'lost' && g.status !== 'handed-off').length;
  const condition = t.transport?.condition ?? null;
  const share = condition === null ? 1 : condition === 'Stable' ? 1 : condition === 'Guarded' ? 0.7 : condition === 'Serious' ? 0.4 : 0.15;
  lines.push({
    text:
      out === 0
        ? `${plural(back, 'guest')} found unhurt and brought back to the group.`
        : `${plural(out, 'guest')} handed off at the Base Aid Station${condition ? `, ${condition.toLowerCase()}` : ''}${back > 0 ? `; ${plural(back, 'guest')} brought back to the group unhurt` : ''}.`,
    points: Math.round(40 * share),
    max: 40,
  });
  const built = card('response', 'Response', lines);
  // Getting someone back earns credit. It never beats nobody needing it.
  built.score = Math.min(85, built.score);
  return built;
}

function howHome(g: TourGuest): string {
  if (g.status === 'handed-off') return `Handed off at the Base Aid Station${g.incident ? ` after being ${INCIDENT_WORDS[g.incident]}` : ''}`;
  if (g.status === 'at-lodge') return g.incident === 'lost' ? 'Rode into Base Lodge after being found and brought back' : 'Rode into Base Lodge with the group';
  return 'Not accounted for';
}

function headcountCard(t: TourState): ScoreCard {
  const total = t.guests.length;
  const clean = t.guests.filter((g) => g.status === 'at-lodge' && g.incident === null).length;
  const recovered = t.guests.filter((g) => g.status === 'at-lodge' && g.incident !== null).length;
  const handed = t.guests.filter((g) => g.status === 'handed-off').length;
  const lines: ScoreLine[] = [
    {
      text: `${clean} of ${total} rode into Base Lodge with the group, start to finish.`,
      points: Math.round((100 * clean) / total),
      max: Math.round((100 * clean) / total),
    },
  ];
  if (recovered > 0) lines.push({ text: `${plural(recovered, 'guest')} reached Base Lodge after being found and brought back.`, points: Math.round((70 * recovered) / total), max: Math.round((100 * recovered) / total) });
  if (handed > 0) lines.push({ text: `${plural(handed, 'guest')} came down on the sled and ${handed === 1 ? 'was' : 'were'} handed off at the Base Aid Station.`, points: Math.round((25 * handed) / total), max: Math.round((100 * handed) / total) });
  return card('headcount', 'Headcount', lines);
}

function regroupLines(t: TourState): string[] {
  const out: string[] = [];
  const st = t.stats;
  for (const p of t.route) {
    if (!p.regroup || p.fixed) continue;
    const state = st.regroupsGathered.includes(p.name) ? 'everyone gathered before you moved on' : st.regroupsSkipped.includes(p.name) ? 'you moved on before everyone was in' : p.reached ? 'ridden through without a stop' : 'not reached';
    out.push(`${p.name}: ${state}.`);
  }
  for (const i of t.incidents) {
    out.push(i.heldAt ? `Held ${i.heldAt.startsWith('where') || i.heldAt.startsWith('on ') ? i.heldAt : `at ${i.heldAt}`} while you went back for ${i.names.join(' and ')}.` : `Nobody was told where to wait when ${i.names.join(' and ')} went missing.`);
  }
  return out;
}

function routeLines(t: TourState): string[] {
  const st = t.stats;
  const plan = st.plan;
  const out: string[] = [];
  out.push(`${st.preset}${st.edited ? ', adjusted on the map' : ', as marked on the starter line'}.`);
  if (plan) {
    out.push(plan.zones.includes('kestrel-chutes') ? 'Through Kestrel Chutes, then Spruce Glades.' : plan.zones.includes('spruce-glades') ? 'Round Kestrel Chutes on Homeward, then through Spruce Glades.' : 'Kept to groomed runs.');
    out.push(`Hazard markers placed: ${t.hazards.length}. Guide's notes covered: ${plan.notesMarked} of ${plan.notesTotal}.`);
  }
  out.push(st.exit === 'cache-road' ? 'Out of the glades at the Cache Road turn and down Cache Road to Base Lodge.' : st.exit === 'homeward' ? 'Down Homeward to Base Lodge.' : 'Reached Base Lodge off the marked exit.');
  return out;
}

function incidentLines(t: TourState): string[] {
  return t.incidents.map((i) => {
    const took = i.resolvedAt !== null ? ` Resolved in ${clockText(i.resolvedAt - i.at)}.` : '';
    const by = i.foundBy.includes('moxie') ? ' Moxie located them.' : i.foundBy.includes('probe') ? ' Located with the Echo Probe.' : i.foundBy.includes('lead') ? ' You found them by eye.' : '';
    return `${i.cause}.${by}${took}`;
  });
}

function experience(t: TourState): string {
  const st = t.stats;
  const mood = t.guests.reduce((sum, g) => sum + g.mood, 0) / Math.max(1, t.guests.length);
  const parts: string[] = [];
  if (st.powderTurns >= 40 && st.flowSeconds >= 10) parts.push('Long linked turns in untracked snow, with the whole group in sight of each other.');
  else if (st.powderTurns > 0) parts.push('Some good turns in the powder, in short stretches.');
  else parts.push('A day on groomed snow: safe, and not what the brochure promised.');
  if (st.regroupsGathered.length >= 3 && st.strungOutSeconds < 8) parts.push('The stops came when people needed them and nobody was left chasing.');
  else if (st.strungOutSeconds >= 8) parts.push('The slower riders spent part of it working hard to keep up.');
  if (slide(t)) parts.push('They saw the slope go with their friends on it. Nobody will forget that.');
  else if (t.incidents.length > 0) parts.push(st.waitSeconds > 150 ? 'They also spent a long, cold wait on the hill while one of their own was brought back.' : 'They watched one of their own get brought back, and it stayed with them.');
  else if (st.callBacks > 0) parts.push('When someone started to wander, you had them back before it mattered.');
  if (slide(t)) parts.push('They went home quiet.');
  else parts.push(mood > 0.75 ? 'They would book it again tomorrow.' : mood > 0.5 ? 'They went home content.' : 'They went home quiet.');
  return parts.join(' ');
}

function connections(t: TourState): { cause: string; effect: string }[] {
  const out: { cause: string; effect: string }[] = [];
  const plan = t.stats.plan;
  for (const note of t.guideNotes) {
    const hit = t.incidents.find((i) => (note.id === 'east-pocket' && i.cause.includes('drop')) || (note.id === 'chute-rib' && i.cause.includes('rib')) || (note.id === 'glade-wells' && i.cause.includes('tree well')));
    const what = note.id === 'east-pocket' ? 'the drop below the east pocket' : note.id === 'chute-rib' ? 'the rock rib in the main chute' : 'the tree wells below the Cache Road turn';
    if (note.covered) out.push({ cause: `Plan: you marked ${what}.`, effect: 'The group knew about it and nobody went near it.' });
    else if (hit) out.push({ cause: `Plan: ${what} was left unmarked.`, effect: `${hit.names[0]} found it the hard way.` });
    else out.push({ cause: `Plan: ${what} was left unmarked.`, effect: 'Nobody found it today. That was the group, not the plan.' });
  }
  const missed = t.incidents.find((i) => i.cause.includes('Cache Road turn'));
  if (t.stats.regroupsGathered.includes('Cache Road turn')) out.push({ cause: 'Descent: you stopped the group at the Cache Road turn.', effect: 'Everyone made the turn out of the glades.' });
  else if (missed) out.push({ cause: 'Descent: the group was not gathered at the Cache Road turn.', effect: `${missed.names[0]} kept going down the glade lane.` });
  else if (t.stats.exit === 'cache-road') out.push({ cause: 'Descent: you rode through the Cache Road turn without gathering the group.', effect: 'Everyone still made the turn, some of them only because you called.' });
  if (plan) {
    const released = slide(t);
    if (released) out.push({ cause: 'Plan: Kestrel Chutes was not tested with the Ridge Cannon.', effect: `It released under the group and buried ${released.names.join(' and ')}.` });
    else if (plan.kestrelControl === 'cannon-release') out.push({ cause: 'Plan: you fired the Ridge Cannon into Kestrel Chutes.', effect: 'It released with nobody on it, and the group was routed clear of the debris.' });
    else if (plan.kestrelControl === 'cannon-no-result') out.push({ cause: 'Plan: you fired the Ridge Cannon into Kestrel Chutes.', effect: 'No result: the slope was sound, and the recheck let you open it with a reason.' });
  }
  return out;
}

function suggestion(t: TourState): { title: string; text: string } {
  const options: { impact: number; title: string; text: string }[] = [];
  const st = t.stats;
  const released = slide(t);
  if (released) options.push({ impact: 100, title: 'Test Kestrel Chutes before anyone rides it', text: 'Fire the Ridge Cannon into Kestrel Chutes from the plan, then post Tomas at Kestrel Notch for the recheck. If it releases, take the West Chute or the Homeward bypass and leave the debris alone.' });
  for (const note of t.guideNotes) {
    if (note.covered) continue;
    const hit = t.incidents.some((i) => (note.id === 'east-pocket' && i.cause.includes('drop')) || (note.id === 'chute-rib' && i.cause.includes('rib')) || (note.id === 'glade-wells' && i.cause.includes('tree well')));
    options.push({ impact: hit ? 90 : 40, title: "Mark what the guide's notes describe", text: `${note.text} A hazard marker within reach of it tells the whole group, and the confident ones stop looking that way.` });
  }
  if (t.incidents.some((i) => i.cause.includes('Cache Road turn')) || (st.exit === 'cache-road' && !st.regroupsGathered.includes('Cache Road turn'))) {
    options.push({ impact: t.incidents.some((i) => i.cause.includes('Cache Road turn')) ? 85 : 35, title: 'Stop at the Cache Road turn', text: 'The glade lane keeps running downhill past the turn. Let the whole group gather at the turn before you call Follow Me, and nobody rides past it.' });
  }
  if (st.falls > 0 || st.strungOutSeconds > 12) options.push({ impact: 60, title: 'Ride to the slowest guest', text: 'Stop at the regroup points and wait for the count to fill before moving on. A guest who has to rush to catch up is the one who falls.' });
  if (t.incidents.some((i) => i.heldAt === null)) options.push({ impact: 55, title: 'Hold the group before you go back', text: 'When Moxie alerts, press Hold / Regroup first. The group gathers at the nearest regroup point it can reach and waits there for you.' });
  if (st.closedSeconds > 0.5) options.push({ impact: 70, title: 'Keep the group out of closed terrain', text: 'A rope is a rope for a guided group too. Reroute on the map, or hold at the summit until control work says the slope can open.' });
  if (st.plan && !st.plan.zones.includes('kestrel-chutes') && !released) options.push({ impact: 30, title: 'Give the guests the chutes', text: 'Kestrel Chutes is what they booked. Test it with the Ridge Cannon, have Tomas recheck it, and open it if the result says you can.' });
  options.push({ impact: 5, title: 'Try a different line', text: 'Play the same seed down the West Chute, or move a regroup point, and compare the debrief.' });
  options.sort((a, b) => b.impact - a.impact);
  return { title: options[0].title, text: options[0].text };
}

const WEIGHTS: Record<string, number> = { plan: 0.2, pace: 0.2, group: 0.25, response: 0.15, headcount: 0.2 };

export function buildTourDebrief(state: MissionState): Debrief {
  const t = state.tour as TourState;
  const scores = [planCard(t), paceCard(t), groupCard(t), responseCard(t), headcountCard(t)];
  // Every guest who came to harm costs the day outright, on top of what the cards say.
  const total = Math.max(0, Math.round(scores.reduce((sum, s) => sum + s.score * (WEIGHTS[s.key] ?? 0), 0)) - Math.min(18, 6 * harmed(t)));
  // The top rank is for a day when nobody left the group. Getting someone back is credited in the cards, not here.
  const rank = total >= 92 && t.incidents.length === 0 ? 'Lead Guide' : total >= 78 ? 'Tour Guide' : total >= 60 ? 'Tail Guide' : 'Trainee Guide';

  const count = t.guests.length;
  const lodge = t.guests.filter((g) => g.status === 'at-lodge').length;
  const handed = t.guests.filter((g) => g.status === 'handed-off').length;
  const clean = t.incidents.length === 0;
  const outcome = clean
    ? `Clean run: all ${count} guests rode into Base Lodge behind you.`
    : handed === 0
      ? `All ${count} guests reached Base Lodge, ${plural(t.incidents.reduce((sum, i) => sum + i.guestIds.length, 0), 'of them', 'of them')} after being found and brought back.`
      : `All ${count} accounted for: ${lodge} at Base Lodge, ${handed} handed off at the Base Aid Station.`;

  const tour: TourDebrief = {
    title: state.scenarioName,
    outcome,
    headcount: t.guests.map((g) => ({ name: g.name, status: g.status, how: howHome(g) })),
    route: routeLines(t),
    regroups: regroupLines(t),
    incidents: incidentLines(t),
    experience: experience(t),
  };

  const stats = [
    { label: 'Headcount', value: `${lodge + handed} of ${count}` },
    { label: 'At Base Lodge', value: String(lodge) },
    { label: 'Base Aid Station', value: String(handed) },
    { label: 'Regroup stops', value: `${t.stats.regroupsGathered.length} gathered` },
    { label: 'Powder turns', value: String(t.stats.powderTurns) },
    { label: 'Incidents', value: clean ? 'None' : String(t.incidents.length) },
  ];

  return {
    seed: state.seed,
    scores,
    total,
    rank,
    headline: outcome,
    timeline: [...state.timeline].sort((a, b) => a.at - b.at),
    connections: connections(t),
    suggestion: suggestion(t),
    stats,
    tour,
  };
}

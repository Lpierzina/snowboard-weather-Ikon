// The tour debrief. A tour ends on a headcount, so that is what leads: who rode
// into Base Lodge, who was handed off at the Base Aid Station, and what the
// Lead's line, pace and regroup stops had to do with it.
//
// Nothing here rewards speed. The descent time is never read. An incident can
// only cost points: a rescue done well earns back part of what the incident
// lost, never more than a run where nobody needed rescuing.

// What is particular to one tour (which slope the terrain decision is about,
// how its route reads, what its one turn is called) lives in a Voice below.
// The cards, the weights and the ranks are the same for every tour.

import { ZONES } from './resort';
import { clockText } from './scoring';
import type { TourDef } from './tour-terrain';
import { KESTREL_TOUR } from './tour-terrain';
import type { Debrief, MissionState, ScoreCard, ScoreLine, TourDebrief, TourGuest, TourIncidentRecord, TourState } from './types';
import { metresText } from './units';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const ramp = (value: number, best: number, worst: number): number => clamp01((worst - value) / (worst - best));
const cap = (text: string): string => (text ? text[0].toUpperCase() + text.slice(1) : text);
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

interface Option {
  impact: number;
  title: string;
  text: string;
}

/** The parts of a debrief that read differently from one tour to the next. */
interface Voice {
  /** The plan card's first line when the group never led out. */
  nowhere: string;
  /** The terrain decision: what was done about the slope that mattered, and how much of the 30 points it earns. */
  terrain(t: TourState): { text: string; share: number };
  /** Where the powder was, for the flow line. */
  powder: string;
  /** A day with no powder that was the right call: the flow line is not held against it. */
  excused(t: TourState): boolean;
  /** Where the line went, after its name and before how it finished. */
  went(t: TourState): string[];
  finished(t: TourState): string;
  /** The group rode past the tour's turn. */
  passedTurn(t: TourState): boolean;
  turnClue: string;
  turnMissed: string;
  control(t: TourState): { cause: string; effect: string }[];
  suggestions(t: TourState): Option[];
  another: Option;
}

function kestrelTerrain(t: TourState): { text: string; share: number } {
  const plan = t.stats.plan;
  const inKestrel = !!plan && plan.zones.includes('kestrel-chutes');
  if (slide(t)) return { text: 'Kestrel Chutes released with the group on it. It had not been tested with the Ridge Cannon.', share: 0 };
  if (!plan) return { text: 'No terrain decision was put to the test.', share: 0.5 };
  if (inKestrel && plan.control === 'cannon-no-result') return { text: 'Kestrel Chutes: Ridge Cannon got no result, Tomas rechecked it, and it was opened for the group.', share: 1 };
  if (inKestrel && plan.control === 'cannon-release') return { text: 'Kestrel Chutes: the Ridge Cannon released it, it was rechecked, and the line stayed clear of the debris.', share: 1 };
  if (inKestrel) return { text: 'Kestrel Chutes was opened on a recheck alone. It held today, but nothing had tested it.', share: 0.7 };
  if (plan.control === 'cannon-release') return { text: 'The Ridge Cannon released Kestrel Chutes, and you took the group another way.', share: 1 };
  if (plan.control === 'none') return { text: 'Kestrel Chutes stayed closed and the group went round it. A valid call that cost the guests the chutes.', share: 0.75 };
  return { text: 'Kestrel Chutes was worked on, then left out of the line. A valid call that cost the guests the chutes.', share: 0.8 };
}

const KESTREL_VOICE: Voice = {
  nowhere: 'The group never left Summit Station.',
  terrain: kestrelTerrain,
  powder: 'through the chutes and the glades',
  excused: () => false,
  went: (t) => {
    const plan = t.stats.plan;
    if (!plan) return [];
    return [plan.zones.includes('kestrel-chutes') ? 'Through Kestrel Chutes, then Spruce Glades.' : plan.zones.includes('spruce-glades') ? 'Round Kestrel Chutes on Homeward, then through Spruce Glades.' : 'Kept to groomed runs.'];
  },
  finished: (t) => (t.stats.exit === 'cache-road' ? 'Out of the glades at the Cache Road turn and down Cache Road to Base Lodge.' : t.stats.exit === 'homeward' ? 'Down Homeward to Base Lodge.' : 'Reached Base Lodge off the marked exit.'),
  passedTurn: (t) => t.stats.exit === 'cache-road',
  turnClue: 'Cache Road turn',
  turnMissed: 'kept going down the glade lane',
  control: (t) => {
    const plan = t.stats.plan;
    if (!plan) return [];
    const released = slide(t);
    if (released) return [{ cause: 'Plan: Kestrel Chutes was not tested with the Ridge Cannon.', effect: `It released under the group and buried ${released.names.join(' and ')}.` }];
    if (plan.control === 'cannon-release') return [{ cause: 'Plan: you fired the Ridge Cannon into Kestrel Chutes.', effect: 'It released with nobody on it, and the group was routed clear of the debris.' }];
    if (plan.control === 'cannon-no-result') return [{ cause: 'Plan: you fired the Ridge Cannon into Kestrel Chutes.', effect: 'No result: the slope was sound, and the recheck let you open it with a reason.' }];
    return [];
  },
  suggestions: (t) => {
    const out: Option[] = [];
    const released = slide(t);
    if (released) out.push({ impact: 100, title: 'Test Kestrel Chutes before anyone rides it', text: 'Fire the Ridge Cannon into Kestrel Chutes from the plan, then post Tomas at Kestrel Notch for the recheck. If it releases, take the West Chute or the Homeward bypass and leave the debris alone.' });
    if (t.stats.plan && !t.stats.plan.zones.includes('kestrel-chutes') && !released) out.push({ impact: 30, title: 'Give the guests the chutes', text: 'Kestrel Chutes is what they booked. Test it with the Ridge Cannon, have Tomas recheck it, and open it if the result says you can.' });
    return out;
  },
  another: { impact: 5, title: 'Try a different line', text: 'Play the same seed down the West Chute, or move a regroup point, and compare the debrief.' },
};

/** Whether the group went out of bounds at all, and whether it was entitled to. */
const wentOut = (t: TourState): boolean => t.stats.entry !== null;

function hourglassTerrain(t: TourState): { text: string; share: number } {
  const st = t.stats;
  const day = st.conditions;
  const gully = ZONES.hourglass.name;
  if (slide(t)) return { text: `${gully} released with the group in it. The board and the rope both showed the slab, and nothing out there can be tested.`, share: 0 };
  if (st.entry && !st.entry.open) return { text: `The group was taken into ${gully} by ${st.entry.name === 'Rope Gate' || st.entry.name === 'upper entry' ? `the ${st.entry.name}, which was closed` : st.entry.name}. A closed gate stays closed, whatever is marked on the map.`, share: 0 };
  if (!st.plan) return { text: 'No terrain decision was put to the test.', share: 0.5 };
  if (st.entry && day && !day.supported) return { text: `The group rode ${gully} on a morning that did not support it: ${day.why}. It held. That was the slope, not the plan.`, share: 0.25 };
  if (st.entry) return { text: `${gully} by the ${st.entry.name}: the gate was open and the signs were quiet. A fair call, on terrain nobody can call safe.`, share: 1 };
  if (day && !day.supported) return { text: `The day did not support the traverse: ${day.why}. You kept the group inside the resort. That is the call the day asked for.`, share: 1 };
  return { text: `You kept the group inside the resort on a day ${gully} might have gone. A cautious call, and a sound one: nobody is owed terrain outside the rope.`, share: 1 };
}

const HOURGLASS_VOICE: Voice = {
  nowhere: 'The group never left Bowl Shoulder.',
  terrain: hourglassTerrain,
  powder: 'through the gully, the timber and the glades',
  excused: (t) => !wentOut(t) && !!t.stats.conditions && !t.stats.conditions.supported,
  went: (t) => {
    const st = t.stats;
    const out: string[] = [];
    const turned = st.decisions.find((d) => d.kind === 'alternate');
    if (st.entry) out.push(`Out of bounds into Hourglass Gully by the ${st.entry.name}${st.entry.open ? ', which was open' : ', which was closed'}. Back inside the resort at Hourglass Toe.`);
    else if (turned) out.push('Turned round before the gate and stayed inside the resort.');
    else if (st.plan && st.plan.backcountry.length === 0) out.push('An in-bounds line: the group never left the resort.');
    return out;
  },
  finished: (t) =>
    t.stats.exit === 'timberline'
      ? `Down Hourglass Timberline from the Toe to the Patrol Hut${t.stats.decisions.some((d) => d.kind === 'expert-exit') ? ', the expert exit, with a group that was up to it' : ''}, and along Base Flats to Base Lodge.`
      : t.stats.exit === 'glades-runout'
      ? `${wentOut(t) ? 'Tower Trail through the timber to Tower Three, the Cache Cutoff, then down' : 'Down'} the lane through Spruce Glades and out by the Glades Runout to Base Lodge.`
      : t.stats.exit === 'homeward'
        ? 'Down groomed Homeward to Base Lodge.'
        : 'Reached Base Lodge off the marked exit.',
  passedTurn: wentOut,
  turnClue: 'turn at Hourglass Toe',
  turnMissed: 'kept going down into the trees below it',
  control: (t) => {
    const st = t.stats;
    const plan = st.plan;
    const out: { cause: string; effect: string }[] = [];
    const released = slide(t);
    const day = st.conditions;
    if (released) out.push({ cause: `Conditions: ${day ? cap(day.why) : 'Hourglass Gully held a slab'}.`, effect: `The group went in, and it released under them and buried ${released.names.join(' and ')}. No cannon reaches the gully: the only control out there is the decision to go.` });
    else if (day && !day.supported && !wentOut(t)) out.push({ cause: `Conditions: ${cap(day.why)}.`, effect: 'You read it, and the group never went near it.' });
    if (plan && plan.control === 'cannon-release') out.push({ cause: 'Plan: you fired the Ridge Cannon into North Bowl before anyone crossed it.', effect: 'It released with nobody on it. The cannon does nothing for the gully beyond the rope, and you did not treat it as if it had.' });
    else if (plan && plan.control === 'cannon-no-result') out.push({ cause: 'Plan: you fired the Ridge Cannon into North Bowl before anyone crossed it.', effect: 'No result, and the recheck let you open the bowl with a reason. It says nothing about the gully.' });
    if (st.slows > 0 && st.falls === 0) out.push({ cause: `Descent: you slowed the pace ${st.slows === 1 ? 'once' : `${st.slows} times`}.`, effect: 'Nobody was pushed past what they could ride.' });
    return out;
  },
  suggestions: (t) => {
    const st = t.stats;
    const out: Option[] = [];
    const day = st.conditions;
    if (slide(t)) out.push({ impact: 100, title: 'Turn round when the rope tells you to', text: 'The board named a wind slab and Tomas saw cracks from the rope. Nothing out of bounds can be tested or cleared. Reroute to North Bowl and the glades, take the alternate exit before the gate, or cancel the traverse: each of those is a full day well led.' });
    if (st.entry && !st.entry.open) out.push({ impact: 95, title: 'A closed gate stays closed', text: 'If the Rope Gate is shut because North Bowl is closed, do the control work first: Ridge Cannon, Tomas rechecks, reopen. If a gate is posted closed for the day, pick the other entry or an in-bounds line.' });
    if (st.entry && day && !day.supported && !slide(t)) out.push({ impact: 90, title: 'Do not count on the slope holding', text: 'It held today. The signs said it might not. Play the seed again and reroute, and compare the debrief.' });
    if (st.hesitations > 0) out.push({ impact: 45, title: 'Slow the Pace above the steep pitches', text: 'A careful rider stops above the roll-over and the pinch unless the group has just been gathered there or the pace is slow. Slow the Pace before the pitch and they ride it with you.' });
    return out;
  },
  another: { impact: 5, title: 'Try the other entry', text: 'Play the same seed by the other gate, or on HOURGLASS-TOUR-LOADED, where the right call is not to go, and compare the debrief.' },
};

const VOICES: Record<TourDef['id'], Voice> = { kestrel: KESTREL_VOICE, hourglass: HOURGLASS_VOICE };

function planCard(t: TourState, v: Voice): ScoreCard {
  const lines: ScoreLine[] = [];
  const plan = t.stats.plan;
  const regroups = plan?.regroupPoints.length ?? 0;
  lines.push({
    text: plan ? `Marked line: ${t.stats.preset}${t.stats.edited ? ', adjusted' : ''}. ${metresText(plan.length, 10)} with ${plural(regroups, 'regroup point')} before the lodge.` : v.nowhere,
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
  const { text, share } = v.terrain(t);
  lines.push({ text, points: Math.round(30 * share), max: 30 });
  return card('plan', 'The plan', lines);
}

function paceCard(t: TourState, v: Voice): ScoreCard {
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
  // The powder line fills in a quarter of a minute of riding together, whichever line the powder was on:
  // a bolder route is never worth more here than a careful one.
  const excused = v.excused(t) && st.flowSeconds < 14;
  lines.push({
    text: excused
      ? 'The powder the group booked was not there to be had today, and you did not go looking for it where it was not.'
      : st.powderTurns === 0
        ? 'The group never rode open powder together.'
        : `The group rode together ${v.powder} for ${Math.round(st.flowSeconds)} s, linking ${plural(st.powderTurns, 'turn')} in the powder.`,
    points: excused ? 30 : Math.round(30 * clamp01(st.flowSeconds / 14)),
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

function routeLines(t: TourState, v: Voice): string[] {
  const st = t.stats;
  const plan = st.plan;
  const out: string[] = [];
  out.push(`${st.preset}${st.edited ? ', adjusted on the map' : ', as marked on the starter line'}.`);
  out.push(...v.went(t));
  if (plan) out.push(`Hazard markers placed: ${t.hazards.length}. Guide's notes covered: ${plan.notesMarked} of ${plan.notesTotal}.`);
  out.push(v.finished(t));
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

/** The incident a guide's note warned about, if it happened. */
function noteHit(t: TourState, def: TourDef, noteId: string): TourIncidentRecord | undefined {
  const clue = def.features.find((f) => f.id === noteId)?.plan?.clue;
  return clue ? t.incidents.find((i) => i.cause.includes(clue)) : undefined;
}

function connections(t: TourState, def: TourDef, v: Voice): { cause: string; effect: string }[] {
  const out: { cause: string; effect: string }[] = [];
  for (const note of t.guideNotes) {
    const hit = noteHit(t, def, note.id);
    const what = def.features.find((f) => f.id === note.id)?.plan?.what ?? 'a hazard from the notes';
    if (note.covered) out.push({ cause: `Plan: you marked ${what}.`, effect: 'The group knew about it and nobody went near it.' });
    else if (hit) out.push({ cause: `Plan: ${what} was left unmarked.`, effect: `${hit.names[0]} found it the hard way.` });
    else out.push({ cause: `Plan: ${what} was left unmarked.`, effect: 'Nobody found it today. That was the group, not the plan.' });
  }
  const turn = def.turn.name;
  const missed = t.incidents.find((i) => i.cause.includes(v.turnClue));
  if (t.stats.regroupsGathered.includes(turn)) out.push({ cause: `Descent: you stopped the group at ${turn === 'Cache Road turn' ? 'the Cache Road turn' : turn}.`, effect: turn === 'Cache Road turn' ? 'Everyone made the turn out of the glades.' : 'Everyone made the turn east onto the Tower Trail.' });
  else if (missed) out.push({ cause: `Descent: the group was not gathered at ${turn === 'Cache Road turn' ? 'the Cache Road turn' : turn}.`, effect: `${missed.names[0]} ${v.turnMissed}.` });
  else if (v.passedTurn(t)) out.push({ cause: `Descent: you rode through ${turn === 'Cache Road turn' ? 'the Cache Road turn' : turn} without gathering the group.`, effect: 'Everyone still made the turn, some of them only because you called.' });
  out.push(...v.control(t));
  return out;
}

function suggestion(t: TourState, def: TourDef, v: Voice): { title: string; text: string } {
  const options: Option[] = [];
  const st = t.stats;
  const turn = def.turn.name;
  const stop = turn === 'Cache Road turn' ? 'the Cache Road turn' : turn;
  // Tour-specific advice first, so that on equal impact it is the one that shows.
  const own = v.suggestions(t);
  options.push(...own.filter((o) => o.impact >= 90));
  for (const note of t.guideNotes) {
    if (note.covered) continue;
    options.push({ impact: noteHit(t, def, note.id) ? 90 : 40, title: "Mark what the guide's notes describe", text: `${note.text} A hazard marker within reach of it tells the whole group, and the confident ones stop looking that way.` });
  }
  const missed = t.incidents.some((i) => i.cause.includes(v.turnClue));
  if (missed || (v.passedTurn(t) && !st.regroupsGathered.includes(turn))) options.push({ impact: missed ? 85 : 35, title: `Stop at ${stop}`, text: def.turn.advice });
  if (st.falls > 0 || st.strungOutSeconds > 12) options.push({ impact: 60, title: 'Ride to the slowest guest', text: 'Stop at the regroup points and wait for the count to fill before moving on. A guest who has to rush to catch up is the one who falls.' });
  if (t.incidents.some((i) => i.heldAt === null)) options.push({ impact: 55, title: 'Hold the group before you go back', text: 'When Moxie alerts, press Hold / Regroup first. The group gathers at the nearest regroup point it can reach and waits there for you.' });
  if (st.closedSeconds > 0.5) options.push({ impact: 70, title: 'Keep the group out of closed terrain', text: `A rope is a rope for a guided group too. Reroute on the map, or hold at ${def.startShort} until control work says the slope can open.` });
  options.push(...own.filter((o) => o.impact < 90));
  options.push(v.another);
  options.sort((a, b) => b.impact - a.impact);
  return { title: options[0].title, text: options[0].text };
}

/** Who came for whom, how they got there and where the patient ended up. */
function rescueLines(state: MissionState, t: TourState): string[] {
  if (t.incidents.length === 0) return ['Nobody needed finding or rescuing.'];
  const out: string[] = [];
  const f = state.facts;
  for (const i of t.incidents) {
    const by = i.foundBy.includes('moxie') ? 'Moxie alerted and you went to her' : i.foundBy.includes('probe') ? 'located with the Echo Probe' : i.foundBy.includes('lead') ? 'you found them by eye' : 'found';
    const took = i.resolvedAt !== null ? `, ${clockText(i.resolvedAt - i.at)} from the alert` : '';
    out.push(`${i.names.join(' and ')}: ${INCIDENT_WORDS[i.kind]}. ${by[0].toUpperCase()}${by.slice(1)}${took}.`);
  }
  const back = t.guests.filter((g) => g.incident === 'lost' && g.status !== 'handed-off');
  if (back.length > 0) out.push(`${back.map((g) => g.name).join(' and ')} walked back to the group with you, unhurt.`);
  const tr = t.transport;
  if (tr) {
    if (f.tomasFrom) out.push(`Tomas came from ${f.tomasFrom} with the sled${f.tomasArrivedAt !== null && f.dispatchAt !== null ? ` and reached you ${clockText(f.tomasArrivedAt - f.dispatchAt)} after the alert` : ''}. The sled rides the patrol tracks and no further: from the end of them he was on foot.`);
    const who = tr.names.join(' and ');
    out.push(
      f.evacMode === 'snowcat'
        ? `${who} went by sled to ${f.cat.loadedWhere ?? 'the snowcat'}, where the cat track ends, then down in the snowcat with Ines to the Base Aid Station. Condition at handoff: ${tr.condition.toLowerCase()}.`
        : tr.carrier === 'delivered'
          ? `${who} went down on the sled with Tomas to the Base Aid Station. Condition at handoff: ${tr.condition.toLowerCase()}.`
          : `${who} is on the way down with Tomas.`,
    );
  }
  return out;
}

/** The calls that shaped the day, and what the day turned out to be. */
function decisionLines(t: TourState): string[] {
  const st = t.stats;
  const out = st.decisions.map((d) => d.text);
  if (st.holds + st.follows + st.slows > 0) out.push(`On the hill: Hold / Regroup ${plural(st.holds, 'time')}, Follow Me ${plural(st.follows, 'time')}, Slow the Pace ${plural(st.slows, 'time')}.`);
  const day = st.conditions;
  if (day) out.push(`The day, as it turned out: ${day.why}.`);
  return out;
}

/** A tour called off before anyone dropped in. Nobody is hurt, nobody is lost, and that is the result. */
function cancelledDebrief(state: MissionState, t: TourState, def: TourDef): Debrief {
  const count = t.guests.length;
  const day = t.stats.conditions;
  const supported = !!day && day.supported;
  const where = t.stats.cancelled === 'plan' ? 'from the Patrol Hut, before the group went up' : `at ${def.startName}, with the group standing there`;
  const plan = card('plan', 'The call', [
    {
      text: supported
        ? `You called ${def.name} off ${where}. The signs were quiet and a gate was open, so it might have gone. Nobody can say it would have, and nobody is owed terrain outside the rope: a cautious call, and a sound one.`
        : `You called ${def.name} off ${where}. ${day ? `${cap(day.why)}.` : ''} That is the call the day asked for.`,
      points: supported ? 70 : 100,
      max: 100,
    },
  ]);
  const group = card('group', 'Group care', [
    { text: 'Nobody on the tour was hurt.', points: 40, max: 40 },
    { text: 'The group stayed out of closed terrain.', points: 30, max: 30 },
    { text: supported ? 'The guests did not get the descent they booked, and they were told why.' : 'The guests did not get the descent they booked. They saw the board, and they understood.', points: supported ? 20 : 26, max: 30 },
  ]);
  const headcount = card('headcount', 'Headcount', [{ text: `${count} of ${count} accounted for at Base Lodge.`, points: 100, max: 100 }]);
  const scores = [plan, group, headcount];
  const weight = scores.reduce((sum, c) => sum + (WEIGHTS[c.key] ?? 0), 0);
  const total = Math.round(scores.reduce((sum, c) => sum + c.score * (WEIGHTS[c.key] ?? 0), 0) / weight);
  const rank = total >= 92 ? 'Lead Guide' : total >= 78 ? 'Tour Guide' : 'Tail Guide';
  const outcome = supported ? `Traverse cancelled: all ${count} guests accounted for at Base Lodge.` : `Traverse cancelled, and rightly: all ${count} guests accounted for at Base Lodge.`;
  const tour: TourDebrief = {
    title: state.scenarioName,
    outcome,
    headcount: t.guests.map((g) => ({ name: g.name, status: g.status, how: 'Accounted for at Base Lodge: the traverse was called off' })),
    route: [`${def.name} was not ridden.`, t.stats.cancelled === 'plan' ? 'The group stayed at Base Lodge.' : `The group went back along Ridge Road from ${def.startName} and came down by the chair.`],
    regroups: ['No regroup points were ridden.'],
    incidents: [],
    experience: supported ? 'No gully today. They were disappointed, they were told why, and all of them are at the lodge to be disappointed.' : 'No gully today. They read the board with you, and most of them were relieved. They will be back on a day that offers it.',
    rescues: ['Nobody needed finding or rescuing.'],
    decisions: decisionLines(t),
  };
  return {
    seed: state.seed,
    scores,
    total,
    rank,
    headline: outcome,
    timeline: [...state.timeline].sort((a, b) => a.at - b.at),
    connections: day ? [{ cause: `Conditions: ${cap(day.why)}.`, effect: supported ? 'You chose not to go. Nothing was risked, and a day that might have gone was given up.' : 'You read it and did not go. Nobody was put on that slope.' }] : [],
    suggestion: supported
      ? { title: 'Take a look from the rope', text: 'On a quiet morning with a gate open, try leading out by the Rope Gate with regroup points marked, and take the alternate exit before the gate if what you see there changes your mind.' }
      : { title: 'Offer the group another way down', text: 'Calling it off was right. Next time try Reroute instead: open North Bowl with the Ridge Cannon and a recheck, and take the group down the bowl and through Spruce Glades, inside the resort.' },
    stats: [
      { label: 'Headcount', value: `${count} of ${count}` },
      { label: 'At Base Lodge', value: String(count) },
      { label: 'Base Aid Station', value: '0' },
      { label: 'Decision', value: 'Cancelled' },
      { label: 'Incidents', value: 'None' },
    ],
    tour,
  };
}

const WEIGHTS: Record<string, number> = { plan: 0.2, pace: 0.2, group: 0.25, response: 0.15, headcount: 0.2 };

export function buildTourDebrief(state: MissionState, def: TourDef = KESTREL_TOUR): Debrief {
  const t = state.tour as TourState;
  const v = VOICES[def.id];
  if (t.stats.cancelled) return cancelledDebrief(state, t, def);
  const scores = [planCard(t, v), paceCard(t, v), groupCard(t), responseCard(t), headcountCard(t)];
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
    route: routeLines(t, v),
    regroups: regroupLines(t),
    incidents: incidentLines(t),
    experience: experience(t),
  };
  if (def.canCancel) {
    tour.rescues = rescueLines(state, t);
    tour.decisions = decisionLines(t);
  }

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
    connections: connections(t, def, v),
    suggestion: suggestion(t, def, v),
    stats,
    tour,
  };
}

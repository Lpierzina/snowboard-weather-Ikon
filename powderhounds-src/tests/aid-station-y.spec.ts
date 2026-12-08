import { describe, expect, it } from 'vitest';
import { boardText } from '../src/game/sign-boards';
import { planDriveToBay } from '../src/sim/autopilot';
import { AID_UNLOAD } from '../src/sim/evacuation';
import { closestPointOnPolyline, dist, normalize, pointAlong, samplePath, sub } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { EDGES, LIFT, NODES, edgeAllows } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { sledGroundHeight } from '../src/sim/snowmobile-ground';
import { aidBayTarget, navigate, signposts } from '../src/sim/wayfinding';

describe('Aid Station Y', () => {
  const fork = NODES['homeward-low'];
  const connector = EDGES.find((edge) => edge.id === 'aid-station-y');

  it('joins Homeward to the unchanged Aid Station, keeping the snowcat route to Base Lodge', () => {
    expect(connector).toMatchObject({ kind: 'groomed', a: 'homeward-low', b: 'aid' });
    expect(connector?.points.at(0)).toEqual(fork);
    expect(connector?.points.at(-1)).toEqual(NODES.aid);
    expect(edgeAllows(connector!, 'snowcat')).toBe(true);
    expect(findRoute('homeward-low', 'plaza', 'snowcat')).not.toBeNull();
    expect(AID_UNLOAD.handoff).toEqual(NODES.aid);
    expect(AID_UNLOAD.road).toBe(connector!.id);
  });

  it('keeps the tracked vehicle and signage away from the loading area on the signed groomed arm', () => {
    const points = planDriveToBay(NODES['bowl-bench']);
    expect(points.at(-1)).toEqual(AID_UNLOAD.center);
    expect(closestPointOnPolyline(fork, points).distance).toBeLessThan(1);
    expect(closestPointOnPolyline(LIFT.base, points).distance).toBeGreaterThan(220);
    const { snow } = new MissionSim('STORMLINE-0412');
    for (const { pos } of samplePath(connector!.points, 24, 30).slice(0, -4)) {
      expect(snow.surfaceAt(pos), `packed at ${pos.x},${pos.y}`).toBe('groomed');
    }

    const post = signposts().find((sign) => sign.node === 'homeward-low');
    const aid = post?.blades.find((blade) => blade.edgeId === connector!.id);
    const lodge = post?.blades.find((blade) => blade.to.some((destination) => destination.node === 'plaza'));
    expect(aid).toBeDefined();
    expect(lodge).toBeDefined();
    expect(boardText(aid!).title).toBe('BASE AID STATION');
    expect(dist(aid!.dir, normalize(sub(connector!.points[1], fork)))).toBeLessThan(.12);
  });

  it('joins the operating road without height steps or a sharp turn', () => {
    const homeward = EDGES.find((edge) => edge.id === 'homeward-mid')!;
    const approach = [pointAlong(homeward.points, homeward.length - 60), ...planDriveToBay(fork)];
    const samples = samplePath(approach, 8, 0).map(({ pos }) => pos);
    let lastGrade: number | null = null;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      const grade = (sledGroundHeight(b.x, b.y) - sledGroundHeight(a.x, a.y)) / dist(a, b);
      if (a.y >= fork.y) expect(Math.abs(grade), `grade near ${Math.round(b.x)},${Math.round(b.y)}`).toBeLessThan(.60);
      if (lastGrade !== null) expect(Math.abs(lastGrade - grade)).toBeLessThan(.20);
      lastGrade = grade;
    }
    const incoming = normalize(sub(fork, homeward.points.at(-2)!));
    const outbound = normalize(sub(connector!.points[1], fork));
    expect(incoming.x * outbound.x + incoming.y * outbound.y).toBeGreaterThan(Math.cos(Math.PI / 6));
  });

  it('gives the same turn and bay in its navigation readout, and never guides traffic down a closed connector', () => {
    const from = NODES['bowl-bench'];
    const request = { pos: from, facing: { x: 1, y: 0 }, mode: 'snowcat' as const, target: aidBayTarget() };
    const open = navigate(request);
    expect(open.target.pos).toEqual(AID_UNLOAD.center);
    expect(open.edges).toContain(connector!.id);
    expect(open.path.at(-1)).toEqual(AID_UNLOAD.center);
    expect(open.path.some((point) => dist(point, fork) < 1)).toBe(true);

    const closure = { edgeId: connector!.id, trail: connector!.name, at: AID_UNLOAD.center,
      zoneId: 'spruce-glades' as const, reason: 'debris' as const, text: 'Aid Station Y: avalanche debris' };
    const blocked = navigate({ ...request, closures: [closure] });
    expect(blocked.edges).not.toContain(connector!.id);
    expect(!blocked.reachable || blocked.beyond > 40).toBe(true);
    expect(planDriveToBay(from, new Set([connector!.id]))).toEqual([]);
  });
});

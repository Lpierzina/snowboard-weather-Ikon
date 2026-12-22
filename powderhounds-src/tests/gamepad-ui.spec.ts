import { describe, expect, it } from 'vitest';
import { XB } from '../src/app/gamepad';
import { focusKind, locate, padDir, revealDelta, rowNeighbour, signature, stepOverRows, stepValue, wrapIndex } from '../src/app/gamepad-ui';
import type { Box, ControlLike, FocusMemo } from '../src/app/gamepad-ui';

function control(tag: string, data: Record<string, string> = {}, attrs: Record<string, string> = {}): ControlLike {
  return { tagName: tag.toUpperCase(), id: attrs.id ?? '', dataset: data, getAttribute: (name) => attrs[name] ?? null };
}
const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, right: left + width, bottom: top + height });
const memo = (el: ControlLike, nth: number, index: number): FocusMemo => ({ sig: signature(el), nth, index });

describe('controller menu navigation', () => {
  it('reads the D-pad and nothing else as a direction', () => {
    expect([XB.up, XB.down, XB.left, XB.right].map(padDir)).toEqual(['up', 'down', 'left', 'right']);
    expect([XB.a, XB.b, XB.lb, XB.menu].map(padDir)).toEqual([null, null, null, null]);
  });

  it('runs round at both ends of a list', () => {
    expect(wrapIndex(4, 3, 1)).toBe(0);
    expect(wrapIndex(4, 0, -1)).toBe(3);
    expect(wrapIndex(4, 1, 1)).toBe(2);
    expect(wrapIndex(1, 0, 1)).toBe(0);
    expect(wrapIndex(0, 0, 1)).toBe(-1);
  });

  it('moves along a row, never onto the row above or below, and stops at its end', () => {
    // Two rows of two, then one wide button: the storm board.
    const boxes = [box(0, 0), box(110, 0), box(0, 50), box(110, 50), box(0, 100, 210)];
    expect(rowNeighbour(boxes, 0, 1)).toBe(1);
    expect(rowNeighbour(boxes, 1, -1)).toBe(0);
    expect(rowNeighbour(boxes, 3, -1)).toBe(2);
    expect(rowNeighbour(boxes, 1, 1)).toBe(-1);
    expect(rowNeighbour(boxes, 4, 1)).toBe(-1);
    expect(rowNeighbour(boxes, 4, -1)).toBe(-1);
  });

  it('takes the nearest control in a row of several, and one that is only partly level with it', () => {
    const row = [box(0, 0, 40), box(50, 0, 40), box(100, 0, 40), box(150, 12, 40)];
    expect(rowNeighbour(row, 0, 1)).toBe(1);
    expect(rowNeighbour(row, 2, -1)).toBe(1);
    expect(rowNeighbour(row, 2, 1)).toBe(3);
    expect(rowNeighbour([box(0, 0), box(110, 30)], 0, 1)).toBe(-1);
  });
});

describe('finding the focused control again after a redraw', () => {
  const mark = control('button', { act: 'zone', zone: 'north-bowl', action: 'mark' });
  const waypoint = control('button', { act: 'zone', zone: 'north-bowl', action: 'waypoint' });
  const close = control('button', { act: 'close-panel' });

  it('tells controls apart by what they act on, not by the state they are in', () => {
    expect(signature(mark)).not.toBe(signature(waypoint));
    expect(signature(mark)).not.toBe(signature(control('button', { act: 'zone', zone: 'spruce-line', action: 'mark' })));
    const off = control('button', { act: 'set', key: 'sound', value: '1' });
    const on = control('button', { act: 'set', key: 'sound', value: '0' });
    expect(signature(off)).toBe(signature(on));
    expect(signature(control('input', { padRange: 'intensity' }))).not.toBe(signature(control('input', { padRange: 'leftDeadZone' })));
    expect(signature(control('button', {}, { id: 'start-patrol' }))).not.toBe(signature(control('button')));
    // The order the attributes were written in does not matter.
    expect(signature(control('button', { zone: 'north-bowl', action: 'mark', act: 'zone' }))).toBe(signature(mark));
  });

  it('finds the same control when others have appeared around it', () => {
    const before = [close, mark, waypoint];
    const after = [close, control('button', { act: 'zone', zone: 'north-bowl', action: 'field' }), mark, waypoint].map(signature);
    expect(locate(after, memo(waypoint, 0, before.indexOf(waypoint)))).toBe(3);
  });

  it('keeps its place among controls that look the same', () => {
    const plain = control('button');
    const sigs = [plain, plain, plain].map(signature);
    expect(locate(sigs, memo(plain, 1, 1))).toBe(1);
    expect(locate(sigs, memo(plain, 2, 2))).toBe(2);
    // One of the three has gone: the last of its kind is the nearest there is.
    expect(locate(sigs.slice(0, 2), memo(plain, 2, 2))).toBe(1);
  });

  it('falls back to the control now standing where it stood only when asked to', () => {
    const sigs = [close, mark].map(signature);
    const gone = memo(waypoint, 0, 2);
    expect(locate(sigs, gone)).toBe(-1);
    expect(locate(sigs, gone, true)).toBe(1);
    expect(locate(sigs, memo(waypoint, 0, 0), true)).toBe(0);
    expect(locate([], gone, true)).toBe(-1);
  });
});

describe('sliders and sheets', () => {
  it('steps a slider on its grid without floating-point dust', () => {
    expect(stepValue(0.18, 0.05, 0.4, 0.01, 1)).toBe(0.19);
    expect(stepValue(0.1, 0.05, 0.4, 0.01, 1)).toBe(0.11);
    expect(stepValue(0.3, 0, 1, 0.05, -1)).toBe(0.25);
    expect(stepValue(1.55, 0.5, 1.6, 0.05, 1)).toBe(1.6);
    expect(stepValue(50, 0, 100, 1, -1)).toBe(49);
  });

  it('stops at the ends of the range and snaps a value that was off the grid', () => {
    expect(stepValue(0.4, 0.05, 0.4, 0.01, 1)).toBe(0.4);
    expect(stepValue(0, 0, 1, 0.05, -1)).toBe(0);
    expect(stepValue(0.52, 0, 1, 0.05, 1)).toBe(0.55);
    // No step given: a twentieth of the range.
    expect(stepValue(0, 0, 10, 0, 1)).toBe(0.5);
  });

  it('scrolls a sheet only as far as the focused control needs', () => {
    const view: Box = { left: 0, top: 100, right: 300, bottom: 500 };
    expect(revealDelta({ left: 0, top: 200, right: 300, bottom: 240 }, view, 10)).toBe(0);
    expect(revealDelta({ left: 0, top: 480, right: 300, bottom: 520 }, view, 10)).toBe(30);
    expect(revealDelta({ left: 0, top: 80, right: 300, bottom: 120 }, view, 10)).toBe(-30);
    // Taller than the sheet: its top is what gets shown.
    expect(revealDelta({ left: 0, top: 300, right: 300, bottom: 900 }, view, 10)).toBe(190);
  });

  it('knows what left, right and A mean on a control', () => {
    expect(focusKind(control('input', {}, { type: 'range' }))).toBe('slider');
    expect(focusKind(control('div', {}, { role: 'slider' }))).toBe('slider');
    expect(focusKind(control('button', {}, { role: 'switch' }))).toBe('switch');
    expect(focusKind(control('input', {}, { type: 'checkbox' }))).toBe('switch');
    expect(focusKind(control('select'))).toBe('select');
    expect(focusKind(control('a', {}, { href: '#' }))).toBe('link');
    expect(focusKind(control('input'))).toBe('text');
    expect(focusKind(control('button', { act: 'pause' }))).toBe('button');
  });
});

describe('Up and down over a row of radio options', () => {
  // The title screen: two Lead cards, the Ride row (2), the Lens row (4), the Goggles row (3), then Start Patrol.
  const group = ['lead', 'lead', 'ride', 'ride', 'lens', 'lens', 'lens', 'lens', 'gog', 'gog', 'gog', null];
  const checked = [true, false, true, false, false, false, true, false, true, false, false, false];

  it('makes each row one stop, landing on its checked option', () => {
    expect(stepOverRows(group, checked, 11, -1)).toBe(8);
    expect(stepOverRows(group, checked, 8, -1)).toBe(6);
    expect(stepOverRows(group, checked, 6, -1)).toBe(2);
    expect(stepOverRows(group, checked, 2, -1)).toBe(0);
    expect(stepOverRows(group, checked, 1, 1)).toBe(2);
    expect(stepOverRows(group, checked, 9, 1)).toBe(11);
  });

  it('falls off the ends for the caller to run round, and leaves controls outside a row as they were', () => {
    expect(stepOverRows(group, checked, 0, -1)).toBe(-1);
    expect(stepOverRows(group, checked, 11, 1)).toBe(12);
    expect(stepOverRows([null, null, null], [false, false, false], 1, 1)).toBe(2);
    // A row with nothing checked is entered at its near end.
    expect(stepOverRows([null, 'r', 'r', null], [false, false, false, false], 0, 1)).toBe(1);
    expect(stepOverRows([null, 'r', 'r', null], [false, false, false, false], 3, -1)).toBe(2);
  });
});

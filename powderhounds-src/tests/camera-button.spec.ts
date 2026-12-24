// The Camera button on a touchscreen: the same button in the same place whoever is played, saying which view is on
// screen and what a tap gives next. A play-test on a phone could not find how to change Moxie's camera at all: her
// briefing named a camera button that only the Lead had.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import type { LeadCameraMode } from '../src/app/camera';
import { footBriefLines } from '../src/ui/heli-panels';
import { DOG_CAMERA_SHORT, dogCameraNow, leadCameraStrip } from '../src/ui/panels';

interface Fake {
  touch?: boolean;
  moxie?: boolean;
  camera?: 'follow' | 'tactical';
  eyes?: boolean;
  lead?: LeadCameraMode;
  webgl?: boolean;
  modal?: boolean;
}

const appOf = (f: Fake): App => ({
  view: 'field',
  modal: f.modal ? 'pause' : null,
  touch: f.touch ?? true,
  controllerActive: false,
  playingMoxie: f.moxie ?? false,
  dogFollowAvailable: f.webgl ?? true,
  sim: { state: { phase: 'field', control: { camera: f.camera ?? 'follow' } } },
  settings: { moxieEyes: f.eyes ?? false, goggles: 'on' },
  leadCamera: f.lead ?? 'follow',
  leadFollowActive: (f.lead ?? 'follow') === 'follow',
  leadAwareness: '',
  leadFollowHold: '',
  drivingCat: false,
  catCamera: 'cab',
  catViewShown: null,
  heli: null,
}) as unknown as App;

const button = (html: string): { label: string; now: string } | null => {
  const m = /<button[^>]*data-act="lead-camera-next"[^>]*aria-label="([^"]*)"[^>]*>.*?<small class="btn__now">([^<]*)<\/small>/.exec(html);
  return m ? { label: m[1], now: m[2] } : null;
};

describe('The Camera button on a touchscreen', () => {
  it("played as Moxie, there is one, and it names her view on screen and the next one round: behind her, from above, her eyes", () => {
    const behind = button(leadCameraStrip(appOf({ moxie: true })));
    expect(behind).toEqual({ label: 'Camera: Behind her. Tap for From above', now: DOG_CAMERA_SHORT.follow });
    const above = button(leadCameraStrip(appOf({ moxie: true, camera: 'tactical' })));
    expect(above).toEqual({ label: 'Camera: From above. Tap for Her eyes', now: DOG_CAMERA_SHORT.tactical });
    const eyes = button(leadCameraStrip(appOf({ moxie: true, eyes: true })));
    expect(eyes).toEqual({ label: 'Camera: Her eyes. Tap for Behind her', now: DOG_CAMERA_SHORT.eyes });
    expect(dogCameraNow(appOf({ moxie: true, camera: 'tactical', eyes: true }))).toBe('tactical');
    // Her strip is the camera alone: the Lead's own buttons (look behind, goggles) are not hers.
    const strip = leadCameraStrip(appOf({ moxie: true }));
    expect(strip).toContain('lead-camera-strip--moxie');
    expect(strip).not.toContain('lead-rear');
    expect(strip).not.toContain('goggles-flip');
  });

  it('without the follow camera her view from above is the only one, and the button says so without promising another', () => {
    expect(button(leadCameraStrip(appOf({ moxie: true, camera: 'tactical', webgl: false })))).toEqual({ label: 'Camera: From above. Tap for the next view', now: 'From above' });
  });

  it("as the Lead it is the same button, naming the view on screen and the next of the four", () => {
    const steps: [LeadCameraMode, string, string][] = [
      ['follow', 'Behind', 'Above'],
      ['elevated', 'Above', '2-D map'],
      ['tactical', '2-D map', 'First person'],
      ['first', 'First person', 'Behind'],
    ];
    for (const [mode, now, next] of steps) {
      expect(button(leadCameraStrip(appOf({ lead: mode }))), mode).toEqual({ label: `Camera: ${now}. Tap for ${next}`, now });
    }
    expect(leadCameraStrip(appOf({ lead: 'follow' }))).toContain('lead-rear');
  });

  it('a keyboard has its keys instead, and a sheet over the game hides it', () => {
    expect(leadCameraStrip(appOf({ moxie: true, touch: false }))).toBe('');
    expect(button(leadCameraStrip(appOf({ touch: false })))).toBeNull();
    expect(leadCameraStrip(appOf({ moxie: true, modal: true }))).toBe('');
  });

  it("Moxie's briefing at the foot names the button by its label on a touchscreen", () => {
    const touch = { touch: true, controllerActive: false, heli: null } as unknown as App;
    const ways = footBriefLines(touch, 15).ways.map(([, t]) => t).join(' ');
    expect(ways).toContain('the Camera button: every squirrel near her');
    expect(ways).toContain('the Camera button again');
  });
});

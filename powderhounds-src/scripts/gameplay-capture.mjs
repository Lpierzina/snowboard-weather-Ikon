// Optional browser evidence. Capture real composited frames and retain their wall-clock timing.
// The checks themselves do not need ffmpeg; only --captures does.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const convert = promisify(execFile);

export async function beginCapture(page, directory) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp });
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1200, maxHeight: 760, everyNthFrame: 1 });
  return async () => {
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    if (frames.length < 2) throw new Error('No composited gameplay frames recorded');
    const tmp = await mkdtemp(join(tmpdir(), 'powderhounds-frames-'));
    try {
      await mkdir(directory, { recursive: true });
      const inputs = [];
      for (let i = 0; i < frames.length; i++) {
        const name = `${i}.jpg`;
        await writeFile(join(tmp, name), Buffer.from(frames[i].data, 'base64'));
        const dt = i + 1 < frames.length ? frames[i + 1].at - frames[i].at : .3;
        inputs.push(`file ${name}\nduration ${Math.max(.034, Math.min(1, dt || .034))}`);
      }
      inputs.push(`file ${frames.length - 1}.jpg`);
      await writeFile(join(tmp, 'inputs.ffconcat'), inputs.join('\n'));
      await convert('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(tmp, 'inputs.ffconcat'),
        '-vf', 'fps=24,format=yuv420p', '-c:v', 'libx264', '-threads', '2', '-movflags', '+faststart', join(directory, 'recording_demo.mp4')]);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  };
}

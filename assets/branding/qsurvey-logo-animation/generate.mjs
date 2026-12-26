import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const frameCount = 60;
const file = (path) => new URL(path, import.meta.url);

const [navyShape, orangeShape] = readFileSync(file('../../../client/src/logo.svg'), 'utf8')
  .match(/<path\b[^>]*\/>/g);

function ffmpeg(args, input) {
  return execFileSync('ffmpeg', ['-loglevel', 'error', ...args, 'pipe:1'], { input });
}

// 0 is the resting logo and 1 is fully extended.
function extension(frame) {
  if (frame < 10) return 0;
  if (frame <= 25) return (1 - Math.cos((Math.PI * (frame - 9)) / 16)) / 2;
  if (frame <= 31) return 1;
  // Accelerate inward, overshoot slightly, recoil once, then rest.
  if (frame <= 36) return 1 - 0.8 * ((frame - 31) / 5) ** 2;
  if (frame === 37) return -0.045;
  if (frame === 38) return 0.018;
  return 0;
}

function renderFrame(frame) {
  const amount = extension(frame);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<g transform="translate(40 75) scale(0.74)">
${navyShape}
<g transform="translate(${110 * amount} ${-50 * amount}) rotate(${-6 * amount} 340 238)">
${orangeShape}
</g>
</g>
</svg>`;
  // Render at twice the size, then scale down for smooth edges.
  return ffmpeg([
    '-f', 'svg_pipe', '-frame_size', String(Buffer.byteLength(svg)), '-width', '1024', '-i', 'pipe:0',
    '-vf', 'scale=512:512:flags=lanczos', '-f', 'image2pipe', '-c:v', 'png',
  ], svg);
}

const frames = Array.from({ length: frameCount }, (_, frame) => renderFrame(frame));
writeFileSync(file('qsurvey-logo-static.png'), frames[0]);

// -gifflags 0 stores full frames instead of cropped differences.
const gif = ffmpeg([
  '-f', 'image2pipe', '-framerate', '20', '-i', 'pipe:0',
  '-filter_complex', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none',
  '-gifflags', '0', '-f', 'gif',
], Buffer.concat(frames));
writeFileSync(file('qsurvey-logo-outward.gif'), gif);

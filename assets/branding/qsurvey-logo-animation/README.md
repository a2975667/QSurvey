# QSurvey logo animation

- `qsurvey-logo-outward.gif`: transparent 512 × 512 GIF, 20 fps, three-second loop.
- `qsurvey-logo-static.png`: the logo at rest, for places that should not animate.

Both files are generated from `client/src/logo.svg`. To rebuild them, install FFmpeg
with `librsvg` support and run this from the repository root:

```bash
node assets/branding/qsurvey-logo-animation/generate.mjs
```

# SP09 · Window & Leakage Analyzer

Interactive tool for **windowing effects and spectral leakage**: compare common windows on finite
sinusoids and measure main-lobe width, side-lobe levels and related figures of merit.
EE4999 Signal Processing Project.

- **Live app:** https://signal-processing-project.netlify.app/ (installable, works offline)
- **Android:** the APK on the [`android-latest` release](https://github.com/shirish-raj-gupta/Signal-Processing-Project/releases/tag/android-latest)
- **iOS:** add the live app to the home screen from Safari; the Capacitor project in `ios/` builds on macOS with Xcode

## Features

- **Leakage Explorer:** one or two finite tones, optional white noise, any window, zero-padding.
  Shows the DTFT with the N-point DFT bins on top, the time domain, and the noise floor predicted
  from the window's ENBW.
- **Window Comparison:** overlaid responses, window shapes, and nine figures of merit:
  null-to-null, −3 dB and −6 dB width, peak side lobe, coherent gain, ENBW, scalloping loss,
  worst-case processing loss, and side-lobe roll-off. Trade-off charts, plus CSV and PNG export.
- **Resolution:** the smallest separation at which a tone ΔL dB weaker is still detectable, for
  each window.
- **Theory:** the concepts and formulas in brief.
- **Twelve windows:** rectangular, Hann, Hamming, Blackman, Blackman–Harris, flat-top, Kaiser (β),
  Bartlett, Tukey (α), Gaussian (σ), Nuttall and Dolph–Chebyshev (side-lobe level).
- **Also:** dark mode, and links that restore every setting.
- **Own DSP code:** all signal processing (FFT, windows, metric extraction) is in [`src/dsp`](src/dsp),
  with no DSP library. It is checked by 37 tests and a SciPy cross-check of every window.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + DOM tests
npm run build      # type-check and production build (dist/)
```

Netlify builds and deploys every push to `main`. CI (`.github/workflows/ci.yml`) also runs the
tests, publishes `dist/` to the `gh-pages` branch and builds the Android APK.

## Validation, report and demo video

```bash
npm run metrics                       # engine metrics -> report/data/app_metrics.json
python scripts/validate_scipy.py      # SciPy cross-check, report tables and figures
python scripts/screenshots.py         # report screenshots (needs `npx vite preview --port 4173`)
python scripts/record_demo.py         # silent captioned demo video (same server; --rehearse first)
```

Reports are in [`report/`](report): `midterm.tex` and `final.tex`. Build each with
`pdflatex --disable-installer`, run twice. Problems met during development and how they were
fixed are logged in [DEVLOG.md](DEVLOG.md).

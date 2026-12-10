# Sajad Azizi — personal research website

A static academic website for attosecond physics, molecular photoionization and scientific computing. No build step or external JavaScript dependencies are required for the portfolio pages.

## Pages

- `index.html`: research introduction, analytical phase illustration and selected work.
- `research.html`: research stories, eMOL, proposed directions and scientific computing.
- `publications.html`: journal articles, manuscripts/preprints and doctoral thesis.
- `emol.html`: code overview and embedded N₂, H₂O and NO explorers.
- `cv.html`: career timeline; no downloadable CV.
- `contact.html`: public professional contact information.
- `presentations.html` and `certifications.html`: talks, teaching and training, linked from the footer.

## Preview locally

Run `python3 -m http.server 8765` from this directory, then open `http://localhost:8765/`.

## Assets and conventions

- `assets/style.css` and `assets/site.js`: shared visual style and accessible mobile navigation.
- `assets/phase-portrait.{js,css}`: analytical model D± = Y₀₀ ± 0.7iY₂₀. `assets/figs/phase-portrait.svg` is the fallback when JavaScript is unavailable. This illustration is not experimental data.
- `assets/emol.{js,css}` and `assets/tabs.js`: explorer wrapper, navigation and iframe sizing.
- `assets/viz/`: self-contained scientific explorers and their shared presentation assets. Keep numerical payloads and scientific checks intact when editing presentation.

Use accurate publication statuses. N₂ and H₂O distinguish eMOL 0.1.1 release results from their earlier campaigns. The completed `benchmark_011` N₂ and H₂O 1b₁ scans each contain 40 one-photon energies (1–40 eV) and 28 sidebands (12–39 eV), with a 1 eV probe. The historical campaigns refused N₂ at 17 eV and H₂O 1b₁ at 22, 23, 24, 25, 32 and 34 eV; these remain gaps only in those historical datasets. The H₂O 3a₁ 800 nm snapshot is retained from the earlier P2 data and is not part of the 1 eV refresh. The complete application proposal is not part of the site.

The shared header and footer are static HTML so links work without JavaScript; keep them consistent across the eight public pages. The `v=` asset query strings should be updated when deploying changed shared assets to avoid stale browser caches.

External web links open in a new tab with `target="_blank" rel="noopener"` and a visually hidden “opens in a new tab” hint. Internal page links keep normal navigation; email links use `mailto:`.

## Refresh the N₂ and H₂O release data

The exporters read a local mirror of the small production artifacts, preserving paths relative to `/hppfs/scratch/08/di35ker/emol/`. The current 1 eV sources are `benchmark_011/n2/n2_run` and `benchmark_011/h2o_1b1/h2o_1b1_run`, from release commit `01c4c43f74ac0fc44564ce070355dfff30240fc9`. Use these production results and the explicitly recorded older campaigns, never HDF5 files from development builds. Each exported asset records its source files and SHA256 hashes. The mirror needs dipoles, sideband amplitudes and delay products, inputs, logs and run records; large wavefunction artifacts are unnecessary. Retain the existing non-1 eV datasets and their original provenance during this refresh.

With Python, NumPy, SciPy and h5py installed, run from this repository (substitute your mirror and scientific checkout paths):

```bash
python3 scripts/export_n2_release.py --cache /path/to/n2-mirror --source-root /path/to/mpi_static_exchangeHF --baseline /path/to/previous/n2-release-data.js
python3 scripts/export_h2o_release.py --cache /path/to/h2o-mirror --baseline /path/to/previous/h2o-release-data.js
node scripts/check_n2_release.cjs
node scripts/check_h2o_release.cjs
```

Keep copies of the previous browser assets as the baselines. The N₂ mirror also contains its historical campaign artifacts; the scientific checkout supplies its existing independent ePolyScat reference. The H₂O exporter carries forward its historical campaign and 800 nm channel from the baseline, including their numerical reference vectors and source hashes. The checkers validate angular evaluation, cross-section integrals, full photon-tensor contractions, exact harmonic pairs and undefined nodes. Preview both `emol.html#n2` and `emol.html#h2o`, including their full-screen pages and mobile layouts, after a refresh. Preserve refused-energy gaps and the separate 1 eV and 800 nm probes.

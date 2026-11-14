# Spoolmark log-map WASM

Browser build of [geometry-central](https://geometry-central.net/)'s
logarithmic map (`AffineLocal` / `AffineAdaptive` / `VectorHeat`) for sticker
UV charts. Supports vertex or face+barycentric seeds via `gc_compute_logmap_ex`.

## Licenses

The shipped `logmap.wasm` / `logmap.js` combine:

| Component | License | Notes |
| --- | --- | --- |
| geometry-central | MIT | Overlay replaces LGPL `SimplicialLDLT` PD solver |
| Eigen 3.3.9 | MPL-2.0 (+ BSD files) | Built with `-DEIGEN_MPL2_ONLY` (no LGPL modules) |
| Emscripten JS runtime | MIT (elected) / NCSA | Glue inside `logmap.js` |

Full texts live in [`licenses/vendored/`](../../licenses/vendored/) and are republished
under [`public/licenses/`](../../public/licenses/) + `THIRD_PARTY_NOTICES.md`
(`npm run licenses`).

## Prerequisites

- [emsdk](https://emscripten.org/docs/getting_started/downloads.html) 3.1.x+
- CMake 3.14+
- Network once (Eigen auto-download)

```bash
git clone --depth 1 https://github.com/nmwsharp/geometry-central.git
# from this directory:
ln -sfn /path/to/geometry-central geometry-central

source /path/to/emsdk/emsdk_env.sh
cmake -B build -DCMAKE_BUILD_TYPE=Release -DGC_ALWAYS_DOWNLOAD_EIGEN=ON
# CMake copies overlays/positive_definite_solvers.cpp over geometry-central
# and compiles with -DEIGEN_MPL2_ONLY -fexceptions.
cmake --build build -j2 --target logmap_wasm
```

Copy artifacts into the app:

```bash
cp build/logmap.js build/logmap.wasm ../../public/logmap/
cp build/logmap.js build/logmap.wasm ../../src/wasm/
npm run licenses   # refresh THIRD_PARTY_NOTICES + public/licenses copies
```

CI and local `npm test` use the **checked-in** `src/wasm/logmap.{js,wasm}` —
emsdk is not required for everyday development.

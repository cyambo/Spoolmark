# Spoolmark log-map WASM

Browser build of [geometry-central](https://geometry-central.net/)'s
**AffineLocal** logarithmic map for sticker UV charts.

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
cmake --build build -j2 --target logmap_wasm
```

Copy artifacts into the app:

```bash
cp build/logmap.js build/logmap.wasm ../../public/logmap/
cp build/logmap.js build/logmap.wasm ../../src/wasm/
```

CI and local `npm test` use the **checked-in** `src/wasm/logmap.{js,wasm}` —
emsdk is not required for everyday development.

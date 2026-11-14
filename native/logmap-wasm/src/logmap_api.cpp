/**
 * Minimal geometry-central WASM API: local logarithmic map for sticker UVs.
 *
 * Input must be a manifold triangle mesh (possibly with boundary), welded and
 * compact (every vertex 0..nVerts-1 referenced by ≥1 face). Caller should pass
 * a local geodesic neighborhood around the sticker seed.
 *
 * Strategies (LogMapStrategy):
 *   0 = AffineLocal   (fast, default)
 *   1 = AffineAdaptive (better around curvature / folds)
 *   2 = VectorHeat     (classic VHM log map)
 *
 * Seed: either a vertex (seedFace < 0) or a face + barycentric coords.
 * Face seeds blend the three corner log maps in the face tangent basis —
 * important when the sticker origin sits mid-triangle on coarse STLs.
 */
#include "geometrycentral/surface/manifold_surface_mesh.h"
#include "geometrycentral/surface/surface_point.h"
#include "geometrycentral/surface/vector_heat_method.h"
#include "geometrycentral/surface/vertex_position_geometry.h"

#include <cmath>
#include <cstdint>
#include <exception>
#include <memory>
#include <string>
#include <vector>

using namespace geometrycentral;
using namespace geometrycentral::surface;

namespace {

struct LastError {
  std::string message;
};

LastError& lastError() {
  static LastError err;
  return err;
}

LogMapStrategy parseStrategy(int strategy) {
  switch (strategy) {
  case 1:
    return LogMapStrategy::AffineAdaptive;
  case 2:
    return LogMapStrategy::VectorHeat;
  default:
    return LogMapStrategy::AffineLocal;
  }
}

} // namespace

extern "C" {

const char* gc_logmap_last_error() { return lastError().message.c_str(); }

/**
 * Extended log map: face or vertex seed + strategy selection.
 *
 * positions: nVerts * 3 doubles (xyz)
 * faces: nFaces * 3 ints (0-based)
 * seedFace < 0 → seed at seedVertex
 * seedFace ≥ 0 → seed at face with barycentric (b0,b1,b2); seedVertex ignored
 * strategy: 0 AffineLocal, 1 AffineAdaptive, 2 VectorHeat
 * outXY: nVerts * 2 doubles — tangent (x,y); magnitude ≈ geodesic distance.
 *        Invalid verts written as NaN.
 *
 * Returns 0 on success, nonzero on failure (see gc_logmap_last_error).
 */
int gc_compute_logmap_ex(
    const double* positions,
    int nVerts,
    const int* faces,
    int nFaces,
    int seedVertex,
    int seedFace,
    double b0,
    double b1,
    double b2,
    int strategy,
    double* outXY) {
  lastError().message.clear();
  if (!positions || !faces || !outXY || nVerts < 3 || nFaces < 1) {
    lastError().message = "invalid arguments";
    return 1;
  }
  if (seedFace < 0) {
    if (seedVertex < 0 || seedVertex >= nVerts) {
      lastError().message = "seedVertex out of range";
      return 2;
    }
  } else if (seedFace >= nFaces) {
    lastError().message = "seedFace out of range";
    return 2;
  }

  try {
    std::vector<std::vector<size_t>> polygons;
    polygons.reserve(static_cast<size_t>(nFaces));
    for (int f = 0; f < nFaces; f++) {
      int a = faces[f * 3 + 0];
      int b = faces[f * 3 + 1];
      int c = faces[f * 3 + 2];
      if (a < 0 || b < 0 || c < 0 || a >= nVerts || b >= nVerts || c >= nVerts) {
        lastError().message = "face index out of range";
        return 3;
      }
      if (a == b || b == c || a == c) continue;
      polygons.push_back(
          {static_cast<size_t>(a), static_cast<size_t>(b), static_cast<size_t>(c)});
    }
    if (polygons.empty()) {
      lastError().message = "no valid faces";
      return 4;
    }

    std::unique_ptr<ManifoldSurfaceMesh> mesh;
    try {
      mesh.reset(new ManifoldSurfaceMesh(polygons));
    } catch (const std::exception& e) {
      lastError().message = std::string("mesh not manifold: ") + e.what();
      return 5;
    }

    if (mesh->nVertices() != static_cast<size_t>(nVerts)) {
      lastError().message =
          "vertex count mismatch after manifold build (pass compact welded mesh)";
      return 6;
    }

    VertexData<Vector3> positionsData(*mesh);
    for (Vertex v : mesh->vertices()) {
      size_t i = v.getIndex();
      positionsData[v] =
          Vector3{positions[i * 3 + 0], positions[i * 3 + 1], positions[i * 3 + 2]};
    }

    VertexPositionGeometry geometry(*mesh, positionsData);
    VectorHeatMethodSolver solver(geometry);
    LogMapStrategy strat = parseStrategy(strategy);

    VertexData<Vector2> logmap;
    int zeroAt = -1;

    if (seedFace >= 0) {
      // Remap caller face index → mesh face: ManifoldSurfaceMesh may drop
      // degenerate polygons, so walk the same filter used above.
      int built = -1;
      Face seedF;
      bool found = false;
      for (int f = 0; f < nFaces; f++) {
        int a = faces[f * 3 + 0];
        int b = faces[f * 3 + 1];
        int c = faces[f * 3 + 2];
        if (a == b || b == c || a == c) continue;
        built++;
        if (f == seedFace) {
          seedF = mesh->face(static_cast<size_t>(built));
          found = true;
          break;
        }
      }
      if (!found) {
        lastError().message = "seedFace was degenerate / dropped";
        return 7;
      }

      double sum = b0 + b1 + b2;
      if (!(sum > 1e-12) || !std::isfinite(sum)) {
        lastError().message = "invalid barycentric coords";
        return 8;
      }
      Vector3 bary{b0 / sum, b1 / sum, b2 / sum};
      // Clamp tiny negatives from float snap.
      bary.x = std::max(0.0, bary.x);
      bary.y = std::max(0.0, bary.y);
      bary.z = std::max(0.0, bary.z);
      double s2 = bary.x + bary.y + bary.z;
      bary /= s2;

      SurfacePoint sp(seedF, bary);
      logmap = solver.computeLogMap(sp, strat);
      // Face blend is already centered at the SurfacePoint — do not zero a corner.
    } else {
      Vertex seed = mesh->vertex(static_cast<size_t>(seedVertex));
      logmap = solver.computeLogMap(seed, strat);
      zeroAt = seedVertex;
    }

    const double nan = std::nan("");
    for (int i = 0; i < nVerts; i++) {
      outXY[i * 2 + 0] = nan;
      outXY[i * 2 + 1] = nan;
    }

    for (Vertex v : mesh->vertices()) {
      size_t i = v.getIndex();
      Vector2 uv = logmap[v];
      if (!std::isfinite(uv.x) || !std::isfinite(uv.y)) continue;
      outXY[i * 2 + 0] = uv.x;
      outXY[i * 2 + 1] = uv.y;
    }

    if (zeroAt >= 0 && zeroAt < nVerts) {
      outXY[zeroAt * 2 + 0] = 0.0;
      outXY[zeroAt * 2 + 1] = 0.0;
    }
    return 0;
  } catch (const std::exception& e) {
    lastError().message = e.what();
    return 10;
  } catch (...) {
    lastError().message = "unknown exception";
    return 11;
  }
}

/**
 * Back-compat: AffineLocal at a vertex seed.
 */
int gc_compute_logmap(
    const double* positions,
    int nVerts,
    const int* faces,
    int nFaces,
    int seedVertex,
    double* outXY) {
  return gc_compute_logmap_ex(
      positions, nVerts, faces, nFaces, seedVertex, -1, 0, 0, 0, 0, outXY);
}

} // extern "C"

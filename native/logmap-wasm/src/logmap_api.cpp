/**
 * Minimal geometry-central WASM API: local logarithmic map for sticker UVs.
 *
 * Input must be a manifold triangle mesh (possibly with boundary), welded and
 * compact (every vertex 0..nVerts-1 referenced by ≥1 face). Caller should pass
 * a local geodesic neighborhood around the sticker seed.
 */
#include "geometrycentral/surface/manifold_surface_mesh.h"
#include "geometrycentral/surface/vertex_position_geometry.h"
#include "geometrycentral/surface/vector_heat_method.h"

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

} // namespace

extern "C" {

const char* gc_logmap_last_error() { return lastError().message.c_str(); }

/**
 * Compute log map centered at seedVertex.
 *
 * positions: nVerts * 3 doubles (xyz)
 * faces: nFaces * 3 ints (0-based)
 * outXY: nVerts * 2 doubles — tangent (x,y); magnitude ≈ geodesic distance.
 *        Invalid verts written as NaN.
 *
 * Returns 0 on success, nonzero on failure (see gc_logmap_last_error).
 */
int gc_compute_logmap(
    const double* positions,
    int nVerts,
    const int* faces,
    int nFaces,
    int seedVertex,
    double* outXY) {
  lastError().message.clear();
  if (!positions || !faces || !outXY || nVerts < 3 || nFaces < 1) {
    lastError().message = "invalid arguments";
    return 1;
  }
  if (seedVertex < 0 || seedVertex >= nVerts) {
    lastError().message = "seedVertex out of range";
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

    Vertex seed = mesh->vertex(static_cast<size_t>(seedVertex));
    VertexData<Vector2> logmap =
        solver.computeLogMap(seed, LogMapStrategy::AffineLocal);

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

    outXY[seedVertex * 2 + 0] = 0.0;
    outXY[seedVertex * 2 + 1] = 0.0;
    return 0;
  } catch (const std::exception& e) {
    lastError().message = e.what();
    return 10;
  } catch (...) {
    lastError().message = "unknown exception";
    return 11;
  }
}

} // extern "C"

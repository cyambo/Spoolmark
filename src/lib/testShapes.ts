/**
 * Generated test models: shapes with surfaces that are hard for sticker
 * placement (deep grooves, rims, holes, sharp steps, saddles, tight curves).
 *
 * Built with Manifold, so every one is a closed, watertight solid. Units are
 * mm, Z up, resting on Z = 0. `npm run fixtures:shapes` writes them to
 * testdata/fixtures/shapes/ as binary STLs to load in the app;
 * testShapes.test.ts checks that those files still match this code.
 */
import * as THREE from 'three'
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import { getManifold } from './manifold'

export type TestShape = {
  /** File name without extension. */
  name: string
  /** What the shape is for. */
  tests: string
  /** Number of through-holes (Manifold genus). */
  genus: number
  build: (m: ManifoldToplevel) => Manifold
}

/**
 * 0 on the ridges, 1 at the bottom of a groove at every multiple of π, with a
 * rounded bottom (a V-shaped bottom folds the mesh's triangles over each
 * other). `width` is the groove's half-width, as a fraction of the spacing.
 */
const groove = (a: number, width: number) => Math.exp(-((Math.sin(a) / width) ** 2))

/** Move a solid so it rests on Z = 0, centered in X and Y. */
function seat(solid: Manifold): Manifold {
  const { min, max } = solid.boundingBox()
  return solid.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]])
}

export const TEST_SHAPES: TestShape[] = [
  {
    name: 'grooved-sphere',
    tests: 'Deep, narrow, winding grooves between broad ridges, like brain sulci',
    genus: 0,
    build: ({ Manifold }) =>
      seat(
        Manifold.sphere(35, 192)
          .refineToLength(0.8)
          .warp((v) => {
          const r = Math.hypot(v[0], v[1], v[2])
          const theta = Math.atan2(v[1], v[0])
          const phi = Math.acos(v[2] / r)
          // Grooves that wind round the axis bunch up at the poles, where
          // they would fold the mesh: fade them, and the other set's wobble,
          // out towards the top and bottom.
          const pole = Math.sin(phi) ** 2
          const a = 7 * theta + 2.5 * Math.sin(4 * phi)
          const b = 6 * phi + 2 * pole * Math.sin(3 * theta)
          const depth = 3.5 * Math.max(pole * groove(a, 0.45), groove(b, 0.45))
          const k = (r - depth) / r
          v[0] *= k
          v[1] *= k
          v[2] *= k
        }),
      ),
  },
  {
    name: 'fluted-vase',
    tests: 'Regular vertical flutes on a curved profile that narrows and flares',
    genus: 0,
    build: ({ Manifold, CrossSection }) => {
      const profile: [number, number][] = [[0, 0]]
      for (let i = 0; i <= 40; i++) {
        const z = (i / 40) * 70
        profile.push([18 + 7 * Math.sin((z / 70) * Math.PI * 1.4 + 0.3), z])
      }
      profile.push([0, 70])
      return seat(
        Manifold.revolve(new CrossSection([profile]), 192)
          .refineToLength(1.2)
          .warp((v) => {
            const r = Math.hypot(v[0], v[1])
            if (r < 1e-6) return
            const theta = Math.atan2(v[1], v[0])
            const k = (r - 2 * groove(6 * theta, 0.5) * Math.min(1, r / 10)) / r
            v[0] *= k
            v[1] *= k
          }),
      )
    },
  },
  {
    name: 'mug',
    tests: 'Hollow with a thin rim, a concave inside, and a handle with a hole through it',
    genus: 1,
    build: ({ Manifold, CrossSection }) => {
      const body = Manifold.cylinder(50, 30, 30, 160)
      const inside = Manifold.cylinder(50, 27, 27, 160).translate([0, 0, 3])
      const handle = Manifold.revolve(CrossSection.circle(4, 48).translate([14, 0]), 96)
        .rotate([90, 0, 0])
        .translate([30, 0, 25])
      return seat(body.add(handle).subtract(inside))
    },
  },
  {
    name: 'holed-plate',
    tests: 'A thin flat plate with round holes and a slot: thin walls, sharp edges, gaps',
    genus: 4,
    build: ({ Manifold }) => {
      let plate = Manifold.cube([70, 45, 3], true)
      for (const [x, d] of [
        [-22, 4],
        [-8, 8],
        [10, 12],
      ]) {
        plate = plate.subtract(Manifold.cylinder(10, d / 2, d / 2, 64, true).translate([x, 8, 0]))
      }
      const slot = Manifold.union([
        Manifold.cube([30, 5, 10], true),
        Manifold.cylinder(10, 2.5, 2.5, 48, true).translate([-15, 0, 0]),
        Manifold.cylinder(10, 2.5, 2.5, 48, true).translate([15, 0, 0]),
      ]).translate([0, -12, 0])
      return seat(plate.subtract(slot))
    },
  },
  {
    name: 'terraces',
    tests: 'Stepped pyramid: flat faces meeting at sharp 90° convex and concave edges',
    genus: 0,
    build: ({ Manifold }) =>
      seat(
        Manifold.union(
          [60, 48, 36, 24, 12].map((w, i) => Manifold.cube([w, w, 6], true).translate([0, 0, 3 + i * 6])),
        ),
      ),
  },
  {
    name: 'wave-tile',
    tests: 'A tile with a smooth rolling top: gentle bumps and dips, no sharp edges on top',
    genus: 0,
    build: ({ Manifold }) =>
      seat(
        Manifold.cube([70, 70, 8], true)
          .refineToLength(1)
          .warp((v) => {
            const t = (v[2] + 4) / 8 // 0 at the bottom, 1 on top
            v[2] += t * 3 * Math.sin(v[0] / 6) * Math.cos(v[1] / 8)
          }),
      ),
  },
  {
    name: 'saddle',
    tests: 'Negative curvature: curves up one way and down the other',
    genus: 0,
    build: ({ Manifold }) =>
      seat(
        Manifold.cube([60, 60, 6], true)
          .refineToLength(1)
          .warp((v) => {
            v[2] += (v[0] * v[0] - v[1] * v[1]) / 120
          }),
      ),
  },
  {
    name: 'torus',
    tests: 'A ring: curved both ways on the outside, saddle-shaped on the inside, hole in the middle',
    genus: 1,
    build: ({ Manifold, CrossSection }) =>
      seat(Manifold.revolve(CrossSection.circle(9, 64).translate([22, 0]), 160)),
  },
  {
    name: 'pen',
    tests: 'A narrow 8 mm cylinder with a round tip: stickers wider than the surface they sit on',
    genus: 0,
    build: ({ Manifold }) =>
      seat(Manifold.cylinder(80, 4, 4, 96).add(Manifold.sphere(4, 96).translate([0, 0, 80]))),
  },
  {
    name: 'gem',
    tests: 'Low-poly icosahedron: 20 flat facets with sharp ridges between them',
    genus: 0,
    build: ({ Manifold }) => {
      const t = (1 + Math.sqrt(5)) / 2
      const points: [number, number, number][] = []
      for (const a of [-1, 1])
        for (const b of [-t, t]) points.push([0, a, b], [a, b, 0], [b, 0, a])
      return seat(Manifold.hull(points).scale(30 / Math.hypot(1, t)))
    },
  },
  {
    name: 'undercut-grooves',
    tests: 'Grooves wider below than at the surface, as between the folds of a brain: walls that face away',
    genus: 0,
    build: ({ Manifold, CrossSection }) => {
      // A slot 1.5 mm wide that opens into a 4 mm round channel.
      const slot = CrossSection.square([1.5, 8], true).translate([0, 1]).add(CrossSection.circle(2, 32).translate([0, -3]))
      const channels = [-18, -9, 0, 9, 18].map((x) => slot.extrude(60, 0, 0, [1, 1], true).rotate([90, 0, 0]).translate([x, 0, 7]))
      return seat(Manifold.cube([50, 40, 20], true).subtract(Manifold.union(channels)))
    },
  },
  {
    name: 'eaves',
    tests: 'A roof reaching out over walls, and a room with a window: surfaces behind and below others',
    genus: 1,
    build: ({ Manifold }) => {
      const base = Manifold.cube([60, 50, 4], true)
      const walls = Manifold.cube([30, 24, 22], true).translate([0, 0, 12])
      const room = Manifold.cube([26, 20, 18], true).translate([0, 0, 12])
      const windows = Manifold.cube([12, 60, 9], true).translate([0, 0, 13])
      const roof = Manifold.cube([42, 36, 2.5], true).translate([0, 0, 24])
      return seat(base.add(walls).subtract(room).subtract(windows).add(roof))
    },
  },
  {
    name: 'molding',
    tests: 'A post with a stepped band, a fine lip and raised lettering-like bars: small steps to drape over',
    genus: 0,
    build: ({ Manifold }) => {
      const parts = [
        Manifold.cylinder(40, 14, 14, 96),
        Manifold.cylinder(5, 14.6, 14.6, 96).translate([0, 0, 18]),
        Manifold.cylinder(2, 15.4, 15.4, 96).translate([0, 0, 21]),
        ...[0, 1, 2, 3].map((i) => Manifold.cube([1, 4, 8], true).translate([13.5, 0, 9]).rotate([0, 0, i * 9])),
      ]
      return seat(Manifold.union(parts))
    },
  },
]

/** Manifold solid → indexed three.js geometry with vertex normals. */
export function manifoldToGeometry(solid: Manifold): THREE.BufferGeometry {
  const mesh = solid.getMesh()
  const n = mesh.numProp
  const positions = new Float32Array((mesh.vertProperties.length / n) * 3)
  for (let i = 0, j = 0; i < mesh.vertProperties.length; i += n, j += 3) {
    positions[j] = mesh.vertProperties[i]
    positions[j + 1] = mesh.vertProperties[i + 1]
    positions[j + 2] = mesh.vertProperties[i + 2]
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

/** Build one shape as a Manifold solid (caller deletes it). */
export async function buildTestShapeSolid(name: string): Promise<Manifold> {
  const shape = TEST_SHAPES.find((s) => s.name === name)
  if (!shape) throw new Error(`unknown test shape ${name}`)
  return shape.build(await getManifold())
}

/** Build one shape as a three.js geometry. */
export async function buildTestShape(name: string): Promise<THREE.BufferGeometry> {
  const solid = await buildTestShapeSolid(name)
  try {
    return manifoldToGeometry(solid)
  } finally {
    solid.delete()
  }
}

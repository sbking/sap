import { contours } from 'd3-contour'
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three'
import { Channels, DX, levels } from './Channels'

// Remove collinear samples before triangulating. Keep corners and spend
// vertices on curves, down to a fraction of a pixel in the close shot.
function simplify(points: Vector2[]) {
  const keep = [points[0]]
  function split(a: number, b: number) {
    const start = points[a],
      end = points[b]
    const dx = end.x - start.x,
      dz = end.y - start.y
    let error = 0.0025 * Math.hypot(dx, dz),
      index = -1
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i].x - start.x) * dz - (points[i].y - start.y) * dx)
      if (d > error) {
        error = d
        index = i
      }
    }
    if (index < 0) return
    split(a, index)
    keep.push(points[index])
    split(index, b)
  }
  const halfway = points.length >> 1
  split(0, halfway)
  keep.push(points[halfway])
  split(halfway, points.length - 1)
  return keep.filter((p, i) => p.distanceTo(keep[(i + 1) % keep.length]) > 0.003)
}

// A horizontal slab is the extrusion of a polygon with any number of
// islands and holes. Keep a sharp seam under the round-over on every tread.
class Masonry {
  positions: number[] = []
  normals: number[] = []
  indices: number[] = []

  add(rings: Vector2[][], bottom: number, top: number, bevel: number) {
    const first = this.positions.length / 3
    const flat = rings.flat()
    for (const p of flat) {
      this.positions.push(p.x, top, p.y)
      this.normals.push(0, 1, 0)
    }
    for (const [a, b, c] of ShapeUtils.triangulateShape(rings[0], rings.slice(1)))
      this.indices.push(first + a, first + c, first + b)

    rings.forEach((ring, hole) => {
      const n = ring.length
      const dir = ShapeUtils.isClockWise(ring) === (hole === 0) ? 1 : -1
      const edges = ring.map((p, i) => {
        const q = ring[(i + 1) % n]
        return new Vector2(p.y - q.y, q.x - p.x).normalize().multiplyScalar(dir)
      })
      const offset = this.positions.length / 3
      for (let i = 0; i < n; i++) {
        const p = ring[i],
          next = edges[i],
          prev = edges[(i + n - 1) % n]
        const normal = prev.clone().add(next).normalize()
        const span = bevel / Math.max(0.53, normal.dot(next))
        for (let row = 0; row < 5; row++) {
          const angle = (Math.min(row, 3) * Math.PI) / 6
          const d = span * Math.sin(angle)
          const y = row === 4 ? bottom : top - bevel * (1 - Math.cos(angle))
          this.positions.push(p.x + d * normal.x, y, p.y + d * normal.y)
          this.normals.push(normal.x * Math.sin(angle), Math.cos(angle), normal.y * Math.sin(angle))
        }
        const a = offset + 5 * i,
          b = offset + 5 * ((i + 1) % n)
        for (let s = 0; s < 4; s++) this.indices.push(a + s, a + s + 1, b + s, b + s, a + s + 1, b + s + 1)
      }
    })
  }

  mesh() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    geometry.setIndex(this.indices)
    return geometry
  }
}

// Straight saw cuts frame the botanical flutes. The long mitres on the
// outermost tread also leave room to see each new twig fill.
function shoulder(x: number, z: number) {
  const left = Math.max(-3.96, Math.min(-1.15, -3.96 - (z + 0.21) * 0.875))
  const right = Math.min(4.57, Math.max(0.71, Math.min(3.38 + (z + 2.89) * 0.47, 0.71 + (z + 4.53) * 2.09)))
  return Math.max(left - x, x - right)
}

export function terrace(tier: number, channels: Channels) {
  const { end, start, left, right } = levels[tier]
  const surface = new Masonry()
  const width = Math.ceil((right - left) / DX) + 6,
    height = Math.ceil((end - start) / DX) + 6
  const shape = contours().size([width, height])
  const field = new Array<number>(width * height)
  const x0 = left - 3 * DX,
    z0 = end - (height - 3) * DX

  // Contour real solids, including the open front edge, rather than
  // stretching triangles across a vertical step in a displaced grid.
  for (const [inset, bottom, top, edge] of [
    [-5, -1.42, -0.32, 0.023],
    [0, -0.34, 0.095, 0.018],
    [0.282, 0.074, 0.226, 0.014],
    [0.626, 0.203, 0.406, 0.016],
  ]) {
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const x = x0 + (i + 0.5) * DX,
          z = z0 + (j + 0.5) * DX
        const boundary = Math.min(x - left, right - x, z - start, end - z)
        const groove = inset < 0 ? 5 : channels.distance(tier, x, z) - inset
        const face = tier === 0 && inset > 0.6 ? Math.min(groove, shoulder(x, z)) : groove
        field[j * width + i] = Math.min(boundary - edge, face - edge)
      }
    const polygons = shape.contour(field, 0).coordinates
    for (const polygon of polygons) {
      const rings = polygon.map((r) => simplify(r.map(([x, y]) => new Vector2(x0 + x * DX, z0 + y * DX))))
      if (rings[0].length < 3 || Math.abs(ShapeUtils.area(rings[0])) < 0.006) continue
      surface.add(
        rings.filter((r) => r.length > 2),
        bottom,
        top,
        edge,
      )
    }
  }
  return surface.mesh()
}

export function splitter(size: number) {
  const metal = new Masonry()
  function plate(bottom: number, top: number, inset: number, bevel: number) {
    const r = size - inset
    metal.add(
      [[new Vector2(0, -1.18 * r), new Vector2(0.82 * r, 0.68 * r), new Vector2(-0.82 * r, 0.68 * r)]],
      bottom,
      top,
      bevel,
    )
  }
  plate(-0.32, 0.256, 0.002, 0.018)
  plate(0.256, 0.267, 0.027, 0.006)
  plate(0.267, 0.308, 0, 0.017)
  return metal.mesh()
}

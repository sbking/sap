import { CatmullRomCurve3, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three'

// Local coordinates in metres. Each tile ends at a spillway. The next
// tile begins with its vertical drop, unrolled into the same flow domain.
export const CELLS = 384
export const SPAN = 12
export const DX = SPAN / CELLS
export const DROP = 4.25
export const REACH = .39
export const levels = [
  { end: 3.5, start: -13, left: -16, right: 4.9, z: 0 },
  { end: 8.2, start: -4, left: -4.4, right: 4.13, z: 3.5 + REACH },
  { end: 9, start: -4, left: -15, right: 5.35, z: 3.5 + 8.2 + 2 * REACH },
]
export const gates = [
  { x: -1.36, z: -.35, angle: -.53, size: .41 },
  { x: 1.47, z: -1.07, angle: .89, size: .38 },
  { x: 0, z: 5.35, angle: 0, size: .54 },
]
export const outlets = [
  [[-3.25, .194], [-2.18, .298], [-1.02, .192], [.24, .331], [1.48, .187], [2.92, .235]],
  [[-1.2, .435], [1.14, .344]],
]

type Knot = [x: number, z: number, radius: number]
type Cut = { knots: Knot[], route: number, from?: number }
const cut = (...knots: Knot[]): Cut => ({ knots, route: 0 })
const twig = (route: number, ...knots: Knot[]): Cut => ({ knots, route })

const crown = [
  cut([-.85,-13,.53], [-.72,-7,.47], [-.4,-5,.39], [-.39,-3.39,.43], [-.24,-2.56,.48], [-.3,-2.05,.45]),
  cut([-.31,-2.39,.43], [-.54,-1.81,.42], [-1.22,-1.04,.36], [-1.45,-.32,.48], [-1.99,.49,.32], [-2.36,1.31,.32], [-2.17,2.65,.285], [-2.18,3.7,.298]),
  cut([-.27,-2.27,.4], [.33,-1.83,.339], [1.24,-1.32,.41], [1.78,-1,.39], [2.75,-.5,.257], [3.14,.51,.266], [2.91,1.98,.225], [2.92,3.7,.235]),
  cut([1.25,-1.4,.31], [1.2,-.78,.26], [1.42,.04,.263], [1.22,.72,.216], [1.42,1.68,.21], [1.48,3.7,.187]),
  cut([-1.4,-.63,.332], [-1.14,-.02,.33], [-.37,.52,.315], [-.05,1.49,.29], [.26,2.45,.341], [.24,3.7,.331]),
  cut([-2.11,.61,.26], [-2.82,1.07,.188], [-3.28,1.94,.189], [-3.25,3.7,.194]),
  cut([-.34,.57,.235], [-.51,1.16,.213], [-1.02,1.96,.185], [-1.02,3.7,.192]),
  twig(1, [-1.04,-1.27,.242], [-1.78,-.99,.198], [-2.53,-.36,.176], [-3.15,-.23,.149]),
  twig(1, [-2.49,-.39,.16], [-2.53,.09,.13], [-2.87,.43,.105]),
  twig(1, [.09,-2.01,.291], [.95,-2.49,.209], [2.14,-2.33,.169], [2.87,-2.62,.149]),
  twig(1, [1.61,-2.43,.162], [1.98,-2.95,.135], [2.06,-3.45,.117]),
  twig(1, [3.07,.29,.182], [3.67,.84,.149], [3.91,1.77,.122]),
  twig(1, [1.41,.03,.171], [1.85,.42,.158], [2.12,1.16,.119]),
  twig(1, [-.36,-3.87,.255], [-.02,-3.32,.219], [.84,-3.25,.13]),
]
// Rejoin below the first lip, then cleave around a wider splitter.
const stone = [
  cut([-3.25,0,.345], [-3.14,.68,.274], [-2.18,1.38,.32], [-1.01,2.19,.39], [0,3.18,.5], [0,4.44,.54], [0,5.15,.71]),
  cut([-2.18,0,.443], [-2.13,.65,.27], [-2.18,1.38,.29]),
  cut([-1.02,0,.347], [-.81,.71,.21], [-1.01,2.19,.31]),
  cut([.24,0,.51], [.34,.8,.37], [0,2.2,.408], [0,3.18,.49]),
  cut([1.48,0,.36], [1.43,.75,.22], [.51,1.53,.26], [0,2.2,.35]),
  cut([2.92,0,.39], [2.76,1.12,.32], [1.27,2.91,.341], [0,3.56,.47]),
  cut([0,5,.55], [-.42,5.38,.456], [-1.16,6.11,.412], [-1.2,7.24,.394], [-1.2,8.42,.435]),
  cut([0,5,.54], [.58,5.53,.399], [1.1,6.4,.35], [1.14,8.42,.344]),
]
const roots = [
  cut([-1.2,0,.577], [-.98,.97,.418], [-.12,1.94,.47], [.12,2.81,.39], [.15,4.5,.34], [.58,5.96,.265], [.42,7.17,.196], [.81,8.06,.163]),
  cut([1.14,0,.465], [1.08,.71,.308], [.08,2.24,.396]),
  cut([.12,2.74,.38], [-1.19,3.24,.323], [-1.88,4.4,.298], [-2.21,5.6,.212], [-3.53,6.96,.156]),
  cut([-1.69,3.96,.23], [-2.83,4.42,.21], [-3.57,5.47,.143]),
  cut([-2.47,4.37,.18], [-3.54,4.09,.15], [-4.24,4.25,.114]),
  cut([-2.22,5.57,.18], [-2.08,6.68,.14], [-2.37,7.61,.118]),
  cut([.18,4.55,.275], [-.71,5.19,.232], [-.95,6.17,.218], [-.45,7.38,.14]),
  cut([-.95,6.17,.171], [-1.43,6.94,.14], [-1.35,7.88,.133]),
  cut([.03,2.2,.36], [1.04,2.73,.323], [2.4,3.1,.283], [3.24,4.31,.202], [4.1,4.47,.144]),
  cut([1.1,2.76,.261], [1.58,4.32,.227], [2.36,5.61,.208], [2.49,6.9,.175], [3.16,7.7,.123]),
  cut([2.36,5.61,.18], [3.13,5.96,.141], [3.73,6.87,.124]),
  cut([2.35,3.1,.193], [3.46,2.8,.16], [4.18,3.1,.117]),
  cut([.58,5.96,.207], [1.36,6.35,.164], [1.54,7.34,.128]),
]

// A separate route coordinate lets the valve empty one daughter without
// draining its siblings. The last three bands run out through the waterfall.
for (const [path, route] of [[crown[1],2],[crown[5],2],[crown[2],3],[stone[6],4]] as const)
  path.route = route
// A daughter starts at its parent’s fork, not at the parent’s source.
crown[5].from = .51
crown[8].from = .63
crown[10].from = .55

export class Channels {
  readonly texture: DataTexture
  private readonly data = new Float32Array(CELLS * CELLS * 3 * 4)

  constructor() {
    this.data.fill(4)
    ;[crown, stone, roots].forEach((paths, tier) => {
      for (const path of paths) this.trace(tier, path)
      if (tier) for (const [x, r] of outlets[tier - 1]) {
        const gate = tier === 1 ? (x < -2 ? 2 : x > 2 ? 3 : 0) : (x < 0 ? 4 : 0)
        this.trace(tier, twig(gate, [x,-4,r], [x,-.04,r]), true)
      }
    })
    const values = new Uint16Array(this.data.length)
    for (let i = 0; i < values.length; i++) values[i] = DataUtils.toHalfFloat(this.data[i])
    const map = new DataTexture(values, CELLS, CELLS * 3, RGBAFormat, HalfFloatType)
    map.magFilter = map.minFilter = LinearFilter
    map.needsUpdate = true
    this.texture = map
  }

  // Rasterize the tapered cubic centre lines once. R = signed distance,
  // GB = downhill tangent, A = route and fractional arc coordinate.
  private trace(tier: number, { knots, route, from = .02 }: Cut, fall = false) {
    const curve = new CatmullRomCurve3(knots.map(([x,z,r]) => new Vector3(x,z,r)))
    const steps = Math.ceil(curve.getLength() / .073)
    const points = curve.getSpacedPoints(steps)
    const y0 = levels[tier].end - SPAN
    const data = this.data
    for (let i = 0; i < steps; i++) {
      const a = points[i], b = points[i+1]
      const dx = b.x-a.x, dz = b.y-a.y
      const length = Math.hypot(dx,dz)
      const band = a.z + .97
      const x0 = Math.max(0, Math.floor((a.x-band+6) / DX))
      const x1 = Math.min(CELLS-1, Math.ceil((a.x+band+6) / DX))
      const j0 = Math.max(0, Math.floor((a.y-band-y0) / DX))
      const j1 = Math.min(CELLS-1, Math.ceil((a.y+band-y0) / DX))
      for (let j = j0; j <= j1; j++) for (let x = x0; x <= x1; x++) {
        const u = (x + .5)*DX - 6 - a.x
        const v = (j + .5)*DX + y0 - a.y
        const t = Math.min(1, Math.max(0, (u*dx + v*dz) / (length*length)))
        const s = u-t*dx, w = v-t*dz
        const d = Math.sqrt(s*s+w*w) - a.z - t*(b.z-a.z)
        const p = ((j + tier*CELLS) * CELLS + x) * 4
        if (d >= data[p]) continue
        data[p] = d
        data[p+1] = dx / length
        data[p+2] = dz / length
        data[p+3] = route + (fall ? .97 : from + (.96-from)*(i+t)/steps)
      }
    }
  }

  distance(tier: number, x: number, z: number) {
    const i = Math.floor((x+6)/DX)
    const j = Math.max(0, Math.min(CELLS-1, Math.floor((z-levels[tier].end+SPAN)/DX)))
    if (i<0 || i>=CELLS) return 4
    if (tier>0 && z<-.05) {
      // Round the reservoir backs. The vertical domain behind the impact
      // belongs to a different plane and must not cut the receiving stone.
      let d = 4
      for (const [u,r] of outlets[tier-1]) d = Math.min(d, Math.hypot(x-u,z) - r - .15)
      return d
    }
    return this.data[((j+tier*CELLS)*CELLS+i)*4]
  }
}

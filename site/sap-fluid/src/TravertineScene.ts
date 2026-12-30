import {
  AgXToneMapping,
  Camera,
  Color,
  DepthTexture,
  DoubleSide,
  Group,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { DROP, SPAN, levels, outlets, gates } from './Channels'
import { FluidSim } from './FluidSim'
import { terrace, splitter } from './Stone'
import domain from './shaders/domain.glsl?raw'
import lighting from './shaders/light.glsl?raw'
import quarry from './shaders/quarry.frag?raw'
import rockVertex from './shaders/stone.vert?raw'
import rockPixel from './shaders/stone.frag?raw'
import liquidVertex from './shaders/liquid.vert?raw'
import liquidPixel from './shaders/liquid.frag?raw'

export function ease(a: number, b: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// progress, aim (x,y,z), distance, yaw, elevation, optical centre
export const shots = [
  [0, 0, 0, 0.19, 18.55, -24, 36, 0.635, 0.411],
  [0.21, 0, 0, 0.92, 16.15, -26, 36, 0.666, 0.432],
  [0.299, -0.42, -0.19, 2.81, 12, -9, 35, 0.644, 0.422],
  [0.38, -0.1, -2.46, 3.81, 14.4, 24, 32, 0.689, 0.472],
  [0.458, 0.03, -4.14, 7.05, 13.15, 32, 37, 0.709, 0.415],
  [0.56, 0.07, -4.33, 10.14, 12.5, 31, 37, 0.734, 0.455],
  [0.635, -0.23, -4.69, 11.43, 12, 27, 35, 0.67, 0.413],
  [0.717, -0.46, -6.74, 12.43, 11.7, 8, 32, 0.628, 0.471],
  [0.84, 0.08, -8.49, 16.51, 18.78, -16, 37, 0.736, 0.461],
  [1, -0.28, -8.51, 17.66, 17.95, -18, 38, 0.714, 0.47],
]

// Fritsch-Carlson slopes are per unit of scroll, not per shot. Each knot
// shares one tangent between its incoming and outgoing segments.
function tangents(channel: number) {
  const slopes = shots.slice(1).map((b, i) => {
    const a = shots[i]
    return (b[channel] - a[channel]) / (b[0] - a[0])
  })
  const m = shots.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === slopes.length) return slopes[i - 1]
    const left = slopes[i - 1], right = slopes[i]
    return left * right > 0 ? (left + right) / 2 : 0
  })
  // Limit the normalized tangent pair to the monotonicity circle.
  slopes.forEach((slope, i) => {
    if (!slope) return // Both ends of a plateau already have zero slope.
    const radius = Math.hypot(m[i], m[i + 1]) / Math.abs(slope)
    if (radius > 3) {
      m[i] *= 3 / radius
      m[i + 1] *= 3 / radius
    }
  })
  return m
}

const derivatives = shots[0].slice(1).map((_, i) => tangents(i + 1))

export function cameraPose(p: number) {
  const next = shots.findIndex(s => s[0] > p)
  const i = next < 0 ? shots.length - 2 : Math.max(0, next - 1)
  const a = shots[i], b = shots[i + 1]
  const h = b[0] - a[0]
  const t = Math.max(0, Math.min(1, (p - a[0]) / h))
  const blend = t * t * (3 - 2 * t)
  const left = h * t * (1 - t) ** 2, right = h * t * t * (t - 1)
  return derivatives.map((m, j) =>
    (1 - blend) * a[j + 1] + blend * b[j + 1] + left * m[i] + right * m[i + 1])
}

function bake(renderer: WebGLRenderer) {
  const target = new WebGLRenderTarget(2048, 2048, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    anisotropy: 4,
  })
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: quarry,
      toneMapped: false,
    }),
  )
  mesh.frustumCulled = false
  renderer.setRenderTarget(target)
  renderer.render(mesh, new Camera())
  renderer.setRenderTarget(null)
  mesh.material.dispose()
  mesh.geometry.dispose()
  return target.texture
}

export class TravertineScene {
  private scene = new Scene()
  private camera = new PerspectiveCamera(27, 1, 0.25, 79)
  private light = new OrthographicCamera(-14, 14, 14, -14, 1, 56)
  private shadow = new WebGLRenderTarget(3072, 3072, { depthTexture: new DepthTexture(3072, 3072) })
  private depth = new MeshDepthMaterial({ side: DoubleSide })
  private sky = new Color()
  private dark = new Color('#0b0b0c')
  private cream = new Color('#aea396')
  private night = { value: 0 }
  private gates: Mesh[] = []
  private solids = new Group()
  private fluid = new Group()
  private ray = new Raycaster()
  private width = 1
  private height = 1
  private needsShadow = true
  private renderer: WebGLRenderer
  readonly sim: FluidSim

  constructor(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
    const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: false })
    renderer.toneMapping = AgXToneMapping
    renderer.toneMappingExposure = 1.06
    this.renderer = renderer
    this.sim = new FluidSim(renderer)
    this.scene.add(this.solids, this.fluid)
    const direction = new Vector3(-0.75, 1, -1.18).normalize()
    const focus = new Vector3(0, -DROP, 6)
    this.light.position.copy(focus).addScaledVector(direction, 29)
    this.light.lookAt(focus)
    this.light.updateMatrixWorld()
    const shared = {
      ...this.sim.shared,
      stone: { value: bake(renderer) },
      sunMap: { value: this.shadow.depthTexture },
      sunMatrix: {
        value: new Matrix4().multiplyMatrices(this.light.projectionMatrix, this.light.matrixWorldInverse),
      },
      lightDir: { value: direction },
      night: this.night,
    }

    levels.forEach((level, tier) => {
      const mouth = Array.from({ length: 6 }, (_, i) => {
        const [x, r] = outlets[tier - 1]?.[i] ?? [20, 0]
        return new Vector3(x, 0, r)
      })
      const common = { ...shared, tier: { value: tier }, mouth: { value: mouth } }
      const rock = (metal: number) =>
        new ShaderMaterial({
          uniforms: { ...common, bronze: { value: metal } },
          side: DoubleSide,
          vertexShader: rockVertex,
          fragmentShader: domain + lighting + rockPixel,
        })
      const wet = (cascade: number) =>
        new ShaderMaterial({
          defines: tier === 1 ? { BASALT_SPILLWAY: 1 } : {},
          uniforms: { ...common, cascade: { value: cascade } },
          side: DoubleSide,
          vertexShader: domain + liquidVertex,
          fragmentShader: domain + lighting + liquidPixel,
        })
      const slab = new Mesh(terrace(tier, this.sim.cut), rock(0))
      slab.position.set(0, -tier * DROP, level.z)
      this.solids.add(slab)
      const length = level.end + (tier === 0 ? 12.9 : 0.43)
      const plane = new PlaneGeometry(9, length, 192, Math.ceil(length * 23))
      plane.rotateX(-Math.PI / 2).translate(0, 0, level.end - length * 0.5 + 0.01)
      const water = new Mesh(plane, wet(0))
      water.position.copy(slab.position)
      this.fluid.add(water)

      if (tier === 2) return
      const metal = rock(1)
      for (const [i, gate] of gates.entries()) {
        if (tier !== Number(i > 1)) continue
        const mesh = new Mesh(splitter(gate.size), metal)
        mesh.position.set(gate.x, slab.position.y, level.z + gate.z)
        mesh.rotation.y = gate.angle
        this.gates.push(mesh)
        this.solids.add(mesh)
      }
      const fall = wet(1)
      for (const [x, radius] of outlets[tier]) {
        const sheet = new PlaneGeometry(1, 1, 44, 80)
        const p = sheet.getAttribute('position')
        for (let i = 0; i < p.count; i++) p.setXYZ(i, x, radius, level.end)
        const stream = new Mesh(sheet, fall)
        stream.position.copy(slab.position)
        stream.frustumCulled = false
        this.fluid.add(stream)
      }
    })
    const ground = new Mesh(
      new PlaneGeometry(180, 180).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        uniforms: { ...shared, tier: { value: 3 }, bronze: { value: 0 } },
        side: DoubleSide,
        vertexShader: rockVertex,
        fragmentShader: domain + lighting + rockPixel,
      }),
    )
    ground.position.y = -DROP * 2 - 1.6
    this.solids.add(ground)
    this.resize()
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement.parentElement!
    if (!width || !height) return
    const ratio = Math.min(2, devicePixelRatio, Math.sqrt(2600000 / (width * height)))
    if (width === this.width && height === this.height && ratio === this.renderer.getPixelRatio()) return
    this.width = width
    this.height = height
    this.renderer.setDrawingBufferSize(width, height, ratio)
  }

  private frame(p: number) {
    const [x, y, z, dist, yaw, elevation, u, v] = cameraPose(p)
    const ratio = this.width / this.height
    const narrow = ratio <= 1.12
    const size = dist * (narrow ? Math.max(1.22, 1.21 / ratio) : Math.max(1.48 / ratio, 1))
    const angle = (yaw * Math.PI) / 180,
      tilt = (elevation * Math.PI) / 180
    this.camera.position.set(
      x + size * Math.sin(angle) * Math.cos(tilt),
      y + size * Math.sin(tilt),
      z + size * Math.cos(angle) * Math.cos(tilt),
    )
    this.camera.lookAt(x, y, z)
    this.camera.setViewOffset(
      this.width,
      this.height,
      this.width * (0.5 - (narrow ? 0.497 : u)),
      this.height * (0.5 - (narrow ? 0.649 : v)),
      this.width,
      this.height,
    )
    this.camera.updateMatrixWorld()
    this.night.value = ease(0.263, 0.361, p) * (1 - ease(0.663, 0.757, p))
    this.renderer.setClearColor(this.sky.copy(this.cream).lerp(this.dark, this.night.value))
  }

  draw(dt: number, p: number, still: boolean) {
    this.frame(p)
    this.sim.advance(dt, p, still)
    for (const [i, gate] of this.gates.entries()) {
      const angle = this.sim.shared.valves.value[i].z
      if (Math.abs(gate.rotation.y - angle) > 0.001) {
        gate.rotation.y = angle
        this.needsShadow = true
      }
    }
    if (this.needsShadow) {
      this.fluid.visible = false
      this.scene.overrideMaterial = this.depth
      this.renderer.setRenderTarget(this.shadow)
      this.renderer.render(this.scene, this.light)
      this.renderer.setRenderTarget(null)
      this.scene.overrideMaterial = null
      this.fluid.visible = true
      this.needsShadow = false
    }
    this.renderer.render(this.scene, this.camera)
  }

  projectGate(i: number) {
    const q = this.gates[i].position.clone()
    q.y += 0.31
    q.project(this.camera)
    return [(q.x + 1) * 0.5 * this.width, (1 - q.y) * 0.5 * this.height]
  }

  ripple(e: PointerEvent, p: number): boolean {
    this.ray.setFromCamera(
      new Vector2((e.clientX / this.width) * 2 - 1, 1 - (e.clientY / this.height) * 2),
      this.camera,
    )
    const { origin, direction } = this.ray.ray
    const tier = p < 0.38 ? 0 : p < 0.718 ? 1 : 2
    const hit = origin.clone().addScaledVector(direction, (-DROP * tier - origin.y) / direction.y)
    const level = levels[tier]
    const z = hit.z - level.z
    if (hit.x < level.left || hit.x > level.right || z > level.end || z < (tier === 0 ? level.end - SPAN : -0.4)) return false
    if (this.sim.cut.distance(tier, hit.x, z) > 0.04) return false
    const strength = e.buttons ? 0.48 : 0.17
    const impulse = new Vector3(e.movementX, -e.movementY, 0).applyQuaternion(this.camera.quaternion)
    impulse.multiplyScalar(strength).clampLength(0, e.buttons ? 10 : 4)
    this.sim.nudge(tier, hit.x, z, impulse.x, impulse.z)
    return true
  }
}

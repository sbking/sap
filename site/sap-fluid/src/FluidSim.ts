import {
  Camera,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { Channels, CELLS, DX, gates, levels } from './Channels'
import domain from './shaders/domain.glsl?raw'
import step from './shaders/step.frag?raw'

export class FluidSim {
  private a = new WebGLRenderTarget(CELLS, CELLS * 3, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  })
  private b = this.a.clone()
  private camera = new Camera()
  private pass: Mesh
  private elapsed = 0
  private initialized = false
  private remaining = 0
  private pulse = 0
  private impulse = 0
  readonly cut = new Channels()
  readonly routes = [false, false, false]
  branched = false
  readonly shared = {
    state: { value: this.a.texture },
    channels: { value: this.cut.texture },
    valves: {
      value: gates.map(
        ({ x, z, angle, size }, i) =>
          new Vector4(x + 6, z + (i < 2 ? 12 - levels[0].end : 24 - levels[1].end), angle, size),
      ),
    },
    clock: { value: 0 },
    cell: { value: DX },
  }
  private uniforms = {
    ...this.shared,
    supply: { value: new Vector4(-0.05, 0, 0, 0) },
    touch: { value: new Vector4(-9, -9, 0, 0) },
    dye: { value: new Vector3() },
    surge: { value: 0 },
    seed: { value: true },
    dt: { value: 1 / 60 },
  }

  constructor(private renderer: WebGLRenderer) {
    this.pass = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: this.uniforms,
        fragmentShader: domain + step,
        vertexShader: `varying vec2 at;
        void main() { at = uv; gl_Position = vec4(position.xy,0.,1.); }`,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    this.pass.frustumCulled = false
  }

  branch(active: boolean) {
    this.branched = active
    this.pulse = active ? 1 : -0.36
    if (!active) this.routes.fill(false)
  }

  nudge(tier: number, x: number, z: number, dx: number, dz: number) {
    this.uniforms.touch.value.set(x + 6, z + (tier + 1) * 12 - levels[tier].end, dx, dz)
    this.impulse = 0.24
  }

  advance(seconds: number, progress: number, still: boolean) {
    const u = this.uniforms
    const seed = !this.initialized || still
    // Crossing in reverse changes the inflow too. No stored scroll history.
    const red = progress >= 0.36 && progress < 0.71
    u.dye.value.set(
      Number(progress >= 0.417 && progress < 0.666),
      Number(red),
      Number(progress > 0.435 && progress < 0.68),
    )
    this.remaining += Math.min(0.067, seconds)
    for (let n = 0; n < 4 && (this.remaining >= 1 / 60 || (seed && n === 0)); n++) {
      const dt = u.dt.value
      this.remaining = Math.max(0, this.remaining - dt)
      this.elapsed += still ? 0 : dt
      this.shared.clock.value = this.elapsed
      const goal = this.branched ? 1.12 : -0.05
      const s = u.supply.value
      s.x += Math.max(-dt * 1.33, Math.min(dt * 1.33, goal - s.x))
      if (seed) s.x = goal
      for (let i = 0; i < 3; i++) {
        const amount = s.getComponent(i + 1)
        const target = Number(this.routes[i])
        const k = seed ? target : amount + (target - amount) * (1 - Math.exp(-dt * 7))
        s.setComponent(i + 1, k)
        this.shared.valves.value[i].z = gates[i].angle + k * (i === 0 ? 0.85 : -0.85)
      }
      this.impulse -= dt
      if (this.impulse <= 0 || still) u.touch.value.set(-9, -9, 0, 0)
      this.pulse *= Math.exp(-dt * 2.1)
      u.surge.value = still ? 0 : this.pulse
      u.seed.value = seed && n === 0
      this.renderer.setRenderTarget(this.b)
      this.renderer.render(this.pass, this.camera)
      const temp = this.a
      this.a = this.b
      this.b = temp
      this.shared.state.value = this.a.texture
      this.initialized = true
      if (still) {
        this.remaining = 0
        break
      }
    }
    this.renderer.setRenderTarget(null)
  }
}

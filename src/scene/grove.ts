import {
  CustomBlending,
  DstColorFactor,
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  Vector4,
  WebGLRenderTarget,
  ZeroFactor,
  AddEquation,
  type WebGLRenderer,
} from 'three';

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec2 uv;
in vec4 aPose;   // x, y, angle, length
in vec4 aShape;  // width, softness, density, kind
out vec2 vP;
flat out vec4 vShape;
flat out float vLen;
void main() {
  float pad = aShape.y * 1.6;
  vec2 half_ = vec2(aPose.w * .5 + pad, aShape.x * .5 + pad);
  vec2 p = position.xy * 2. * half_;
  vP = p;
  vShape = aShape;
  vLen = aPose.w;
  float c = cos(aPose.z), s = sin(aPose.z);
  vec2 local = vec2(p.x + aPose.w * .5, p.y);
  vec2 w = aPose.xy + mat2(c, s, -s, c) * local;
  gl_Position = vec4(w * 2. - 1., 0., 1.);
}`;

const FRAG = /* glsl */ `
precision highp float;
in vec2 vP;
flat in vec4 vShape;
flat in float vLen;
out vec4 outColor;
void main() {
  float d;
  if (vShape.w < .5) {
    // An olive leaf: a narrow lens, a touch fuller towards the stem.
    float t = clamp(vP.x / vLen + .5, 0., 1.);
    float w = vShape.x * .5 * sin(3.14159 * pow(t, .86));
    float over = max(0., abs(vP.x) - vLen * .5);
    d = length(vec2(over, max(0., abs(vP.y) - w)));
    if (over == 0. && abs(vP.y) < w) d = abs(vP.y) - w;
  } else {
    vec2 q = vec2(max(0., abs(vP.x) - vLen * .5), vP.y);
    d = length(q) - vShape.x * .5;
  }
  float cover = 1. - smoothstep(-vShape.y, vShape.y, d);
  outColor = vec4(vec3(1. - cover * vShape.z), 1.);
}`;

const WINDOW_VERT = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// The window itself. Panes are bright, everything around them only leaks a little.
const WINDOW_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec4 uOpen; // left, right, bottom, top
float band(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * (1. - smoothstep(b - s, b + s, x)); }
float bar(float x, float at, float w, float s) { return 1. - .82 * band(x, at - w, at + w, s); }
void main() {
  vec2 p = vUv;
  float main_ = band(p.x, uOpen.x, uOpen.y, .02) * band(p.y, uOpen.z, uOpen.w, .022);
  main_ *= bar(p.x, .672, .008, .009);
  main_ *= mix(1., bar(p.y, .515, .007, .009), smoothstep(.665, .68, p.x));
  float side = band(p.x, .79, .93, .014) * band(p.y, uOpen.z - .1, uOpen.w + .1, .02) * .85;
  float far_ = band(p.x, .04, .24, .03) * band(p.y, uOpen.z, uOpen.w + .08, .03) * .6;
  float light = max(max(main_, side), far_);
  // The light's cone is round; fade before its edge so very wide screens never see it.
  float cone = 1. - smoothstep(.36, .492, length(p - .5));
  outColor = vec4(vec3((.05 + .95 * light) * cone), 1.);
}`;

interface Leaf {
  s: number;
  side: number;
  spread: number;
  length: number;
  flutter: number;
  velocity: number;
  phase: number;
}

interface Branch {
  x: number;
  y: number;
  heading: number;
  curve: number;
  length: number;
  soft: number;
  density: number;
  scale: number;
  phase: number;
  bend: number;
  velocity: number;
  leaves: Leaf[];
}

const SEGMENTS = 7;

// Deterministic, so the same olive tree grows outside everyone's window.
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * The olive tree outside the window. It never appears on screen; it is drawn
 * into the light's own texture, so its shadows fall across the wall, the ledge
 * and the gramophone exactly as far as the light carries them.
 */
export class Grove {
  readonly target: WebGLRenderTarget;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly branches: Branch[] = [];
  private readonly pose: InstancedBufferAttribute;
  private readonly open = new Vector4(0.3, 0.762, 0.16, 0.69);

  constructor(resolution: number) {
    this.target = new WebGLRenderTarget(resolution, resolution, {
      depthBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      colorSpace: NoColorSpace,
    });
    const rand = seeded(4830);
    const grow = (
      x: number, y: number, heading: number, curve: number, length: number,
      pairs: number, soft: number, density: number, scale: number,
    ) => {
      const leaves: Leaf[] = [];
      for (let i = 0; i < pairs; i++) {
        for (const side of [-1, 1]) {
          if (rand() < 0.12) continue;
          leaves.push({
            s: 0.12 + (0.86 * (i + (side > 0 ? 0.32 : 0) + rand() * 0.2)) / pairs,
            side,
            spread: 0.5 + rand() * 0.55,
            length: (0.034 + rand() * 0.02) * scale,
            flutter: 0,
            velocity: 0,
            phase: rand() * 6.28,
          });
        }
      }
      // One leaf finishes the tip.
      leaves.push({ s: 1, side: 0, spread: 0, length: 0.042 * scale, flutter: 0, velocity: 0, phase: rand() * 6.28 });
      this.branches.push({ x, y, heading, curve, length, soft, density, scale, phase: rand() * 6.28, bend: 0, velocity: 0, leaves });
    };
    // Near the glass: crisp. Further into the garden: soft and wide.
    grow(0.93, 0.665, 3.5, -0.42, 0.36, 12, 0.0045, 0.88, 1);
    grow(0.95, 0.5, 3.0, 0.5, 0.24, 8, 0.0055, 0.84, 1);
    grow(0.8, 0.84, 4.2, 0.3, 0.27, 9, 0.006, 0.82, 1);
    grow(0.97, 0.74, 3.7, 0.2, 0.38, 9, 0.013, 0.62, 1.55);
    grow(0.5, 0.9, 4.45, 0.4, 0.26, 8, 0.0095, 0.72, 1.2);
    grow(0.16, 0.86, 5.6, -0.5, 0.26, 8, 0.01, 0.68, 1.25);
    grow(0.72, 0.16, 2.6, -0.5, 0.2, 6, 0.013, 0.5, 1.4);

    const count = this.branches.reduce((n, b) => n + b.leaves.length + SEGMENTS, 0);
    const geometry = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.instanceCount = count;
    this.pose = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);
    const shape = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    let i = 0;
    for (const b of this.branches) {
      for (let k = 0; k < SEGMENTS; k++) shape.setXYZW(i++, 0.0042 * b.scale * (1.2 - k / SEGMENTS), b.soft, b.density, 1);
      for (const l of b.leaves) shape.setXYZW(i++, l.length * 0.27, b.soft, b.density, 0);
    }
    geometry.setAttribute('aPose', this.pose);
    geometry.setAttribute('aShape', shape);

    const pane = new Mesh(
      new PlaneGeometry(2, 2),
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: WINDOW_VERT,
        fragmentShader: WINDOW_FRAG,
        uniforms: { uOpen: { value: this.open } },
        depthTest: false,
        depthWrite: false,
      }),
    );
    const leaves = new Mesh(
      geometry,
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERT,
        fragmentShader: FRAG,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: ZeroFactor,
        blendDst: DstColorFactor,
      }),
    );
    // result = dst * src: each leaf multiplies the light behind it.
    (leaves.material as RawShaderMaterial).blendSrc = DstColorFactor;
    (leaves.material as RawShaderMaterial).blendDst = ZeroFactor;
    pane.frustumCulled = leaves.frustumCulled = false;
    leaves.renderOrder = 1;
    this.scene.add(pane, leaves);
    this.step(0, 0, null);
  }

  /** A hand passing through the light. Position in light space, velocity per second. */
  step(time: number, dt: number, hand: { x: number; y: number; vx: number; vy: number } | null, breeze = 1) {
    let i = 0;
    const gust = 0.55 + 0.45 * Math.sin(time * 0.11) * Math.sin(time * 0.047 + 1.3);
    for (const b of this.branches) {
      const sway =
        breeze * gust * (0.05 * Math.sin(time * 0.42 + b.phase) + 0.022 * Math.sin(time * 1.07 + b.phase * 2.1));
      b.velocity += (-b.bend * 9 - b.velocity * 1.9) * dt;
      b.bend = Math.max(-0.22, Math.min(0.22, b.bend + b.velocity * dt));

      let x = b.x;
      let y = b.y;
      const seg = b.length / SEGMENTS;
      const nodes: [number, number, number][] = [[x, y, b.heading]];
      for (let k = 0; k < SEGMENTS; k++) {
        const s = (k + 0.5) / SEGMENTS;
        const a = b.heading + b.curve * s + (sway + b.bend) * s * 1.6;
        this.pose.setXYZW(i++, x, y, a, seg);
        x += Math.cos(a) * seg;
        y += Math.sin(a) * seg;
        nodes.push([x, y, a]);
      }
      for (const l of b.leaves) {
        const at = Math.min(SEGMENTS - 1e-4, l.s * SEGMENTS);
        const k = Math.floor(at);
        const f = at - k;
        const n0 = nodes[k]!;
        const n1 = nodes[k + 1]!;
        const lx = n0[0] + (n1[0] - n0[0]) * f;
        const ly = n0[1] + (n1[1] - n0[1]) * f;
        if (hand && dt > 0) {
          const dx = lx - hand.x;
          const dy = ly - hand.y;
          const near = Math.exp(-(dx * dx + dy * dy) / 0.0055);
          if (near > 0.02) {
            const across = -Math.sin(n1[2]) * hand.vx + Math.cos(n1[2]) * hand.vy;
            l.velocity += across * near * 130 * dt;
            b.velocity += across * near * l.s * 5 * dt;
          }
        }
        l.velocity += (-l.flutter * 26 - l.velocity * 3.4) * dt;
        l.flutter = Math.max(-1.1, Math.min(1.1, l.flutter + l.velocity * dt));
        const quiver = breeze * gust * 0.07 * Math.sin(time * 1.6 + l.phase);
        this.pose.setXYZW(i++, lx, ly, n1[2] + l.side * l.spread + l.flutter + quiver, l.length);
      }
    }
    this.pose.needsUpdate = true;
  }

  render(renderer: WebGLRenderer) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
  }
}

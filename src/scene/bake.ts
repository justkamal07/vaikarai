import {
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MirroredRepeatWrapping,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  GLSL3,
  Scene,
  Vector2,
  WebGLRenderTarget,
  type CanvasTexture,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three';

export interface Surface {
  map: Texture;
  normalMap: Texture;
}

const NOISE = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform float uSize;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3;
    a *= .5;
  }
  return v;
}
// Distance to scattered blobs; the caller squashes space to make them lens-shaped.
float pores(vec2 p, float keep) {
  vec2 i = floor(p), f = fract(p);
  float d = 1.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 h = hash2(i + g);
    if (hash(i + g + 91.7) > keep) continue;
    float r = .16 + .3 * hash(i + g + 13.1);
    d = min(d, length(g + h - f) / r);
  }
  return d;
}
`;

// Rosewood under old polish: near-black figure over deep red.
const ROSEWOOD = /* glsl */ `
float figure(vec2 p) {
  float drift = fbm(p * vec2(.12, .5)) * 2.4;
  return fbm(vec2(p.x * .16, p.y * 3.2 + drift * 1.4));
}
float height(vec2 p) {
  return noise(p * vec2(2.2, 34.)) * .02 + figure(p) * .02;
}
vec3 colour(vec2 p) {
  float f = figure(p);
  vec3 c = mix(vec3(.17, .055, .055), vec3(.36, .12, .10), smoothstep(.28, .68, f));
  c = mix(c, vec3(.095, .035, .038), smoothstep(.56, .74, fbm(vec2(p.x * .1 + 5., p.y * 2.1 + f))) * .7);
  c *= .9 + .2 * noise(p * vec2(1.6, 40.));
  return c;
}
`;

// Lime plaster for the wall and ledge: nearly flat, with trowel drift.
const PLASTER = /* glsl */ `
float height(vec2 p) {
  vec2 q = mat2(.86, .5, -.5, .86) * p;
  float trowel = fbm(q * vec2(.22, .5));
  return trowel * .2 + fbm(p * 2.6) * .03 + noise(p * 15.) * .012;
}
vec3 colour(vec2 p) {
  float v = fbm(p * .35);
  vec3 c = mix(vec3(.85, .828, .795), vec3(.89, .872, .842), smoothstep(.25, .75, v));
  return c * (.975 + .05 * fbm(p * 5.));
}
`;

const COLOUR_MAIN = /* glsl */ `
void main() {
  vec3 c = colour(vUv * uSize);
  outColor = vec4(pow(c, vec3(2.2)), 1.);
}`;

const NORMAL_MAIN = /* glsl */ `
void main() {
  vec2 p = vUv * uSize;
  float e = uSize / 1024.;
  float h = height(p);
  vec2 g = vec2(height(p + vec2(e, 0.)) - h, height(p + vec2(0., e)) - h) / e;
  outColor = vec4(normalize(vec3(-g * .22, 1.)) * .5 + .5, 1.);
}`;

// Turns a drawn relief into normals, softening the drawing's hard edges on the way.
const RELIEF_MAIN = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uHeight;
uniform vec2 uTexel;
uniform float uDepth;
float soft(vec2 p) {
  float v = 0., w = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    float k = exp(-float(x * x + y * y) * .32);
    v += k * texture(uHeight, p + vec2(x, y) * uTexel * 1.5).r;
    w += k;
  }
  return v / w;
}
void main() {
  vec2 e = uTexel * 1.5;
  vec2 g = vec2(soft(vUv + vec2(e.x, 0.)) - soft(vUv - vec2(e.x, 0.)),
                soft(vUv + vec2(0., e.y)) - soft(vUv - vec2(0., e.y)));
  outColor = vec4(normalize(vec3(-g * uDepth, 1.)) * .5 + .5, 1.);
}`;

const VERT = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/**
 * Paints the wood and plaster once on the GPU at load. The surfaces are the
 * heaviest thing a page like this would normally download; this way they cost
 * a few kilobytes of shader.
 */
export async function bakeSurfaces(
  renderer: WebGLRenderer,
  resolution: number,
  reliefs: { petal: CanvasTexture; front: CanvasTexture; side: CanvasTexture },
  /** Lets the page breathe between paintings. */
  pause: () => Promise<void>,
) {
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const jobs: { material: RawShaderMaterial; target: WebGLRenderTarget }[] = [];

  const paint = (fragmentShader: string, uniforms: Record<string, IUniform>, w = resolution, h = resolution) => {
    const target = new WebGLRenderTarget(w, h, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      wrapS: MirroredRepeatWrapping,
      wrapT: MirroredRepeatWrapping,
      anisotropy,
      colorSpace: NoColorSpace,
    });
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    jobs.push({ material, target });
    return target.texture;
  };

  const surface = (body: string, size: number): Surface => ({
    map: paint(NOISE + body + COLOUR_MAIN, { uSize: { value: size } }),
    normalMap: paint(NOISE + body + NORMAL_MAIN, { uSize: { value: size } }),
  });
  const relief = (drawing: CanvasTexture, depth: number) => {
    const { width, height } = drawing.image as HTMLCanvasElement;
    const texture = paint(
      RELIEF_MAIN,
      { uHeight: { value: drawing }, uTexel: { value: new Vector2(1 / width, 1 / height) }, uDepth: { value: depth } },
      width,
      height,
    );
    return texture;
  };

  const result = {
    wood: surface(ROSEWOOD, WOOD_TILE),
    plaster: surface(PLASTER, PLASTER_TILE),
    petal: relief(reliefs.petal, 5.5),
    front: relief(reliefs.front, 7),
    side: relief(reliefs.side, 7),
  };
  await Promise.all(
    jobs.map(({ material, target }) => {
      quad.material = material;
      renderer.setRenderTarget(target);
      return renderer.compileAsync(scene, camera);
    }),
  );
  for (const { material, target } of jobs) {
    await pause();
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
  }
  for (const { material } of jobs) material.dispose();
  quad.geometry.dispose();
  return result;
}

/** Centimetres covered by one tile. */
export const WOOD_TILE = 18;
export const PLASTER_TILE = 44;

export type Surfaces = Awaited<ReturnType<typeof bakeSurfaces>>;

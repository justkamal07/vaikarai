import {
  AlwaysDepth,
  Color,
  DoubleSide,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  DataTexture,
  type HemisphereLight,
  type Mesh as MeshType,
  type Object3D,
  type PointLight,
  type SpotLight,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { Daylight } from './daylight';
import type { Grove } from './grove';

/** Everything that keeps still is on three's default layer; whatever moves is on this one. */
const MOVING = 1;
/** The picture is taken in strips, so a phone never has to light all of it within one frame. */
const STRIPS = 6;
/** Brightness each light is photographed at. It only has to sit in a sensible range. */
const SUN = 4;
const LAMP = 62;
const VOICE = { mouth: 104, ember: 80 };
/** How far the sun may move, in radians, before its shadows are taken again. */
const SUN_STEP = 0.005;

const VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

const COPY = /* glsl */ `
precision highp float;
uniform highp sampler2D uFrom;
uniform ivec2 uAt;
out vec4 outColor;
void main() { outColor = vec4(texelFetch(uFrom, ivec2(gl_FragCoord.xy) - uAt, 0).rgb, 1.); }`;

const AMBIENT = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform highp sampler2D uSky, uGround, uReflect;
uniform vec3 uSkyColor, uGroundColor;
uniform float uReflectPower;
void main() {
  outColor = vec4(texture(uSky, vUv).rgb * uSkyColor + texture(uGround, vUv).rgb * uGroundColor
    + texture(uReflect, vUv).rgb * uReflectPower, 1.);
}`;

const MIX_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const MIX = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
varying vec2 vUv;
uniform highp sampler2D uPlace, uAmbient, uSunNow, uSunNext, uLamp, uVoice;
uniform sampler2D uLeaves;
uniform vec3 uSun;
uniform float uTurn, uLampPower, uVoicePower;
uniform mat4 uSunMatrix, uCamera;
void main() {
  vec4 at = vec4(texture2D(uPlace, vUv).xyz, 1.);
  // The leaves move every frame, so they are laid over the still sunlight here.
  vec4 sun = uSunMatrix * at;
  vec3 light = texture2D(uSunNow, vUv).rgb;
  if (uTurn > 0.) light = mix(light, texture2D(uSunNext, vUv).rgb, uTurn);
  vec3 c = texture2D(uAmbient, vUv).rgb + light * uSun * texture2D(uLeaves, sun.xy / sun.w).r;
  if (uLampPower > .001) c += texture2D(uLamp, vUv).rgb * uLampPower;
  if (uVoicePower > .001) c += texture2D(uVoice, vUv).rgb * uVoicePower;
  gl_FragColor = vec4(c, 1.);
  // Depth goes down with the picture, so the live parts pass in front and behind correctly.
  vec4 clip = uCamera * at;
  gl_FragDepth = clip.z / clip.w * .5 + .5;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <dithering_fragment>
}`;

export interface Lights {
  sun: SpotLight;
  fill: HemisphereLight;
  lamp: PointLight;
  voice: SpotLight;
  ember: PointLight;
}

type Picture = WebGLRenderTarget;
type Shot = { into: Picture; pose: () => void };

/**
 * The room, photographed once under each light by itself, then mixed.
 *
 * Light simply adds up: the room under the sun and the lamp is the room under the sun plus
 * the room under the lamp. So instead of lighting a million pixels again for every frame,
 * a phone keeps one picture per light and blends them with today's colours. The leaf
 * shadows are laid over the sun's picture live, and only the record, arm, crank and plate
 * are still drawn for real. When the sun has moved far enough, its picture is taken again,
 * a strip per frame, and faded in.
 */
export class Exposures {
  private readonly sky: Picture;
  private readonly ground: Picture;
  private readonly reflect: Picture;
  private readonly lampLit: Picture;
  private readonly voiceLit: Picture;
  private readonly ambient: Picture;
  private suns: [Picture, Picture];
  private readonly place: Picture;
  private readonly strip: Picture;
  private readonly speck = new WebGLRenderTarget(1, 1);
  private size = { w: 0, h: 0, strip: 0 };

  private readonly flat = new Scene();
  private readonly flatCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly sheet: Mesh<PlaneGeometry, RawShaderMaterial>;
  private readonly copy: RawShaderMaterial;
  private readonly blend: RawShaderMaterial;
  private readonly mix: ShaderMaterial;
  private readonly where: ShaderMaterial;
  private readonly blank = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private readonly white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);

  private readonly eye: PerspectiveCamera;
  private readonly sunMatrix = new Matrix4();
  private readonly shown = new Vector3();
  private readonly taken = new Vector3();
  private readonly wanted = new Vector3();
  private strips = -1;
  private turn = 0;
  private stale = false;
  private ambientKey = '';

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
    private readonly lights: Lights,
    private readonly leaves: Texture,
    private readonly sunDistance: number,
    moving: Object3D[],
  ) {
    const picture = (filter: typeof LinearFilter | typeof NearestFilter = LinearFilter, depthBuffer = false, samples = 0) =>
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: filter, magFilter: filter, generateMipmaps: false, depthBuffer, samples });
    this.sky = picture();
    this.ground = picture();
    this.reflect = picture();
    this.lampLit = picture();
    this.voiceLit = picture();
    this.ambient = picture();
    this.suns = [picture(), picture()];
    this.place = picture(NearestFilter, true);
    // One small smoothed strip is shared by every picture. A full-size one each would be 40 MB apiece.
    this.strip = picture(NearestFilter, true, 4);
    this.white.needsUpdate = true;

    const raw = (fragmentShader: string, uniforms: RawShaderMaterial['uniforms']) =>
      new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
    this.copy = raw(COPY, { uFrom: { value: this.strip.texture }, uAt: { value: [0, 0] } });
    this.blend = raw(AMBIENT, {
      uSky: { value: this.sky.texture },
      uGround: { value: this.ground.texture },
      uReflect: { value: this.reflect.texture },
      uSkyColor: { value: new Color() },
      uGroundColor: { value: new Color() },
      uReflectPower: { value: 0 },
    });
    this.sheet = new Mesh(new PlaneGeometry(2, 2), this.copy);
    this.sheet.frustumCulled = false;
    this.flat.add(this.sheet);

    this.mix = new ShaderMaterial({
      vertexShader: MIX_VERT,
      fragmentShader: MIX,
      depthFunc: AlwaysDepth,
      dithering: true,
      uniforms: {
        uPlace: { value: this.place.texture },
        uAmbient: { value: this.ambient.texture },
        uSunNow: { value: null },
        uSunNext: { value: null },
        uLamp: { value: this.lampLit.texture },
        uVoice: { value: this.voiceLit.texture },
        uLeaves: { value: this.leaves },
        uSun: { value: new Color() },
        uTurn: { value: 0 },
        uLampPower: { value: 0 },
        uVoicePower: { value: 0 },
        uSunMatrix: { value: this.sunMatrix },
        uCamera: { value: new Matrix4() },
      },
    });
    const wall = new Mesh(new PlaneGeometry(2, 2), this.mix);
    wall.frustumCulled = false;
    wall.renderOrder = -1;
    wall.layers.set(MOVING);
    this.scene.add(wall);

    // Where in the room each pixel is, in centimetres.
    this.where = new ShaderMaterial({
      side: DoubleSide,
      vertexShader: 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 vAt; void main() { gl_FragColor = vec4(vAt, 1.); }',
      blending: NoBlending,
    });

    for (const light of Object.values(lights)) light.layers.enableAll();
    for (const part of moving) part.traverse((o) => o.layers.set(MOVING));
    lights.sun.shadow.updateMatrices(lights.sun);
    this.eye = lights.sun.shadow.camera.clone() as PerspectiveCamera;
  }

  /** Builds every shader without holding up the page. */
  async compile(grove: Grove) {
    const { renderer, scene, camera } = this;
    const still = new Map<unknown, Object3D>();
    const moving = new Map<unknown, Object3D>();
    scene.traverse((o) => {
      const { material, isMesh } = o as MeshType;
      if (isMesh) (o.layers.isEnabled(MOVING) ? moving : still).set(material, o);
    });
    const waits: Promise<unknown>[] = [];
    const build = (set: Map<unknown, Object3D>, target: Picture | null) => {
      for (const mesh of set.values()) {
        renderer.setRenderTarget(target);
        waits.push(renderer.compileAsync(mesh, camera, scene));
      }
      renderer.setRenderTarget(null);
    };
    build(still, this.strip);
    build(moving, null);
    const any = new Mesh(this.sheet.geometry);
    for (const [material, target] of [[this.copy, this.strip], [this.blend, this.ambient], [this.where, this.place], [this.blank, this.speck]] as const) {
      any.material = material;
      build(new Map([[material, any]]), target);
    }
    renderer.setRenderTarget(grove.target);
    waits.push(renderer.compileAsync(grove.scene, this.flatCamera));
    renderer.setRenderTarget(null);
    await Promise.all(waits);
  }

  setSize(w: number, h: number) {
    const strip = Math.ceil(h / STRIPS);
    this.size = { w, h, strip };
    for (const p of [this.sky, this.ground, this.reflect, this.lampLit, this.voiceLit, this.ambient, ...this.suns, this.place]) p.setSize(w, h);
    this.strip.setSize(w, strip);
  }

  /** Every picture that does not depend on the hour, and the sun where it stands now. One step per call. */
  *develop(day: Daylight): Generator<void> {
    this.takePlace();
    yield;
    for (const shot of this.stills()) {
      for (let i = 0; i < STRIPS; i++) {
        this.take(shot, i);
        yield;
      }
    }
    this.ambientKey = '';
    this.wanted.copy(day.from);
    this.aimSun();
    yield;
    for (let i = 0; i < STRIPS; i++) {
      this.take(this.sunShot(this.suns[0]), i);
      yield;
    }
    this.shown.copy(this.taken);
    this.strips = -1;
    this.turn = 0;
  }

  /** The needle or crank has moved, so the sun's shadows of them are out of date. */
  touch() {
    this.stale = true;
  }

  /** Where a point in the room falls on the leaf picture. */
  get matrix() {
    return this.sunMatrix;
  }

  /** Before each frame: today's colours, and a strip more of the sun's next picture if it has moved. */
  update(day: Daylight, dt: number) {
    const { lights, mix } = this;
    this.wanted.copy(day.from);

    // The leaves follow the sun without steps, whatever the still picture is doing.
    const { eye } = this;
    eye.position.copy(lights.sun.target.position).addScaledVector(day.from, this.sunDistance);
    eye.lookAt(lights.sun.target.position);
    eye.updateMatrixWorld();
    this.sunMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.sunMatrix.multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    const key = `${day.sky.getHex()},${day.ground.getHex()},${day.fill.toFixed(4)},${day.reflect.toFixed(4)}`;
    if (key !== this.ambientKey) {
      this.ambientKey = key;
      const u = this.blend.uniforms;
      (u.uSkyColor!.value as Color).copy(day.sky).multiplyScalar(day.fill);
      (u.uGroundColor!.value as Color).copy(day.ground).multiplyScalar(day.fill);
      u.uReflectPower!.value = day.reflect;
      this.sheet.material = this.blend;
      this.draw(this.ambient, this.flat, this.flatCamera);
    }

    const gap = this.wanted.angleTo(this.shown);
    if (this.strips >= 0) {
      this.take(this.sunShot(this.suns[1]), this.strips);
      if (++this.strips === STRIPS) {
        this.strips = -1;
        this.turn = 1e-4;
      }
    } else if (this.turn > 0) {
      this.turn += dt / (gap > SUN_STEP * 3 ? 0.14 : 0.8);
      if (this.turn >= 1) {
        this.turn = 0;
        this.suns.reverse();
        this.shown.copy(this.taken);
      }
    } else if (gap > SUN_STEP || this.stale) {
      this.stale = false;
      this.aimSun();
      this.strips = 0;
    }

    const u = mix.uniforms;
    u.uSunNow!.value = this.suns[0].texture;
    u.uSunNext!.value = this.suns[1].texture;
    u.uTurn!.value = this.turn;
    (u.uSun!.value as Color).copy(day.sun).multiplyScalar(day.sunPower / SUN);
    u.uLampPower!.value = lights.lamp.intensity / LAMP;
    u.uVoicePower!.value = lights.voice.intensity / VOICE.mouth;
    (u.uCamera!.value as Matrix4).multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
  }

  /** The mixed picture, with the moving parts drawn into it. */
  render() {
    this.camera.layers.set(MOVING);
    this.renderer.render(this.scene, this.camera);
    this.camera.layers.set(0);
  }

  dispose() {
    for (const p of [this.sky, this.ground, this.reflect, this.lampLit, this.voiceLit, this.ambient, ...this.suns, this.place, this.strip, this.speck]) p.dispose();
  }

  private stills(): Shot[] {
    const { fill, lamp, voice, ember } = this.lights;
    return [
      { into: this.sky, pose: () => (fill.color.set('#fff'), fill.groundColor.set('#000'), (fill.intensity = 1)) },
      { into: this.ground, pose: () => (fill.color.set('#000'), fill.groundColor.set('#fff'), (fill.intensity = 1)) },
      { into: this.reflect, pose: () => (this.scene.environmentIntensity = 1) },
      { into: this.lampLit, pose: () => (lamp.intensity = LAMP) },
      { into: this.voiceLit, pose: () => ((voice.intensity = VOICE.mouth), (ember.intensity = VOICE.ember)) },
    ];
  }

  private sunShot(into: Picture): Shot {
    const { sun } = this.lights;
    return { into, pose: () => (sun.color.set('#fff'), (sun.intensity = SUN), (sun.map = this.white)) };
  }

  /** Points the sun and lets it cast its shadows, from the still and the moving parts alike. */
  private aimSun() {
    const { renderer, scene, camera } = this;
    const { sun } = this.lights;
    this.taken.copy(this.wanted);
    sun.position.copy(sun.target.position).addScaledVector(this.wanted, this.sunDistance);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    // Shadows can only be drawn as part of a picture, so this one is a single blank pixel.
    renderer.shadowMap.needsUpdate = true;
    camera.layers.enableAll();
    scene.overrideMaterial = this.blank;
    this.draw(this.speck, scene, camera);
    scene.overrideMaterial = null;
    camera.layers.set(0);
  }

  private takePlace() {
    const { scene, camera } = this;
    camera.layers.set(0);
    scene.overrideMaterial = this.where;
    this.draw(this.place, scene, camera);
    scene.overrideMaterial = null;
  }

  /** One strip of the room under one light, smoothed at the edges, then laid into its picture. */
  private take({ into, pose }: Shot, i: number) {
    const { camera, scene } = this;
    const { w, h, strip } = this.size;
    const { sun, fill, lamp, voice, ember } = this.lights;
    const was = {
      sun: sun.intensity, sunColor: sun.color.clone(), map: sun.map,
      fill: fill.intensity, sky: fill.color.clone(), ground: fill.groundColor.clone(),
      lamp: lamp.intensity, voice: voice.intensity, ember: ember.intensity, reflect: scene.environmentIntensity,
    };
    sun.intensity = fill.intensity = lamp.intensity = voice.intensity = ember.intensity = scene.environmentIntensity = 0;
    pose();
    camera.layers.set(0);
    const { aspect } = camera; // setViewOffset changes it and does not put it back.
    camera.setViewOffset(w, h, 0, i * strip, w, strip);
    this.draw(this.strip, scene, camera);
    camera.aspect = aspect;
    camera.clearViewOffset();
    sun.intensity = was.sun;
    sun.color.copy(was.sunColor);
    sun.map = was.map;
    fill.intensity = was.fill;
    fill.color.copy(was.sky);
    fill.groundColor.copy(was.ground);
    lamp.intensity = was.lamp;
    voice.intensity = was.voice;
    ember.intensity = was.ember;
    scene.environmentIntensity = was.reflect;

    const y = h - (i + 1) * strip;
    into.viewport.set(0, y, w, strip);
    into.scissor.set(0, y, w, strip);
    into.scissorTest = true;
    this.copy.uniforms.uAt!.value = [0, y];
    this.sheet.material = this.copy;
    this.draw(into, this.flat, this.flatCamera);
  }

  private draw(into: Picture, scene: Scene, camera: PerspectiveCamera | OrthographicCamera) {
    this.renderer.setRenderTarget(into);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
  }
}

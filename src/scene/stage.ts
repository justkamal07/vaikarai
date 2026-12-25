import {
  BackSide,
  BasicShadowMap,
  BoxGeometry,
  Color,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PointLight,
  Raycaster,
  Scene,
  SpotLight,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { RECORD } from '../record';
import { PLASTER_TILE, bakeSurfaces, type Surface, type Surfaces } from './bake';
import { Daylight, FIRST_LIGHT } from './daylight';
import { Exposures } from './exposures';
import { FOOT, Gramophone, TURN } from './gramophone';
import { Grove } from './grove';
import { carvingRelief, loadFaces, petalRelief } from './print';
import { comparesDepth, installWindowShadows } from './shadows';

const WALL_Z = -13;
const CAMERA_DISTANCE = 100;
const PITCH = 0.27;
const SUN_DISTANCE = 170;
const SUN_NEAR = 110;
const SUN_FAR = 240;
/** Half-width of the lit area at the gramophone, in centimetres. */
const SUN_REACH = 47;
const MIN_RATIO = 0.8;
/** The most pixels a phone is asked for. A big tablet is drawn a little softer instead of slower. */
const PHONE_PIXELS = 2.4e6;

/**
 * Hands the page back to the browser until the graphics chip has finished what it was given.
 * Phones draw the page itself with the same chip, so a long queue of our work freezes everything,
 * and any question asked of the driver waits behind that queue.
 */
const pauseFor = (renderer: WebGLRenderer) => async () => {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const giveUp = performance.now() + 4000;
  do await new Promise((next) => setTimeout(next, 4));
  while (done && gl.getSyncParameter(done, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() < giveUp);
  gl.deleteSync(done);
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  plate: Rect;
  record: Rect;
  whole: Rect;
}

export interface Pulse {
  progress: number;
  running: boolean;
  level: number;
}

const LAMP_REST = new Vector3(-13, 13, 17);

const ease = (current: number, target: number, tau: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-dt / tau));

/** A small lit box for the brass and glass to reflect: pale room, one bright window. */
async function buildReflections(renderer: WebGLRenderer, pause: () => Promise<void>) {
  const room = new Scene();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, power: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(power) }));
    m.position.set(x, y, z);
    room.add(m);
    return m;
  };
  const shell = box(40, 24, 40, 0, 4, 0, '#5c4f44', 0.17);
  (shell.material as MeshBasicMaterial).side = BackSide;
  // The sunlit ledge below
  box(40, 0.2, 40, 0, -7.8, 0, '#d8c6ab', 0.6);
  // The window, right and ahead, in panes so polished metal shows the bars
  for (const y of [-0.5, 5, 10.5]) {
    for (const x of [6.4, 11.6]) box(4.6, 4.8, 0.3, x, y, 19.4, '#fff3e0', 9);
    for (const z of [15, 9.6]) box(0.3, 4.8, 4.8, 19.4, y, z, '#fff3e0', 11);
  }
  // A pale wall to the left, a strip of sky overhead, a dark doorway between
  box(0.3, 16, 16, -19.4, 3, 8, '#cbb8a0', 0.62);
  box(9, 18, 0.3, -7, 4, 19.4, '#1d1713', 0.4);
  box(22, 0.3, 5, 2, 15.8, 6, '#eef2f8', 3.4);
  await pause();
  const pmrem = new PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  await pause();
  return texture;
}

export class Stage {
  /** Asked once per frame for what the record is doing. */
  pulse: () => Pulse = () => ({ progress: 0, running: false, level: 0 });
  onLayout: (layout: Layout) => void = () => {};
  /** Called when the room crosses between dark and light, so text can follow. */
  onRoom: (night: boolean) => void = () => {};
  /** Called once, when the first picture is on the canvas. */
  onReady: (() => void) | null = () => {};
  /** The picture's edge colours, for whatever the browser draws beyond them. */
  onEdges: (top: string, bottom: string) => void = () => {};

  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(20, 1, 40, 220);
  private readonly grove: Grove;
  private readonly daylight = new Daylight();
  private readonly sun: SpotLight;
  private readonly fill: HemisphereLight;
  private readonly lamp = new PointLight('#ffa04a', 0, 80, 1.8);
  /** Shines out of the horn's mouth only, never back at the wall. */
  private readonly voice = new SpotLight('#ffa751', 0, 70, 1.2, 0.85, 1.4);
  /** The same voice, lighting only the metal around it. */
  private readonly ember = new PointLight('#ffa148', 0, 15, 1.3);
  private readonly ray = new Raycaster();
  private readonly wall = new Plane(new Vector3(0, 0, 1), -WALL_Z);
  private readonly floor = new Plane(new Vector3(0, 1, 0), 0);
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  private readonly pointer = new Vector2(0, 0);
  private readonly look = new Vector2(0, 0);
  private pointerSeen = -1e9;
  private readonly handUV = new Vector3();
  private readonly lastHand = new Vector2(-1, -1);
  private readonly lampAt = LAMP_REST.clone();
  private readonly target = new Vector3(0, 12, 0);
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();

  private day = 1;
  private dayTarget = 1;
  private motor = 0;
  private plate = 0;
  private plateHeld = false;
  private arm = 0;
  private level = 0;
  private wasRunning = false;
  /** Where the moving parts stood when their shadows were last drawn. */
  private shadowed = { arm: 0, crank: 0, progress: 0 };
  private crank = 0;
  private crankTarget = 0;
  private presence = 0.55;
  private wound = 0;
  private night: boolean | null = null;
  private edges = '';
  private edgesAt = 0;
  private raf = 0;
  private last = 0;
  private skip = false;
  private ratio = 1;
  private density = 0;
  /** Average milliseconds between frames, and milliseconds watched since the resolution last changed. */
  private pace = 16;
  private paced = 0;
  private slowest = 26;
  private trial: { pace: number; ratio: number; drops: number } | null = null;
  private size = { w: 0, h: 0 };
  private restless = 0;
  private readonly watcher: ResizeObserver;
  private readonly faces: Promise<void>;
  /** Pictures being taken again while the old ones are still on screen, a strip per frame. */
  private developing: Generator<void> | null = null;
  private readonly cleanups: (() => void)[] = [];

  /** On phones, the room as pictures to mix. Without it every pixel is lit afresh each frame. */
  private exposures: Exposures | null = null;
  private phone = false;
  private ready = false;
  /** Pixels per CSS pixel when nothing is holding the picture back. */
  private finest = 1;
  private resting = false;

  /** Made in short steps with pauses between, so the still picture and the controls never freeze. */
  static async create(canvas: HTMLCanvasElement, phone: boolean) {
    const small = Math.min(screen.width, screen.height) < 700;
    // How much shadow depth one centimetre is worth at the gramophone.
    const depthPerCm = (SUN_FAR * SUN_NEAR) / ((SUN_FAR - SUN_NEAR) * SUN_DISTANCE ** 2);
    const compare = comparesDepth();
    installWindowShadows(small ? 14 : 26, depthPerCm, compare);
    const r = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = NeutralToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = compare ? PCFShadowMap : BasicShadowMap;
    r.shadowMap.autoUpdate = false;
    r.setClearColor('#e9dac4');

    r.debug.checkShaderErrors = import.meta.env.DEV; // Asking stops the page until the driver answers.
    const pause = pauseFor(r);
    const reflections = await buildReflections(r, pause);
    const petal = petalRelief().texture;
    await pause();
    const [front, side] = [carvingRelief(true).texture, carvingRelief(false).texture];
    await pause();
    const surfaces = await bakeSurfaces(r, small ? 1024 : 2048, { petal, front, side }, pause);
    await pause();
    const player = new Gramophone(surfaces, { front, side });
    await pause();
    const stage = new Stage(canvas, r, player, surfaces, reflections, pause, small);
    await stage.prepare(phone);
    return stage;
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: WebGLRenderer,
    private readonly player: Gramophone,
    surfaces: Surfaces,
    reflections: Texture,
    private readonly pause: () => Promise<void>,
    small: boolean,
  ) {
    this.scene.add(this.player.group);
    this.buildRoom(surfaces.plaster);
    this.scene.environment = reflections;

    this.grove = new Grove(small ? 512 : 1024);
    this.sun = new SpotLight('#fff', 1, 0, Math.atan(SUN_REACH / SUN_DISTANCE), 0, 0);
    this.sun.castShadow = true;
    this.sun.map = this.grove.target.texture;
    this.sun.shadow.mapSize.set(small ? 1024 : 1536, small ? 1024 : 1536);
    this.sun.shadow.camera.near = SUN_NEAR;
    this.sun.shadow.camera.far = SUN_FAR;
    this.sun.shadow.bias = -0.0009;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 1;
    this.sun.target.position.set(-1, 10, -1);
    this.fill = new HemisphereLight('#fff', '#000', 1);
    this.voice.position.copy(this.player.voiceAt);
    this.voice.target.position.copy(this.player.voiceTo);
    this.ember.position.copy(this.player.emberAt);
    this.scene.add(this.sun, this.sun.target, this.fill, this.lamp, this.voice, this.voice.target, this.ember);

    const reprint = () => {
      this.player.refreshPrint();
      // The name on the cabinet is part of the still pictures, so they are taken again.
      if (this.exposures && this.ready) this.developing = this.exposures.develop(this.daylight.at(this.day));
    };
    this.faces = loadFaces().then(({ ready, faces }) => {
      reprint();
      if (!ready) void faces.then(reprint);
    });

    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(canvas);
    const visible = () => (document.hidden ? this.stop() : this.start());
    document.addEventListener('visibilitychange', visible);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', visible));
  }

  /** Builds the shaders off the main thread where the browser can, so the page stays responsive. */
  private async prepare(phone: boolean) {
    this.phone = phone;
    this.resize();
    if (phone) {
      // The name on the cabinet is part of the pictures, so its typeface has to be here first.
      await this.faces;
      await this.lighten();
    } else {
      await this.renderer.compileAsync(this.scene, this.camera);
      this.ready = true;
    }
  }

  /** Switches from lighting every pixel each frame to mixing pictures of the room. */
  private async lighten() {
    const wasRunning = this.raf !== 0;
    this.stop();
    const { sun, fill, lamp, voice, ember } = this;
    this.look.set(0, 0);
    this.placeCamera();
    lamp.position.copy(LAMP_REST);
    const pictures = new Exposures(
      this.renderer, this.scene, this.camera, { sun, fill, lamp, voice, ember },
      this.grove.target.texture, SUN_DISTANCE, this.player.moving,
    );
    this.ready = false;
    this.exposures = pictures;
    // Low power mode holds phones to 30 frames a second. That is not slowness, so look for worse.
    this.slowest = 42;
    await pictures.compile(this.grove);
    // A rehearsal a few pixels wide, so every shader has been used once while the queue is empty.
    pictures.setSize(12, 12);
    await this.inBatches(pictures.develop(this.daylight.at(this.day)));
    pictures.update(this.daylight.at(this.day), 0);
    pictures.render();
    await this.pause();
    // If the phone is turned while the pictures are being taken, take them again.
    for (let taken: Stage['size'] | null = null; taken !== this.size; ) {
      taken = this.size;
      this.sizePictures();
      await this.inBatches(pictures.develop(this.daylight.at(this.day)));
    }
    this.ready = true;
    this.publish();
    if (wasRunning && !document.hidden) this.start();
  }

  /** Works through the steps in batches a fast phone gets done quickly and a slow one is not choked by. */
  private async inBatches(steps: Generator<void>) {
    let batch = 1;
    for (let done = false; !done; ) {
      for (let i = 0; i < batch && !done; i++) done = !!steps.next().done;
      const from = performance.now();
      await this.pause();
      const took = performance.now() - from;
      batch = took < 8 ? Math.min(batch * 2, 12) : took > 24 ? Math.max(1, batch >> 1) : batch;
    }
  }

  private sizePictures() {
    const { w, h } = this.size;
    this.exposures!.setSize(Math.round(w * this.finest), Math.round(h * this.finest));
  }

  /** How it is drawing, in a few words. */
  report() {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return `${this.exposures ? 'mixed' : 'fully lit'} at ${this.ratio.toFixed(2)}x, ${Math.round(this.pace)} ms   ${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''}`;
  }

  /** While a card is open on a phone nothing behind it moves, so writing on it stays quick. */
  rest(quiet: boolean) {
    this.resting = quiet;
    if (quiet) this.stop();
    else if (!document.hidden) this.start();
  }

  start() {
    if (this.raf || this.resting || !this.ready) return;
    this.resize();
    this.publish();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  dispose() {
    this.stop();
    this.resting = true;
    this.exposures?.dispose();
    this.watcher.disconnect();
    for (const fn of this.cleanups) fn();
    this.renderer.dispose();
  }

  /** Where the light should settle: 0 is before dawn, 1 is full morning. */
  setDay(t: number, now = false) {
    this.dayTarget = t;
    if (now) this.day = t;
  }

  /** Cut the grooves to the meditation's own loudness. */
  press(levels: Uint8Array) {
    this.player.press(levels);
    this.restless = 1;
  }

  /** The plate follows the finger before the record reacts. */
  hold(down: boolean) {
    this.plateHeld = down;
    this.restless = 1;
  }

  /** Pointer in CSS pixels. */
  point(x: number, y: number) {
    this.pointer.set((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2);
    this.pointerSeen = performance.now();
  }

  /** Turn the record by hand, clockwise in radians. */
  turn(radians: number) {
    this.wound += radians;
    this.restless = 1;
  }

  /** For stills: jump every spring to rest. */
  settle() {
    this.day = this.dayTarget;
  }

  private buildRoom(plaster: Surface) {
    const contact = (kind: 'wall' | 'floor') => {
      const m = new MeshStandardMaterial({
        map: plaster.map,
        normalMap: plaster.normalMap,
        normalScale: kind === 'wall' ? new Vector2(0.8, 0.8) : new Vector2(0.4, 0.4),
        roughness: 0.94,
        dithering: true,
      });
      // Ambient light thins out where the cabinet meets the ledge and in the corner of the room.
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = (modelMatrix * vec4(position, 1.)).xyz;');
        const shade =
          kind === 'floor'
            ? `float c = cos(${TURN}), n = sin(${TURN});
               vec2 q = abs(mat2(c, n, -n, c) * vRoom.xz) - ${(FOOT - 0.5).toFixed(2)};
               float gap = length(max(q, 0.));
               float ao = (1. - .85 * exp(-gap * 1.1)) * (1. - .34 * exp(-gap * .2));
               ao *= 1. - .42 * exp(-(vRoom.z - ${WALL_Z.toFixed(1)}) * .2);`
            : `float gap = length(max(abs(vRoom.xy - vec2(0., 4.)) - vec2(8., 4.), 0.));
               float ao = 1. - .34 * exp(-gap * .22);
               ao *= 1. - .42 * exp(-vRoom.y * .2);`;
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;')
          .replace(
            '#include <aomap_fragment>',
            `${shade}
             reflectedLight.indirectDiffuse *= ao;
             reflectedLight.indirectSpecular *= ao;`,
          );
      };
      m.customProgramCacheKey = () => kind;
      return m;
    };
    const slab = (w: number, h: number, material: MeshStandardMaterial) => {
      const g = new PlaneGeometry(w, h);
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        // Centred, so the mirrored seams of the tile fall outside all but the widest screens.
        uv.setXY(i, ((uv.getX(i) - 0.5) * w) / PLASTER_TILE + 0.5, (uv.getY(i) * h) / PLASTER_TILE);
      }
      const mesh = new Mesh(g, material);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };
    slab(320, 110, contact('wall')).position.set(0, 55, WALL_Z);
    const ledge = slab(320, 80, contact('floor'));
    ledge.rotation.x = -Math.PI / 2;
    ledge.position.set(0, 0, WALL_Z + 40);
  }

  private resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    // An on-screen keyboard can squeeze the page for a moment. Wait until it has gone.
    if (!w || !h || this.resting) return;
    if (w === this.size.w && h === this.size.h && devicePixelRatio === this.density) return;
    this.size = { w, h };
    if (this.density !== devicePixelRatio || this.phone) {
      this.density = devicePixelRatio;
      this.finest = Math.min(devicePixelRatio || 1, 2, this.phone ? Math.sqrt(PHONE_PIXELS / (w * h)) : 2);
      this.ratio = this.finest;
      this.renderer.setPixelRatio(this.ratio);
    }
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    // Fit the machine by whichever side is tighter, leaving the ledge free for words.
    const low = h < 480;
    const [tall, wide, centre] = [28.4, 23.4, 0.6];
    const view = Math.max(tall / (low ? 0.92 : 0.74), wide / (0.93 * aspect));
    this.camera.aspect = aspect;
    this.camera.fov = (2 * Math.atan(view / 2 / CAMERA_DISTANCE) * 180) / Math.PI;
    this.target.set(centre, 11.4 - view * (low ? 0.012 : 0.045), 0);
    this.camera.updateProjectionMatrix();
    this.placeCamera();
    this.restless = 1;
    this.publish();
    if (this.exposures && this.ready) {
      // Turning the phone changes every picture, and the old ones no longer fit.
      this.sizePictures();
      for (const _ of this.exposures.develop(this.daylight.at(this.day)));
      this.developing = null;
    }
  }

  private placeCamera() {
    const yaw = this.look.x * 0.07;
    const pitch = PITCH + this.look.y * -0.03;
    this.camera.position.set(
      Math.sin(yaw) * CAMERA_DISTANCE,
      this.target.y + Math.sin(pitch) * CAMERA_DISTANCE,
      Math.cos(yaw) * Math.cos(pitch) * CAMERA_DISTANCE,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  private project(points: Vector3[]): Rect {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of points) {
      this.v.copy(p).project(this.camera);
      const px = ((this.v.x + 1) / 2) * this.size.w;
      const py = ((1 - this.v.y) / 2) * this.size.h;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  private publish() {
    this.onLayout({
      plate: this.project(this.player.plateOutline),
      record: this.project(this.player.recordOutline),
      whole: this.project(this.player.bounds),
    });
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    // Screens that refresh 120 times a second gain nothing here but heat.
    if (this.exposures && now - this.last < 12) return;
    const pulse = this.pulse();
    // Full rate only while something is being touched or the light is changing; half rate otherwise.
    // Mixing pictures is cheap enough to keep the record turning at full rate too.
    const active =
      this.restless > 0.02 || now - this.pointerSeen < 1500 || Math.abs(this.dayTarget - this.day) > 0.004 ||
      (!!this.exposures && pulse.running);
    this.skip = !active && !this.skip;
    if (this.skip) return;

    // On a busy page the first frame's timestamp can predate start(). A negative step
    // would run every spring and light backwards.
    const elapsed = Math.max(0, now - this.last);
    this.last = now;
    const dt = Math.min(0.05, elapsed / 1000);
    if (active) this.watchSpeed(elapsed);
    if (!this.raf) return;
    this.restless = ease(this.restless, 0, 0.5, dt);
    this.step(now / 1000, dt, now, pulse);
    if (this.exposures) this.exposures.render();
    else this.renderer.render(this.scene, this.camera);
    this.onReady?.();
    this.onReady = null;
  };

  /**
   * Drops resolution, not frames, on hardware that struggles. Some slow frames are not ours to
   * fix: phones in low power mode and browsers on a low battery hold everything to 30 a second.
   * So a drop has to earn its keep. If two of them change nothing, the sharpness comes back.
   * A computer still far behind after that is switched to the way phones draw.
   */
  private watchSpeed(elapsed: number) {
    const ms = Math.min(elapsed, 400);
    this.pace += (ms - this.pace) * (1 - Math.exp(-ms / 900));
    this.paced += ms;
    if (this.paced < 1500) return;
    const { trial } = this;
    if (trial && this.pace < trial.pace * 0.85) this.trial = null;
    if (this.pace < this.slowest) return;
    const least = this.exposures ? 1 : MIN_RATIO;
    const spent = (this.trial?.drops ?? 0) === 2 || this.ratio <= least;
    if (!this.exposures && (this.pace > 90 || (spent && this.pace > 45))) {
      this.setRatio(this.finest);
      this.trial = null;
      void this.lighten();
    } else if (this.trial && spent) {
      this.slowest = this.trial.pace * 1.3;
      this.setRatio(this.trial.ratio);
      this.trial = null;
    } else if (this.ratio > least) {
      this.trial ??= { pace: this.pace, ratio: this.ratio, drops: 0 };
      this.trial.drops++;
      this.setRatio(Math.max(least, this.ratio * 0.78));
    }
  }

  private setRatio(ratio: number) {
    this.ratio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.paced = 0;
  }

  private step(t: number, dt: number, now: number, pulse: Pulse) {
    const still = this.calm.matches;
    const { player } = this;

    // Mechanism: a few quick turns of the crank, then the needle goes down
    if (pulse.running && !this.wasRunning) this.crankTarget += Math.PI * 2 * (still ? 1 : 2);
    this.wasRunning = pulse.running;
    if (this.crankTarget - this.crank > 0.001) {
      this.crank = ease(this.crank, this.crankTarget, 0.42, dt);
      player.turnCrank(this.crank);
      this.restless = 1;
    }
    this.motor = ease(this.motor, pulse.running ? 1 : 0, pulse.running ? 0.7 : 0.35, dt);
    if (this.motor > 0.002) player.spin(((RECORD.rpm * Math.PI * 2) / 60) * this.motor * dt);
    if (this.wound) {
      player.spin(this.wound);
      this.wound = 0;
    }
    this.arm = ease(this.arm, pulse.running ? 1 : 0, 0.4, dt);
    this.level = ease(this.level, pulse.running ? pulse.level : 0, 0.16, dt);
    player.setArm(this.arm);
    player.setProgress(pulse.progress);
    this.plate = ease(this.plate, this.plateHeld ? 1 : pulse.running ? 0.7 : 0, 0.05, dt);
    player.setPlate(this.plate);
    player.setLegend(pulse.running);

    // Light
    const gapToTarget = Math.abs(this.dayTarget - this.day);
    this.day = gapToTarget < 0.0005 ? this.dayTarget : ease(this.day, this.dayTarget, 1.7, dt);
    const d = this.daylight.at(this.day);
    this.sun.color.copy(d.sun);
    this.sun.intensity = d.sunPower;
    this.fill.color.copy(d.sky);
    this.fill.groundColor.copy(d.ground);
    this.fill.intensity = d.fill;
    this.scene.environmentIntensity = d.reflect;

    const dark = 1 - Math.min(1, this.day / 0.62);
    const isNight = this.day < FIRST_LIGHT;
    if (isNight !== this.night) {
      this.night = isNight;
      this.onRoom(isNight);
    }
    if (now - this.edgesAt > 120) {
      const edges = d.top + d.bottom;
      if (edges !== this.edges) {
        this.edges = edges;
        this.edgesAt = now;
        this.onEdges(d.top, d.bottom);
      }
    }

    // The cursor is an oil lamp while it is dark and a breeze once it is light.
    const idle = now - this.pointerSeen > 5000;
    this.ray.setFromCamera(this.pointer, this.camera);
    const onWall = this.ray.ray.intersectPlane(this.wall, this.v);
    const onFloor = this.ray.ray.intersectPlane(this.floor, this.v2);
    const hit = onFloor && onFloor.z > WALL_Z ? onFloor : (onWall ?? this.v.set(0, 10, WALL_Z));
    // Held close to whatever it passes: the wall, the ledge, or in front of the gramophone.
    const beside = Math.abs(hit.x) > 11.5 || hit.y > 27;
    const near = hit === onFloor ? Math.max(9, hit.z + 4) : beside ? WALL_Z + 6.5 : 12;
    const lampTarget = idle ? this.v2.copy(LAMP_REST) : this.v2.set(hit.x, Math.max(3.6, hit.y + 1), near);
    // The pictures are taken with the lamp at rest, and a finger is not a cursor: there it only stirs the leaves.
    if (!this.exposures) {
      this.lampAt.lerp(lampTarget, 1 - Math.exp(-dt / (idle ? 1.4 : 0.14)));
      this.lamp.position.copy(this.lampAt);
    }
    const flicker = still ? 1 : 0.93 + 0.05 * Math.sin(t * 7.3) * Math.sin(t * 3.1) + 0.03 * Math.sin(t * 13.7);
    this.presence = ease(this.presence, idle ? 0.55 : 1, 0.6, dt);
    this.lamp.intensity = 62 * dark * flicker * this.presence;

    // The voice lights the horn from inside.
    const voice = this.motor * (0.3 + 1.1 * this.level);
    player.setGlow(voice * (0.25 + 0.5 * dark));
    this.voice.intensity = voice * (14 + 90 * dark);
    this.ember.intensity = voice * (10 + 70 * dark);
    player.setPlateGlow(dark);

    // Olive shadows
    this.handUV.copy(hit);
    if (this.exposures) this.handUV.applyMatrix4(this.exposures.matrix);
    else {
      this.sun.position.copy(this.sun.target.position).addScaledVector(d.from, SUN_DISTANCE);
      this.sun.updateMatrixWorld();
      this.sun.target.updateMatrixWorld();
      this.sun.shadow.updateMatrices(this.sun);
      this.handUV.applyMatrix4(this.sun.shadow.matrix);
    }
    const { x, y } = this.handUV;
    const fresh = now - this.pointerSeen < 300 && this.lastHand.x > -1;
    const hand = fresh && dt > 0
      ? { x, y, vx: Math.max(-3, Math.min(3, (x - this.lastHand.x) / dt)), vy: Math.max(-3, Math.min(3, (y - this.lastHand.y) / dt)) }
      : null;
    this.lastHand.set(x, y);
    this.grove.step(t, dt, hand, still ? 0 : 1);
    this.grove.render(this.renderer);
    if (this.exposures) {
      const moved = Math.abs(this.arm - this.shadowed.arm) + Math.abs(this.crank - this.shadowed.crank) + Math.abs(pulse.progress - this.shadowed.progress) * 4;
      if (moved > 0.04) {
        this.shadowed = { arm: this.arm, crank: this.crank, progress: pulse.progress };
        this.exposures.touch();
      }
      if (this.developing?.next().done) this.developing = null;
      if (!this.developing) this.exposures.update(d, dt);
    } else this.renderer.shadowMap.needsUpdate = true;

    // A little parallax
    if (!still && !this.exposures) {
      const [px, py] = [this.look.x, this.look.y];
      this.look.x = ease(px, idle ? 0 : this.pointer.x, 0.7, dt);
      this.look.y = ease(py, idle ? 0 : this.pointer.y, 0.7, dt);
      if (Math.abs(this.look.x - px) + Math.abs(this.look.y - py) > 0.0004) {
        this.placeCamera();
        this.publish();
      }
    }
  }
}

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
} from 'three';
import { RECORD } from '../record';
import { PLASTER_TILE, bakeSurfaces, type Surface } from './bake';
import { Daylight, FIRST_LIGHT } from './daylight';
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

const ease = (current: number, target: number, tau: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-dt / tau));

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

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(20, 1, 40, 220);
  private readonly player: Gramophone;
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
  private readonly lampAt = new Vector3(-13, 13, 17);
  private readonly target = new Vector3(0, 12, 0);
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();

  private day = 0;
  private dayTarget = 1;
  private motor = 0;
  private plate = 0;
  private plateHeld = false;
  private arm = 0;
  private level = 0;
  private wasRunning = false;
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
  /** Average milliseconds between frames, and how many frames since the resolution last changed. */
  private pace = 16;
  private paced = 0;
  private slowest = 26;
  private trial: { pace: number; ratio: number; drops: number } | null = null;
  private size = { w: 0, h: 0 };
  private restless = 0;
  private readonly watcher: ResizeObserver;
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    const small = Math.min(screen.width, screen.height) < 700;
    // How much shadow depth one centimetre is worth at the gramophone.
    const depthPerCm = (SUN_FAR * SUN_NEAR) / ((SUN_FAR - SUN_NEAR) * SUN_DISTANCE ** 2);
    const compare = comparesDepth();
    installWindowShadows(small ? 14 : 26, depthPerCm, compare);
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.toneMapping = NeutralToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = compare ? PCFShadowMap : BasicShadowMap;
    r.shadowMap.autoUpdate = false;
    r.setClearColor('#e9dac4');

    const [petal, front, side] = [petalRelief(), carvingRelief(true), carvingRelief(false)];
    const surfaces = bakeSurfaces(r, small ? 1024 : 2048, { petal: petal.texture, front: front.texture, side: side.texture });
    this.player = new Gramophone(surfaces, { front: front.texture, side: side.texture });
    this.scene.add(this.player.group);
    this.buildRoom(surfaces.plaster);
    this.buildReflections();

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

    void loadFaces().then(({ ready, faces }) => {
      this.player.refreshPrint();
      if (!ready) void faces.then(() => this.player.refreshPrint());
    });

    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(canvas);
    const visible = () => (document.hidden ? this.stop() : this.start());
    document.addEventListener('visibilitychange', visible);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', visible));
  }

  /** Builds the shaders off the main thread where the browser can, so the page stays responsive. */
  async prepare() {
    this.resize();
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  start() {
    if (this.raf || !this.size.w) this.resize();
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  dispose() {
    this.stop();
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

  /** A small lit box for the brass and glass to reflect: pale room, one bright window. */
  private buildReflections() {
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
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(room, 0.02).texture;
    pmrem.dispose();
  }

  private resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.size = { w, h };
    if (this.density !== devicePixelRatio) {
      this.density = devicePixelRatio;
      this.ratio = Math.min(devicePixelRatio || 1, 2);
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
    const pulse = this.pulse();
    // Full rate only while something is being touched or the light is changing; half rate otherwise.
    const active =
      this.restless > 0.02 || now - this.pointerSeen < 1500 || Math.abs(this.dayTarget - this.day) > 0.004;
    this.skip = !active && !this.skip;
    if (this.skip) return;

    // On a busy page the first frame's timestamp can predate start(). A negative step
    // would run every spring and light backwards.
    const elapsed = Math.max(0, now - this.last);
    this.last = now;
    const dt = Math.min(0.05, elapsed / 1000);
    this.watchSpeed(elapsed, active);
    this.restless = ease(this.restless, 0, 0.5, dt);
    this.step(now / 1000, dt, now, pulse);
    this.renderer.render(this.scene, this.camera);
    this.onReady?.();
    this.onReady = null;
  };

  /**
   * Drops resolution, not frames, on hardware that struggles. Some slow frames are not ours to
   * fix: phones in low power mode and browsers on a low battery hold everything to 30 a second.
   * So a drop has to earn its keep. If two of them change nothing, the sharpness comes back.
   */
  private watchSpeed(elapsed: number, active: boolean) {
    if (!active || elapsed > 200) return;
    this.pace += (elapsed - this.pace) * 0.05;
    if (++this.paced < 70) return;
    const { trial } = this;
    if (trial && this.pace < trial.pace * 0.85) this.trial = null;
    if (this.pace < this.slowest) return;
    if (this.trial && (this.trial.drops === 2 || this.ratio <= MIN_RATIO)) {
      this.slowest = this.trial.pace * 1.3;
      this.setRatio(this.trial.ratio);
      this.trial = null;
    } else if (this.ratio > MIN_RATIO) {
      this.trial ??= { pace: this.pace, ratio: this.ratio, drops: 0 };
      this.trial.drops++;
      this.setRatio(Math.max(MIN_RATIO, this.ratio * 0.78));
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
    this.sun.position.copy(this.sun.target.position).addScaledVector(d.from, SUN_DISTANCE);
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();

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
    const lampTarget = idle ? this.v2.set(-13, 13, 17) : this.v2.set(hit.x, Math.max(3.6, hit.y + 1), near);
    this.lampAt.lerp(lampTarget, 1 - Math.exp(-dt / (idle ? 1.4 : 0.14)));
    this.lamp.position.copy(this.lampAt);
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
    this.sun.shadow.updateMatrices(this.sun);
    this.handUV.copy(hit).applyMatrix4(this.sun.shadow.matrix);
    const { x, y } = this.handUV;
    const fresh = now - this.pointerSeen < 300 && this.lastHand.x > -1;
    const hand = fresh && dt > 0
      ? { x, y, vx: Math.max(-3, Math.min(3, (x - this.lastHand.x) / dt)), vy: Math.max(-3, Math.min(3, (y - this.lastHand.y) / dt)) }
      : null;
    this.lastHand.set(x, y);
    this.grove.step(t, dt, hand, still ? 0 : 1);
    this.grove.render(this.renderer);
    this.renderer.shadowMap.needsUpdate = true;

    // A little parallax
    if (!still) {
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

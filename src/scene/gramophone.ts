import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Shape,
  ExtrudeGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type CanvasTexture,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARM, RECORD, armAngle } from '../record';
import { WOOD_TILE, type Surfaces } from './bake';
import { CARVING, carvingStain, ember, grooves, nameLeaf, plateFace, recordLabel } from './print';

/** Centimetres. The cabinet stands on y = 0, turned so its front looks into the light. */
export const TURN = 0.47;
export const FOOT = 7.3;
const TOP = 7.8;
const RECORD_Y = 8.44;
const COLLAR_Y = 11.2;
const PLATE = { w: 5.7, h: 1.86, y: 3.95, z: 5.12 } as const;

/** How far the soundbox turns from the arm's line towards the room. */
const FACE = 1.15;

const PETALS = 9;
/** Where the plain cone opens into petals, as a share of the horn's length. */
const FLARE = 0.3;

const local = (x: number, y: number, z: number) =>
  new Vector3(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), TURN);

// ── Joinery ───────────────────────────────────────────────────────

/** Sweeps a profile of [half-width, height] pairs round a square, mitred at the corners. */
function moulding(profile: [number, number][]): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let side = 0; side < 4; side++) {
    const [c, s] = [Math.cos((side * Math.PI) / 2), Math.sin((side * Math.PI) / 2)];
    const base = pos.length / 3;
    let run = side * 3.7;
    profile.forEach(([half, y], j) => {
      if (j) run += Math.hypot(half - profile[j - 1]![0], y - profile[j - 1]![1]);
      for (const x of [-half, half]) {
        pos.push(x * c + half * s, y, -x * s + half * c);
        uv.push(x / WOOD_TILE + 0.5 + side * 0.31, run / WOOD_TILE);
      }
      if (j) {
        const a = base + (j - 1) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return toCreasedNormals(g, 0.55);
}

const BASE: [number, number][] = [
  [0.01, 0.62], [7.05, 0.62], [7.24, 0.68], [7.3, 0.8], [7.3, 1.22], [7.24, 1.32], [7.08, 1.38], [7.02, 1.46], [6.98, 1.58],
  [6.86, 1.76], [6.64, 1.94], [6.36, 2.06], [6.12, 2.1], [6.12, 2.28], [6.04, 2.36], [5.0, 2.36],
];
const CORNICE: [number, number][] = [
  [5.0, 6.72], [5.86, 6.72], [5.92, 6.8], [5.92, 6.92], [6.0, 7.02], [6.22, 7.12], [6.42, 7.26], [6.5, 7.4],
  [6.5, 7.6], [6.44, 7.72], [6.3, 7.8], [0.01, TOP],
];
const BALUSTER: [number, number][] = [
  [0.52, 0], [0.52, 0.34], [0.4, 0.4], [0.32, 0.46], [0.46, 0.58], [0.46, 0.68], [0.3, 0.78], [0.38, 0.92], [0.38, 1.0],
  [0.28, 1.08], [0.3, 1.3], [0.42, 1.62], [0.5, 1.98], [0.46, 2.3], [0.32, 2.6], [0.26, 2.78], [0.4, 2.88], [0.4, 2.98],
  [0.28, 3.06], [0.44, 3.2], [0.44, 3.32], [0.3, 3.44], [0.32, 3.7], [0.46, 3.86], [0.46, 3.96], [0.36, 4.02], [0.52, 4.08], [0.52, 4.36],
];

// ── Horn ──────────────────────────────────────────────────────────

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

class Horn {
  readonly axis: CatmullRomCurve3;
  readonly mouth: Vector3;
  readonly aim: Vector3;
  private readonly frames;
  private static readonly RINGS = 150;

  constructor() {
    const collar = local(ARM.pivot.x, COLLAR_Y, ARM.pivot.z);
    this.aim = new Vector3(0.7, 0.45, 0.555).normalize();
    const elbow = collar.clone().add(new Vector3(0.1, 1.9, 0.05));
    const on = (d: number) => elbow.clone().addScaledVector(this.aim, d);
    this.mouth = on(13.2);
    this.axis = new CatmullRomCurve3(
      [collar, collar.clone().add(new Vector3(0, 0.9, 0)), on(0.7), on(3), on(6.4), on(9.8), this.mouth],
      false,
      'centripetal',
    );
    this.axis.arcLengthDivisions = 400;
    this.frames = this.axis.computeFrenetFrames(Horn.RINGS, false);
  }

  /** A point on the metal: s runs collar to rim, theta round the axis. */
  at(s: number, theta: number, lift = 0): Vector3 {
    const i = Math.min(Horn.RINGS, Math.max(0, s * Horn.RINGS));
    const i0 = Math.floor(i);
    const i1 = Math.min(Horn.RINGS, i0 + 1);
    const f = i - i0;
    const { normals, binormals, tangents } = this.frames;
    const n = normals[i0]!.clone().lerp(normals[i1]!, f).normalize();
    const b = binormals[i0]!.clone().lerp(binormals[i1]!, f).normalize();
    const t = tangents[i0]!.clone().lerp(tangents[i1]!, f).normalize();
    const open = clamp01((s - FLARE) / (1 - FLARE));
    const q = Math.abs(Math.sin((theta * PETALS) / 2));
    const petal = Math.sqrt(q);
    let r = 0.62 + 1.1 * smooth(clamp01(s / 0.34)) * 0.62 + 0.7 * open + 4.5 * open ** 2.25;
    r *= 1 + 0.075 * open ** 1.6 * (petal - 0.4);
    // The rim rolls outward and each petal reaches a little further than its seams.
    const lip = clamp01((s - 0.93) / 0.07) ** 2;
    r += lip * 0.42;
    const along = open ** 3 * 0.55 * petal - lip * 0.12;
    return this.axis
      .getPointAt(clamp01(s))
      .addScaledVector(n, Math.cos(theta) * (r + lift))
      .addScaledVector(b, Math.sin(theta) * (r + lift))
      .addScaledVector(t, along);
  }

  surface(): BufferGeometry {
    const rings = 120;
    const perPetal = 20;
    const around = PETALS * perPetal;
    const pos: number[] = [];
    const uv: number[] = [];
    const shade: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const s = 1 - (1 - i / rings) ** 1.25;
      const open = clamp01((s - FLARE) / (1 - FLARE));
      for (let j = 0; j <= around; j++) {
        const p = this.at(s, (j / around) * Math.PI * 2);
        pos.push(p.x, p.y, p.z);
        uv.push(j / perPetal, open);
        // Little light finds its way down the throat.
        const k = 0.06 + 0.94 * smooth(clamp01((s - 0.34) / 0.5));
        shade.push(k, k, k);
      }
    }
    const row = around + 1;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < around; j++) {
        const a = i * row + j;
        index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(shade, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    // Close the lighting across the join.
    const n = g.getAttribute('normal');
    for (let i = 0; i <= rings; i++) {
      const [a, b] = [i * row, i * row + around];
      const v = new Vector3().fromBufferAttribute(n, a).add(new Vector3().fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
    return g;
  }

  rib(k: number): BufferGeometry {
    const theta = (k / PETALS) * Math.PI * 2;
    const points = Array.from({ length: 28 }, (_, i) => this.at(FLARE + 0.02 + (0.98 - FLARE) * (i / 27), theta));
    return new TubeGeometry(new CatmullRomCurve3(points), 60, 0.085, 8);
  }

  rim(): BufferGeometry {
    const points = Array.from({ length: PETALS * 16 }, (_, i) => this.at(1, (i / (PETALS * 16)) * Math.PI * 2));
    return new TubeGeometry(new CatmullRomCurve3(points, true), PETALS * 32, 0.1, 10, true);
  }

  hoop(s: number, width: number): BufferGeometry {
    const points = Array.from({ length: 48 }, (_, i) => this.at(s, (i / 48) * Math.PI * 2));
    return new TubeGeometry(new CatmullRomCurve3(points, true), 96, width, 8, true);
  }
}

// ── The whole machine ─────────────────────────────────────────────

export class Gramophone {
  readonly group = new Group();
  /** Corners of the brass plate and points round the record, in world space, for placing controls. */
  readonly plateOutline: Vector3[];
  readonly recordOutline: Vector3[];
  readonly bounds: Vector3[];
  /** Just inside the mouth, where the voice's light sits. */
  readonly voiceAt: Vector3;
  readonly voiceTo: Vector3;
  readonly emberAt: Vector3;
  /** The parts that turn, swing or press in. Everything else keeps still. */
  readonly moving: Object3D[];

  private readonly turntable = new Group();
  private readonly arm = new Group();
  private readonly armLift = new Group();
  private readonly crank = new Group();
  private readonly plate = new Group();
  private readonly glow: MeshBasicMaterial;
  private readonly plateBrass: MeshPhysicalMaterial;
  /** Which words the plate carries: play, or pause while the record turns. */
  readonly setLegend: (playing: boolean) => void;
  private readonly cut: (levels: Uint8Array | null) => void;
  private readonly reprint: (() => void)[] = [];

  constructor(surfaces: Surfaces, carvings: { front: CanvasTexture; side: CanvasTexture }) {
    const cabinet = new Group();
    cabinet.rotation.y = TURN;
    this.group.add(cabinet);
    const add = (g: BufferGeometry, m: Material, parent: Group = cabinet, cast = true) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const dithering = true;

    const polish = { roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.16, dithering };
    const wood = new MeshPhysicalMaterial({
      map: surfaces.wood.map,
      normalMap: surfaces.wood.normalMap,
      normalScale: new Vector2(0.5, 0.5),
      ...polish,
    });
    const brass = new MeshPhysicalMaterial({ color: '#dcae62', metalness: 1, roughness: 0.17, dithering });
    const steel = new MeshPhysicalMaterial({ color: '#d6d5d2', metalness: 1, roughness: 0.16, dithering });
    const ebony = new MeshPhysicalMaterial({ color: '#0f0d0c', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.12, dithering });

    // Cabinet
    add(moulding(BASE), wood);
    add(moulding(CORNICE), wood);
    add(moulding([[5.1, 2.3], [5.1, 6.8]]), wood);
    const foot = new RoundedBoxGeometry(2.5, 0.72, 2.5, 3, 0.09);
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        add(foot, wood).position.set(x * (FOOT - 1.32), 0.36, z * (FOOT - 1.32));
        const post = add(new LatheGeometry(BALUSTER.map(([r, y]) => new Vector2(r, y)), 28), wood);
        post.position.set(x * 5.42, 2.36, z * 5.42);
      }
    }
    // Carved sides. Only the two that face the viewer are worth cutting.
    const panel = new PlaneGeometry(CARVING.w, CARVING.h);
    const carved = (drawing: CanvasTexture, normalMap: Texture) =>
      new MeshPhysicalMaterial({ map: carvingStain(drawing), normalMap, normalScale: new Vector2(1, 1), ...polish });
    const front = add(panel, carved(carvings.front, surfaces.front), cabinet, false);
    front.position.set(0, 4.54, 5.106);
    const side = add(panel, carved(carvings.side, surfaces.side), cabinet, false);
    side.position.set(-5.106, 4.54, 0);
    side.rotation.y = -Math.PI / 2;

    // Name in gold leaf, above the plate
    const name = nameLeaf(5.4, 1.15);
    this.reprint.push(name.redraw);
    const gold = new MeshStandardMaterial({
      color: '#edc67c',
      metalness: 0.55,
      roughness: 0.38,
      alphaMap: name.texture,
      transparent: true,
      dithering,
    });
    add(new PlaneGeometry(5.4, 1.15), gold, cabinet, false).position.set(0, 5.62, 5.112);

    // Play plate
    this.plate.position.set(0, PLATE.y, PLATE.z);
    cabinet.add(this.plate);
    const slab = new RoundedBoxGeometry(PLATE.w, PLATE.h, 0.5, 5, 0.13);
    // A slight crown, so the brass shades from top to bottom instead of reading as flat paint.
    const sp = slab.getAttribute('position');
    const sn = slab.getAttribute('normal');
    const v = new Vector3();
    for (let i = 0; i < sn.count; i++) {
      v.fromBufferAttribute(sn, i);
      if (v.z < 0.7) continue;
      v.set(v.x + sp.getX(i) * 0.03, v.y + sp.getY(i) * 0.4, v.z).normalize();
      sn.setXYZ(i, v.x, v.y, v.z);
    }
    // Keeps a little of its own warmth, so the words stay readable before dawn
    this.plateBrass = brass.clone();
    this.plateBrass.emissive.set('#c07a2c');
    this.plateBrass.emissiveIntensity = 0;
    add(slab, this.plateBrass, this.plate);
    const legends = [false, true].map((playing) => plateFace(PLATE.w - 0.1, PLATE.h - 0.1, playing));
    this.reprint.push(...legends.map((l) => l.redraw));
    const etched = new MeshStandardMaterial({ map: legends[0]!.texture, transparent: true, roughness: 0.8, dithering });
    add(new PlaneGeometry(PLATE.w - 0.1, PLATE.h - 0.1), etched, this.plate, false).position.z = 0.254;
    this.setLegend = (playing) => (etched.map = legends[Number(playing)]!.texture);

    // Turntable
    this.turntable.position.set(ARM.spindle.x, 0, ARM.spindle.z);
    cabinet.add(this.turntable);
    const platter = add(new CylinderGeometry(4.5, 4.5, 0.26, 96), steel, this.turntable);
    platter.position.y = 8.18;
    const disc = add(new CylinderGeometry(RECORD.radius, RECORD.radius, 0.12, 128), ebony, this.turntable);
    disc.position.y = RECORD_Y - 0.066;
    const cutting = grooves(RECORD.radius, RECORD.leadIn, RECORD.runOut, RECORD.label);
    this.cut = cutting.cut;
    const shellac = new MeshPhysicalMaterial({
      color: '#14110f',
      roughnessMap: cutting.texture,
      roughness: 1,
      // Grooves run round the disc, so light smears across them, towards the rim.
      anisotropy: 0.92,
      anisotropyRotation: Math.PI / 2,
      specularIntensity: 0.8,
      dithering,
    });
    add(this.ring(RECORD.label - 0.02, RECORD.radius - 0.03), shellac, this.turntable, false).position.y = RECORD_Y;
    const paper = recordLabel(RECORD.label);
    this.reprint.push(paper.redraw);
    const label = add(
      new CircleGeometry(RECORD.label, 72).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ map: paper.texture, roughness: 0.75, dithering }),
      this.turntable,
      false,
    );
    label.position.y = RECORD_Y + 0.006;
    add(new CylinderGeometry(0.09, 0.11, 0.34, 20), steel, this.turntable).position.y = RECORD_Y + 0.14;

    // Bracket behind the record
    const { x: px, z: pz } = ARM.pivot;
    add(new CylinderGeometry(0.62, 0.74, 0.2, 36), steel).position.set(px, TOP + 0.1, pz);
    add(new CylinderGeometry(0.17, 0.22, COLLAR_Y - TOP, 20), steel).position.set(px, (TOP + COLLAR_Y) / 2, pz);
    add(new LatheGeometry([[0.5, -0.42], [0.72, -0.38], [0.78, -0.2], [0.72, -0.1], [0.72, 0.1], [0.8, 0.2], [0.74, 0.34], [0.6, 0.38]].map(([r, y]) => new Vector2(r, y)), 48), steel).position.set(px, COLLAR_Y, pz);
    const scroll = new Shape();
    scroll.moveTo(0, 0);
    scroll.bezierCurveTo(1.1, 0.1, 0.2, 1.2, 0.75, 1.7);
    scroll.bezierCurveTo(1.0, 2.2, 0.35, 2.4, 0.1, 3.0);
    scroll.lineTo(-0.1, 3.0);
    scroll.bezierCurveTo(0.0, 2.3, 0.6, 2.1, 0.45, 1.8);
    scroll.bezierCurveTo(-0.1, 1.2, 0.7, 0.4, 0, 0.3);
    const wing = new ExtrudeGeometry(scroll, { depth: 0.1, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 14 });
    for (const turn of [2.4, -0.9]) {
      const m = add(wing, steel);
      m.position.set(px, TOP + 0.12, pz);
      m.rotation.y = turn;
    }

    // Tone arm, modelled along +x from its pivot
    this.arm.position.set(px, RECORD_Y, pz);
    cabinet.add(this.arm);
    const high = COLLAR_Y - RECORD_Y - 0.2;
    this.armLift.position.y = high;
    this.arm.add(this.armLift);
    const reach = ARM.length;
    const pipe = new CatmullRomCurve3(
      // Bows away from the viewer, then swings in so the soundbox shows its face
      [[0, 0, 0], [0.45, -0.42, 0], [1.5, -1.05, -0.2], [2.9, -1.5, -0.62], [4.3, -1.5, -0.98], [5.6, -1.42, -0.95], [reach - 0.2, -1.42, -0.36]].map(
        ([x, y, z]) => new Vector3(x, y, z),
      ),
    );
    add(new TubeGeometry(pipe, 70, 0.27, 20), brass, this.armLift);
    for (const [t, r] of [[0.42, 0.075], [0.92, 0.09]] as const) {
      const band = add(new TorusGeometry(0.29, r, 12, 36), brass, this.armLift);
      band.position.copy(pipe.getPointAt(t));
      band.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), pipe.getTangentAt(t));
    }
    const box = new Group();
    box.rotation.y = -FACE;
    box.position.set(reach - Math.cos(FACE) * 0.12, -1.42, -Math.sin(FACE) * 0.12);
    this.armLift.add(box);
    const sound = (r0: number, r1: number, d: number, x: number, m: Material) =>
      (add(new CylinderGeometry(r0, r1, d, 56).rotateZ(-Math.PI / 2), m, box).position.x = x);
    sound(0.42, 0.42, 0.3, -0.24, steel);
    sound(0.98, 0.98, 0.3, 0.05, steel);
    const bezel = add(new TorusGeometry(0.88, 0.1, 14, 64).rotateY(Math.PI / 2), steel, box);
    bezel.position.x = 0.2;
    add(new CircleGeometry(0.84, 48).rotateY(Math.PI / 2), brass, box, false).position.x = 0.21;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const screw = add(new CylinderGeometry(0.075, 0.075, 0.08, 14).rotateZ(Math.PI / 2), brass, box, false);
      screw.position.set(0.29, Math.sin(a) * 0.88, Math.cos(a) * 0.88);
    }
    const lever = add(new CylinderGeometry(0.035, 0.05, 1.1, 10), steel, box);
    lever.position.set(0.27, -0.5, 0);
    add(new CylinderGeometry(0.12, 0.09, 0.34, 16), steel, box).position.set(0.16, -1.02, 0);
    const drop = high - 1.42;
    const needle = add(new CylinderGeometry(0.035, 0.008, drop - 1.02, 8), steel, box, false);
    needle.position.set(0.12, -1.02 - (drop - 1.02) / 2, 0);

    // Crank on the right-hand side
    this.crank.position.set(5.1, 5.7, -1.2);
    cabinet.add(this.crank);
    const collar = add(new CylinderGeometry(0.42, 0.5, 0.16, 28).rotateZ(Math.PI / 2), brass);
    collar.position.set(5.2, 5.7, -1.2);
    const rod = new CatmullRomCurve3([[0, 0, 0], [1.1, 0, 0], [1.75, 0.12, 0], [2.0, 0.6, 0], [2.15, 2.0, 0], [2.4, 2.45, 0], [2.9, 2.5, 0]].map(([x, y, z]) => new Vector3(x, y, z)), false, 'centripetal');
    add(new TubeGeometry(rod, 60, 0.13, 14), steel, this.crank);
    add(new CylinderGeometry(0.2, 0.2, 0.22, 20).rotateZ(Math.PI / 2), brass, this.crank).position.set(3.0, 2.5, 0);
    const grip = [[0.2, 0], [0.33, 0.14], [0.36, 0.5], [0.3, 1.1], [0.35, 1.75], [0.34, 2.0], [0.2, 2.12], [0, 2.14]].map(([r, y]) => new Vector2(r, y));
    add(new LatheGeometry(grip, 28).rotateZ(-Math.PI / 2), ebony, this.crank).position.set(3.1, 2.5, 0);
    this.crank.rotation.x = -0.75;

    // Horn
    const horn = new Horn();
    const metal = {
      color: new Color('#e3b45f'),
      metalness: 1,
      roughness: 0.19,
      normalMap: surfaces.petal,
      normalScale: new Vector2(0.9, 0.9),
      dithering,
    };
    const shell = horn.surface();
    add(shell, new MeshPhysicalMaterial(metal), this.group);
    add(shell, new MeshPhysicalMaterial({ ...metal, side: BackSide, vertexColors: true }), this.group, false);
    for (let k = 0; k < PETALS; k++) add(horn.rib(k), brass, this.group, false);
    add(horn.rim(), brass, this.group);
    for (const s of [0.1, 0.2, FLARE]) add(horn.hoop(s, s === FLARE ? 0.09 : 0.06), brass, this.group, false);

    this.glow = new MeshBasicMaterial({
      map: ember(),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const throat = add(new CircleGeometry(1.5, 40), this.glow, this.group, false);
    throat.receiveShadow = false;
    throat.position.copy(horn.axis.getPointAt(0.5));
    throat.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), horn.aim));
    this.voiceAt = horn.axis.getPointAt(0.66);
    this.emberAt = horn.axis.getPointAt(0.8);
    this.voiceTo = horn.mouth.clone().addScaledVector(horn.aim, 10);

    this.moving = [this.turntable, this.arm, this.crank, this.plate, throat];

    // Outlines for the controls laid over the picture
    const [hw, hh] = [PLATE.w / 2, PLATE.h / 2];
    this.plateOutline = [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]].map(([x, y]) => local(x!, PLATE.y + y!, PLATE.z + 0.25));
    this.recordOutline = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return local(ARM.spindle.x + Math.cos(a) * RECORD.radius, RECORD_Y, ARM.spindle.z + Math.sin(a) * RECORD.radius);
    });
    this.bounds = [
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => local(x! * FOOT, 0, z! * FOOT)),
      local(10.2, 7.4, -1.2),
      ...Array.from({ length: 24 }, (_, i) => horn.at(1, (i / 24) * Math.PI * 2)),
    ];
    this.setProgress(0);
    this.setArm(0);
  }

  /** A flat ring whose u runs round and v runs from rim to label. */
  private ring(inner: number, outer: number): BufferGeometry {
    const n = 160;
    const pos: number[] = [];
    const uv: number[] = [];
    const nor: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const [r, t] of [[outer, 1], [inner, 0]] as const) {
        pos.push(Math.cos(a) * r, 0, -Math.sin(a) * r);
        uv.push(i / n, t);
        nor.push(0, 1, 0);
      }
      if (i < n) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }

  /** Redraw everything printed, once the real typefaces have arrived. */
  refreshPrint() {
    for (const fn of this.reprint) fn();
  }

  press(levels: Uint8Array) {
    this.cut(levels);
  }

  setProgress(p: number) {
    this.arm.rotation.y = armAngle(p);
  }

  /** 0 holds the needle clear of the record, 1 sets it in the groove. */
  setArm(down: number) {
    this.armLift.rotation.z = 0.045 * (1 - down);
  }

  /** Clockwise from above, in radians. */
  spin(radians: number) {
    this.turntable.rotation.y -= radians;
  }

  turnCrank(radians: number) {
    this.crank.rotation.x = -0.75 - radians;
  }

  /** 0 is proud, 1 is pressed home. */
  setPlate(t: number) {
    this.plate.position.z = PLATE.z + 0.06 - t * 0.16;
  }

  setPlateGlow(v: number) {
    this.plateBrass.emissiveIntensity = v * 0.34;
  }

  setGlow(v: number) {
    this.glow.opacity = v;
  }
}

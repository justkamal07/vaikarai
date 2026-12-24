import { ShaderChunk } from 'three';

const original = ShaderChunk.shadowmap_pars_fragment;

/**
 * Some graphics layers (the iOS Simulator's is one) accept depth comparison but answer
 * "in shadow" every time, which would leave the room without its sun. Asked once, up front,
 * on a four-pixel canvas.
 */
export function comparesDepth(): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) return true;
  const program = gl.createProgram();
  const add = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, `#version 300 es\n${source}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  };
  add(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }');
  add(
    gl.FRAGMENT_SHADER,
    `precision highp float; precision highp sampler2DShadow;
     uniform sampler2DShadow map; out vec4 lit;
     void main() { lit = vec4(texture(map, vec3(.5, .5, .25))); }`,
  );
  gl.linkProgram(program);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 4, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const texture = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture;
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  gl.clearDepth(0.5);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // 0.25 is nearer the light than the 0.5 just stored, so an honest answer is "lit".
  gl.useProgram(program);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const pixel = new Uint8Array(4);
  gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return pixel[0]! > 127;
}

/**
 * Swaps three's fixed five-tap shadow filter for one that hardens at contact and
 * softens with distance, the way window light does. It probes how far the blocker
 * is by re-testing the same texel at increasing depth offsets, then sizes the
 * filter to match.
 *
 * With `compare`, the GPU tests each tap (three's PCF type). Without it, the shader
 * reads the stored depth and tests it itself (three's Basic type).
 */
export function installWindowShadows(taps: number, depthPerCm: number, compare: boolean) {
  // The shipped build strips comments and blank lines from three's shaders, so match loosely.
  const [start, end] = compare
    ? [/vec2 texelSize = vec2\( 1\.0 \) \/ shadowMapSize;/, /\) \* 0\.2;/]
    : [/float depth = textureLod\( shadowMap, shadowCoord\.xy, 0\.0 \)\.r;/, /shadow = step\( shadowCoord\.z, depth \);\s*#endif/];
  // The noise and disk helpers are only compiled for PCF; the other path needs them too.
  const src = compare
    ? original
    : original.replace(/#if defined\( SHADOWMAP_TYPE_PCF \)(?=(?:\s|\/\/.*)*float interleavedGradientNoise)/, '#if 1');
  const from = src.match(start);
  const rest = from ? src.slice(from.index!) : '';
  const to = rest.match(end);
  if (!from || !to) return; // A future three.js changed the chunk; its own filter still works.
  const lit = compare ? 'texture( shadowMap, vec3( p, z ) )' : 'step( z, textureLod( shadowMap, p, 0.0 ).r )';
  ShaderChunk.shadowmap_pars_fragment =
    `#define SHADOW_TAPS ${taps}\n#define LIT( p, z ) ${lit}\n` +
    src.slice(0, from.index) +
    /* glsl */ `
    vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
    float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    float depthPerCm = ${depthPerCm.toFixed(6)};
    float reach = 0.0;
    float hits = 0.0;
    for ( int i = 0; i < 6; i ++ ) {
      float gap = 0.4 + float( i ) * 3.2;
      vec2 o = vogelDiskSample( i, 6, phi ) * ( 2.0 + gap * 0.6 ) * texelSize;
      float blocked = 1.0 - LIT( shadowCoord.xy + o, shadowCoord.z - gap * depthPerCm );
      reach += blocked * gap;
      hits += blocked;
    }
    reach = hits > 0.0 ? reach / hits : 0.0;
    float spread = clamp( 0.9 + reach * 1.15, 0.9, 11.0 ) * shadowRadius;
    shadow = 0.0;
    for ( int i = 0; i < SHADOW_TAPS; i ++ ) {
      shadow += LIT( shadowCoord.xy + vogelDiskSample( i, SHADOW_TAPS, phi ) * spread * texelSize, shadowCoord.z );
    }
    shadow /= float( SHADOW_TAPS );` +
    rest.slice(to.index! + to[0].length);
}

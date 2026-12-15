import { useEffect, useRef } from 'react';
import type { CrtMode } from '../../engine';
import { FRAG, VERT } from './shader';
import './crt.css';

const FRAME_MS = 1000 / 30;

/** Full-screen CRT overlay. `reduced` draws a static frame; `off` renders nothing. */
export function Crt({ mode, fullscreen, reducedMotion }: { mode: CrtMode; fullscreen: boolean; reducedMotion: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const animate = mode === 'full' && !reducedMotion;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || mode === 'off') return;
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) {
      canvas.dataset['fallback'] = 'css';
      return;
    }
    const prog = link(gl);
    if (!prog) return;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(prog);
    const u = {
      res: gl.getUniformLocation(prog, 'res'),
      t: gl.getUniformLocation(prog, 't'),
      strength: gl.getUniformLocation(prog, 'strength'),
      vignette: gl.getUniformLocation(prog, 'vignette'),
      animate: gl.getUniformLocation(prog, 'animate'),
    };

    const resize = () => {
      // Device pixels so scanlines land on real rows.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      draw(performance.now());
    };
    const draw = (now: number) => {
      gl.uniform2f(u.res, canvas.width, canvas.height);
      gl.uniform1f(u.t, now / 1000);
      gl.uniform1f(u.strength, mode === 'full' ? 1 : 0.6);
      gl.uniform1f(u.vignette, fullscreen ? 0.85 : 0.55);
      gl.uniform1f(u.animate, animate ? 1 : 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      last = now;
      draw(now);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    if (animate) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    };
  }, [mode, fullscreen, animate]);

  if (mode === 'off') return null;
  return <canvas ref={ref} className="crt" aria-hidden="true" />;
}

function link(gl: WebGLRenderingContext): WebGLProgram | null {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('[orrery] crt shader:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  };
  const v = compile(gl.VERTEX_SHADER, VERT);
  const f = compile(gl.FRAGMENT_SHADER, FRAG);
  const p = gl.createProgram();
  if (!v || !f || !p) return null;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

"use client";

import { type CSSProperties, memo, ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";

/**
 * Cartoon grass field, side-on: chibi athletes in headbands on each team hold a
 * twisted rope with a gold marker tied at its centre. The whole pull (players,
 * rope, marker) slides with the rope position; the marker crossing a white line wins.
 *
 * Flat fills with thick ink outlines; everything is drawn here, no assets.
 * Figures are posed every frame with two-bone IK, so feet stay planted and
 * hands stay on the rope however hard they lean.
 */

export type ArenaSlot = {
  label: string;
  joined: boolean;
  you?: boolean;
  forfeited?: boolean;
};

export type ArenaPhase = "waiting" | "live" | "final";

type Pose = "pull" | "idle" | "cheer" | "slump";
type Pt = [number, number];

const INK = "#14182b";
const W = 1200;
const H = 440;
const CENTER = 600;
const FEET_Y = 372;
const SHIFT_MAX = 190;
/** Top of the visible field: the sky strip above the tallest pose is cropped. */
const VIEW_Y = 40;
/** Hand height above the feet, in character units. */
const GRIP = 78;

const KIT = {
  0: { jersey: "#2f6df6", shade: "#1f4fc9", trim: "#9cc8ff", band: "#3fa9ff" },
  1: { jersey: "#ee3b3b", shade: "#b8242b", trim: "#ffc0b5", band: "#ff4d4d" },
} as const;

type Look = { skin: string; hair: string; style: "spiky" | "curly" | "buzz" };
const LOOKS: Record<0 | 1, Look[]> = {
  0: [
    { skin: "#f5c9a5", hair: "#6a3a1c", style: "spiky" },
    { skin: "#e3a97f", hair: "#1e1a2e", style: "buzz" },
    { skin: "#f8d6b8", hair: "#f0b93a", style: "spiky" },
    { skin: "#8d5a3b", hair: "#1c120d", style: "curly" },
    { skin: "#f1bf98", hair: "#b8462a", style: "spiky" },
  ],
  1: [
    { skin: "#9c5f3f", hair: "#24140f", style: "curly" },
    { skin: "#f3c6a0", hair: "#2b2138", style: "spiky" },
    { skin: "#c88a62", hair: "#4a2615", style: "buzz" },
    { skin: "#f6d0b0", hair: "#d0662c", style: "curly" },
    { skin: "#6f4128", hair: "#120c09", style: "spiky" },
  ],
};

export function Arena(props: {
  teamSize: number;
  /** Team A seats first, then team B; length teamSize * 2. */
  slots: ArenaSlot[];
  /** Rope position: -1 = at A's line, 0 = centre, 1 = at B's line. */
  rope: number;
  phase: ArenaPhase;
  /** For the final phase: 1 = team A won, 2 = team B won, 3 = draw. */
  winner?: number;
  overlay?: ReactNode;
  className?: string;
  /** Bumps on each correct keystroke: your athlete gives the rope a tug. */
  tug?: number;
  /** Bumps on each wrong keystroke: your athlete slips. */
  slip?: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { teamSize: n, slots, phase, winner } = props;
  const rope = Math.max(-1, Math.min(1, props.rope));
  const shift = rope * SHIFT_MAX;
  const final = phase === "final";
  const s = n >= 5 ? 0.8 : n >= 3 ? 1.02 : n === 2 ? 1.28 : 1.5;

  const wrap = useRef<HTMLDivElement>(null);
  const t = useClock(wrap);

  // Timestamps of one-shot motions: team surge when the rope moves, and your own keystrokes.
  const ev = useRef({ surgeTeam: 0 as 0 | 1, surgeAt: -99, tugAt: -99, slipAt: -99 });
  const prevRope = useRef(rope);
  useEffect(() => {
    const d = rope - prevRope.current;
    prevRope.current = rope;
    if (phase !== "live" || Math.abs(d) < 1e-6) return;
    ev.current.surgeTeam = d < 0 ? 0 : 1;
    ev.current.surgeAt = now();
  }, [rope, phase]);
  useEffect(() => {
    if (props.tug) ev.current.tugAt = now();
  }, [props.tug]);
  useEffect(() => {
    if (props.slip) ev.current.slipAt = now();
  }, [props.slip]);
  const e = ev.current;
  const surge = pulse(t - e.surgeAt, 0.65);

  const spacing = (n >= 3 ? 104 : 112) * s;
  const gap = 70 * s;
  const ropeY = FEET_Y - GRIP * s;
  // Live: both teams slide with the rope. Final: the winners stay where they
  // dragged the marker, the losers step back into their own half.
  const target: [number, number] = [!final || winner === 1 ? shift : 0, !final || winner === 2 ? shift : 0];
  // Ease toward the targets every frame (no overshoot), so rapid rope updates glide instead of bouncing.
  const sm = useRef<{ off: [number, number]; m: number; t: number } | null>(null);
  if (!sm.current || t === 0) sm.current = { off: target, m: shift, t };
  else {
    const k = 1 - Math.exp(-Math.min(0.1, Math.max(0, t - sm.current.t)) * 9);
    const c = sm.current;
    sm.current = { off: [c.off[0] + (target[0] - c.off[0]) * k, c.off[1] + (target[1] - c.off[1]) * k], m: c.m + (shift - c.m) * k, t };
  }
  const offs = sm.current.off;
  const off = (team: 0 | 1) => offs[team];
  const handX = (team: 0 | 1, k: number) =>
    team === 0 ? CENTER - gap - k * spacing + off(0) : CENTER + gap + k * spacing + off(1);
  // Feet sit behind the hands.
  const footX = (team: 0 | 1, k: number) => handX(team, k) + (team === 0 ? -42 : 42) * s;

  const poseFor = (team: 0 | 1, slot: ArenaSlot): Pose => {
    if (!slot.joined) return "idle";
    if (slot.forfeited) return "slump";
    if (final) {
      if (winner === 3 || !winner) return "idle";
      return winner === team + 1 ? "cheer" : "slump";
    }
    return phase === "live" ? "pull" : "idle";
  };

  // Pose every athlete for this frame; collect the hands that hold the rope.
  const grips: Pt[][] = [[], []];
  const figs = [0, 1].flatMap((tm) =>
    Array.from({ length: n }, (_, k) => {
      const team = tm as 0 | 1;
      const slot = slots[team * n + k] ?? { label: "", joined: false };
      const pose = poseFor(team, slot);
      const delay = (k * 0.17 + team * 0.29) % 0.6;
      let effort = 0;
      if (pose === "pull") {
        effort = surge * (e.surgeTeam === team ? 0.9 : -1.1);
        if (slot.you) effort += 0.5 * pulse(t - e.tugAt, 0.22) - 0.8 * pulse(t - e.slipAt, 0.3);
      }
      const rig = poseRig(pose, t + delay, effort);
      const fx = footX(team, k);
      const dir = team === 0 ? 1 : -1;
      const world = (p: Pt): Pt => [fx + dir * p[0] * s, FEET_Y + p[1] * s];
      // Live: everyone still in the pull grips the rope line exactly.
      if (rig.grip.length && (final ? slot.joined : true)) for (const i of rig.grip) grips[team].push(world(rig.arms[i][1]));
      return { team, k, slot, pose, rig, fx, delay };
    }),
  );

  const ropeW = 9 + 3 * s;
  const markerX = CENTER + sm.current.m;
  const ropePts = buildRope(
    grips.map((g, team) =>
      g.length ? g.sort((a, b) => a[0] - b[0]) : [[handX(team as 0 | 1, 0), GROUND] as Pt],
    ),
    final ? "slack" : "taut",
    s,
    final ? undefined : ropeY,
    markerX,
  );
  const marker = pointAt(ropePts, markerX);

  return (
    <div ref={wrap} className={`arena relative overflow-hidden ${props.className ?? ""}`}>
      <svg viewBox={`0 ${VIEW_Y} ${W} ${H - VIEW_Y}`} className="block h-auto w-full" role="img" aria-label="Tug-of-war field">
        <defs>
          <radialGradient id={`gemglow${uid}`}>
            <stop offset="0" stopColor="#fff3a8" stopOpacity="0.9" />
            <stop offset="0.45" stopColor="#ffd23f" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ffd23f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`gem${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff1a0" />
            <stop offset="0.5" stopColor="#ffcc1f" />
            <stop offset="1" stopColor="#f29a00" />
          </linearGradient>
          <filter id={`ghost${uid}`}>
            <feFlood floodColor="#123016" />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        </defs>

        <FieldMemo />

        <g>
          {/* ground shadows */}
          {figs.map((f) => (
            <ellipse
              key={`sh${f.team}${f.k}`}
              cx={f.fx + (f.team === 0 ? -2 : 2) * s}
              cy={FEET_Y + 2}
              rx={50 * s}
              ry={9 * s}
              fill="#1d4d14"
              opacity={0.32}
            />
          ))}
          <ellipse cx={marker.x} cy={GROUND + 7} rx={18} ry={4} fill="#1d4d14" opacity={0.22} />

          <Rope pts={ropePts} w={ropeW} anchor={markerX} />
          <Marker x={marker.x} y={marker.y} angle={marker.angle} w={ropeW} scale={Math.max(1, s * 0.9)} uid={uid} onGround={marker.y >= GROUND - 1} burst={phase === "live" ? t - e.surgeAt : 99} />

          {/* far players first so the front one overlaps */}
          {[...figs]
            .sort((a, b) => b.k - a.k)
            .map(({ team, k, slot, pose, rig, fx, delay }) => (
              <g key={`${team}-${k}`}>
                {slot.you && <YouRing x={fx} y={FEET_Y} s={s} />}
                <Athlete
                  x={fx}
                  y={FEET_Y}
                  s={s}
                  team={team}
                  look={LOOKS[team][k % 5]}
                  pose={pose}
                  rig={rig}
                  number={k + 1}
                  ghost={!slot.joined}
                  dim={slot.forfeited}
                  delay={delay}
                  ghostFilter={`url(#ghost${uid})`}
                />
                <NameTag
                  x={fx + (team === 0 ? 4 : -4) * s}
                  y={FEET_Y + 26 + 12 * s}
                  text={slot.joined ? (slot.you ? "YOU" : slot.label) : "OPEN"}
                  you={slot.you}
                  ghost={!slot.joined}
                  team={team}
                />
              </g>
            ))}
        </g>
      </svg>
      {final && (winner === 1 || winner === 2) && <Confetti />}
      {props.overlay}
    </div>
  );
}

/* ---------------- clock + timing ---------------- */

const now = () => performance.now() / 1000;

/** Seconds, ticking every frame while the arena is on screen. Frozen at 0 under reduced motion. */
function useClock(el: RefObject<HTMLElement | null>) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let visible = true;
    const loop = () => {
      setT(now());
      raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !visible) raf = requestAnimationFrame(loop);
      if (!entry.isIntersecting) cancelAnimationFrame(raf);
      visible = entry.isIntersecting;
    });
    if (el.current) io.observe(el.current);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [el]);
  return t;
}

/** One-shot envelope: quick rise, smooth fall, 0 outside [0, dur]. */
function pulse(age: number, dur: number) {
  if (age < 0 || age > dur) return 0;
  const x = age / dur;
  return x < 0.25 ? Math.sin((x / 0.25) * (Math.PI / 2)) : 0.5 + 0.5 * Math.cos(((x - 0.25) / 0.75) * Math.PI);
}

const frac = (v: number) => v - Math.floor(v);

/* ---------------- rope ---------------- */

/** The rope lies on the grass here (world y). */
const GROUND = FEET_Y - 5;

function pushQuad(out: Pt[], p0: Pt, c: Pt, p1: Pt, steps: number) {
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const d = u * u;
    out.push([a * p0[0] + b * c[0] + d * p1[0], Math.min(GROUND, a * p0[1] + b * c[1] + d * p1[1])]);
  }
}

/**
 * Rope polyline, left to right: a tail lying on the grass behind team A, through
 * every gripping hand, across the middle, through team B, out to B's tail.
 * Taut: straight across at the grip height. Slack: the middle drops to the grass.
 */
function buildRope(grips: Pt[][], mode: "taut" | "slack", s: number, ropeY: number | undefined, markerX: number): Pt[] {
  const [A, B] = grips;
  const tail = 90 * s;
  const pts: Pt[] = [];
  const a0 = A[0];
  pts.push([a0[0] - tail - 30 * s, GROUND], [a0[0] - tail, GROUND]);
  pushQuad(pts, [a0[0] - tail, GROUND], [a0[0] - tail * 0.45, a0[1]], a0, 14);
  const chain = (hs: Pt[]) => {
    for (let i = 1; i < hs.length; i++) {
      const p = hs[i - 1];
      const q = hs[i];
      if (mode === "taut" && ropeY !== undefined) pts.push([q[0], ropeY]);
      else pushQuad(pts, p, [(p[0] + q[0]) / 2, Math.max(p[1], q[1]) + 6 * s], q, 6);
    }
  };
  chain(A);
  const a1 = A[A.length - 1];
  const b0 = B[0];
  if (mode === "taut") pts.push(b0);
  else {
    // Dropped rope: eases down from each side and lies flat on the grass,
    // flat well either side of the marker so it never sits on a kink.
    const span = b0[0] - a1[0];
    const g0 = Math.max(a1[0] + 15 * s, Math.min(markerX - 34 * s, a1[0] + span * 0.35));
    const g1 = Math.min(b0[0] - 15 * s, Math.max(markerX + 34 * s, b0[0] - span * 0.35));
    pushQuad(pts, a1, [(a1[0] + g0) / 2, GROUND], [g0, GROUND], 16);
    pts.push([g1, GROUND]);
    pushQuad(pts, [g1, GROUND], [(g1 + b0[0]) / 2, GROUND], b0, 16);
  }
  chain(B);
  const b1 = B[B.length - 1];
  pushQuad(pts, b1, [b1[0] + tail * 0.45, b1[1]], [b1[0] + tail, GROUND], 14);
  pts.push([b1[0] + tail + 30 * s, GROUND]);
  return pts;
}

/** Rope height and direction at a given x. */
function pointAt(pts: Pt[], x: number) {
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if ((x >= x0 && x <= x1) || (x <= x0 && x >= x1)) {
      const u = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return { x, y: y0 + (y1 - y0) * u, angle: Math.round((Math.atan2(y1 - y0, x1 - x0) * 1800) / Math.PI) / 10 };
    }
  }
  return { x, y: GROUND, angle: 0 };
}

const f1 = (v: number) => Math.round(v * 10) / 10;

/** Three-strand twisted rope: ink outline, hemp body, twist grooves, top sheen. */
function Rope({ pts, w, anchor }: { pts: Pt[]; w: number; anchor: number }) {
  const d = "M" + pts.map((p) => `${f1(p[0])} ${f1(p[1])}`).join(" L");
  // Twist grooves: short slanted strokes at even arc-length spacing, phased from
  // the marker so they travel with the rope instead of crawling along it.
  const step = w * 0.62;
  const h = w / 2 - 1.2;
  const sk = w * 0.32;
  let acc = 0;
  let sAnchor = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if ((anchor >= x0 && anchor <= x1) || (anchor <= x0 && anchor >= x1)) {
      sAnchor = acc + (x1 === x0 ? 0 : ((anchor - x0) / (x1 - x0)) * len);
      break;
    }
    acc += len;
  }
  let grooves = "";
  let next = (((sAnchor % step) + step) % step);
  acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const tx = (x1 - x0) / len;
    const ty = (y1 - y0) / len;
    const nx = -ty;
    const ny = tx;
    while (next <= acc + len) {
      const at = next - acc;
      const px = x0 + tx * at;
      const py = y0 + ty * at;
      grooves += `M${f1(px + nx * h - tx * sk)} ${f1(py + ny * h - ty * sk)} L${f1(px - nx * h + tx * sk)} ${f1(py - ny * h + ty * sk)}`;
      next += step;
    }
    acc += len;
  }
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke="#1d4d14" strokeOpacity={0.25} strokeWidth={w} transform="translate(0 6)" />
      <path d={d} stroke={INK} strokeWidth={w + 5} />
      <path d={d} stroke="#d99a4e" strokeWidth={w} />
      <path d={d} stroke="#b57632" strokeWidth={w * 0.3} transform={`translate(0 ${w * 0.26})`} strokeOpacity={0.8} />
      <path d={grooves} stroke="#8a5222" strokeWidth={Math.max(1.6, w * 0.16)} />
      <path d={d} stroke="#f6d397" strokeWidth={w * 0.18} transform={`translate(0 ${-w * 0.24})`} strokeOpacity={0.75} />
    </g>
  );
}

/** Centre marker: a red binding tied round the rope with a gold pennant hanging from it. */
function Marker(props: { x: number; y: number; angle: number; w: number; scale: number; uid: string; onGround: boolean; burst: number }) {
  const { x, y, angle, w, uid } = props;
  const b = props.burst >= 0 && props.burst < 0.6 ? props.burst / 0.6 : -1;
  return (
    <g>
      <circle cx={x} cy={y + (props.onGround ? 2 : 10)} r={40} fill={`url(#gemglow${uid})`} className="gem-glow" />
      {b >= 0 && (
        <circle cx={x} cy={y} r={14 + 40 * b} fill="none" stroke="#fff6b0" strokeWidth={5 * (1 - b)} opacity={1 - b} />
      )}
      {/* pennant hangs straight down; lies on the grass once the rope is dropped */}
      <g transform={`translate(${x} ${y + w / 2 - (props.onGround ? 2 : 0)}) scale(${props.scale} ${props.scale * (props.onGround ? 0.6 : 1)})`}>
        <g className={props.onGround ? undefined : "pennant-swing"} stroke={INK} strokeWidth={3} strokeLinejoin="round">
          <path d="M-10 -2 L10 -2 L10 30 L0 23 L-10 30 Z" fill={`url(#gem${uid})`} />
          <path d="M0 6 L5 12 L0 18 L-5 12 Z" fill="#fff6c8" strokeWidth={2} />
          <path d="M-6 0 L-6 22" stroke="#fff" strokeOpacity={0.5} strokeWidth={2} />
        </g>
      </g>
      {/* binding wrapped round the rope */}
      <g transform={`translate(${x} ${y}) rotate(${angle})`} stroke={INK} strokeWidth={3}>
        <rect x={-9} y={-w / 2 - 5} width={18} height={w + 10} rx={4} fill="#e8412f" />
        <path d={`M-3 ${-w / 2 - 4} L-3 ${w / 2 + 4} M3 ${-w / 2 - 4} L3 ${w / 2 + 4}`} stroke="#fff" strokeWidth={2.5} />
        <path d={`M-9 ${-w / 2 - 1} L9 ${-w / 2 - 1}`} stroke="#ff9b8a" strokeWidth={2} />
      </g>
    </g>
  );
}

/* ---------------- field ---------------- */

/** Seeded scatter so the grass is the same on every render. */
const DECOR = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const tufts = Array.from({ length: 90 }, () => [r1(rnd() * W), r1(10 + rnd() * (H - 20)), r1(0.7 + rnd() * 0.7)] as const);
  const flowers = Array.from({ length: 16 }, () => [rnd() * W, 30 + rnd() * (H - 50), rnd() < 0.35] as const);
  const specks = Array.from({ length: 50 }, () => [rnd() * W, rnd() * H] as const);
  return { tufts, flowers, specks };
})();

const FieldMemo = memo(Field);

function Field() {
  return (
    <g>
      <rect width={W} height={H} fill="#5db53b" />
      {/* soft mowing bands */}
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x={i * 200} width={100} height={H} fill="#66be43" opacity={0.55} />
      ))}
      {DECOR.specks.map(([x, y], i) => (
        <circle key={`p${i}`} cx={x} cy={y} r={1.6} fill={i % 3 ? "#e8f06a" : "#9fdc6a"} opacity={0.8} />
      ))}
      {DECOR.tufts.map(([x, y, k], i) => (
        <path
          key={`t${i}`}
          transform={`translate(${x} ${y}) scale(${k})`}
          d="M-7 0 L-9 -7 L-4 -3 L-2 -11 L1 -4 L5 -10 L5 -2 L9 -6 L7 0 Z"
          fill={i % 2 ? "#3f9a2a" : "#469f2e"}
        />
      ))}
      {DECOR.flowers.map(([x, y, yellow], i) => (
        <g key={`f${i}`} transform={`translate(${x} ${y})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <circle
              key={a}
              cx={Math.round(Math.cos((a * Math.PI) / 180) * 32) / 10}
              cy={Math.round(Math.sin((a * Math.PI) / 180) * 32) / 10}
              r={2.6}
              fill={yellow ? "#ffe45c" : "#fffaf0"}
            />
          ))}
          <circle r={1.9} fill={yellow ? "#f29a00" : "#ffc61a"} />
        </g>
      ))}

      {/* lines: dashed centre, solid team lines */}
      <path d={`M${CENTER} 0 L${CENTER} ${H}`} stroke="#fff" strokeOpacity={0.55} strokeWidth={3} strokeDasharray="14 12" />
      {[CENTER - SHIFT_MAX, CENTER + SHIFT_MAX].map((x) => (
        <rect key={x} x={x - 3.5} y={0} width={7} height={H} fill="#fff" opacity={0.95} />
      ))}
      <Flag x={CENTER - SHIFT_MAX} y={H - 6} color={KIT[0].jersey} />
      <Flag x={CENTER + SHIFT_MAX} y={H - 6} color={KIT[1].jersey} />

      {/* edge vignette */}
      <rect width={W} height={H} fill="none" stroke="#2e7a1c" strokeOpacity={0.35} strokeWidth={24} />
    </g>
  );
}

function Flag({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x + 8} ${y})`} stroke={INK} strokeWidth={2.5} strokeLinejoin="round">
      <ellipse cx={0} cy={2} rx={8} ry={3} fill="#1d4d14" opacity={0.3} stroke="none" />
      <path d="M0 2 L0 -44" strokeLinecap="round" stroke="#f4f4f4" strokeWidth={3} />
      <path d="M0 2 L0 -44" fill="none" strokeWidth={1} />
      <circle cx={0} cy={-45} r={3} fill="#ffc61a" />
      <path className="flag-wave" d="M1 -42 Q14 -46 26 -40 Q20 -33 27 -26 Q14 -31 1 -27 Z" fill={color} />
    </g>
  );
}

function NameTag(props: { x: number; y: number; text: string; you?: boolean; ghost?: boolean; team: 0 | 1 }) {
  const w = Math.max(48, props.text.length * 8.5 + 26);
  const bg = props.you ? "#ffc61a" : props.ghost ? "#2a3150" : KIT[props.team].jersey;
  const fg = props.you ? INK : "#fff";
  return (
    <g transform={`translate(${props.x - w / 2} ${props.y - 26})`} opacity={props.ghost ? 0.8 : 1} className="name-tag-svg">
      <rect y={3} width={w} height={22} rx={11} fill={INK} />
      <rect width={w} height={22} rx={11} fill={bg} stroke={INK} strokeWidth={2.5} />
      <circle cx={12} cy={11} r={3.5} fill={props.you ? INK : "#fff"} opacity={props.ghost ? 0.4 : 1} />
      <text
        x={w / 2 + 6}
        y={15.5}
        textAnchor="middle"
        fontFamily="var(--font-display)"
        fontSize={13}
        letterSpacing={0.6}
        fill={fg}
      >
        {props.text}
      </text>
    </g>
  );
}

/* ---------------- athlete ---------------- */

type Face = "grit" | "focus" | "happy" | "sad";
type Rig = {
  hip: Pt;
  neck: Pt;
  head: Pt;
  tilt: number;
  /** Back then front. */
  shoulders: [Pt, Pt];
  /** [knee, foot] back then front. */
  legs: [Pt, Pt][];
  /** [elbow, hand] back then front. */
  arms: [Pt, Pt][];
  /** Which hands (0 back, 1 front) hold the rope. */
  grip: number[];
  face: Face;
};

const THIGH = 21;
const SHIN = 20;
const UPPER = 34;
const FORE = 34;
const TORSO = 40;

/** Two-bone IK: the middle joint, bending toward `pref`. The end is always drawn at `b`. */
function ik(a: Pt, b: Pt, l1: number, l2: number, pref: Pt): Pt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.max(1, Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01));
  const base = Math.atan2(dy, dx);
  const ang = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const j1: Pt = [a[0] + l1 * Math.cos(base + ang), a[1] + l1 * Math.sin(base + ang)];
  const j2: Pt = [a[0] + l1 * Math.cos(base - ang), a[1] + l1 * Math.sin(base - ang)];
  const score = (j: Pt) => (j[0] - a[0]) * pref[0] + (j[1] - a[1]) * pref[1];
  return score(j1) >= score(j2) ? j1 : j2;
}

/**
 * Builds the skeleton from a hip, a lean (degrees, + = leaning back away from
 * the rope), planted feet and hand targets. Knees and elbows come from IK, so
 * feet stay on the grass and hands stay exactly where they are put.
 */
function rigFrom(o: {
  hip: Pt;
  lean: number;
  feet: [Pt, Pt];
  hands: [Pt, Pt];
  grip: number[];
  face: Face;
  nod?: number;
  armPref?: [Pt, Pt];
}): Rig {
  const r = (o.lean * Math.PI) / 180;
  const dir: Pt = [-Math.sin(r), -Math.cos(r)];
  const [hx, hy] = o.hip;
  const neck: Pt = [hx + dir[0] * TORSO, hy + dir[1] * TORSO];
  const sh: Pt = [hx + dir[0] * (TORSO - 8), hy + dir[1] * (TORSO - 8)];
  const shoulders: [Pt, Pt] = [sh, [sh[0] + 6, sh[1] + 2]];
  const hr = r * 0.7;
  const head: Pt = [neck[0] + 4 - 33 * Math.sin(hr), neck[1] - 33 * Math.cos(hr)];
  const hips: Pt[] = [
    [hx - 5, hy + 4],
    [hx + 5, hy + 4],
  ];
  const legs = o.feet.map((f, i): [Pt, Pt] => [ik(hips[i], [f[0] - 2, f[1] - 8], THIGH, SHIN, [1, 0.15]), f]);
  const prefs = o.armPref ?? [
    [0.2, 1],
    [0.2, 1],
  ];
  const arms = o.hands.map((h, i): [Pt, Pt] => [ik(shoulders[i], h, UPPER, FORE, prefs[i]), h]);
  return { hip: o.hip, neck, head, tilt: -o.lean * 0.35 + (o.nod ?? 0), shoulders, legs, arms, grip: o.grip, face: o.face };
}

/**
 * Joint positions for a pose at time t (facing right, origin at the feet).
 * `effort` adds to the pull: + heaves back, − is yanked forward.
 */
function poseRig(pose: Pose, t: number, effort: number): Rig {
  switch (pose) {
    case "pull": {
      // Two-beat heave: dig in and lean back, ease off, re-grip.
      const p = frac(t / 0.7);
      const beat = 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
      const a = Math.max(-1, Math.min(1.4, beat * beat * 0.6 + effort));
      const lift = Math.max(0, -a - 0.3) * 12;
      return rigFrom({
        hip: [-6 - 5 * a, -44 + 2 * a],
        lean: 18 + 14 * a,
        feet: [
          [-28, -4],
          [16, -4 - lift],
        ],
        hands: [
          [22, -GRIP],
          [38, -GRIP],
        ],
        grip: [0, 1],
        face: "grit",
      });
    }
    case "idle": {
      const b = Math.sin((2 * Math.PI * t) / 2.4);
      return rigFrom({
        hip: [0, -49 + b * 1.2],
        lean: 4 + b,
        feet: [
          [-14, -4],
          [16, -4],
        ],
        hands: [
          [24, -GRIP],
          [40, -GRIP],
        ],
        grip: [0, 1],
        face: "focus",
      });
    }
    case "cheer": {
      // Hops on the spot, one fist pumping, the other hand still holding the rope.
      const p = frac(t / 0.7);
      const h = Math.max(0, Math.sin(2 * Math.PI * p)) * 12;
      const pump = Math.sin(2 * Math.PI * p) * 4;
      return rigFrom({
        hip: [0, -52 - h],
        lean: -2,
        feet: [
          [-14, -4 - h * 0.75],
          [16, -4 - h * 0.75],
        ],
        hands: [
          [-50, -130 - h - pump],
          [30, -58 - h],
        ],
        grip: [1],
        face: "happy",
        armPref: [
          [-1, 0],
          [0.2, 1],
        ],
      });
    }
    case "slump": {
      const b = Math.sin((2 * Math.PI * t) / 2.8);
      return rigFrom({
        hip: [4, -44 + b],
        lean: -14 + b,
        feet: [
          [-12, -4],
          [14, -4],
        ],
        hands: [
          [24, -36 + b],
          [34, -34 + b],
        ],
        grip: [0, 1],
        face: "sad",
        nod: 12,
      });
    }
  }
}

function Athlete(props: {
  x: number;
  y: number;
  s: number;
  team: 0 | 1;
  look: Look;
  pose: Pose;
  rig: Rig;
  ghost?: boolean;
  dim?: boolean;
  delay?: number;
  ghostFilter: string;
  number?: number;
}) {
  const { s, team, look, ghost, rig } = props;
  const kit = KIT[team];
  const [hx, hy] = rig.hip;
  const [nx, ny] = rig.neck;
  const lean = Math.round((Math.atan2(nx - hx, -(ny - hy)) * 1800) / Math.PI) / 10;
  const len = Math.round(Math.hypot(nx - hx, ny - hy));
  const [backShoulder, frontShoulder] = rig.shoulders;
  const [backLeg, frontLeg] = rig.legs;
  const [backArm, frontArm] = rig.arms;

  return (
    <g
      transform={`translate(${props.x} ${props.y}) scale(${team === 1 ? -s : s} ${s})`}
      opacity={ghost ? 0.3 : props.dim ? 0.5 : 1}
      filter={ghost ? props.ghostFilter : undefined}
    >
      {props.pose === "pull" && !ghost && <Dust x={backLeg[1][0]} y={0} delay={props.delay ?? 0} />}
      <g strokeLinejoin="round" strokeLinecap="round">
        {/* back arm */}
        <Arm from={backShoulder} elbow={backArm[0]} hand={backArm[1]} sleeve={kit.shade} skin={shadeOf(look.skin)} />
        {/* legs */}
        <Leg hip={[hx - 5, hy + 4]} knee={backLeg[0]} foot={backLeg[1]} skin={shadeOf(look.skin)} shoe={kit.shade} />
        <Leg hip={[hx + 5, hy + 4]} knee={frontLeg[0]} foot={frontLeg[1]} skin={look.skin} shoe={kit.jersey} />

        {/* shorts + torso, in the torso's own leaning frame */}
        <g transform={`translate(${hx} ${hy}) rotate(${lean})`}>
          <path d="M-17 -6 L17 -6 L19 14 L4 16 L0 8 L-4 16 L-19 14 Z" fill="#232845" stroke={INK} strokeWidth={3} />
          <rect x={-18} y={-len - 6} width={36} height={len + 8} rx={13} fill={kit.jersey} stroke={INK} strokeWidth={3} />
          <path d={`M-18 ${-len + 16} L-18 -10`} stroke={kit.shade} strokeWidth={7} />
          <path d={`M6 ${-len - 4} L10 ${-len + 6} L14 ${-len - 3}`} fill="none" stroke="#fff" strokeWidth={3} />
          <path d={`M-16 -4 L16 -4`} stroke={INK} strokeWidth={3} />
          <path d={`M-14 ${-len + 10} L-14 -8`} stroke={kit.trim} strokeWidth={2.5} opacity={0.7} />
          <path d={`M13 ${-len + 2} L13 -12`} stroke="#fff" strokeOpacity={0.3} strokeWidth={3} />
          {props.number !== undefined && (
            <text
              x={0}
              y={-len / 2 + 7}
              transform={team === 1 ? "scale(-1 1)" : undefined}
              textAnchor="middle"
              fontFamily="var(--font-display)"
              fontSize={17}
              fill="#fff"
              stroke={INK}
              strokeWidth={3}
              paintOrder="stroke"
            >
              {props.number}
            </text>
          )}
        </g>

        <Head at={rig.head} tilt={rig.tilt} look={look} band={kit.band} face={rig.face} />

        {/* front arm + both gloves (drawn over the rope, so they grip it) */}
        <Hand at={backArm[1]} from={backArm[0]} skin={shadeOf(look.skin)} cuff={kit.shade} />
        <Arm from={frontShoulder} elbow={frontArm[0]} hand={frontArm[1]} sleeve={kit.jersey} skin={look.skin} />
        <Hand at={frontArm[1]} from={frontArm[0]} skin={look.skin} cuff={kit.band} />
      </g>
    </g>
  );
}

function shadeOf(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.84);
  return `rgb(${f(n >> 16)} ${f((n >> 8) & 255)} ${f(n & 255)})`;
}

function Arm(props: { from: Pt; elbow: Pt; hand: Pt; sleeve: string; skin: string }) {
  const { from, elbow, hand } = props;
  const sleeveEnd: Pt = [from[0] + (elbow[0] - from[0]) * 0.55, from[1] + (elbow[1] - from[1]) * 0.55];
  const d = `M${from[0]} ${from[1]} L${elbow[0]} ${elbow[1]} L${hand[0]} ${hand[1]}`;
  return (
    <g fill="none">
      <path d={d} stroke={INK} strokeWidth={14} />
      <path d={d} stroke={props.skin} strokeWidth={8} />
      <path d={`M${from[0]} ${from[1]} L${sleeveEnd[0]} ${sleeveEnd[1]}`} stroke={INK} strokeWidth={19} />
      <path d={`M${from[0]} ${from[1]} L${sleeveEnd[0]} ${sleeveEnd[1]}`} stroke={props.sleeve} strokeWidth={13} />
    </g>
  );
}

/**
 * A fist closed round the rope, seen side-on: back of the hand, curled finger
 * segments wrapping the rope, the thumb folded across them, a wristband behind.
 */
function Hand({ at, from, skin, cuff }: { at: Pt; from: Pt; skin: string; cuff: string }) {
  const [x, y] = at;
  const a = Math.round((Math.atan2(y - from[1], x - from[0]) * 1800) / Math.PI) / 10;
  const knuckle = shadeOf(skin);
  return (
    <g stroke={INK} strokeLinejoin="round" strokeLinecap="round">
      {/* wristband, along the forearm */}
      <g transform={`translate(${x} ${y}) rotate(${a})`}>
        <rect x={-16} y={-6} width={7} height={12} rx={2.5} fill={cuff} strokeWidth={2.5} />
      </g>
      <g transform={`translate(${x} ${y})`}>
        {/* fist: rounded back of the hand with a row of knuckles along the top */}
        <path
          d="M-9.5 5 Q-10.5 -3 -7.5 -7.5 A2.6 2.6 0 0 1 -2.6 -9.4 A2.5 2.5 0 0 1 2 -9.6 A2.5 2.5 0 0 1 6.4 -8.6 Q10.5 -6.5 10.2 1.5 Q9.8 9 3.5 10 L-5 10 Q-9.3 9.5 -9.5 5 Z"
          fill={skin}
          strokeWidth={2.6}
        />
        {/* creases between the curled fingers */}
        <path d="M-2.6 -8.6 Q-1.6 -1 -2.4 6 M2 -8.8 Q3 -1 2.2 6.5 M6.3 -7.8 Q7.3 -1.5 6.5 5.5" fill="none" strokeWidth={1.5} opacity={0.55} />
        <path d="M-5 8.6 Q1 9.6 7.5 6.5" fill="none" stroke={knuckle} strokeWidth={2.4} />
        {/* thumb folded across the fingers */}
        <path d="M-9.8 1.5 Q-4.5 -1.8 2.5 0 Q6 1 5.2 3.6 Q4 5.4 0 4.9 L-8.8 5.4" fill={skin} strokeWidth={2.2} />
        <path d="M-6 -6.8 Q-3 -8.6 0 -7.6" fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.8} />
      </g>
    </g>
  );
}

function Leg(props: { hip: Pt; knee: Pt; foot: Pt; skin: string; shoe: string }) {
  const { hip, knee, foot } = props;
  const ankle: Pt = [foot[0] - 2, foot[1] - 8];
  const sock: Pt = [knee[0] + (ankle[0] - knee[0]) * 0.55, knee[1] + (ankle[1] - knee[1]) * 0.55];
  const d = `M${hip[0]} ${hip[1]} L${knee[0]} ${knee[1]} L${ankle[0]} ${ankle[1]}`;
  const [fx, fy] = foot;
  return (
    <g>
      <path d={d} fill="none" stroke={INK} strokeWidth={15} />
      <path d={d} fill="none" stroke={props.skin} strokeWidth={9} />
      <path d={`M${sock[0]} ${sock[1]} L${ankle[0]} ${ankle[1]}`} stroke="#fff" strokeWidth={9} />
      <g stroke={INK} strokeWidth={3}>
        <path
          d={`M${fx - 12} ${fy + 2} L${fx - 12} ${fy - 9} Q${fx - 9} ${fy - 15} ${fx - 1} ${fy - 13} L${fx + 7} ${fy - 9} Q${fx + 17} ${fy - 7} ${fx + 17} ${fy} L${fx + 17} ${fy + 2} Z`}
          fill={props.shoe}
        />
        <rect x={fx - 14} y={fy} width={33} height={7} rx={3.5} fill="#fff" />
        <path d={`M${fx - 3} ${fy - 11} L${fx + 3} ${fy - 6}`} stroke="#fff" strokeWidth={2.5} />
      </g>
    </g>
  );
}

function Head(props: { at: Pt; tilt: number; look: Look; band: string; face: Face }) {
  const { look, band, face } = props;
  const [x, y] = props.at;
  return (
    <g transform={`translate(${x} ${y}) rotate(${props.tilt})`} stroke={INK} strokeWidth={3}>
      {/* headband tails, fluttering behind */}
      <g className="band-tail">
        <path d="M-24 -10 Q-40 -18 -56 -8 Q-46 -4 -50 4 Q-38 -4 -24 -2 Z" fill={band} />
        <path d="M-24 -6 Q-36 2 -48 14 Q-38 14 -34 20 Q-30 6 -22 0 Z" fill={band} />
      </g>
      {look.style === "curly" && (
        <g fill={look.hair}>
          <circle cx={-36} cy={-4} r={11} />
          <circle cx={-42} cy={8} r={8} />
        </g>
      )}
      {/* neck */}
      <path d="M-4 22 L-4 34 L8 34 L8 22" fill={look.skin} />
      {/* ear + head */}
      <circle cx={0} cy={0} r={31} fill={shadeOf(look.skin)} />
      <circle cx={3} cy={-2} r={28} fill={look.skin} stroke="none" />
      <ellipse cx={-10} cy={6} rx={6} ry={8} fill={look.skin} />
      <path d="M-12 3 Q-8 6 -11 10" fill="none" strokeWidth={2} opacity={0.6} />
      <Hair look={look} />
      <path d="M-6 -30 Q8 -34 18 -28" fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={3} />
      {/* headband */}
      <path d="M-30 -6 Q0 -24 31 -12" fill="none" strokeWidth={13} />
      <path d="M-30 -6 Q0 -24 31 -12" fill="none" stroke={band} strokeWidth={8} />
      <path d="M-26 -10 Q0 -24 26 -16" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={2} />
      <FaceFx face={face} />
    </g>
  );
}

function Hair({ look }: { look: Look }) {
  if (look.style === "spiky")
    return (
      <path
        d="M-31 6 C-36 -8 -36 -22 -28 -30 L-38 -38 L-18 -38 L-16 -52 L-2 -40 L10 -52 L14 -38 L30 -42 L26 -28 L36 -20 L24 -18 C12 -24 -4 -22 -14 -16 C-18 -8 -22 0 -24 8 Z"
        fill={look.hair}
      />
    );
  if (look.style === "curly")
    return (
      <path
        d="M-30 8 C-40 0 -38 -16 -30 -22 C-32 -34 -20 -42 -10 -38 C-6 -48 10 -48 14 -38 C24 -42 34 -32 30 -22 C36 -18 34 -10 28 -10 C16 -20 -2 -20 -14 -14 C-18 -6 -20 2 -24 10 Z"
        fill={look.hair}
      />
    );
  return (
    <path
      d="M-30 4 C-34 -14 -24 -32 0 -33 C20 -33 32 -22 32 -12 C18 -18 0 -18 -14 -12 C-18 -6 -20 0 -24 6 Z"
      fill={look.hair}
    />
  );
}

function FaceFx({ face }: { face: Face }) {
  const eyes =
    face === "happy" ? (
      <g fill="none" strokeWidth={3}>
        <path d="M4 -1 Q9 -8 14 -1" />
        <path d="M18 -2 Q23 -9 28 -2" />
      </g>
    ) : face === "sad" ? (
      <g fill={INK} stroke="none">
        <ellipse cx={10} cy={2} rx={2.6} ry={3.4} />
        <ellipse cx={24} cy={1} rx={2.6} ry={3.4} />
      </g>
    ) : (
      <g>
        <ellipse cx={10} cy={1} rx={5.6} ry={6.6} fill="#fff" strokeWidth={2.2} />
        <ellipse cx={24.5} cy={0} rx={5.6} ry={6.6} fill="#fff" strokeWidth={2.2} />
        <circle cx={12} cy={2.5} r={3.6} fill={INK} stroke="none" />
        <circle cx={26.5} cy={1.5} r={3.6} fill={INK} stroke="none" />
        <circle cx={13} cy={1} r={1.1} fill="#fff" stroke="none" />
        <circle cx={27.5} cy={0} r={1.1} fill="#fff" stroke="none" />
      </g>
    );
  const brows =
    face === "grit" ? (
      <path d="M2 -9 L16 -3 M19 -3 L32 -10" strokeWidth={4.5} />
    ) : face === "focus" ? (
      <path d="M3 -9 L15 -7 M19 -7 L30 -10" strokeWidth={3.5} />
    ) : face === "sad" ? (
      <path d="M4 -4 L15 -9 M19 -9 L29 -5" strokeWidth={3} />
    ) : (
      <path d="M4 -13 Q9 -16 14 -13 M18 -14 Q23 -17 28 -14" fill="none" strokeWidth={3} />
    );
  const mouth =
    face === "grit" ? (
      <g>
        <rect x={9} y={11} width={17} height={9} rx={3} fill="#fff" strokeWidth={2.5} />
        <path d="M9 15.5 L26 15.5 M14.5 11 L14.5 20 M20.5 11 L20.5 20" strokeWidth={1.5} />
      </g>
    ) : face === "happy" ? (
      <g>
        <path d="M9 11 Q18 12 27 9 Q24 24 14 22 Q9 19 9 11 Z" fill="#9b2335" strokeWidth={2.5} />
        <path d="M13 19 Q17 16 22 20" fill="#ff7a8a" stroke="none" />
      </g>
    ) : face === "sad" ? (
      <path d="M12 18 Q18 12 24 17" fill="none" strokeWidth={3} />
    ) : (
      <path d="M12 15 L24 14" fill="none" strokeWidth={3} />
    );
  return (
    <g strokeLinecap="round">
      <ellipse cx={27} cy={9} rx={4.5} ry={3} fill="#ff8f8f" opacity={0.5} stroke="none" />
      <ellipse cx={6} cy={10} rx={4} ry={2.6} fill="#ff8f8f" opacity={0.4} stroke="none" />
      {eyes}
      {brows}
      <path d="M30 4 Q35 7 30 10" fill="none" strokeWidth={2.2} />
      {mouth}
      {face === "grit" && <path className="sweat" d="M-4 -26 Q-9 -18 -4 -15 Q1 -18 -4 -26 Z" fill="#8fd3ff" strokeWidth={2} />}
      {face === "sad" && <path d="M30 8 Q27 14 30 16 Q33 14 30 8 Z" fill="#8fd3ff" strokeWidth={1.5} />}
    </g>
  );
}

/** Pulsing gold ring under your own athlete. */
function YouRing({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y + 2})`}>
      <ellipse rx={58 * s} ry={13 * s} fill="#ffc61a" opacity={0.28} className="you-ring" />
      <ellipse rx={58 * s} ry={13 * s} fill="none" stroke="#ffc61a" strokeWidth={3} strokeDasharray="10 7" />
    </g>
  );
}

/** Puffs kicked up by the back foot while digging in. */
function Dust({ x, y, delay }: { x: number; y: number; delay: number }) {
  return (
    <g transform={`translate(${x - 8} ${y - 4})`} fill="#e9dcae" stroke={INK} strokeWidth={2} opacity={0.9}>
      {[0, 1, 2].map((i) => (
        <circle
          key={i}
          r={5 + i * 1.5}
          className="dust"
          style={{ animationDelay: `${-(delay + i * 0.28)}s` }}
        />
      ))}
    </g>
  );
}

const CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const r = (k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
  return {
    left: `${4 + r(1) * 92}%`,
    color: ["#ffc61a", "#2f6df6", "#ee3b3b", "#2dbd5a", "#fff"][i % 5],
    dx: `${(r(2) - 0.5) * 12}cqw`,
    dy: `${18 + r(3) * 18}cqw`,
    rot: `${(r(4) - 0.5) * 900}deg`,
    dur: `${1.8 + r(5) * 1.4}s`,
    delay: `${-r(6) * 3}s`,
  };
});

function Confetti() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className="confetti"
          style={
            {
              left: c.left,
              top: "-2cqw",
              background: c.color,
              "--dx": c.dx,
              "--dy": c.dy,
              "--rot": c.rot,
              "--dur": c.dur,
              "--delay": c.delay,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

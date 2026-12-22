"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import type { ArenaPhase } from "@/components/Arena";

// The athletes' poses use trig whose last digit differs between Node and the
// browser, which breaks hydration; the demo is decorative, so draw it client-side.
const Arena = dynamic(async () => (await import("@/components/Arena")).Arena, {
  ssr: false,
  loading: () => <div className="aspect-[3/1] w-full bg-[#5db53b]" />,
});

/** One practice word moves the rope this far (the Arena's line is at ±1). */
const PULL = 0.25;
/** How long the winners celebrate before the practice rope resets. */
const CELEBRATE_MS = 2600;

const SLOTS = [
  { label: "YOU", joined: true, you: true },
  { label: "BLUE 2", joined: true },
  { label: "RED 1", joined: true },
  { label: "RED 2", joined: true },
];

export default function Landing() {
  // Practice state is shared: the typing box below drives the hero arena.
  const [score, setScore] = useState(0);
  const [winner, setWinner] = useState<0 | 1 | 2>(0);
  const [tug, setTug] = useState(0);
  const [slip, setSlip] = useState(0);
  useReveal();

  const onResult = useCallback((youWon: boolean) => {
    setScore((s) => Math.max(-1, Math.min(1, s + (youWon ? -PULL : PULL))));
  }, []);

  // Reaching a line ends the practice match; celebrate, then reset.
  useEffect(() => {
    if (Math.abs(score) >= 1 && !winner) setWinner(score < 0 ? 1 : 2);
  }, [score, winner]);
  useEffect(() => {
    if (!winner) return;
    const t = setTimeout(() => {
      setWinner(0);
      setScore(0);
    }, CELEBRATE_MS);
    return () => clearTimeout(t);
  }, [winner]);

  return (
    <div className="space-y-20 pb-6 sm:space-y-28">
      <Hero score={score} winner={winner} tug={tug} slip={slip} />
      <Intro
        winner={winner}
        onResult={onResult}
        onTug={() => setTug((n) => n + 1)}
        onSlip={() => setSlip((n) => n + 1)}
      />
      <HowItWorks />
      <Cta />
      <Footer />
    </div>
  );
}

/* ---------------------------------------------------------------- Hero */

function Hero(props: { score: number; winner: 0 | 1 | 2; tug: number; slip: number }) {
  const { score, winner } = props;
  // Any typing restarts the idle timer, so idle tugs never fight your own pulls.
  const sway = useIdleTugs(winner === 0, `${score}:${props.tug}:${props.slip}`);
  const phase: ArenaPhase = winner ? "final" : "live";
  const rope = winner ? score : score + sway;

  return (
    <section className="space-y-10 pt-6 sm:space-y-12 sm:pt-10">
      <div className="flex flex-col items-center gap-7">
        <span className="rise">
          <PoweredBy />
        </span>
        <h1 className="headline grid w-full max-w-4xl grid-cols-2 gap-x-5 text-[clamp(2.6rem,8vw,6rem)] uppercase sm:gap-x-8">
          <span className="text-right">
            <Words text="Type faster." color="text-fg" delay={80} />
          </span>
          <span>
            <Words text="Pull harder." color="text-gold" delay={300} />
          </span>
        </h1>
      </div>

      <div className="rise panel overflow-hidden p-0" style={{ "--i": 6 } as React.CSSProperties}>
        <Arena
          teamSize={2}
          rope={rope}
          phase={phase}
          winner={winner || undefined}
          slots={SLOTS}
          tug={props.tug}
          slip={props.slip}
          overlay={
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-5">
              <TeamChip team={0} label="Blue" sub="You" won={winner === 1} />
              <span className="label-caps hidden rounded-xl border-[3px] border-ink bg-ink px-3 py-1 text-fg/80 sm:inline-block shadow-[0_3px_0_var(--color-ink)] sm:px-3">
                Practice
              </span>
              <TeamChip team={1} label="Red" sub="Rival" won={winner === 2} />
            </div>
          }
        />
      </div>
    </section>
  );
}

/** Idle rope offsets, one step per tug: an uneven back-and-forth. */
const IDLE_TUGS = [-0.07, 0.03, -0.1, -0.04, 0.06, 0.02, 0.09, -0.02];
/** Time between idle tugs. Each one plays the Arena's full surge, which lasts 0.65s. */
const IDLE_EVERY_MS = 1800;
/** Quiet time after your last keystroke before idle tugs resume. */
const IDLE_AFTER_TYPING_MS = 3000;

/**
 * A slow exchange of tugs so the arena never looks frozen. The Arena reads
 * every rope change as a team surge, so this steps rarely and lets the Arena
 * glide between steps; a continuously changing value would restart the surge
 * every update and make the athletes jitter.
 */
function useIdleTugs(on: boolean, activity: string) {
  const [v, setV] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (!on || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(0);
      return;
    }
    let i = 0;
    let id: ReturnType<typeof setInterval> | undefined;
    const delay = first.current ? IDLE_EVERY_MS : IDLE_AFTER_TYPING_MS;
    first.current = false;
    const start = setTimeout(() => {
      const step = () => setV(IDLE_TUGS[i++ % IDLE_TUGS.length]);
      step();
      id = setInterval(step, IDLE_EVERY_MS);
    }, delay);
    return () => {
      clearTimeout(start);
      clearInterval(id);
    };
  }, [on, activity]);
  return v;
}

/** Each word rises out of a mask, one after the other. */
function Words({ text, color, delay }: { text: string; color: string; delay: number }) {
  return (
    <>
      {text.split(" ").map((w, i) => (
        // Padding inside the mask keeps the ink outline and drop shadow from being clipped.
        <span key={i} className="-mx-3 -my-1 block overflow-hidden px-3 pt-1 pb-2.5">
          <span className={`word-rise block ${color}`} style={{ animationDelay: `${delay + i * 120}ms` }}>
            {w}
          </span>
        </span>
      ))}
    </>
  );
}

function PoweredBy() {
  return (
    <span className="label-caps inline-flex items-center gap-2 rounded-full border-2 border-white/10 bg-white/5 px-3 py-1.5 text-fg/60">
      <img src="/magicblock-logo.png" alt="" className="h-4 w-4" />
      Powered by MagicBlock
    </span>
  );
}

function TeamChip({ team, label, sub, won }: { team: 0 | 1; label: string; sub: string; won?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border-[3px] px-2 py-1 text-white shadow-[0_3px_0_var(--color-ink)] sm:px-4 sm:py-1.5 sm:shadow-[0_4px_0_var(--color-ink)] ${
        team === 0 ? "bg-team-a" : "flex-row-reverse bg-team-b"
      } ${won ? "pop-in border-sun" : "border-ink"}`}
    >
      {won && <span className="rounded bg-sun px-1.5 font-display text-xs text-ink uppercase sm:text-sm">Winner</span>}
      <span className="font-display text-xs uppercase sm:text-xl">{label}</span>
      <span className="label-caps hidden text-white/85 sm:inline">{sub}</span>
    </div>
  );
}

/* ------------------------------------------------------- Intro + practice */

const WORDS = ["rope", "anchor", "gravel", "knuckle", "grip", "heave", "brace", "haul", "stake", "lane", "tug", "hoist"];
/** Rival typing speed in letters per second; it climbs while you keep winning. */
const RIVAL_BASE = 3.2;

type PracticeProps = { winner: 0 | 1 | 2; onResult: (youWon: boolean) => void; onTug: () => void; onSlip: () => void };

function Intro(props: PracticeProps) {
  return (
    <section className="grid items-center gap-10 md:grid-cols-[1fr_1.25fr] md:gap-12">
      <div className="reveal space-y-6 text-center md:text-left">
        <p className="headline text-4xl uppercase sm:text-5xl">
          Every word <span className="text-gold">pulls.</span>
        </p>
        <p className="mx-auto max-w-md text-base text-dim sm:text-lg md:mx-0">
          Team tug-of-war where every word you type pulls the rope. Stake SOL, win the pot.
        </p>
        <Link href="/play" className="btn btn-gold px-10 py-4 text-xl text-[#1b1400] sm:text-2xl">
          Play now
        </Link>
      </div>
      <Practice {...props} />
    </section>
  );
}

function Practice({ winner, onResult, onTug, onSlip }: PracticeProps) {
  const [round, setRound] = useState(0);
  const [typed, setTyped] = useState("");
  const [rival, setRival] = useState(0);
  const [started, setStarted] = useState(false);
  const [flash, setFlash] = useState<null | "win" | "loss">(null);
  const [streak, setStreak] = useState(0);
  const word = WORDS[round % WORDS.length];
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const finish = useCallback(
    (youWon: boolean) => {
      if (done.current) return;
      done.current = true;
      onResult(youWon);
      setStreak((s) => (youWon ? s + 1 : 0));
      setFlash(youWon ? "win" : "loss");
      setTimeout(() => {
        done.current = false;
        setFlash(null);
        setTyped("");
        setRival(0);
        setStarted(false);
        setRound((r) => r + 1);
      }, 700);
    },
    [onResult],
  );

  // The rival starts on your first keystroke, so an idle visitor never loses.
  useEffect(() => {
    if (!started || flash || winner) return;
    const speed = RIVAL_BASE + Math.min(streak, 6) * 0.45;
    const start = performance.now();
    const id = setInterval(() => {
      const r = Math.min(word.length, ((performance.now() - start) / 1000) * speed);
      setRival(r);
      if (r >= word.length) finish(false);
    }, 40);
    return () => clearInterval(id);
  }, [started, flash, winner, word, streak, finish]);

  const onChange = (v: string) => {
    if (flash || winner) return;
    const clean = v.toLowerCase().replace(/\s/g, "");
    if (!word.startsWith(clean)) {
      // A wrong letter shakes the box and your athlete slips; progress stays.
      onSlip();
      const el = input.current;
      if (el) {
        el.classList.remove("shake");
        void el.offsetWidth;
        el.classList.add("shake");
      }
      return;
    }
    if (!started && clean.length > 0) setStarted(true);
    if (clean.length > typed.length) onTug();
    setTyped(clean);
    if (clean === word) finish(true);
  };

  const status =
    winner === 1
      ? "Blue wins! You dragged it over the line."
      : winner === 2
        ? "Red takes it. The rope resets in a moment."
        : flash === "win"
          ? "Got it! The rope moves your way."
          : flash === "loss"
            ? "Red got there first. Next word."
            : "Nothing is staked here. The red bar is your rival typing the same word.";

  return (
    <div className="reveal panel overflow-hidden p-0" style={{ "--d": "120ms" } as React.CSSProperties}>
      <div className="flex items-center justify-between border-b-[3px] border-ink bg-mustard px-5 py-3">
        <h2 className="font-display text-2xl tracking-wide uppercase">Practice pull</h2>
        <span className="label-caps rounded-lg border-2 border-ink bg-night-2 px-2 py-0.5 !text-fg">You are blue</span>
      </div>
      <div className="space-y-5 p-5">
        <div key={round} className="word-in flex flex-wrap justify-center gap-2 sm:justify-start" aria-label={word}>
          {word.split("").map((ch, i) => {
            const mine = i < typed.length;
            const theirs = Math.max(0, Math.min(1, rival - i));
            const face = flash === "win" ? "bg-win text-white" : mine ? "tile-ok bg-team-a text-white" : "bg-cream text-fg/80";
            return (
              <span key={i} className="flex flex-col items-center gap-1.5">
                <span
                  className={`flex h-14 w-12 items-center justify-center rounded-xl border-[3px] border-ink font-display text-3xl uppercase shadow-[0_4px_0_var(--color-ink)] transition-colors sm:h-16 sm:w-14 sm:text-4xl ${face}`}
                >
                  {ch}
                </span>
                <span className="h-2.5 w-full overflow-hidden rounded-full border-2 border-ink bg-night-2">
                  <span className="block h-full origin-left bg-team-b" style={{ transform: `scaleX(${theirs})` }} />
                </span>
              </span>
            );
          })}
        </div>
        <input
          ref={input}
          value={typed}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type it here"
          aria-label={`Type the word ${word}`}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={!!winner}
          className="w-full rounded-md border-2 border-ink bg-night-2 px-4 py-3 font-display text-2xl tracking-wide text-fg outline-none placeholder:text-fg/30 focus:bg-night focus:shadow-[0_0_0_3px_rgb(255_198_26_/_0.35)] disabled:opacity-60"
        />
        <p
          aria-live="polite"
          className={`text-sm ${winner === 1 || flash === "win" ? "text-gold" : winner === 2 || flash === "loss" ? "text-team-b-glow" : "text-fg/60"}`}
        >
          {status}
        </p>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- How it works */

function HowItWorks() {
  const steps = [
    { n: "01", title: "Stake", head: "bg-mustard", art: <StakeArt />, body: "Open a room or join one. Every stake goes into an on-chain escrow." },
    { n: "02", title: "Type", head: "bg-sky text-white", art: <TypeArt />, body: "A word appears in each lane. First to type it right wins the lane." },
    { n: "03", title: "Pull", head: "bg-team-b text-white", art: <PullArt />, body: "Each lane win drags the rope. Cross your line and the pot is yours." },
  ];
  return (
    <section className="space-y-10">
      <h2 className="reveal headline text-center text-4xl uppercase sm:text-5xl">
        How it <span className="text-gold">works</span>
      </h2>
      <div className="grid gap-8 md:grid-cols-3">
        {steps.map((s, i) => (
          <div key={s.n} className="reveal panel overflow-hidden p-0" style={{ "--d": `${i * 120}ms` } as React.CSSProperties}>
            <div className={`flex items-center justify-between border-b-[3px] border-ink px-5 py-3 ${s.head}`}>
              <h3 className="font-display text-2xl tracking-wide uppercase">{s.title}</h3>
              <span className="label-caps rounded-lg border-2 border-ink bg-night-2 px-2 py-0.5 !text-fg">{s.n}</span>
            </div>
            <div className="stripes-soft flex h-40 items-center justify-center border-b-2 border-white/10 p-5">{s.art}</div>
            <p className="p-5 text-sm leading-relaxed text-fg/70">{s.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Two coins take turns dropping into the escrow chest. */
function StakeArt() {
  return (
    <svg viewBox="0 0 200 130" className="h-full w-auto" aria-hidden>
      <defs>
        <clipPath id="stake-above">
          <rect width="200" height="66" />
        </clipPath>
      </defs>
      <g clipPath="url(#stake-above)">
        <g className="coin-drop">
          <Coin x={84} y={40} fill="#2f6df6" />
        </g>
        <g className="coin-drop coin-drop-2">
          <Coin x={116} y={40} fill="#ee3b3b" />
        </g>
      </g>
      <rect x="30" y="62" width="140" height="62" rx="10" fill="#0e1121" />
      <rect x="35" y="67" width="130" height="52" rx="7" fill="#2f355b" />
      <rect x="66" y="59" width="68" height="10" rx="5" fill="#0e1121" />
      <circle cx="100" cy="91" r="10" fill="#ffc61a" stroke="#0e1121" strokeWidth="4" />
      <rect x="96.5" y="95" width="7" height="14" rx="2" fill="#0e1121" />
    </svg>
  );
}

function Coin({ x, y, fill }: { x: number; y: number; fill: string }) {
  return (
    <g>
      <circle cx={x} cy={y + 3} r="17" fill="#0e1121" />
      <circle cx={x} cy={y} r="17" fill={fill} stroke="#0e1121" strokeWidth="4" />
      <circle cx={x} cy={y} r="8" fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="3.5" />
    </g>
  );
}

/** Three lanes filling as their words get typed. */
function TypeArt() {
  const lanes = [
    { word: "anchor", fill: "bg-team-a text-white", cls: "" },
    { word: "gravel", fill: "bg-team-a-glow text-ink", cls: "lane-half" },
    { word: "knuckle", fill: "bg-team-b text-white", cls: "lane-right" },
  ];
  return (
    <div className="flex h-full w-full flex-col justify-between">
      {lanes.map((l) => {
        const align = l.cls === "lane-right" ? "justify-end" : "";
        return (
          <div key={l.word} className="relative h-[29%] overflow-hidden rounded-lg border-[3px] border-ink bg-night-2 font-display text-lg uppercase">
            <span className={`flex h-full items-center px-3 text-fg/25 ${align}`}>{l.word}</span>
            {/* The filled copy is revealed over the faint one, letter by letter. */}
            <span className={`lane-fill ${l.cls} absolute inset-0 flex items-center px-3 ${align} ${l.fill}`}>{l.word}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The gold marker dragged across blue's line. */
function PullArt() {
  return (
    <div className="pull-art relative h-full w-full overflow-hidden rounded-lg border-[3px] border-ink bg-[#5db53b]">
      <div className="absolute inset-y-0 left-[24%] w-1.5 bg-white/90" />
      <div className="absolute inset-y-0 right-[24%] w-1.5 bg-white/90" />
      <div className="absolute inset-y-0 left-1/2 border-l-2 border-dashed border-white/50" />
      <div className="pull-rope absolute inset-x-0 top-[42%] h-3 border-y-2 border-ink" />
      <svg viewBox="0 0 28 40" className="pull-flag absolute top-[42%] h-10 w-auto" aria-hidden>
        <path d="M2 2 H26 V34 L14 26 L2 34 Z" fill="#ffc61a" stroke="#0e1121" strokeWidth="3" strokeLinejoin="round" />
        <path d="M14 8 L19 14 L14 20 L9 14 Z" fill="#0e1121" />
      </svg>
    </div>
  );
}

/* -------------------------------------------------------------- CTA, footer */

function Cta() {
  return (
    <section className="reveal panel flex flex-col items-center justify-between gap-6 bg-mustard px-6 py-10 text-center sm:px-10 md:flex-row md:text-left">
      <div>
        <p className="font-display text-4xl uppercase sm:text-5xl">Ready to pull?</p>
        <p className="mt-1 text-base">Open a room or jump into one that&apos;s filling up.</p>
      </div>
      <Link href="/play" className="btn shrink-0 bg-ink px-8 py-4 text-xl !text-fg">
        Find a match →
      </Link>
    </section>
  );
}

function Footer() {
  return (
    <footer className="label-caps flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t-2 border-white/10 pt-8 text-fg/35">
      <span>Words by VRF</span>
      <span aria-hidden>·</span>
      <span>Matches on MagicBlock ER</span>
      <span aria-hidden>·</span>
      <span>Payouts on Solana</span>
    </footer>
  );
}

/* ---------------------------------------------------------- Scroll reveal */

/** Adds .is-in to each .reveal as it scrolls into view. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll(".reveal");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

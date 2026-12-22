"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  getVolume,
  isMusicOff,
  isMuted,
  onMuteChange,
  play,
  setMusicOff,
  setMuted,
  setVolume,
  type Channel,
} from "@/lib/sfx";

type State = { muted: boolean; musicOff: boolean; music: number; sfx: number };
const read = (): State => ({ muted: isMuted(), musicOff: isMusicOff(), music: getVolume("music"), sfx: getVolume("sfx") });

/** Header sound button: opens a panel with music and effects volume. */
export function SoundToggle() {
  const [s, setS] = useState<State | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setS(read());
    return onMuteChange(() => setS(read()));
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!s) return null;
  const silent = s.muted || (s.sfx === 0 && (s.musicOff || s.music === 0));

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Sound settings"
        aria-expanded={open}
        title="Sound settings"
        className={`flex h-11 w-11 items-center justify-center rounded-2xl border-[3px] border-ink bg-cream text-fg shadow-[0_4px_0_var(--color-ink)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 ${
          silent ? "opacity-60" : ""
        }`}
      >
        <Icon>
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
          {silent ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
        </Icon>
      </button>

      {open && (
        <div className="pop-in absolute right-0 top-full z-50 mt-3 w-72 space-y-4 rounded-2xl border-[3px] border-ink bg-cream p-4 text-fg shadow-[0_6px_0_var(--color-ink)]">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg uppercase">Sound</span>
            <button
              type="button"
              onClick={() => {
                setMuted(!s.muted);
                if (s.muted) play("join");
              }}
              className={`label-caps rounded-lg border-2 border-ink px-2 py-1 shadow-[0_2px_0_var(--color-ink)] ${
                s.muted ? "bg-loss text-white" : "bg-night-2"
              }`}
            >
              {s.muted ? "Muted" : "Mute all"}
            </button>
          </div>
          <Slider
            label="Music"
            ch="music"
            value={s.music}
            off={s.musicOff}
            disabled={s.muted}
            onToggle={() => setMusicOff(!s.musicOff)}
            icon={
              <>
                <path d="M9 18V5l11-2v13" />
                <circle cx="6" cy="18" r="3" fill="currentColor" />
                <circle cx="17" cy="16" r="3" fill="currentColor" />
              </>
            }
          />
          <Slider
            label="Effects"
            ch="sfx"
            value={s.sfx}
            disabled={s.muted}
            icon={<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" />}
          />
          <p className="label-caps text-fg/40">Saved in this browser</p>
        </div>
      )}
    </div>
  );
}

function Slider(props: {
  label: string;
  ch: Channel;
  value: number;
  icon: ReactNode;
  disabled: boolean;
  off?: boolean;
  onToggle?: () => void;
}) {
  const { label, ch, value, icon, disabled, off, onToggle } = props;
  const pct = Math.round(value * 100);
  const inactive = disabled || off;
  return (
    <div className={`space-y-1.5 ${inactive ? "opacity-50" : ""}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          disabled={!onToggle}
          aria-label={onToggle ? `${off ? "Turn on" : "Turn off"} ${label.toLowerCase()}` : undefined}
          title={onToggle ? (off ? `Turn ${label.toLowerCase()} on` : `Turn ${label.toLowerCase()} off`) : undefined}
          className="relative flex h-7 w-7 items-center justify-center rounded-lg border-2 border-ink bg-night-2 enabled:hover:bg-mustard"
        >
          <Icon small>
            {icon}
            {off && <path d="M3 3l18 18" />}
          </Icon>
        </button>
        <span className="font-display text-sm uppercase">{label}</span>
        <span className="ml-auto font-mono text-sm tabular-nums">{off ? "off" : `${pct}%`}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={pct}
        disabled={disabled}
        aria-label={`${label} volume`}
        onChange={(e) => {
          setVolume(ch, Number(e.target.value) / 100);
          if (ch === "music" && off) setMusicOff(false);
          if (ch === "sfx") play("key");
        }}
        className="w-full cursor-pointer accent-[var(--color-mustard)] disabled:cursor-not-allowed"
      />
    </div>
  );
}

function Icon({ children, small }: { children: ReactNode; small?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={small ? "h-4 w-4" : "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { SoundToggle } from "./SoundToggle";

// The wallet button reads window; render it client-side only.
const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false },
);

export function Header() {
  return (
    <header className="relative z-40">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-6 pb-2 sm:px-6">
        <Link href="/" className="group flex items-center" aria-label="Type Tug home">
          <span className="wordmark text-4xl transition-transform group-hover:-rotate-3 sm:text-5xl">
            <span className="text-fg">TYPE </span>
            <span className="text-gold">TUG</span>
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 rounded-2xl border-[3px] border-ink bg-cream px-3 py-2 shadow-[0_4px_0_var(--color-ink)] md:flex">
            <span className="live-dot gold" />
            <span className="font-display text-sm tracking-wide text-fg">Solana</span>
            <span className="h-4 w-0.5 rounded bg-white/15" />
            <img src="/magicblock-logo.png" alt="" className="h-4 w-4 opacity-80" />
            <span className="font-display text-sm tracking-wide text-dim">MagicBlock ER</span>
          </span>
          <SoundToggle />
          <WalletMultiButton />
        </div>
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import dynamic from "next/dynamic";

// The wallet button reads window; render it client-side only.
const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false },
);

export function Header() {
  return (
    <header className="border-b border-zinc-800">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
        <Link href="/" className="font-mono text-lg font-semibold tracking-tight">
          typing <span className="text-team-a">tug</span>-of-<span className="text-team-b">war</span>
        </Link>
        <WalletMultiButton />
      </div>
    </header>
  );
}

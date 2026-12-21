"use client";

import { Buffer } from "buffer";
import { ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { BASE_RPC } from "@/lib/config";
import "@solana/wallet-adapter-react-ui/styles.css";

// web3.js / Anchor expect a global Buffer in the browser.
if (typeof window !== "undefined" && !(window as { Buffer?: unknown }).Buffer) {
  (window as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

export function Providers({ children }: { children: ReactNode }) {
  // Wallet Standard wallets (Phantom, Backpack, Solflare, ...) are detected automatically.
  return (
    <ConnectionProvider endpoint={BASE_RPC}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

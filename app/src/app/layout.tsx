import type { Metadata } from "next";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { TxToasts } from "@/components/TxToasts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Typing tug-of-war",
  description: "Staked typing races settled on Solana, played on a MagicBlock Ephemeral Rollup.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Providers>
          <Header />
          <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
          <TxToasts />
        </Providers>
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import { JetBrains_Mono, Lilita_One, Nunito } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { TxToasts } from "@/components/TxToasts";
import "./globals.css";

const lilita = Lilita_One({ weight: "400", subsets: ["latin"], variable: "--font-lilita" });
const nunito = Nunito({ weight: ["600", "700", "800", "900"], subsets: ["latin"], variable: "--font-nunito" });
const jet = JetBrains_Mono({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-jet" });

export const metadata: Metadata = {
  title: "Typing tug-of-war",
  description: "Staked typing races settled on Solana, played on a MagicBlock Ephemeral Rollup.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${lilita.variable} ${nunito.variable} ${jet.variable}`}>
      <body className="min-h-screen">
        <Providers>
          <Header />
          <main className="mx-auto max-w-6xl px-4 pt-4 pb-28 sm:px-6">{children}</main>
          <TxToasts />
        </Providers>
      </body>
    </html>
  );
}

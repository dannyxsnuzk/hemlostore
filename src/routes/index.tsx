import { createFileRoute, Link } from "@tanstack/react-router";
import { Bot, ShieldCheck, Zap, Wallet } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CryptoShop Bot — Telegram Selling Bot & Admin" },
      {
        name: "description",
        content:
          "A Telegram selling bot for digital goods and subscriptions with crypto payments, wallet balances, and instant auto-delivery. Manage everything from one dashboard.",
      },
      { property: "og:title", content: "CryptoShop Bot — Telegram Selling Bot & Admin" },
      {
        property: "og:description",
        content:
          "Sell digital goods and subscriptions on Telegram with crypto payments and instant auto-delivery.",
      },
    ],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <Bot className="h-6 w-6 text-primary" />
          CryptoShop Bot
        </div>
        <Link
          to="/auth"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Admin Login
        </Link>
      </header>

      <main className="mx-auto max-w-6xl px-6">
        <section className="py-20 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-primary" /> Live on Telegram
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
            Sell digital goods on Telegram, paid in crypto, delivered instantly.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
            Accounts, license keys, codes and subscriptions — with wallet balances, Binance Pay
            top-ups, and automatic delivery the moment a payment clears.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link
              to="/auth"
              className="rounded-md bg-primary px-6 py-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Open Admin Dashboard
            </Link>
          </div>
        </section>

        <section className="grid gap-5 pb-24 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Zap, title: "Instant delivery", desc: "Keys & accounts sent automatically after payment." },
            { icon: Wallet, title: "Wallet balance", desc: "Customers top up once and buy in a tap." },
            { icon: ShieldCheck, title: "Crypto payments", desc: "USDT / USDC via Binance Pay with verified webhooks." },
            { icon: Bot, title: "Full admin", desc: "Manage products, stock, orders and users." },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border border-border bg-card p-5">
              <f.icon className="h-7 w-7 text-primary" />
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}

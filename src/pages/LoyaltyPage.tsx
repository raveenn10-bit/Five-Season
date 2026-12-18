import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';

const TIERS = [
  { name: 'Obsidian', range: '0 – 199 pts', perk: 'Earn 10 pts per LKR 1,000 spent + SMS reminders.' },
  { name: 'Botanical', range: '200 – 499 pts', perk: 'Priority weekend slot alerts & seasonal ritual invites.' },
  { name: 'Champagne', range: '500 – 999 pts', perk: 'Complimentary botanical scalp finish on eligible visits.' },
  { name: 'Fifth Element', range: '1,000+ pts', perk: 'Dedicated concierge scheduling & bespoke seasonal rewards.' },
];

export const LoyaltyPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-6 pt-32 pb-28 lg:px-10 space-y-14">
    <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-10">
      <p className="editorial-kicker">Five Seasons Privé</p>
      <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Loyalty Rewards Program</h1>
      <p className="text-sm leading-relaxed text-ivory/75">
        Every completed appointment at Salon FiveSeason earns loyalty points tracked automatically in our unified ERP ledger. Exact earning rules and redemption values are configurable by the salon owner.
      </p>
    </div>

    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {TIERS.map((tier) => (
        <div key={tier.name} className="border border-champagne/20 bg-obsidian-soft p-6 space-y-3">
          <Sparkles className="h-5 w-5 text-champagne" />
          <h2 className="font-editorial text-3xl text-ivory">{tier.name}</h2>
          <p className="text-xs font-mono text-champagne">{tier.range}</p>
          <p className="text-sm text-ivory/75">{tier.perk}</p>
        </div>
      ))}
    </div>

    <div className="border border-champagne/25 bg-botanical-deep p-8 sm:p-10 flex flex-wrap items-center justify-between gap-6">
      <div>
        <h2 className="font-editorial text-3xl text-ivory">Check Your Live Points Balance</h2>
        <p className="text-sm text-ivory/80 mt-1">Sign in with your verified mobile number to view your reward value and transaction history.</p>
      </div>
      <Link to="/account/login" className="bg-champagne px-7 py-3.5 text-xs font-semibold tracking-[0.2em] uppercase text-obsidian">
        Open Client Portal
      </Link>
    </div>
  </div>
);

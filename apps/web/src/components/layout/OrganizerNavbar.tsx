import React from 'react';
import { Building2, ExternalLink, Ticket, ArrowLeftRight } from 'lucide-react';
import { getMainMarketplaceUrl, getPrimaryStoreUrl } from '../../utils/subdomain';

export const OrganizerNavbar: React.FC = () => {
  const mainMarketplaceUrl = getMainMarketplaceUrl();
  const primaryStoreUrl = getPrimaryStoreUrl();

  return (
    <header className="sticky top-0 z-40 w-full h-16 bg-[#080C14]/95 border-b border-white/10 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between select-none">
      {/* Brand & Identity */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FF5A36] to-amber-600 flex items-center justify-center font-black text-white text-sm shadow-md shadow-[#FF5A36]/20">
          MO
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white tracking-wide font-display">
              ORGANIZER CONSOLE
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/20 font-semibold">
              PARTNER PORTAL
            </span>
          </div>
        </div>
      </div>

      {/* Navigation Tools */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Quick link to Primary Storefront */}
        <a
          href={primaryStoreUrl}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs font-mono font-medium transition-colors"
          title="Open Primary Ticket Store"
        >
          <Ticket className="w-3.5 h-3.5 text-[#FF5A36]" />
          <span>Primary Store</span>
        </a>

        {/* Link back to Main Marketplace */}
        <a
          href={mainMarketplaceUrl}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs font-mono font-medium transition-colors"
          title="Switch to Resale Marketplace"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden md:inline">Resale Marketplace</span>
          <ExternalLink className="w-3 h-3 text-slate-500" />
        </a>
      </div>
    </header>
  );
};

export default OrganizerNavbar;

import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  ArrowLeft, 
  Mail, 
  MapPin, 
  Clock, 
  ShieldCheck, 
  Building2, 
  FileText 
} from 'lucide-react';
import CloudGuardLogo from '../CloudGuardLogo';
import Footer, { PublicThemeToggle } from '../components/Footer';

export default function ContactUs() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-[#0a0a0a] text-neutral-700 dark:text-neutral-300 font-sans selection:bg-cyan-500/30 selection:text-neutral-900 dark:selection:text-white transition-colors duration-200">
      {/* Top Header */}
      <header className="sticky top-0 z-40 w-full bg-white dark:bg-[#0a0a0a] border-b border-neutral-200 dark:border-neutral-800/90 transform-gpu">
        <div className="w-full h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-3 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors group shrink-0">
            <ArrowLeft size={18} className="transition-transform duration-150 ease-out group-hover:-translate-x-1 transform-gpu" />
            <div className="flex items-center gap-2">
              <CloudGuardLogo className="h-7 w-auto flex-shrink-0" />
              <span className="font-semibold text-neutral-900 dark:text-white tracking-tight whitespace-nowrap">CloudGuard</span>
            </div>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PublicThemeToggle />
            <Link 
              to="/pricing" 
              className="text-xs font-mono text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors border border-neutral-300 dark:border-neutral-800 px-3 py-1.5 rounded hover:border-neutral-400 dark:hover:border-neutral-700 shrink-0 whitespace-nowrap"
            >
              Pricing &rarr;
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-10 pb-12 lg:pb-16">
        {/* Document Header */}
        <div className="mb-12 pb-8 border-b border-neutral-200 dark:border-[#262626] text-center max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 text-xs font-mono text-cyan-700 dark:text-cyan-400 mb-4">
            <Building2 size={14} />
            <span>Official Entity Verification</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-neutral-900 dark:text-white mb-3">
            Contact &amp; Corporate Details
          </h1>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Reach our customer operations desk, grievance redressal officer, or corporate office.
          </p>
        </div>

        {/* Contact Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
          {/* Support Channel */}
          <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
              <Mail size={20} />
            </div>
            <div>
              <span className="text-xs font-mono uppercase text-neutral-500 tracking-wider">General Inquiries &amp; Billing</span>
              <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight mt-1">Customer Support</h2>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              For subscription assistance, enterprise quota increases, invoice requests, or technical bug reports:
            </p>
            <div className="pt-2">
              <a 
                href="mailto:support@cloudguard.site" 
                className="inline-flex items-center gap-2 text-sm font-semibold text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 dark:hover:text-cyan-300 transition-colors font-mono"
              >
                <span>support@cloudguard.site</span>
                <span>&rarr;</span>
              </a>
              <p className="text-xs text-neutral-500 mt-2 font-mono">
                Response SLA: 24 to 48 business hours
              </p>
            </div>
          </div>

          {/* Privacy & Grievances */}
          <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck size={20} />
            </div>
            <div>
              <span className="text-xs font-mono uppercase text-neutral-500 tracking-wider">Statutory Grievance Mechanism</span>
              <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight mt-1">Nizam Ahamad (Grievance Officer)</h2>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Designated Data Protection &amp; Grievance Redressal Officer under the Digital Personal Data Protection (DPDP) Act, 2023:
            </p>
            <div className="pt-2 space-y-2">
              <a 
                href="mailto:privacy@cloudguard.site" 
                className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 dark:hover:text-emerald-300 transition-colors font-mono"
              >
                <span>privacy@cloudguard.site</span>
                <span>&rarr;</span>
              </a>
              <p className="text-xs text-neutral-500 font-mono">
                Statutory SLA: Acknowledged within 48 hours, resolved within 30 days.
              </p>
              <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed pt-2 border-t border-neutral-200 dark:border-[#262626]">
                Supervisory Authority: Under Section 13(4) of the DPDP Act, unresolved grievances may be escalated to the <span className="text-neutral-900 dark:text-neutral-200 font-medium">Data Protection Board of India (DPBI)</span>.
              </p>
            </div>
          </div>

          {/* Business Hours */}
          <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400">
              <Clock size={20} />
            </div>
            <div>
              <span className="text-xs font-mono uppercase text-neutral-500 tracking-wider">Availability</span>
              <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight mt-1">Support Desk Hours</h2>
            </div>
            <div className="space-y-3 text-sm text-neutral-700 dark:text-neutral-300">
              <div className="flex items-center justify-between py-1 border-b border-neutral-200 dark:border-[#262626]">
                <span className="text-neutral-600 dark:text-neutral-400">Working Days</span>
                <span className="font-mono text-neutral-900 dark:text-white">Monday – Friday</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-neutral-600 dark:text-neutral-400">Operating Hours</span>
                <span className="font-mono text-neutral-900 dark:text-white">9:00 AM – 6:00 PM IST</span>
              </div>
            </div>
          </div>

          {/* Registered Office */}
          <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <MapPin size={20} />
            </div>
            <div>
              <span className="text-xs font-mono uppercase text-neutral-500 tracking-wider">Principal Business Place</span>
              <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight mt-1">Registered Office</h2>
            </div>
            <div className="text-sm text-neutral-700 dark:text-neutral-300 space-y-1 leading-relaxed">
              <p className="font-semibold text-neutral-900 dark:text-white">Operating Entity: CloudGuard</p>
              <p>House No. 120, Main Market, Ward No. 3,</p>
              <p>Shaktifarm, Udham Singh Nagar,</p>
              <p>Uttarakhand - 263151, India</p>
            </div>
          </div>
        </div>

        {/* Quick Links Banner */}
        <div className="p-6 rounded-2xl bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <FileText size={20} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
            <span className="text-sm text-neutral-700 dark:text-neutral-300">
              Need comprehensive policy frameworks? View our governing legal contracts.
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/terms" className="text-xs font-mono text-cyan-600 dark:text-cyan-400 hover:underline">Terms &rarr;</Link>
            <span className="text-neutral-400 dark:text-neutral-700">•</span>
            <Link to="/privacy" className="text-xs font-mono text-cyan-600 dark:text-cyan-400 hover:underline">Privacy &rarr;</Link>
            <span className="text-neutral-400 dark:text-neutral-700">•</span>
            <Link to="/refund-policy" className="text-xs font-mono text-cyan-600 dark:text-cyan-400 hover:underline">Refunds &rarr;</Link>
          </div>
        </div>
      </main>

      {/* Universal Footer */}
      <Footer />
    </div>
  );
}


import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Phone, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';

export const CustomerLoginPage: React.FC = () => {
  const { requestOtp, verifyOtp } = useAuth();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; sentTo: string; devCode?: string } | null>(null);
  const otpSent = Boolean(challenge);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^(\+94|0)?7\d{8}$/.test(phone.replace(/\s+/g, ''))) {
      setError('Enter a valid Sri Lankan mobile number (e.g., 075 833 7924).');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setChallenge(await requestOtp(phone));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || !/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit code from the SMS.');
      return;
    }
    setBusy(true);
    try {
      await verifyOtp(challenge.challengeId, otp);
      navigate('/account');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 pt-36 pb-28">
      <div className="border border-champagne/25 bg-obsidian-soft p-8 space-y-6">
        <div className="space-y-2">
          <p className="editorial-kicker">Client Portal</p>
          <h1 className="font-editorial text-4xl text-ivory">Sign In with Mobile</h1>
          <p className="text-xs leading-relaxed text-ivory/70">
            Access upcoming bookings, loyalty points, invoices, and notification preferences via verified SMS OTP.
          </p>
        </div>

        {error && <p role="alert" className="text-xs text-red-300 border border-red-400/40 bg-red-950/30 p-3">{error}</p>}

        {!otpSent ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div>
              <label htmlFor="login-phone" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                Mobile Number
              </label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-3.5 h-4 w-4 text-taupe" />
                <input
                  id="login-phone"
                  type="tel"
                  value={phone}
                  placeholder="07X XXX XXXX"
                  autoComplete="tel"
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full border border-champagne/30 bg-obsidian pl-10 pr-4 py-3 text-sm text-ivory"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full bg-champagne py-3.5 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian hover:bg-champagne-light"
            >
              {busy ? 'Sending…' : 'Send Verification Code'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label htmlFor="login-otp" className="block text-xs tracking-widest uppercase text-champagne mb-2">
                6-Digit SMS Code
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-3.5 h-4 w-4 text-taupe" />
                <input
                  id="login-otp"
                  type="text"
                  maxLength={6}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full border border-champagne/30 bg-obsidian pl-10 pr-4 py-3 text-sm tracking-[0.35em] text-ivory"
                />
              </div>
              <p className="mt-2 text-[11px] text-taupe">
                Code sent to {challenge?.sentTo}. It expires in 5 minutes.
                {challenge?.devCode && <span className="block text-champagne">Local development code: {challenge.devCode}</span>}
              </p>
            </div>
            <button
              type="submit"
              className="w-full bg-champagne py-3.5 text-xs font-semibold tracking-[0.22em] uppercase text-obsidian"
            >
              {busy ? 'Verifying…' : <>Verify &amp; Enter Portal</>}
            </button>
          </form>
        )}

        <div className="flex items-center gap-2 border-t border-champagne/15 pt-4 text-[11px] text-taupe">
          <ShieldCheck className="h-4 w-4 text-champagne shrink-0" />
          <span>Protected by signed customer sessions. Internal staff or salon financials are never exposed.</span>
        </div>
      </div>
    </div>
  );
};

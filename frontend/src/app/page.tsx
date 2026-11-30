import Link from 'next/link';
import { Logo, WelcomeCopy } from '@/components/brand';

export default function WelcomePage() {
  return (
    <main id="main" className="onboarding pattern">
      <div className="onboarding-inner">
        <Logo />
        <WelcomeCopy />
        <nav className="welcome-actions" aria-label="Start your visit">
          <Link href="/check-in" className="welcome-check-in">
            Check In
          </Link>
          <div className="check-in-prompt" aria-hidden="true">
            <svg viewBox="0 0 180 110" fill="none">
              <path d="M139 98C52 76 55 29 93 35c47 7 38 66-17 50C25 70 34 35 49 8M38 13l12-7 3 14" />
            </svg>
            <span>Click here to check-in</span>
          </div>
          <Link href="/qr" className="welcome-qr-link">
            Display QR code
          </Link>
        </nav>
      </div>
      <div className="onboarding-rule" />
    </main>
  );
}

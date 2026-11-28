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
          <Link href="/qr" className="welcome-qr-link">
            Display QR code
          </Link>
        </nav>
      </div>
      <div className="onboarding-rule" />
    </main>
  );
}

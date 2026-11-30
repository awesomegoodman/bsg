import Link from 'next/link';
import Image from 'next/image';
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
          <Image
            src="/brand/check-in-prompt.svg"
            alt=""
            width={346}
            height={133}
            className="check-in-prompt"
            aria-hidden="true"
          />
        </nav>
      </div>
      <div className="onboarding-rule" />
    </main>
  );
}

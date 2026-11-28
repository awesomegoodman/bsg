import Image from 'next/image';
import Link from 'next/link';
import { DeskShell } from '@/components/desk-shell';

export default function QrDisplayPage() {
  return (
    <DeskShell>
      <section className="qr-display" aria-labelledby="qr-title">
        <h2 id="qr-title" className="page-title">
          Welcome to Diaspora Insurance
        </h2>
        <p className="page-subtitle">
          Scan this code with your phone to check in.
        </p>
        <Link href="/check-in" className="qr-check-in">
          Check In
        </Link>
        <div className="qr-display-frame">
          <Image
            src="/api/qr?mode=check-in"
            alt="QR code to open visitor check-in on your phone"
            width={360}
            height={360}
            unoptimized
            priority
          />
        </div>
      </section>
    </DeskShell>
  );
}

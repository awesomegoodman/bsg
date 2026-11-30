import Link from 'next/link';

export function DeskNavigation({
  mode,
  staff = false,
  viaQr = false,
}: {
  mode: 'check-in' | 'check-out';
  staff?: boolean;
  viaQr?: boolean;
}) {
  return (
    <nav className="desk-navigation" aria-label="Visitor navigation">
      {mode === 'check-in' && !staff ? (
        <span className="mode-pill">Check In</span>
      ) : (
        <div className="segmented">
          <Link
            href={viaQr ? '/check-in?source=qr' : '/check-in'}
            aria-current={mode === 'check-in' && !staff ? 'page' : undefined}
          >
            Check In
          </Link>
          <Link
            href={viaQr ? '/check-out?source=qr' : '/check-out'}
            aria-current={mode === 'check-out' ? 'page' : undefined}
          >
            Check Out
          </Link>
        </div>
      )}
      {staff && (
        <Link
          href={viaQr ? '/check-in?source=qr' : '/check-in'}
          className="staff-link"
        >
          Visitor check-in
        </Link>
      )}
    </nav>
  );
}

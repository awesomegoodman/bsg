import type { Metadata } from 'next';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './globals.css';

export const metadata: Metadata = {
  icons: { icon: '/brand/logo.png', apple: '/brand/logo.png' },
  title: {
    default: 'The Welcome Desk | Diaspora Insurance',
    template: '%s | Diaspora Insurance',
  },
  description:
    'Welcome to Diaspora Insurance. Check in and out securely at our welcome desk.',
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}

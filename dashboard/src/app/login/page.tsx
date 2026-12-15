import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, string> = {
  denied: 'Sign-in was cancelled.',
  invalid: 'That sign-in link expired. Please try again.',
  failed: 'Discord sign-in failed. Please try again in a moment.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getSession()) redirect('/');
  const { error } = await searchParams;
  const message = error ? (MESSAGES[error] ?? MESSAGES.failed) : null;

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-8 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-accent">Audius</p>
        <h1 className="mt-3 text-xl font-medium">Music, uninterrupted.</h1>
        <p className="mt-2 text-sm text-muted">Sign in with Discord to see analytics for servers you manage.</p>
        {message ? (
          <p role="alert" className="mt-5 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-ink">
            {message}
          </p>
        ) : null}
        <a
          href="/api/auth/login"
          className="mt-6 inline-flex w-full items-center justify-center rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-bg transition hover:brightness-110"
        >
          Continue with Discord
        </a>
        <p className="mt-4 text-xs text-muted">We request your Discord identity and server list only.</p>
      </div>
    </main>
  );
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginView } from '@/components/LoginView';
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

  return <LoginView message={message} />;
}

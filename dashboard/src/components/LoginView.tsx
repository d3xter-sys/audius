import { Icon, LogoMark } from './icons';

const POINTS = [
  { icon: 'listening', title: 'Listening trends', text: 'Hours, sessions and when your server tunes in.' },
  { icon: 'music', title: 'Top music', text: 'The tracks and artists people keep coming back to.' },
  { icon: 'servers', title: 'Per-server stats', text: 'Every server you manage, in one place.' },
] as const;

export function LoginView({ message }: { message?: string | null }) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 py-16">
      <div className="pointer-events-none absolute left-1/2 top-[-12rem] h-[28rem] w-[56rem] -translate-x-1/2 rounded-full bg-[#338ced]/15 blur-[110px]" aria-hidden />

      <div className="relative w-full max-w-md text-center">
        <div className="mx-auto flex items-center justify-center gap-3">
          <LogoMark size={40} />
          <span className="text-xl font-semibold tracking-tight">Audius</span>
        </div>

        <div className="mx-auto mt-10 flex h-14 items-end justify-center gap-1.5" aria-hidden>
          {[40, 100, 65, 85, 50].map((h, i) => (
            <span key={i} className="eq-bar block w-1.5 rounded-full bg-gradient-to-t from-[#338ced] to-[#7cc0ff]" style={{ height: `${h}%` }} />
          ))}
        </div>

        <h1 className="mt-8 text-balance text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Music, uninterrupted.</h1>
        <p className="mx-auto mt-4 max-w-sm text-balance text-[15px] leading-relaxed text-muted">Sign in with Discord to see analytics for the servers you manage.</p>

        {message ? (
          <p role="alert" className="mx-auto mt-6 max-w-sm rounded-lg border border-bad/40 bg-bad/10 px-3 py-2.5 text-sm text-ink">
            {message}
          </p>
        ) : null}

        <a
          href="/api/auth/login"
          className="mx-auto mt-8 inline-flex w-full max-w-sm items-center justify-center gap-2.5 rounded-xl bg-accent px-5 py-3 text-[15px] font-semibold text-[#06121f] shadow-[0_8px_30px_-8px_rgb(51_140_237/0.6)] transition hover:brightness-110 focus-visible:outline-offset-4"
        >
          <Icon name="discord" size={20} />
          Continue with Discord
        </a>
        <p className="mt-4 text-xs text-faint">We only ask for your Discord identity and server list.</p>
      </div>

      <ul className="relative mt-16 grid w-full max-w-3xl gap-3 sm:grid-cols-3">
        {POINTS.map((p) => (
          <li key={p.title} className="rounded-2xl border border-line bg-surface/70 p-5 text-left shadow-card backdrop-blur">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/10 text-accent">
              <Icon name={p.icon} size={16} />
            </span>
            <p className="mt-4 text-sm font-medium">{p.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{p.text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}

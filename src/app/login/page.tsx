import Link from "next/link";
import { Eye, Layers, Lock } from "lucide-react";
import { AppMark } from "@/components/ui";

export const metadata = { title: "Sign in · CloudDock" };

const ERRORS: Record<string, string> = {
  failed: "Sign-in didn’t finish. Try again.",
  blocked: "Your access to CloudDock has been removed. Ask an administrator if you think this is a mistake.",
  closed: "New sign-ups are turned off right now. Ask an administrator for access.",
  unavailable: "Discord sign-in isn’t available right now. The server may not be set up yet.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const { auth } = await searchParams;
  const error = auth ? ERRORS[auth] : undefined;
  return <main className="lp">
    {/* Decorative loop: muted, no controls, hidden for people who prefer reduced motion (the poster stays). */}
    <video className="lp-video" autoPlay muted loop playsInline preload="auto" poster="/video/login-bg-poster.jpg" aria-hidden="true" tabIndex={-1}>
      <source src="/video/login-bg-720.mp4" type="video/mp4" media="(max-width: 720px)" />
      <source src="/video/login-bg.mp4" type="video/mp4" />
    </video>
    <header className="lp-nav">
      <Link className="lp-brand" href="/login" aria-label="CloudDock"><AppMark size={34} /><div><b>Cloud</b><span>Dock</span></div></Link>
      <nav className="lp-links" aria-label="Site">
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        {/* A plain link: the CSP's form-action rule would block a form's redirect to Discord. */}
        <a className="lp-pill" href="/api/auth/discord">Sign in</a>
      </nav>
    </header>
    <div className="lp-main">
      <h1>All your drives, one dock.</h1>
      <p className="lp-sub">Browse, search and manage every connected Google Drive in one calm place. Your files never leave Google.</p>
      {error && <p className="lp-error" role="alert">{error}</p>}
      <div className="lp-cta">
        <a className="lp-pill" href="/api/auth/discord">Continue with Discord</a>
        <Link className="lp-pill lp-pill-ghost" href="/privacy">How we protect your data</Link>
      </div>
      <ul className="lp-chips">
        <li><Layers size={15} />All drives together</li>
        <li><Eye size={15} />You stay in control</li>
        <li><Lock size={15} />Keys stored encrypted</li>
      </ul>
      <p className="lp-fine">By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</p>
    </div>
  </main>;
}

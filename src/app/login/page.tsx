import Link from "next/link";
import { Eye, Layers, Lock } from "lucide-react";
import { AppMark } from "@/components/ui";

const ERRORS: Record<string, string> = {
  failed: "Sign-in didn’t finish. Try again.",
  blocked: "Your access to CloudDock has been removed. Ask an administrator if you think this is a mistake.",
  closed: "New sign-ups are turned off right now. Ask an administrator for access.",
  unavailable: "Discord sign-in isn’t available right now. The server may not be set up yet.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const { auth } = await searchParams;
  const error = auth ? ERRORS[auth] : undefined;
  return <main className="welcome">
    <div className="welcome-top">
      <AppMark size={88} />
      <h1>Welcome to CloudDock</h1>
      <ul>
        <li><Layers size={30} /><div><strong>All your drives together</strong><span>Browse and search several Google accounts at once.</span></div></li>
        <li><Eye size={30} /><div><strong>You stay in control</strong><span>Upload files and choose who can open each link. CloudDock never deletes your files.</span></div></li>
        <li><Lock size={30} /><div><strong>Files stay put</strong><span>They remain in Google Drive. Access keys are stored encrypted.</span></div></li>
      </ul>
    </div>
    <div className="welcome-bottom">
      {error && <p className="welcome-error" role="alert">{error}</p>}
      {/* A plain link: the CSP's form-action rule would block a form's redirect to Discord. */}
      <a className="button button-filled button-block button-large" href="/api/auth/discord">Continue with Discord</a>
      <p>By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</p>
    </div>
  </main>;
}

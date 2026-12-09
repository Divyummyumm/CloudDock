import Link from "next/link";
import { AppMark } from "@/components/ui";

export default function NotFound() {
  return <main className="center-page"><div className="empty"><AppMark size={64} /><h2>Page not found</h2><p>This address doesn’t exist in CloudNest.</p><Link className="button button-filled" href="/">Go to Summary</Link></div></main>;
}

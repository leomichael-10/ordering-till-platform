import Link from "next/link";
import { StaffSignInBox } from "../components/StaffSignInBox";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-8 text-center">
      <div className="max-w-xl space-y-4">
        <h1 className="text-3xl font-semibold">Ordering & Till Platform</h1>
        <p className="text-base text-black/70 dark:text-white/70">
          A multi-tenant ordering and till system. Each business gets its own
          page where customers order from their phone, and its own till where
          staff scan, edit and charge — kept completely separate from every
          other business on the platform.
        </p>
      </div>
      <Link
        href="/signup"
        className="rounded-full bg-foreground px-6 py-3 text-sm font-medium text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
      >
        Create your business
      </Link>
      <div className="space-y-2">
        <p className="text-sm text-black/60 dark:text-white/60">Already have a business set up?</p>
        <StaffSignInBox />
      </div>
    </main>
  );
}

import Link from "next/link";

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
      <p className="text-sm text-black/60 dark:text-white/60">
        Already have a business set up? Staff sign in at{" "}
        <code className="rounded bg-black/[.05] px-1 py-0.5 font-mono dark:bg-white/[.06]">
          /your-business-slug/staff
        </code>
        .
      </p>
    </main>
  );
}

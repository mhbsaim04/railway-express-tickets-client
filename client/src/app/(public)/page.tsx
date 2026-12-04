export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium tracking-[0.2em] text-muted-foreground uppercase">
        Railway Express Tickets
      </p>
      <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        Intercity rail travel, booked in a few clicks.
      </h1>
      <p className="max-w-xl text-base text-muted-foreground">
        Search schedules, choose a seat, and pay securely. The booking flow is
        being built in stages and is not available yet.
      </p>
    </main>
  );
}

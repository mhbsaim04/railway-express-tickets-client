import type { Metadata } from "next";

import { LoginForm } from "@/features/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to manage your train bookings, seat holds, and e-tickets.",
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextParam = typeof params.next === "string" ? params.next : null;

  return (
    <section aria-labelledby="login-heading">
      <h1
        id="login-heading"
        className="font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl"
      >
        Welcome back.
      </h1>
      <p className="mt-3 max-w-md text-[0.95rem] leading-relaxed text-muted-foreground">
        Sign in to pick up your seat holds, bookings, and e-tickets.
      </p>
      <div className="mt-8">
        <LoginForm nextParam={nextParam} />
      </div>
    </section>
  );
}

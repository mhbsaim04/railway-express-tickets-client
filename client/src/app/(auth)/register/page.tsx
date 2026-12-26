import type { Metadata } from "next";

import { RegisterForm } from "@/features/auth/register-form";

export const metadata: Metadata = {
  title: "Create account",
  description:
    "Create a Railway Express Tickets passenger account to book trains and keep your e-tickets in one place.",
};

interface RegisterPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  const nextParam = typeof params.next === "string" ? params.next : null;

  return (
    <section aria-labelledby="register-heading">
      <h1
        id="register-heading"
        className="font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl"
      >
        Create your account.
      </h1>
      <p className="mt-3 max-w-sm text-[0.95rem] leading-relaxed text-muted-foreground">
        Book intercity trains, hold your seats for ten minutes, and keep every
        ticket in one place.
      </p>
      <div className="mt-8">
        <RegisterForm nextParam={nextParam} />
      </div>
    </section>
  );
}

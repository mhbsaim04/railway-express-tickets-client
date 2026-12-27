"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  signInWithEmail,
  useAuthSession,
  type AuthServiceError,
} from "@/services/auth.service";

import {
  AuthPasswordField,
  AuthTextField,
  FormAlert,
} from "./auth-fields";
import { DEFAULT_AUTH_DESTINATION, getSafeNextPath } from "./redirect";
import { validateEmail } from "./validation";

interface LoginFormProps {
  nextParam?: string | null;
}

interface FieldErrors {
  email?: string;
  password?: string;
}

function mapSignInError(error: AuthServiceError): {
  field?: keyof FieldErrors;
  message: string;
} {
  switch (error.code) {
    case "INVALID_EMAIL":
      return { field: "email", message: "Enter a valid email address." };
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
    case "USER_NOT_FOUND":
      return {
        message: "Email or password is incorrect. Check both and try again.",
      };
    case "EMAIL_NOT_VERIFIED":
      return {
        message:
          "Verify your email before signing in. Check your inbox for the verification link.",
      };
    case "RATE_LIMITED":
      return {
        message: "Too many sign-in attempts. Wait a few minutes and try again.",
      };
    default:
      if (error.status === 401) {
        return {
          message: "Email or password is incorrect. Check both and try again.",
        };
      }
      if (error.status === 429) {
        return {
          message:
            "Too many sign-in attempts. Wait a few minutes and try again.",
        };
      }
      if (error.status === 0) {
        return {
          message:
            "We couldn't reach the server. Check your connection and try again.",
        };
      }
      return { message: "We couldn't sign you in. Please try again." };
  }
}

export function LoginForm({ nextParam }: LoginFormProps) {
  const router = useRouter();
  const nextPath = getSafeNextPath(nextParam);
  const { data: session, isPending: sessionPending } = useAuthSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const registerHref =
    nextParam && nextPath !== DEFAULT_AUTH_DESTINATION
      ? `/register?next=${encodeURIComponent(nextPath)}`
      : "/register";

  // Someone who is already signed in has no reason to see the form.
  useEffect(() => {
    if (!sessionPending && session?.user) {
      router.replace(nextPath);
    }
  }, [nextPath, router, session, sessionPending]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);

    const errors: FieldErrors = {};
    const normalizedEmail = email.trim().toLowerCase();
    const emailError = validateEmail(normalizedEmail);
    if (emailError) errors.email = emailError;
    if (!password) errors.password = "Enter your password.";

    setFieldErrors(errors);
    if (errors.email || errors.password) {
      (errors.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    setSubmitting(true);
    const result = await signInWithEmail({
      email: normalizedEmail,
      password,
    });

    if (!result.ok) {
      setSubmitting(false);
      const mapped = mapSignInError(result.error);

      if (mapped.field) {
        setFieldErrors({ [mapped.field]: mapped.message });
        (mapped.field === "email" ? emailRef : passwordRef).current?.focus();
      } else {
        setFormError(mapped.message);
        requestAnimationFrame(() => alertRef.current?.focus());
      }
      return;
    }

    router.replace(nextPath);
    router.refresh();
  }

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  return (
    <div>
      <div className="rounded-2xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(18,26,22,0.04),0_18px_44px_-30px_rgba(12,43,30,0.35)] sm:p-8">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-5"
        >
          {formError ? <FormAlert ref={alertRef}>{formError}</FormAlert> : null}

          <AuthTextField
            ref={emailRef}
            id="login-email"
            name="email"
            type="email"
            label="Email"
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={email}
            error={fieldErrors.email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError("email");
              if (formError) setFormError(null);
            }}
          />

          <AuthPasswordField
            ref={passwordRef}
            id="login-password"
            name="password"
            label="Password"
            placeholder="Your password"
            autoComplete="current-password"
            value={password}
            error={fieldErrors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError("password");
              if (formError) setFormError(null);
            }}
          />

          <Button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className="h-11 w-full rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {submitting ? (
              <>
                <LoaderCircle
                  aria-hidden
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <ArrowRight aria-hidden className="size-4" />
              </>
            )}
          </Button>

          <p role="status" aria-live="polite" className="sr-only">
            {submitting ? "Signing in…" : ""}
          </p>
        </form>
      </div>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        New to Railway Express?{" "}
        <Link
          href={registerHref}
          className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}

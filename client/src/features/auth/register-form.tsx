"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  signUpWithEmail,
  useAuthSession,
  type AuthServiceError,
} from "@/services/auth.service";

import {
  AuthPasswordField,
  AuthTextField,
  FormAlert,
} from "./auth-fields";
import { DEFAULT_AUTH_DESTINATION, getSafeNextPath } from "./redirect";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateEmail,
  validateName,
  validateNewPassword,
} from "./validation";

interface RegisterFormProps {
  nextParam?: string | null;
}

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
}

function mapSignUpError(error: AuthServiceError): {
  field?: keyof FieldErrors;
  message: string;
} {
  switch (error.code) {
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return {
        field: "email",
        message: "That email is already registered. Sign in instead.",
      };
    case "INVALID_EMAIL":
      return { field: "email", message: "Enter a valid email address." };
    case "PASSWORD_TOO_SHORT":
      return {
        field: "password",
        message: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
      };
    case "PASSWORD_TOO_LONG":
      return {
        field: "password",
        message: `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`,
      };
    case "RATE_LIMITED":
      return {
        message:
          "Too many accounts created from this connection. Try again later.",
      };
    default:
      if (error.status === 422) {
        return {
          field: "email",
          message: "That email can't be used for a new account. Sign in instead.",
        };
      }
      if (error.status === 429) {
        return {
          message:
            "Too many accounts created from this connection. Try again later.",
        };
      }
      if (error.status === 0) {
        return {
          message:
            "We couldn't reach the server. Check your connection and try again.",
        };
      }
      return {
        message: "We couldn't create your account. Please try again.",
      };
  }
}

export function RegisterForm({ nextParam }: RegisterFormProps) {
  const router = useRouter();
  const nextPath = getSafeNextPath(nextParam);
  const { data: session, isPending: sessionPending } = useAuthSession();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const loginHref =
    nextParam && nextPath !== DEFAULT_AUTH_DESTINATION
      ? `/login?next=${encodeURIComponent(nextPath)}`
      : "/login";

  useEffect(() => {
    if (!sessionPending && session?.user) {
      router.replace(nextPath);
    }
  }, [nextPath, router, session, sessionPending]);

  function focusField(field: keyof FieldErrors) {
    const refs = {
      name: nameRef,
      email: emailRef,
      password: passwordRef,
      confirmPassword: confirmPasswordRef,
      terms: termsRef,
    } as const;
    refs[field].current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);

    const errors: FieldErrors = {};
    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    const nameError = validateName(trimmedName);
    if (nameError) errors.name = nameError;

    const emailError = validateEmail(normalizedEmail);
    if (emailError) errors.email = emailError;

    const passwordError = validateNewPassword(password);
    if (passwordError) errors.password = passwordError;

    if (!confirmPassword) {
      errors.confirmPassword = "Re-enter your password.";
    } else if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }

    if (!termsAccepted) {
      errors.terms = "Accept the terms to create an account.";
    }

    setFieldErrors(errors);
    const firstInvalid = (
      [
        "name",
        "email",
        "password",
        "confirmPassword",
        "terms",
      ] as const satisfies readonly (keyof FieldErrors)[]
    ).find((field) => errors[field]);

    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }

    setSubmitting(true);
    // Only these three fields are sent. Role is never submitted; the server
    // always creates the account as a passenger.
    const result = await signUpWithEmail({
      name: trimmedName,
      email: normalizedEmail,
      password,
    });

    if (!result.ok) {
      setSubmitting(false);
      const mapped = mapSignUpError(result.error);

      if (mapped.field) {
        setFieldErrors({ [mapped.field]: mapped.message });
        focusField(mapped.field);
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
            ref={nameRef}
            id="register-name"
            name="name"
            type="text"
            label="Full name"
            placeholder="Rahim Uddin"
            autoComplete="name"
            autoFocus
            value={name}
            error={fieldErrors.name}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError("name");
              if (formError) setFormError(null);
            }}
          />

          <AuthTextField
            ref={emailRef}
            id="register-email"
            name="email"
            type="email"
            label="Email"
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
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
            id="register-password"
            name="password"
            label="Password"
            placeholder="Create a password"
            autoComplete="new-password"
            value={password}
            error={fieldErrors.password}
            hint={
              <>
                Use {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters. A
                longer passphrase is easier to remember.
              </>
            }
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError("password");
              if (confirmPassword) clearFieldError("confirmPassword");
              if (formError) setFormError(null);
            }}
          />

          <AuthPasswordField
            ref={confirmPasswordRef}
            id="register-confirm-password"
            name="confirmPassword"
            label="Confirm password"
            placeholder="Re-enter your password"
            autoComplete="new-password"
            value={confirmPassword}
            error={fieldErrors.confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              clearFieldError("confirmPassword");
            }}
          />

          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-2.5">
              <input
                ref={termsRef}
                id="register-terms"
                name="terms"
                type="checkbox"
                checked={termsAccepted}
                onChange={(event) => {
                  setTermsAccepted(event.target.checked);
                  clearFieldError("terms");
                }}
                aria-invalid={fieldErrors.terms ? true : undefined}
                aria-describedby={
                  fieldErrors.terms ? "register-terms-error" : undefined
                }
                className="mt-0.5 size-4 shrink-0 rounded border-input accent-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              />
              <label
                htmlFor="register-terms"
                className="text-sm leading-relaxed font-normal text-muted-foreground"
              >
                I agree to the{" "}
                <Link
                  href="/terms"
                  className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  terms &amp; conditions
                </Link>{" "}
                and the cancellation policy.
              </label>
            </div>
            {fieldErrors.terms ? (
              <p
                id="register-terms-error"
                className="flex items-start gap-1.5 text-sm leading-snug text-destructive"
              >
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{fieldErrors.terms}</span>
              </p>
            ) : null}
          </div>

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
                Creating account…
              </>
            ) : (
              <>
                Create account
                <ArrowRight aria-hidden className="size-4" />
              </>
            )}
          </Button>

          <p role="status" aria-live="polite" className="sr-only">
            {submitting ? "Creating your account…" : ""}
          </p>
        </form>
      </div>

      <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
        New accounts are passenger accounts. Staff access is assigned later by
        an administrator.
      </p>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={loginHref}
          className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}

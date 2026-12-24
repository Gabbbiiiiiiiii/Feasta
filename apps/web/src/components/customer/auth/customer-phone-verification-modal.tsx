"use client";

import {
  CheckCircle2,
  Phone,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {useRouter} from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {normalizePhilippineMobile} from "@feasta/shared-types";

import {AuthStatus} from "@/components/auth/auth-status";
import {feastaToast} from "@/components/feedback/toast";
import {FormField} from "@/components/forms/form-field";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {
  confirmCustomerPhoneVerification,
  createCustomerPhoneRecaptcha,
  requestCustomerPhoneVerification,
  type CustomerPhoneVerificationSession,
} from "@/lib/auth/customer-phone-client";
import {providerPhoneVerificationError} from "@/lib/auth/error-messages";

type VerificationState =
  | "READY"
  | "SENDING"
  | "CODE_SENT"
  | "VERIFYING"
  | "VERIFIED"
  | "ERROR";

const OTP_LENGTH = 6;
const OTP_EXPIRY_SECONDS = 5 * 60;

export type CustomerPhoneVerificationModalProps = {
  open: boolean;
  initialPhoneNumber?: string;
  returnTo: string;
  onDismiss: () => void;
  onVerified: () => void;
};

export function CustomerPhoneVerificationModal({
  open,
  initialPhoneNumber = "",
  returnTo,
  onDismiss,
  onVerified,
}: CustomerPhoneVerificationModalProps) {
  const router = useRouter();
  const normalizedInitialPhone = normalizePhilippineMobile(initialPhoneNumber);

  const [state, setState] = useState<VerificationState>("READY");
  const [phoneNumber, setPhoneNumber] = useState(initialPhoneNumber);
  const [replacement, setReplacement] = useState("");
  const [editingNumber, setEditingNumber] = useState(!normalizedInitialPhone);
  const [code, setCode] = useState("");
  const [session, setSession] =
    useState<CustomerPhoneVerificationSession | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const verifierRef =
    useRef<ReturnType<typeof createCustomerPhoneRecaptcha> | null>(null);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      verifierRef.current?.clear();
      verifierRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      verifierRef.current?.clear();
      verifierRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (expirySeconds <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setExpirySeconds((value) => Math.max(0, value - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expirySeconds]);

  useEffect(() => {
    if (!open || !session || editingNumber) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      otpInputRefs.current[0]?.focus();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [open, session, editingNumber]);

  const busy = state === "SENDING" || state === "VERIFYING";
  const codeEntryVisible = session !== null && !editingNumber;
  const codeExpired = codeEntryVisible && expirySeconds <= 0;
  const expiryLabel = formatCountdown(expirySeconds);
  const otpDigits = Array.from({length: OTP_LENGTH}, (_, index) => code[index] ?? "");

  function requestDismiss() {
    if (busy) {
      return;
    }
    onDismiss();
  }

  async function sendCode(
    nextPhone?: string,
    options: {bypassCooldown?: boolean; isResend?: boolean} = {},
  ) {
    const {bypassCooldown = false, isResend = false} = options;
    if (
      state === "SENDING" ||
      state === "VERIFYING" ||
      (!bypassCooldown && cooldown > 0)
    ) {
      return;
    }

    const container = recaptchaContainerRef.current;
    if (!container) {
      setState("ERROR");
      setError("Security verification is still loading. Try again.");
      return;
    }

    setState("SENDING");
    setError(null);
    setMessage(null);

    verifierRef.current?.clear();
    const verifier = createCustomerPhoneRecaptcha(container);
    verifierRef.current = verifier;

    try {
      const nextSession = await requestCustomerPhoneVerification(
        verifier,
        nextPhone,
      );

      if (!mountedRef.current) {
        return;
      }

      setSession(nextSession);
      setPhoneNumber(nextSession.phoneNumber);
      setEditingNumber(false);
      setCode("");
      setCooldown(60);
      setExpirySeconds(OTP_EXPIRY_SECONDS);
      setState("CODE_SENT");
      setMessage(
        isResend
          ? `A new verification code was sent to ${maskPhone(nextSession.phoneNumber)}.`
          : null,
      );
    } catch (caught) {
      verifier.clear();
      verifierRef.current = null;

      if (!mountedRef.current) {
        return;
      }

      if (isCustomerSessionExpired(caught)) {
        onDismiss();
        router.replace(customerLoginDestination(returnTo));
        router.refresh();
        return;
      }

      setState("ERROR");
      setError(providerPhoneVerificationError(caught));
    }
  }

  function submitPhoneNumber(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const normalized = normalizePhilippineMobile(replacement);
    if (!normalized) {
      setState("ERROR");
      setError("Enter a valid Philippine mobile number.");
      return;
    }

    if (normalizedInitialPhone && normalized === normalizedInitialPhone) {
      setState("ERROR");
      setError(
        "This is already your current mobile number. Enter a different mobile number to continue.",
      );
      return;
    }

    setSession(null);
    setCode("");
    setCooldown(0);
    setExpirySeconds(0);
    setError(null);
    setMessage(null);

    void sendCode(normalized, {bypassCooldown: true});
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!session || state === "VERIFYING") {
      return;
    }

    if (expirySeconds <= 0) {
      setState("ERROR");
      setError(
        "This verification code has expired. Request a new code to continue.",
      );
      return;
    }

    if (!/^\d{6}$/u.test(code)) {
      setState("ERROR");
      setError("Enter the 6-digit verification code.");

      const firstEmptyIndex = otpDigits.findIndex((digit) => digit === "");
      otpInputRefs.current[firstEmptyIndex >= 0 ? firstEmptyIndex : 0]?.focus();
      return;
    }

    setState("VERIFYING");
    setError(null);
    setMessage(null);

    try {
      await confirmCustomerPhoneVerification(session, code, returnTo);

      if (!mountedRef.current) {
        return;
      }

      setState("VERIFIED");
      feastaToast.success("Your mobile number is verified.");
      onVerified();
      router.refresh();
    } catch (caught) {
      if (!mountedRef.current) {
        return;
      }

      if (isCustomerSessionExpired(caught)) {
        onDismiss();
        router.replace(customerLoginDestination(returnTo));
        router.refresh();
        return;
      }

      setState("ERROR");
      setError(providerPhoneVerificationError(caught));
    }
  }

  function updateOtpDigit(index: number, rawValue: string) {
    const digits = rawValue.replace(/\D/gu, "");

    if (!digits) {
      const nextCode = [...otpDigits];
      nextCode[index] = "";
      setCode(nextCode.join(""));
      setError(null);
      return;
    }

    if (digits.length > 1) {
      applyOtpSequence(digits, index);
      return;
    }

    const nextCode = [...otpDigits];
    nextCode[index] = digits[0] ?? "";
    setCode(nextCode.join(""));
    setError(null);

    if (index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
      otpInputRefs.current[index + 1]?.select();
    }
  }

  function applyOtpSequence(rawValue: string, startIndex = 0) {
    const digits = rawValue
      .replace(/\D/gu, "")
      .slice(0, OTP_LENGTH - startIndex);

    if (!digits) {
      return;
    }

    const nextCode = [...otpDigits];
    digits.split("").forEach((digit, offset) => {
      const position = startIndex + offset;
      if (position < OTP_LENGTH) {
        nextCode[position] = digit;
      }
    });

    setCode(nextCode.join("").slice(0, OTP_LENGTH));
    setError(null);

    const nextFocusIndex = Math.min(startIndex + digits.length, OTP_LENGTH - 1);
    window.requestAnimationFrame(() => {
      otpInputRefs.current[nextFocusIndex]?.focus();
      otpInputRefs.current[nextFocusIndex]?.select();
    });
  }

  function handleOtpKeyDown(
    index: number,
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === "Backspace") {
      if (code[index]) {
        const nextCode = [...otpDigits];
        nextCode[index] = "";
        setCode(nextCode.join(""));
        setError(null);
        event.preventDefault();
        return;
      }

      if (index > 0) {
        const previousIndex = index - 1;
        const nextCode = [...otpDigits];
        nextCode[previousIndex] = "";
        setCode(nextCode.join(""));
        setError(null);
        otpInputRefs.current[previousIndex]?.focus();
        event.preventDefault();
      }
      return;
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      otpInputRefs.current[index - 1]?.focus();
      return;
    }

    if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      event.preventDefault();
      otpInputRefs.current[index + 1]?.focus();
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      otpInputRefs.current[0]?.focus();
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      otpInputRefs.current[OTP_LENGTH - 1]?.focus();
    }
  }

  function handleOtpPaste(
    index: number,
    event: ClipboardEvent<HTMLInputElement>,
  ) {
    const pasted = event.clipboardData.getData("text");
    const digits = pasted.replace(/\D/gu, "");
    if (!digits) {
      return;
    }

    event.preventDefault();
    applyOtpSequence(digits, index);
  }

  function switchToNumberEntry() {
    setEditingNumber(true);
    setReplacement("");
    setSession(null);
    setCode("");
    setCooldown(0);
    setExpirySeconds(0);
    setError(null);
    setMessage(null);
  }

  const resendPhoneTarget =
    session?.phoneNumber && session.phoneNumber !== normalizedInitialPhone
      ? session.phoneNumber
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          requestDismiss();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[90dvh] max-w-[500px] gap-0 rounded-[20px] p-6 sm:p-8"
        onEscapeKeyDown={(event) => {
          if (busy) {
            event.preventDefault();
            return;
          }
          event.stopPropagation();
        }}
        onPointerDownOutside={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
      >
        <DialogClose
          disabled={busy}
          aria-label="Close mobile verification"
          className="absolute right-4 top-4 z-20 grid size-10 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X aria-hidden="true" className="size-5" />
        </DialogClose>

        <div className="grid gap-5">
          <div className="pr-8">
            <div className="flex size-12 items-center justify-center rounded-full bg-secondary text-primary-strong">
              <Phone aria-hidden="true" className="size-6" />
            </div>

            <p className="mt-4 text-xs font-black uppercase tracking-[0.16em] text-primary-strong">
              Account setup
            </p>

            <DialogTitle className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-foreground sm:text-[1.75rem]">
              {codeEntryVisible
                ? "Enter verification code"
                : "Verify your mobile number"}
            </DialogTitle>

            <DialogDescription className="mt-2 text-sm leading-6 text-muted-foreground">
              {codeEntryVisible
                ? `Enter the 6-digit SMS code sent to ${maskPhone(session.phoneNumber)}.`
                : "Add a verified Philippine mobile number for booking updates and account security. You can browse now, and verification is required before booking."}
            </DialogDescription>

            {!editingNumber && !codeEntryVisible && phoneNumber ? (
              <p className="mt-3 text-base font-black tracking-wide text-foreground">
                {maskPhone(phoneNumber)}
              </p>
            ) : null}
          </div>

          {editingNumber ? (
            <form className="grid gap-4" onSubmit={submitPhoneNumber} noValidate>
              <FormField
                label="Mobile number"
                description="Use a Philippine mobile number (e.g., 0917 123 4567 or +639171234567)."
                required
                disabled={busy}
              >
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="09XX XXX XXXX"
                  value={replacement}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => {
                    setReplacement(event.target.value);
                    setError(null);
                  }}
                  className="rounded-[10px]"
                />
              </FormField>

              <div className="grid gap-2.5">
                <Button
                  type="submit"
                  fullWidth
                  loading={state === "SENDING"}
                  loadingLabel="Sending verification code"
                  className="rounded-[10px]"
                >
                  Send verification code
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  fullWidth
                  disabled={busy}
                  className="rounded-[10px]"
                  onClick={requestDismiss}
                >
                  Verify later
                </Button>
              </div>
            </form>
          ) : codeEntryVisible ? (
            <form className="grid gap-4" onSubmit={verifyCode} noValidate>
              <div>
                <p
                  id="customer-phone-modal-code-label"
                  className="text-sm font-bold text-foreground"
                >
                  Verification code
                </p>

                <div
                  className="mt-3 flex w-full justify-center gap-2 sm:gap-2.5"
                  role="group"
                  aria-labelledby="customer-phone-modal-code-label"
                  aria-describedby="customer-phone-modal-code-help"
                >
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(element) => {
                        otpInputRefs.current[index] = element;
                      }}
                      id={`customer-phone-modal-code-${index + 1}`}
                      type="text"
                      inputMode="numeric"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      value={digit}
                      disabled={busy || state === "VERIFIED" || codeExpired}
                      aria-label={`Verification code digit ${index + 1} of ${OTP_LENGTH}`}
                      aria-invalid={error ? true : undefined}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) =>
                        updateOtpDigit(index, event.target.value)
                      }
                      onKeyDown={(event) => handleOtpKeyDown(index, event)}
                      onPaste={(event) => handleOtpPaste(index, event)}
                      className={[
                        "h-13 min-w-0 flex-1 rounded-xl border bg-background text-center text-xl font-black tabular-nums outline-none transition-all duration-150",
                        "max-w-[58px] sm:h-14 sm:max-w-[64px] sm:text-2xl",
                        "focus:border-primary focus:ring-4 focus:ring-primary/10",
                        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
                        error ? "border-destructive" : "border-input",
                      ].join(" ")}
                    />
                  ))}
                </div>
              </div>

              <div id="customer-phone-modal-code-help" className="grid gap-1.5">
                {!codeExpired ? (
                  <p
                    className="text-center text-sm font-medium text-muted-foreground"
                    aria-live="polite"
                  >
                    Code expires in{" "}
                    <span className="font-bold tabular-nums text-foreground">
                      {expiryLabel}
                    </span>
                  </p>
                ) : (
                  <div
                    role="status"
                    className="rounded-[10px] border border-destructive/20 bg-destructive/5 px-4 py-3 text-center"
                  >
                    <p className="text-sm font-bold text-destructive">
                      This verification code has expired.
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Request a new code to continue.
                    </p>
                  </div>
                )}
              </div>

              <div className="grid gap-2.5">
                <Button
                  type="submit"
                  fullWidth
                  loading={state === "VERIFYING"}
                  loadingLabel="Verifying mobile number"
                  disabled={
                    busy ||
                    code.length !== OTP_LENGTH ||
                    state === "VERIFIED" ||
                    codeExpired
                  }
                  className="rounded-[10px]"
                >
                  <CheckCircle2 aria-hidden="true" className="size-5" />
                  Verify mobile number
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  disabled={busy || (!codeExpired && cooldown > 0)}
                  className="rounded-[10px]"
                  onClick={() =>
                    void sendCode(resendPhoneTarget, {isResend: true})
                  }
                >
                  <RefreshCw aria-hidden="true" className="size-4" />
                  {codeExpired
                    ? "Request a new verification code"
                    : cooldown > 0
                      ? `Resend available in ${cooldown}s`
                      : "Resend verification code"}
                </Button>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    fullWidth
                    disabled={busy}
                    className="rounded-[10px]"
                    onClick={switchToNumberEntry}
                  >
                    Use another number
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    fullWidth
                    disabled={busy}
                    className="rounded-[10px]"
                    onClick={requestDismiss}
                  >
                    Verify later
                  </Button>
                </div>
              </div>
            </form>
          ) : (
            <div className="grid gap-2.5">
              <Button
                type="button"
                fullWidth
                loading={state === "SENDING"}
                loadingLabel="Sending verification code"
                disabled={busy}
                className="rounded-[10px]"
                onClick={() => void sendCode()}
              >
                Send verification code
              </Button>

              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={busy}
                className="rounded-[10px]"
                onClick={switchToNumberEntry}
              >
                Use another number
              </Button>

              <Button
                type="button"
                variant="ghost"
                fullWidth
                disabled={busy}
                className="rounded-[10px]"
                onClick={requestDismiss}
              >
                Verify later
              </Button>
            </div>
          )}

          {message ? (
            <AuthStatus
              tone={state === "VERIFIED" ? "success" : "info"}
              message={message}
            />
          ) : null}

          {error ? <AuthStatus tone="error" message={error} /> : null}

          <div className="flex items-start gap-2.5 rounded-xl border border-primary/15 bg-secondary px-4 py-3">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-primary-strong"
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Verified through Firebase Authentication for booking updates and
              account security.
            </p>
          </div>

          <div ref={recaptchaContainerRef} aria-hidden="true" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function maskPhone(value: string): string {
  const normalized = normalizePhilippineMobile(value);
  if (!normalized) {
    return "your mobile number";
  }

  const local = normalized.slice(3);
  return `+63 ${local.slice(0, 3)} \u2022\u2022\u2022 \u2022\u2022${local.slice(-2)}`;
}

function isCustomerSessionExpired(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "reason" in error &&
    error.reason === "session_expired"
  );
}

function customerLoginDestination(returnTo: string): string {
  const parameters = new URLSearchParams({
    next: returnTo,
  });

  return `/login?${parameters.toString()}`;
}

function formatCountdown(seconds: number): string {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

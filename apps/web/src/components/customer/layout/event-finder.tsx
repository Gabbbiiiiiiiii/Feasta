"use client";

import {
  ArrowRight,
  CalendarDays,
  Check,
  MapPin,
  PartyPopper,
  Search,
  Wallet,
} from "lucide-react";
import {useRouter} from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {EventVenueInput} from "@/components/landing/event-venue-input";
import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";

import {
  MAX_EVENT_GUESTS,
  manilaDateValue,
  parseCustomerPlanningContext,
  MIN_PLANNING_BUDGET,
  MAX_PLANNING_BUDGET,
} from "@/lib/customer/planning/event-planning-context";
import type {ServiceCategoryOption} from "@/lib/service-categories/service-category-types";
import type {ActiveOccasionOption} from "@/lib/customer/planning/active-occasion-options-service";
import {
  parseProviderDiscoveryFilters,
  providerDiscoveryHref,
} from "@/lib/customer/providers/provider-query";
import {markCustomerNavigationPending} from "@/lib/customer/navigation/customer-navigation-pending";

const controlClass =
  "h-12 min-h-12 min-w-0 w-full rounded-xl border border-feasta-border-soft bg-feasta-canvas px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20";

const budgetControlClass =
  "h-11 min-h-11 w-full min-w-0 rounded-xl border border-feasta-border-soft bg-feasta-canvas px-3 py-2 text-sm font-medium text-primary-strong placeholder:text-feasta-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20";

const fieldErrorClass = "mt-1.5 block text-xs font-medium text-destructive";

function formatBudgetDisplay(digits: string): string {
  if (!digits) return "";
  const amount = Number(digits);
  if (!Number.isSafeInteger(amount)) return digits;
  return amount.toLocaleString("en-PH");
}

function parseBudgetDigits(raw: string): string {
  return raw.replace(/\D/gu, "").slice(0, 7);
}

function guestCountValidationMessage(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  const guests = Number(value);
  if (
    !/^\d{1,5}$/u.test(value) ||
    !Number.isSafeInteger(guests) ||
    guests < 1 ||
    guests > MAX_EVENT_GUESTS
  ) {
    return `Enter a whole number from 1 to ${MAX_EVENT_GUESTS.toLocaleString("en-PH")}.`;
  }
  return "";
}

function budgetAmountValidationMessage(digits: string): string {
  if (!digits) return "";
  if (!/^\d{1,7}$/u.test(digits)) {
    return "Enter a whole peso amount using digits only.";
  }
  const amount = Number(digits);
  if (!Number.isSafeInteger(amount)) {
    return "Enter a whole peso amount using digits only.";
  }
  if (amount < MIN_PLANNING_BUDGET) {
    return `Amount entered is lower than the allowed budget (₱${MIN_PLANNING_BUDGET.toLocaleString("en-PH")}).`;
  }
  if (amount > MAX_PLANNING_BUDGET) {
    return `Enter a budget of ₱${MAX_PLANNING_BUDGET.toLocaleString("en-PH")} or less.`;
  }
  return "";
}

function budgetRangeValidationMessage(minDigits: string, maxDigits: string): string {
  if (!minDigits || !maxDigits) return "";
  const minimum = Number(minDigits);
  const maximum = Number(maxDigits);
  if (
    Number.isSafeInteger(minimum) &&
    Number.isSafeInteger(maximum) &&
    maximum < minimum
  ) {
    return "Maximum budget must be at least the starting budget.";
  }
  return "";
}

function FinderSection({
  number,
  title,
  description,
  icon,
  children,
}: {
  number: number;
  title: string;
  description: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className={[
        "grid min-w-0 content-start gap-2 border-t border-feasta-divider py-3 sm:py-4 lg:py-3",
        number === 1 ? "lg:col-span-5" :
        number === 2 ? "lg:col-span-7" :
        number === 3 ? "lg:col-span-7" :
        number === 4 ? "lg:col-span-5" :
        "lg:col-span-9",
      ].join(" ")}
      aria-labelledby={`event-finder-section-${number}`}
    >
      <div className="flex items-start gap-2 lg:items-center">
        <div
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-strong lg:hidden"
          aria-hidden="true"
        >
          {icon}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary lg:sr-only">
            Step {number}
          </p>

          <h3
            id={`event-finder-section-${number}`}
            className="mt-0.5 break-words text-sm font-extrabold tracking-tight text-foreground sm:text-base lg:mt-0 lg:text-xs"
          >
            {title}
          </h3>

          <p className="mt-0.5 line-clamp-3 text-xs leading-5 text-feasta-text-secondary sm:line-clamp-none lg:hidden">
            {description}
          </p>
        </div>
      </div>

      <div className="min-w-0 max-w-full sm:pl-[3.25rem] lg:pl-0">
        {children}
      </div>
    </section>
  );
}

export function EventFinder({
  query,
  onFind,
  serviceCategoryOptions = [],
  occasionOptions = [],
}: {
  query: string;
  onFind: () => void;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  occasionOptions?: readonly ActiveOccasionOption[];
}) {
  const router = useRouter();
  const [navigating, setNavigating] = useState(false);
  const parameters = new URLSearchParams(query);

  const planning = parseCustomerPlanningContext(
    Object.fromEntries(parameters),
    "",
  );

  const availableCodes = serviceCategoryOptions.map(
    (option) => option.code,
  );

  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    const selected = (parameters.get("categories") ?? "").split(",");
    const multiple = availableCodes.filter((code) =>
      selected.includes(code),
    );

    if (multiple.length > 0) return multiple;

    const single = parameters.get("category");

    return single && availableCodes.includes(single)
      ? [single]
      : availableCodes;
  });

  const allSelected =
    availableCodes.length > 0 && selectedCategories.length === availableCodes.length;

  const category =
    selectedCategories.length === 0
      ? "none"
      : allSelected
        ? "all"
        : selectedCategories.length === 1
          ? selectedCategories[0]
          : "all";

  const categoriesValue =
    selectedCategories.length > 1 && !allSelected
      ? selectedCategories.join(",")
      : "";

  const [eventDate, setEventDate] = useState(
    planning?.eventDate ?? "",
  );
  const [guestCount, setGuestCount] = useState(
    planning?.guestCount ? String(planning.guestCount) : "",
  );
  const [budgetMinDigits, setBudgetMinDigits] = useState(
    planning?.budgetMin !== undefined ? String(planning.budgetMin) : "",
  );
  const [budgetMaxDigits, setBudgetMaxDigits] = useState(
    planning?.budgetMax !== undefined ? String(planning.budgetMax) : "",
  );
  const [guestError, setGuestError] = useState("");
  const [budgetMinError, setBudgetMinError] = useState("");
  const [budgetMaxError, setBudgetMaxError] = useState("");

  const dateInput = useRef<HTMLInputElement>(null);
  const guestInput = useRef<HTMLInputElement>(null);
  const budgetMinInput = useRef<HTMLInputElement>(null);
  const budgetMaxInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (dateInput.current) {
      dateInput.current.min = manilaDateValue();
    }
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (category === "none") return;

    const nextGuestError = guestCountValidationMessage(guestCount);
    const nextBudgetMinError = budgetAmountValidationMessage(budgetMinDigits);
    const nextBudgetMaxError =
      budgetAmountValidationMessage(budgetMaxDigits) ||
      budgetRangeValidationMessage(budgetMinDigits, budgetMaxDigits);

    setGuestError(nextGuestError);
    setBudgetMinError(nextBudgetMinError);
    setBudgetMaxError(nextBudgetMaxError);

    guestInput.current?.setCustomValidity(nextGuestError);
    budgetMinInput.current?.setCustomValidity(nextBudgetMinError);
    budgetMaxInput.current?.setCustomValidity(nextBudgetMaxError);

    if (dateInput.current) {
      dateInput.current.min = manilaDateValue();
    }

    if (!event.currentTarget.reportValidity()) {
      if (nextGuestError) guestInput.current?.focus();
      else if (nextBudgetMinError) budgetMinInput.current?.focus();
      else if (nextBudgetMaxError) budgetMaxInput.current?.focus();
      return;
    }

    const next = new URLSearchParams(query);
    next.delete("categories");

    const selectedType = serviceCategoryOptions.find((option) => option.code === category)?.serviceType;
    if (selectedCategories.length !== 1 ||
      (selectedType && next.has("service") && next.get("service") !== selectedType)) {
      next.delete("service");
    }

    for (const name of Array.from(next.keys())) {
      if (name.startsWith("eventVenue")) {
        next.delete(name);
      }
    }

    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string") {
        next.set(name, value);
      }
    }

    const filters = parseProviderDiscoveryFilters(
      Object.fromEntries(next),
    );

    setNavigating(true);
    markCustomerNavigationPending();
    router.push(providerDiscoveryHref(filters));
    onFind();
  }

  return (
    <form
      action="/customer/providers"
      method="get"
      aria-label="Event Finder"
      onSubmit={submit}
      className="mx-auto grid w-full min-w-0 max-w-full gap-x-5 overflow-x-clip rounded-[20px] border border-feasta-border-soft bg-white px-3 pb-4 pt-3.5 shadow-[0_12px_32px_rgba(4,53,39,0.07)] sm:rounded-[24px] sm:px-6 sm:pt-4 lg:grid-cols-12 lg:px-6 lg:py-4"
    >
      <div className="mb-2 flex flex-wrap items-center gap-3 sm:mb-3 lg:col-span-12 lg:mb-0">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-white shadow-brand-soft"
          aria-hidden="true"
        >
          <PartyPopper className="size-5" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary-strong lg:hidden">
            Your celebration starts here
          </p>

          <h2 className="text-lg font-extrabold tracking-tight text-foreground lg:text-base">
            Plan your event
          </h2>

          <p className="mt-1 text-xs text-feasta-text-secondary lg:hidden">
            Tell us what you have in mind and explore providers
            for your celebration.
          </p>
        </div>
      </div>

      <FinderSection
        number={1}
        title="What are you celebrating?"
        description="Start with your occasion and expected number of guests."
        icon={<PartyPopper className="size-5" />}
      >
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label
              htmlFor="event-finder-type"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Event type
            </label>

            <Select
              id="event-finder-type"
              name="eventType"
              defaultValue={occasionOptions.some((option) => option.id === planning?.eventType) ? planning!.eventType : ""}
              className={controlClass}
            >
              <option value="">Choose your occasion</option>

              {occasionOptions.map((occasion) => (
                <option key={occasion.id} value={occasion.id}>
                  {occasion.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="event-finder-guests"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Number of guests
            </label>

            <input
              id="event-finder-guests"
              ref={guestInput}
              name="guestCount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={guestCount}
              placeholder="e.g. 100"
              aria-invalid={guestError ? true : undefined}
              aria-describedby={guestError ? "event-finder-guests-error" : undefined}
              onChange={(event) => {
                const next = event.currentTarget.value.replace(/\D/gu, "").slice(0, 5);
                setGuestCount(next);
                const message = guestCountValidationMessage(next);
                setGuestError(message);
                event.currentTarget.setCustomValidity(message);
              }}
              className={controlClass}
            />
            {guestError ? (
              <p id="event-finder-guests-error" role="alert" className={fieldErrorClass}>
                {guestError}
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-feasta-text-secondary">
                Whole number from 1 to {MAX_EVENT_GUESTS.toLocaleString("en-PH")}.
              </p>
            )}
          </div>
        </div>
      </FinderSection>

      <FinderSection
        number={2}
        title="Where is your event?"
        description="Choose a Google Maps location or pin the venue on the map."
        icon={<MapPin className="size-5" />}
      >
        <EventVenueInput
          initialVenue={planning?.eventVenue}
          placeholder="Enter where your event will take place"
          enableMap
          compactMapAction
        />
      </FinderSection>

      <FinderSection
        number={3}
        title="Event schedule"
        description="Share your event date and preferred start and end time."
        icon={<CalendarDays className="size-5" />}
      >
        <div className="grid min-w-0 gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <label
              htmlFor="event-finder-date"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Event Date
            </label>

            <PhilippineDateInput
              id="event-finder-date"
              ref={dateInput}
              name="eventDate"
              value={eventDate}
              onChange={(event) => setEventDate(event.target.value)}
              aria-describedby="event-finder-planning-hint"
              placeholder="Select event date"
              visibleText
              displayClassName="left-4 right-12 text-sm font-semibold"
              className={controlClass}
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="event-finder-start"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Start time
            </label>

            <input
              id="event-finder-start"
              name="eventTime"
              type="time"
              defaultValue={parameters.get("eventTime") ?? ""}
              className={controlClass}
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="event-finder-end"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              End time
            </label>

            <input
              id="event-finder-end"
              name="eventEndTime"
              type="time"
              defaultValue={parameters.get("eventEndTime") ?? ""}
              className={controlClass}
            />
          </div>
        </div>

        <p
          id="event-finder-planning-hint"
          className="mt-2 text-xs leading-5 text-feasta-text-secondary"
        >
          Provider availability requires a valid date, time
          range, and guest count.
        </p>
      </FinderSection>

      <FinderSection
        number={4}
        title="Budget range"
        description="Enter your preferred range from ₱1,000 to ₱1,000,000. Best Fit uses your maximum as the spending limit. For example, you might plan around ₱65,500 for a 100-guest birthday with catering, photography, and videography."
        icon={<Wallet className="size-5" />}
      >
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label
              htmlFor="event-finder-budget-min"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Starting budget (&#8369;)
            </label>

            <input type="hidden" name="budgetMin" value={budgetMinDigits} />
            <input
              id="event-finder-budget-min"
              ref={budgetMinInput}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={formatBudgetDisplay(budgetMinDigits)}
              placeholder={`e.g. ${MIN_PLANNING_BUDGET.toLocaleString("en-PH")}`}
              aria-invalid={budgetMinError ? true : undefined}
              aria-describedby={budgetMinError ? "event-finder-budget-min-error" : "event-finder-budget-hint"}
              onChange={(event) => {
                const next = parseBudgetDigits(event.currentTarget.value);
                setBudgetMinDigits(next);
                const minMessage = budgetAmountValidationMessage(next);
                const maxMessage =
                  budgetAmountValidationMessage(budgetMaxDigits) ||
                  budgetRangeValidationMessage(next, budgetMaxDigits);
                setBudgetMinError(minMessage);
                setBudgetMaxError(maxMessage);
                event.currentTarget.setCustomValidity(minMessage);
                budgetMaxInput.current?.setCustomValidity(maxMessage);
              }}
              className={budgetControlClass}
            />
            {budgetMinError ? (
              <p id="event-finder-budget-min-error" role="alert" className={fieldErrorClass}>
                {budgetMinError}
              </p>
            ) : null}
          </div>

          <div className="min-w-0">
            <label
              htmlFor="event-finder-budget-max"
              className="mb-2 block text-xs font-bold text-feasta-text-secondary"
            >
              Maximum budget (&#8369;)
            </label>

            <input type="hidden" name="budgetMax" value={budgetMaxDigits} />
            <input
              id="event-finder-budget-max"
              ref={budgetMaxInput}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={formatBudgetDisplay(budgetMaxDigits)}
              placeholder={`e.g. ${MAX_PLANNING_BUDGET.toLocaleString("en-PH")}`}
              aria-invalid={budgetMaxError ? true : undefined}
              aria-describedby={budgetMaxError ? "event-finder-budget-max-error" : "event-finder-budget-hint"}
              onChange={(event) => {
                const next = parseBudgetDigits(event.currentTarget.value);
                setBudgetMaxDigits(next);
                const minMessage = budgetAmountValidationMessage(budgetMinDigits);
                const maxMessage =
                  budgetAmountValidationMessage(next) ||
                  budgetRangeValidationMessage(budgetMinDigits, next);
                setBudgetMinError(minMessage);
                setBudgetMaxError(maxMessage);
                budgetMinInput.current?.setCustomValidity(minMessage);
                event.currentTarget.setCustomValidity(maxMessage);
              }}
              className={budgetControlClass}
            />
            {budgetMaxError ? (
              <p id="event-finder-budget-max-error" role="alert" className={fieldErrorClass}>
                {budgetMaxError}
              </p>
            ) : null}
          </div>
        </div>
        <p id="event-finder-budget-hint" className="mt-2 text-[11px] leading-4 text-feasta-text-secondary">
          Enter whole pesos from ₱{MIN_PLANNING_BUDGET.toLocaleString("en-PH")} to ₱{MAX_PLANNING_BUDGET.toLocaleString("en-PH")}. Amounts are formatted as you type.
        </p>

      </FinderSection>

      <FinderSection
        number={5}
        title="Services needed"
        description="Choose any combination of services to explore matching providers."
        icon={<Check className="size-5" />}
      >
                <input
          type="hidden"
          name="category"
          value={category === "none" ? "" : category}
        />
        {categoriesValue ? (
          <input
            type="hidden"
            name="categories"
            value={categoriesValue}
          />
        ) : null}

        <fieldset className="w-full min-w-0 max-w-full">
            <legend className="sr-only">
              Choose service category
            </legend>

            <div className="flex w-full min-w-0 max-w-full flex-wrap gap-2">
              <label
                className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-within:ring-2 focus-within:ring-primary/25 ${
                  allSelected
                    ? "border-primary/40 bg-primary-tint text-primary-strong"
                    : "border-feasta-border-soft bg-white text-foreground hover:border-primary/25 hover:bg-primary-tint/40"
                }`}
              >
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => setSelectedCategories(allSelected ? [] : availableCodes)}
                  className="size-4 shrink-0 accent-primary"
                />
                <span>Select All</span>
              </label>
              {serviceCategoryOptions.map((option) => (
                <label
                  key={option.code}
                  className={`flex min-h-9 max-w-full cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-within:ring-2 focus-within:ring-primary/25 ${
                    selectedCategories.includes(option.code)
                      ? "border-primary/40 bg-primary-tint text-primary-strong"
                      : "border-feasta-border-soft bg-white text-foreground hover:border-primary/25 hover:bg-primary-tint/40"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedCategories.includes(option.code)}
                    onChange={() => setSelectedCategories((current) =>
                      current.includes(option.code)
                        ? current.filter((code) => code !== option.code)
                        : availableCodes.filter((code) =>
                            current.includes(code) || code === option.code,
                          ),
                    )}
                    className="size-4 shrink-0 accent-primary"
                  />

                  <span className="min-w-0 break-words">{option.name}</span>
                </label>
              ))}
            </div>

            <p className="sr-only">
              Choose any combination of service categories,
              or Select All.
              Search results match at least one selected category.
            </p>
            {category === "none" ? (
              <p role="status" className="mt-1 text-xs font-medium text-amber-700">
                Select at least one service before searching.
              </p>
            ) : null}
        </fieldset>

      </FinderSection>

      <div className="border-t border-feasta-divider pt-4 sm:pl-[3.25rem] lg:col-span-3 lg:flex lg:items-end lg:pl-0 lg:pt-3">
        <Button
          type="submit"
          aria-label="Find Services"
          loading={navigating}
          loadingLabel="Finding services…"
          disabled={category === "none" || (!allSelected && (selectedCategories.length > 30 || categoriesValue.length > 1024))}
          className="flex h-12 min-h-12 w-full max-w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold shadow-brand-soft sm:h-14 sm:px-5"
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 truncate sm:whitespace-normal">Find matching services</span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Button>
      </div>
    </form>
  );
}

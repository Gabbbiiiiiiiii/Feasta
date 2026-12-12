import Link from 'next/link';
import {ArrowRight, CalendarCheck, Check, Info} from 'lucide-react';
import {getCustomerEventJourney} from '@/lib/customer/bookings/customer-event-journey-service';
import type {EventJourney} from '@/lib/customer/bookings/customer-event-journey';
import {EventJourneyRefresh} from './event-journey-refresh';

const JOURNEY_STEPS = [
  {label: 'Accepted', shortLabel: 'Accepted'},
  {label: 'Confirmed', shortLabel: 'Confirmed'},
  {label: 'Preparation', shortLabel: 'Prep'},
  {label: 'Event day', shortLabel: 'Event'},
] as const;

export async function MarketplaceActiveEventStrip() {
  const journey = await getCustomerEventJourney().catch(() => null);
  return <><EventJourneyRefresh />{journey ? <EventJourneyBanner journey={journey} /> : null}</>;
}

export function EventJourneyBanner({journey}: {journey: EventJourney}) {
  const href = `/customer/bookings/${encodeURIComponent(journey.id)}`;
  return (
    <section
      aria-labelledby="event-journey-title"
      className="min-w-0 rounded-2xl border border-feasta-border-strong bg-white p-3.5 shadow-[0_5px_20px_rgba(0,75,59,0.06)] sm:rounded-3xl sm:p-5"
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-primary sm:gap-2 sm:text-xs">
            <CalendarCheck aria-hidden="true" className="size-3.5 shrink-0 sm:size-4" />
            {journey.bannerTitle ?? 'Your upcoming event'}
          </p>
          <h2
            id="event-journey-title"
            className="mt-1 break-words text-lg font-bold leading-tight text-primary-strong sm:text-xl"
          >
            {journey.title}
          </h2>
          <p className="mt-1 break-words text-xs leading-5 text-feasta-text-secondary sm:text-sm">
            {journey.when} · {journey.location}
          </p>
          <p className="mt-0.5 break-words text-[11px] text-feasta-text-secondary sm:text-xs">
            {journey.providers}
          </p>
        </div>
        <span className="max-w-[38%] shrink-0 break-words rounded-full bg-primary-tint px-2.5 py-1 text-center text-[11px] font-bold leading-4 text-primary sm:max-w-[40%] sm:px-3 sm:py-1.5 sm:text-xs">
          {journey.status}
        </span>
      </div>

      <div className="mt-3 border-t border-feasta-border-strong pt-2.5 sm:mt-2 sm:pt-1">
        <h3 className="text-sm font-bold text-primary-strong">Event journey</h3>
        <ol
          aria-label={`Event journey: ${journey.status}`}
          className="mt-2 grid grid-cols-4 gap-1"
        >
          {JOURNEY_STEPS.map((step, index) => (
            <li
              key={step.label}
              aria-current={index === journey.stage ? 'step' : undefined}
              className="relative min-w-0 text-center"
            >
              <div
                aria-hidden="true"
                className={`absolute top-2.5 h-0.5 motion-safe:transition-colors sm:top-3 sm:h-1 ${
                  index === 0
                    ? 'left-1/2 right-0'
                    : index === JOURNEY_STEPS.length - 1
                      ? 'left-0 right-1/2'
                      : 'left-0 right-0'
                } ${index <= journey.stage ? 'bg-primary' : 'bg-feasta-border-strong'}`}
              />
              <span
                className={`relative mx-auto grid size-5 place-items-center rounded-full border-2 ring-2 ring-white motion-safe:transition-colors sm:size-7 sm:border-[3px] sm:ring-4 ${
                  index <= journey.stage
                    ? 'border-primary bg-primary text-white'
                    : 'border-feasta-border-strong bg-white'
                }`}
              >
                {index <= journey.stage ? (
                  <Check aria-hidden="true" className="size-3 sm:size-4" />
                ) : null}
              </span>
              <span
                title={step.label}
                className={`relative mt-1 block px-0.5 text-[10px] leading-3 sm:mt-0.5 sm:text-xs sm:leading-4 ${
                  index <= journey.stage
                    ? 'font-bold text-primary-strong'
                    : 'text-feasta-text-secondary'
                }`}
              >
                <span className="sm:hidden">{step.shortLabel}</span>
                <span className="hidden sm:inline">{step.label}</span>
                <span className="sr-only">
                  {index <= journey.stage ? ', reached' : ', upcoming'}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-primary-tint px-3 py-2.5 sm:mt-2 sm:items-center sm:px-4 sm:py-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold leading-4 tracking-wide text-feasta-text-secondary sm:text-xs">
            CURRENT REFUND-POLICY STAGE
          </p>
          <p className="mt-0.5 break-words text-sm font-bold leading-5 text-primary-strong sm:text-lg sm:leading-6">
            {journey.policyStage}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-feasta-text-secondary sm:line-clamp-none sm:text-xs sm:leading-4">
            The rate applies to eligible payments. Your actual refund is calculated when you request cancellation.
          </p>
          {journey.rate === null ? (
            <Link
              className="mt-1 inline-flex min-h-10 items-center text-xs font-bold text-primary underline focus-visible:outline-2 sm:min-h-0 sm:py-1"
              href={href}
            >
              View policies
            </Link>
          ) : null}
        </div>
        {journey.rate !== null ? (
          <div className="shrink-0 border-l border-feasta-border-strong pl-3 text-center sm:pl-4">
            <p className="text-2xl font-bold leading-none text-primary sm:text-4xl">
              {journey.rate}
            </p>
            <p className="mt-0.5 text-[10px] text-feasta-text-secondary sm:text-xs">
              Policy rate
            </p>
          </div>
        ) : null}
      </div>

      <footer className="mt-3 flex flex-col gap-2 border-t border-feasta-border-strong pt-2.5 sm:mt-2 sm:flex-row sm:items-center sm:justify-between sm:pt-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <p className="hidden items-center gap-2 text-xs text-feasta-text-secondary sm:flex">
            <Info aria-hidden="true" className="size-4 shrink-0" />
            Your event updates at a glance.
          </p>
          {journey.others ? (
            <Link
              href="/customer/bookings"
              className="inline-flex min-h-10 items-center text-xs font-bold text-primary underline sm:min-h-0 sm:py-1"
            >
              View other bookings
            </Link>
          ) : null}
        </div>
        <Link
          href={href}
          className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-11 sm:w-auto"
        >
          View booking details
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </footer>
    </section>
  );
}

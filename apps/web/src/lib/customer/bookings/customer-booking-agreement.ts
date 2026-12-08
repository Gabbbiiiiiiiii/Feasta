"use client";

import {
  httpsCallable,
} from "firebase/functions";

import {
  auth,
  functions,
  initializeBrowserAppCheck,
} from "@/lib/firebase/client";

import type {
  SubmitBookingRequestInput,
} from "./customer-booking-submission-client";

export type BookingAgreementDisclosure = {
  schemaVersion: 1;
  timingSchemaVersion: 3;

  agreementKey: string;

  providerId: string;
  providerName: string;

  serviceNames: string[];
  serviceTierLabel: string | null;

  eventStartAt: string;

  depositEligibilityCutoffAt: string | null;
  remainingBalanceDueAt: string;
  hardPaymentDeadlineAt: string;
  preparationStartsAt: string;

  grossAmountInCentavos: number;

  serviceSubtotalInCentavos?: number;
  platformFeeInCentavos?: number;
  platformCommissionRateBps?: number;

  requiredUpfrontAmountInCentavos:
    number;

  remainingBalanceInCentavos:
    number;

  depositEligible: boolean;

  eligibilityReason?: string;

  paymentDefaultAllocation:
    | null
    | {
        customerDefaultRefundAmountInCentavos:
          number;

        providerReservationCompAmountInCentavos:
          number;

        feastaCancellationFeeAmountInCentavos:
          number;
      };
};

export type BookingAgreementAcknowledgement =
  {
    providerId: string;
    agreementKey: string;
  };

const DISCLOSURE_FIELDS =
  new Set([
    "schemaVersion",
    "timingSchemaVersion",
    "agreementKey",

    "providerId",
    "providerName",

    "serviceNames",
    "serviceTierLabel",

    "eventStartAt",

    "depositEligibilityCutoffAt",
    "remainingBalanceDueAt",
    "hardPaymentDeadlineAt",
    "preparationStartsAt",

    "grossAmountInCentavos",
    "serviceSubtotalInCentavos",
    "platformFeeInCentavos",
    "platformCommissionRateBps",
    "requiredUpfrontAmountInCentavos",
    "remainingBalanceInCentavos",

    "depositEligible",
    "eligibilityReason",

    "paymentDefaultAllocation",
  ]);

export async function getCustomerBookingPaymentAgreements(
  input:
    SubmitBookingRequestInput,
): Promise<
  BookingAgreementDisclosure[]
> {
  await auth.authStateReady();

  if (!auth.currentUser) {
    throw new Error(
      "Sign in to review your booking agreement.",
    );
  }

  initializeBrowserAppCheck();

  const callable =
    httpsCallable<
      SubmitBookingRequestInput,
      {agreements: unknown}
    >(
      functions,
      "getBookingPaymentAgreementDisclosures",
      {
        timeout: 30_000,
      },
    );

  return parseBookingPaymentAgreements(
    (
      await callable(input)
    ).data.agreements,
  );
}

export function parseBookingPaymentAgreements(
  value: unknown,
): BookingAgreementDisclosure[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 21
  ) {
    throw new Error(
      "Booking agreement is unavailable.",
    );
  }

  const seen =
    new Set<string>();

  return value.map(
    (item) => {
      if (
        !item ||
        typeof item !== "object" ||
        Array.isArray(item) ||
        item.schemaVersion !== 1 ||
        item.timingSchemaVersion !==
          3 ||
        !/^[a-f0-9]{64}$/u.test(
          item.agreementKey,
        ) ||
        typeof item.providerId !==
          "string" ||
        seen.has(
          item.providerId,
        ) ||
        typeof item.providerName !==
          "string" ||
        typeof item.depositEligible !==
          "boolean"
      ) {
        throw new Error(
          "Booking agreement is invalid.",
        );
      }

      if (
        Object.keys(item).some(
          (key) =>
            !DISCLOSURE_FIELDS.has(
              key,
            ),
        )
      ) {
        throw new Error(
          "Booking agreement contains unexpected data.",
        );
      }

      if (
        !Array.isArray(
          item.serviceNames,
        ) ||
        item.serviceNames.length <
          1 ||
        item.serviceNames.length >
          32 ||
        item.serviceNames.some(
          (name: unknown) =>
            typeof name !==
              "string" ||
            name.trim().length <
              1 ||
            name.length > 200,
        )
      ) {
        throw new Error(
          "Booking agreement services are invalid.",
        );
      }

      if (
        item.serviceTierLabel !==
          null &&
        (typeof item.serviceTierLabel !==
          "string" ||
          item.serviceTierLabel
            .trim()
            .length < 1 ||
          item.serviceTierLabel
            .length > 200)
      ) {
        throw new Error(
          "Booking agreement service level is invalid.",
        );
      }

      seen.add(
        item.providerId,
      );

      for (const field of [
        "grossAmountInCentavos",
        "requiredUpfrontAmountInCentavos",
        "remainingBalanceInCentavos",
      ]) {
        if (
          !Number.isSafeInteger(
            item[field],
          ) ||
          item[field] < 0
        ) {
          throw new Error(
            "Booking agreement amounts are invalid.",
          );
        }
      }

      if (
        item.requiredUpfrontAmountInCentavos +
          item.remainingBalanceInCentavos !==
        item.grossAmountInCentavos
      ) {
        throw new Error(
          "Booking agreement totals are invalid.",
        );
      }

      const hasFeeBreakdown =
        item.serviceSubtotalInCentavos !== undefined ||
        item.platformFeeInCentavos !== undefined ||
        item.platformCommissionRateBps !== undefined;

      if (hasFeeBreakdown) {
        if (
          !Number.isSafeInteger(item.serviceSubtotalInCentavos) ||
          item.serviceSubtotalInCentavos <= 0 ||
          !Number.isSafeInteger(item.platformFeeInCentavos) ||
          item.platformFeeInCentavos < 0 ||
          !Number.isSafeInteger(item.platformCommissionRateBps) ||
          item.platformCommissionRateBps <= 0 ||
          item.platformCommissionRateBps > 10_000 ||
          item.serviceSubtotalInCentavos + item.platformFeeInCentavos !==
            item.grossAmountInCentavos
        ) {
          throw new Error(
            "Booking agreement fee breakdown is invalid.",
          );
        }
      }

      const event =
        Date.parse(
          item.eventStartAt,
        );

      if (
        !Number.isFinite(event) ||
        (item.depositEligibilityCutoffAt !== null &&
          item.depositEligibilityCutoffAt !== undefined &&
          Date.parse(
            item.depositEligibilityCutoffAt,
          ) !==
            event -
              72 *
                3_600_000)
      ) {
        throw new Error(
          "Booking agreement timing is invalid.",
        );
      }

      for (
        const [
          field,
          hours,
        ] of [
          [
            "remainingBalanceDueAt",
            48,
          ],
          [
            "hardPaymentDeadlineAt",
            24,
          ],
          [
            "preparationStartsAt",
            24,
          ],
        ] as const
      ) {
        if (
          Date.parse(
            item[field],
          ) !==
            event -
              hours *
                3_600_000
        ) {
          throw new Error(
            "Booking agreement timing is invalid.",
          );
        }
      }

      const allocation =
        item.paymentDefaultAllocation;

      if (
        item.depositEligible
      ) {
        if (
          item.requiredUpfrontAmountInCentavos >=
            item.grossAmountInCentavos ||
          item.remainingBalanceInCentavos <= 0
        ) {
          throw new Error(
            "Booking agreement payment terms are invalid.",
          );
        }

        if (allocation !== null) {
          const deposit =
            item.requiredUpfrontAmountInCentavos;

          const depositBasis = BigInt(deposit);

          const expectedCustomerRefund = Number(
            (depositBasis * BigInt(7000)) / BigInt(10000),
          );

          const expectedProviderCompensation = Number(
            (depositBasis * BigInt(2000)) / BigInt(10000),
          );

          if (
            !allocation ||
            allocation.customerDefaultRefundAmountInCentavos !==
              expectedCustomerRefund ||
            allocation.providerReservationCompAmountInCentavos !==
              expectedProviderCompensation ||
            allocation.feastaCancellationFeeAmountInCentavos !==
              deposit -
                allocation.customerDefaultRefundAmountInCentavos -
                allocation.providerReservationCompAmountInCentavos
          ) {
            throw new Error(
              "Booking agreement allocation is invalid.",
            );
          }
        }
      } else if (
        allocation !== null ||
        item.remainingBalanceInCentavos !==
          0
      ) {
        throw new Error(
          "Booking agreement payment terms are invalid.",
        );
      }

      return item as
        BookingAgreementDisclosure;
    },
  );
}
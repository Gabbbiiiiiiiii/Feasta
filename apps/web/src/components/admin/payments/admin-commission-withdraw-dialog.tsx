"use client";

import {
  AdminWalletWithdrawDialog,
  type AdminWalletWithdrawCopy,
} from "@/components/admin/payments/admin-wallet-withdraw-dialog";
import {requestMockCompanyCommissionWithdrawal} from "@/lib/admin/payments/admin-payment-client";

type AdminCommissionWithdrawDialogProps = {
  open: boolean;
  availableAmountInCentavos: number;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => Promise<void> | void;
};

const SERVICE_FEE_WITHDRAW_COPY: AdminWalletWithdrawCopy = {
  idPrefix: "commission",
  title: "Withdraw FEASTA service fee",
  successTitle: "Service fee withdrawal recorded",
  description:
    "Simulated cash-out for demo use. Destination details are used once and stored only in masked form.",
  successDescription:
    "This was a simulated payout. Available FEASTA service fees were deducted.",
  emptyBalanceError: "There are no available FEASTA service fees to withdraw.",
  exceedsBalanceError:
    "Withdrawal amount cannot exceed available FEASTA service fees.",
  genericFailureError: "The service fee withdrawal could not be completed.",
  withdrawAllAriaLabel: "Withdraw all available FEASTA service fees",
  customAmountAriaLabel: "Custom FEASTA service fee withdrawal amount in pesos",
};

function AdminCommissionWithdrawDialog({
  open,
  availableAmountInCentavos,
  onOpenChange,
  onCompleted,
}: AdminCommissionWithdrawDialogProps) {
  return (
    <AdminWalletWithdrawDialog
      open={open}
      availableAmountInCentavos={availableAmountInCentavos}
      copy={SERVICE_FEE_WITHDRAW_COPY}
      onSubmitWithdrawal={(payload) =>
        requestMockCompanyCommissionWithdrawal(payload)
      }
      onOpenChange={onOpenChange}
      onCompleted={onCompleted}
    />
  );
}

export {AdminCommissionWithdrawDialog};

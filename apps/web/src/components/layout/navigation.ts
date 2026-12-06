import {
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  CircleUserRound,
  ClipboardList,
  CreditCard,
  Crown,
  FileCheck2,
  FolderCog,
  Heart,
  House,
  LayoutDashboard,
  Megaphone,
  MessageSquareText,
  MessageSquareWarning,
  PackageOpen,
  ScrollText,
  Settings2,
  ShieldCheck,
  Star,
  Store,
  Users,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

import type {
  ProviderServiceType,
  ProviderVerificationStatus,
} from "@feasta/shared-types";

import {PUBLIC_PROVIDER_MARKETPLACE_PATH} from "@/lib/customer/providers/provider-route-policy";

export type ShellRole = "customer" | "provider" | "admin";

type NavigationItemBase = {
  label: string;
  icon: LucideIcon;
  section?: string;
};

export type NavigationLinkItem = NavigationItemBase & {
  kind: "link";
  href: string;
  activeRouteAliases?: readonly string[];
  inactiveRoutes?: readonly string[];
};

export type NavigationDisabledItem = NavigationItemBase & {
  kind: "disabled";
  disabledReason: "Coming soon";
};

export type NavigationItem = NavigationLinkItem | NavigationDisabledItem;

export type ProviderNavigationContext =
  | {kind: "identity-limited"}
  | {kind: "no-profile"}
  | {
    kind: "profile";
    providerServiceType: ProviderServiceType;
    verificationStatus: ProviderVerificationStatus;
    isActive: boolean;
    isSuspended: boolean;
    isDeleted: boolean;
  };

export type NavigationGroup = {
  label: string | null;
  items: NavigationItem[];
};

export const roleHome: Record<ShellRole, string> = {
  customer: PUBLIC_PROVIDER_MARKETPLACE_PATH,
  provider: "/provider",
  admin: "/admin",
};

export const roleLabels: Record<ShellRole, string> = {
  customer: "Customer",
  provider: "Provider",
  admin: "Admin",
};

const customerNavigation: readonly NavigationItem[] = [
  {kind: "link", label: "Services", href: PUBLIC_PROVIDER_MARKETPLACE_PATH, icon: Store},
  {kind: "link", label: "Packages", href: "/customer/packages", icon: PackageOpen},
  {kind: "link", label: "Bookings", href: "/customer/bookings", icon: CalendarDays},
  {kind: "link", label: "Favorites", href: "/customer/favorites", icon: Heart},
];

const providerDashboardNavigation: NavigationLinkItem = {
  kind: "link",
  label: "Dashboard",
  href: "/provider",
  icon: House,
};

const providerBookingNavigation: readonly NavigationItem[] = [
  {
    kind: "link",
    section: "Bookings & Schedule",
    label: "Booking Requests",
    href: "/provider/requests",
    icon: ClipboardList,
  },
  {
    kind: "link",
    section: "Bookings & Schedule",
    label: "Special Requests",
    href: "/provider/special-requests",
    icon: ScrollText,
  },
  {
    kind: "link",
    section: "Bookings & Schedule",
    label: "My Bookings",
    href: "/provider/bookings",
    inactiveRoutes: ["/provider/bookings/walk-in"],
    icon: CalendarDays,
  },
  {
    kind: "link",
    section: "Bookings & Schedule",
    label: "Walk-ins",
    href: "/provider/bookings/walk-in",
    icon: Users,
  },
  {
    kind: "link",
    section: "Bookings & Schedule",
    label: "Calendar",
    href: "/provider/calendar",
    activeRouteAliases: ["/provider/availability"],
    icon: CalendarDays,
  },
];

const providerPackageNavigation: NavigationLinkItem = {
  kind: "link",
  section: "My Business",
  label: "Packages & Services",
  href: "/provider/packages",
  icon: PackageOpen,
};

const providerServiceNavigation: NavigationLinkItem = {
  kind: "link",
  section: "My Business",
  label: "Packages & Services",
  href: "/provider/services",
  icon: Store,
};

const providerBusinessNavigation: readonly NavigationItem[] = [
  {
    kind: "link",
    section: "My Business",
    label: "Subscription",
    href: "/provider/subscription",
    activeRouteAliases: ["/provider/subscription/sandbox-checkout"],
    icon: Crown,
  },
  {
    kind: "link",
    section: "My Business",
    label: "Payments",
    href: "/provider/payments",
    activeRouteAliases: ["/provider/tax-profile"],
    icon: WalletCards,
  },
  {
    kind: "link",
    section: "My Business",
    label: "Cancellation & Refund",
    href: "/provider/refund-policy",
    icon: CalendarClock,
  },
  {
    kind: "link",
    section: "My Business",
    label: "Reviews",
    href: "/provider/reviews",
    icon: Star,
  },
  {
    kind: "link",
    section: "My Business",
    label: "Business Profile",
    href: "/provider/business-profile",
    activeRouteAliases: ["/provider/verification", "/provider/status"],
    icon: Building2,
  },
];

const providerVerificationNavigation: NavigationLinkItem = {
  kind: "link",
  section: "Account",
  label: "Verification",
  href: "/provider/verification",
  activeRouteAliases: ["/provider/status"],
  icon: FileCheck2,
};

const providerTaxProfileNavigation: NavigationLinkItem = {
  kind: "link",
  section: "Account",
  label: "Tax Profile",
  href: "/provider/tax-profile",
  icon: FileCheck2,
};

const providerAccountNavigation: NavigationLinkItem = {
  kind: "link",
  section: "Account",
  label: "Settings",
  href: "/provider/account",
  icon: Settings2,
};

const providerRestrictedNavigation: readonly NavigationItem[] = [
  providerVerificationNavigation,
  providerAccountNavigation,
];

const providerLinkedRestrictedNavigation: readonly NavigationItem[] = [
  providerVerificationNavigation,
  providerTaxProfileNavigation,
  providerAccountNavigation,
];

const adminNavigation: readonly NavigationItem[] = [
  {kind: "link", section: "Overview", label: "Dashboard", href: "/admin", icon: LayoutDashboard},
  {kind: "link", section: "Master Data", label: "File Maintenance", href: "/admin/file-maintenance", icon: FolderCog},
  {kind: "link", section: "People", label: "User Management", href: "/admin/users", icon: Users},
  {kind: "link", section: "People", label: "Provider Verification", href: "/admin/providers", icon: ShieldCheck},
  {kind: "link", section: "Transactions", label: "Bookings", href: "/admin/bookings", icon: CalendarDays},
  {kind: "link", section: "Transactions", label: "Payments", href: "/admin/payments", icon: CreditCard},
  {kind: "link", section: "Support", label: "Reviews", href: "/admin/reviews", icon: MessageSquareText},
  {kind: "link", section: "Support", label: "Complaints", href: "/admin/complaints", icon: MessageSquareWarning},
  {kind: "link", section: "Support", label: "Announcements", href: "/admin/announcements", icon: Megaphone},
  {kind: "link", section: "System", label: "Reports", href: "/admin/reports", icon: ChartNoAxesCombined},
  {kind: "link", section: "System", label: "Activity logs", href: "/admin/audit-logs", icon: ScrollText},
  {kind: "link", section: "System", label: "Settings", href: "/admin/settings", icon: Settings2},
];

/** Static navigation for callers without provider context. */
export const roleNavigation: Record<ShellRole, readonly NavigationItem[]> = {
  customer: customerNavigation,
  provider: providerRestrictedNavigation,
  admin: adminNavigation,
};

export function getRoleNavigation(
  role: ShellRole,
  providerContext?: ProviderNavigationContext,
): readonly NavigationItem[] {
  if (role !== "provider") return roleNavigation[role];
  if (providerContext?.kind === "identity-limited") {
    return [
      providerDashboardNavigation,
      providerAccountNavigation,
    ];
  }
  if (!providerContext || providerContext.kind === "no-profile") {
    return roleNavigation.provider;
  }

  const catalogNavigation = getProviderCatalogNavigation(
    providerContext.providerServiceType,
  );

  if (
    providerContext.verificationStatus === "draft" ||
    providerContext.verificationStatus === "resubmission_required"
  ) {
    return [
      ...catalogNavigation,
      providerVerificationNavigation,
      providerTaxProfileNavigation,
      providerAccountNavigation,
    ];
  }

  const operational =
    providerContext.verificationStatus === "approved" &&
    providerContext.isActive &&
    !providerContext.isSuspended &&
    !providerContext.isDeleted;

  if (!operational) {
    return providerLinkedRestrictedNavigation;
  }

  return [
    providerDashboardNavigation,
    ...providerBookingNavigation,
    ...catalogNavigation,
    ...providerBusinessNavigation,
    providerAccountNavigation,
  ];
}

function getProviderCatalogNavigation(
  providerServiceType: ProviderServiceType,
): readonly NavigationItem[] {
  if (providerServiceType === "catering") return [providerPackageNavigation];
  if (providerServiceType === "addon") return [providerServiceNavigation];
  return [{...providerPackageNavigation, activeRouteAliases: ["/provider/services"]}];
}

export function groupNavigationItems(
  navigation: readonly NavigationItem[],
): readonly NavigationGroup[] {
  const groups: NavigationGroup[] = [];

  for (const item of navigation) {
    const sectionLabel = item.section ?? null;
    const currentGroup = groups.at(-1);

    if (!currentGroup || currentGroup.label !== sectionLabel) {
      groups.push({label: sectionLabel, items: [item]});
      continue;
    }

    currentGroup.items.push(item);
  }

  return groups;
}

export const roleActions: Record<
  ShellRole,
  {notificationsHref: string; profileHref: string; announcementsHref?: string}
> = {
  customer: {notificationsHref: "/customer/notifications", profileHref: "/customer/account"},
  provider: {notificationsHref: "/provider/notifications", profileHref: "/provider/account"},
  admin: {
    notificationsHref: "/admin/notifications",
    profileHref: "/admin/account",
    announcementsHref: "/admin/announcements",
  },
};

export const auxiliaryIcons = {Bell, CircleUserRound, Megaphone};

export function isNavigationItemActive(
  pathname: string,
  target: string | NavigationLinkItem,
) {
  const normalizedPathname = pathname.split(/[?#]/u, 1)[0] || "/";
  const routes = typeof target === "string"
    ? [target]
    : [target.href, ...(target.activeRouteAliases ?? [])];

  if (typeof target !== "string" && target.inactiveRoutes?.some((route) =>
    normalizedPathname === route || normalizedPathname.startsWith(`${route}/`))) return false;

  return routes.some((route) => {
    const exactMatch = route.split("/").filter(Boolean).length === 1;
    return normalizedPathname === route ||
      (!exactMatch && normalizedPathname.startsWith(`${route}/`));
  });
}

export const FIRESTORE_COLLECTIONS = {
  users: "users",
  customers: "customers",
  providers: "providers",
  providerVerifications: "providerVerifications",
  providerTaxProfiles: "providerTaxProfiles",
  serviceCategories: "serviceCategories",
  documentCategories: "documentCategories",
  agreementTemplates: "agreementTemplates",
  agreementTypes: "agreementTypes",
  businessDocumentTypes: "businessDocumentTypes",

  packages: "packages",
  menuItems: "menuItems",
  addons: "addons",
  providerDiscounts: "providerDiscounts",

  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
  providerRequestCancellationRequests:
    "providerRequestCancellationRequests",
  providerRequestChangeRequests:
    "providerRequestChangeRequests",
  payments: "payments",

  chatRooms: "chatRooms",
  reviews: "reviews",
  favorites: "favorites",
  notifications: "notifications",

  complaints: "complaints",
  reports: "reports",
  adminReportArchives: "adminReportArchives",
  providerReportArchives: "providerReportArchives",
  adminLogs: "adminLogs",
  announcements: "announcements",

  bookingRecoveryOffers: "bookingRecoveryOffers",
  appSettings: "appSettings",
  providerSubscriptions: "providerSubscriptions",
  providerSubscriptionPayments: "providerSubscriptionPayments",
  companyFinance: "companyFinance",
  companySubscriptionLedgerEntries: "companySubscriptionLedgerEntries",
  companySubscriptionWithdrawals: "companySubscriptionWithdrawals",
} as const;

export const FIRESTORE_SUBCOLLECTIONS = {
  timeline: "timeline",
  messages: "messages",
  refunds: "refunds",
  documents: "documents",
  activity: "activity",
} as const;

export type FirestoreCollectionName =
  (typeof FIRESTORE_COLLECTIONS)[keyof typeof FIRESTORE_COLLECTIONS];

export type FirestoreSubcollectionName =
  (typeof FIRESTORE_SUBCOLLECTIONS)[keyof typeof FIRESTORE_SUBCOLLECTIONS];

/** Live dashboard queue cards. `completed` remains a bookings deep-link filter only. */
export type ProviderDashboardQueueView = "new" | "upcoming" | "payment";
export type ProviderDashboardView = ProviderDashboardQueueView | "completed";
export type ProviderDashboardItem = {
  id: string;
  customer: string;
  event: string;
  packageName: string | null;
  eventAt: string | null;
  eventEndTime?: string | null;
  status: string;
};
export type ProviderDashboardData = {
  summary: Record<ProviderDashboardQueueView, number>;
  upcomingEvents: ProviderDashboardItem[];
  recentRequests: ProviderDashboardItem[];
};

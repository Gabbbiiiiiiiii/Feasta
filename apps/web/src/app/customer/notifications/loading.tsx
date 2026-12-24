export default function CustomerNotificationsLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading notifications"
      className="grid gap-4"
    >
      <span className="sr-only">Loading notifications…</span>
      <div className="h-24 animate-pulse rounded-card border border-border bg-card motion-reduce:animate-none" />
      {Array.from({length: 4}, (_, index) => (
        <div
          key={index}
          className="h-20 animate-pulse rounded-xl border border-border bg-card motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

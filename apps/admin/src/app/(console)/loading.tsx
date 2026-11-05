/**
 * Shown the moment a menu link, a question or a player is tapped, while the server prepares the
 * page: a grey outline of a page, so the tap visibly did something (UX audit M51).
 */
export default function Loading() {
  return (
    <div className="page-skeleton" role="status" aria-label="Loading">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-card" />
      <div className="skeleton skeleton-card" />
    </div>
  );
}

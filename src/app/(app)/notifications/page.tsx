import { requirePage } from "@/lib/auth/session";
import { listMine } from "@/lib/services/notifications";
import { parsePage, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { PaginationControls } from "@/components/pagination-controls";
import { NotificationList } from "@/components/forms/notification-list";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requirePage();
  const { page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const result = await listMine(ctx, { page, pageSize: DEFAULT_PAGE_SIZE });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Notifications</h1>
        <p className="text-sm text-muted-foreground">{result.total} total.</p>
      </div>
      <NotificationList items={result.items} />
      <PaginationControls page={result.page} totalPages={result.totalPages} total={result.total} searchParams={{}} />
    </div>
  );
}

"use client";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/input";

const CURRENT_YEAR = new Date().getUTCFullYear();
const YEAR_RANGE = Array.from({ length: 10 }, (_, i) => CURRENT_YEAR - 8 + i);

/** Navigates to `${basePath}?year=...` on change — used by the annual financial-statement
 * pages, which filter by a single fiscal year rather than a month/range window. */
export function YearPicker({ year, basePath }: { year: number; basePath: string }) {
  const router = useRouter();
  const years = YEAR_RANGE.includes(year) ? YEAR_RANGE : [...YEAR_RANGE, year].sort((a, b) => a - b);
  return (
    <Select
      value={String(year)}
      onChange={(e) => router.push(`${basePath}?year=${e.target.value}`)}
      className="h-9 w-28 text-sm no-print"
      aria-label="Financial year"
    >
      {years.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </Select>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { allocateAssetAction } from "@/app/actions/assetAllocations";
import { naira } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Owner {
  memberId: string;
  sharePercent: number;
}

export function AssetAllocateForm({
  applicationId,
  unitsRequested,
  primaryMemberId,
  primaryMemberLabel,
  availableUnits,
  members,
}: {
  applicationId: string;
  unitsRequested: number;
  primaryMemberId: string;
  primaryMemberLabel: string;
  availableUnits: { id: string; unitLabel: string; sellingPrice: number }[];
  members: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [jointOwnership, setJointOwnership] = useState(false);
  const [coOwners, setCoOwners] = useState<Owner[]>([]);
  const [primaryShare, setPrimaryShare] = useState(100);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggleUnit(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((u) => u !== id) : prev.length < unitsRequested ? [...prev, id] : prev));
  }

  function addCoOwner() {
    setCoOwners((prev) => [...prev, { memberId: "", sharePercent: 0 }]);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (selected.length !== unitsRequested) {
      setError(`Select exactly ${unitsRequested} unit(s).`);
      return;
    }
    const owners = jointOwnership
      ? [{ memberId: primaryMemberId, sharePercent: primaryShare }, ...coOwners.filter((o) => o.memberId)]
      : undefined;
    const fd = new FormData(e.currentTarget);
    const notes = String(fd.get("notes") ?? "");
    startTransition(async () => {
      const result = await allocateAssetAction({
        applicationId,
        unitIds: selected.join(","),
        ownersJson: owners ? JSON.stringify(owners) : undefined,
        notes,
      });
      if (!result.ok) return setError(result.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Allocate unit(s)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <p className="text-sm text-muted-foreground">Select exactly {unitsRequested} available unit(s).</p>
          <div className="space-y-1">
            {availableUnits.map((u) => (
              <label key={u.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.includes(u.id)} onChange={() => toggleUnit(u.id)} />
                {u.unitLabel} — {naira(u.sellingPrice)}
              </label>
            ))}
            {availableUnits.length === 0 && <p className="text-sm text-muted-foreground">No available units for this asset right now.</p>}
          </div>

          <div className="space-y-1">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Input id="notes" name="notes" />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={jointOwnership} onChange={(e) => setJointOwnership(e.target.checked)} />
            Joint ownership (split with co-owner(s))
          </label>

          {jointOwnership && (
            <div className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2 text-sm">
                <span className="w-48 truncate">{primaryMemberLabel} (primary)</span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={primaryShare}
                  onChange={(e) => setPrimaryShare(Number(e.target.value))}
                  className="h-8 w-24"
                />
                <span className="text-xs text-muted-foreground">%</span>
              </div>
              {coOwners.map((o, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <Select
                    value={o.memberId}
                    onChange={(e) => setCoOwners((prev) => prev.map((p, j) => (j === i ? { ...p, memberId: e.target.value } : p)))}
                    className="h-8 w-48"
                  >
                    <option value="">Select a member…</option>
                    {members.filter((m) => m.id !== primaryMemberId).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={o.sharePercent}
                    onChange={(e) => setCoOwners((prev) => prev.map((p, j) => (j === i ? { ...p, sharePercent: Number(e.target.value) } : p)))}
                    className="h-8 w-24"
                  />
                  <span className="text-xs text-muted-foreground">%</span>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={addCoOwner}>
                Add co-owner
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Allocating…" : "Allocate"}
      </Button>
    </form>
  );
}

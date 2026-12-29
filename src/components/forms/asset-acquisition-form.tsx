"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registerAssetAction, updateAssetAction } from "@/app/actions/assetAcquisitions";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const CATEGORIES = [
  { value: "LANDED_PROPERTY", label: "Landed Property" },
  { value: "RESIDENTIAL_BUILDING", label: "Residential Building" },
  { value: "COMMERCIAL_PROPERTY", label: "Commercial Property" },
  { value: "APARTMENT", label: "Apartment" },
  { value: "VEHICLE", label: "Vehicle" },
  { value: "OTHER", label: "Other" },
];

// Must match SUSPENSE_ACCOUNT_CODE in src/lib/services/ledger.ts — kept as a literal here since a
// client component can't import that server-only module (it pulls in the Prisma client).
const SUSPENSE_ACCOUNT_CODE = "2060";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

export interface AssetAcquisitionFormValues {
  id?: string;
  title: string;
  category: string;
  description: string;
  location: string;
  specification: string;
  acquisitionCost: string;
  acquisitionExpenses: string;
  sellingPrice: string;
  totalUnits: string;
  sellerName: string;
  sellerDetails: string;
  acquisitionDate: string;
  fundingSourceAccountId: string;
  fundingSourceNote: string;
  surveyPlanRef: string;
  certificateOfOccupancyRef: string;
  deedOfAssignmentRef: string;
  titleRegistrationRef: string;
}

const EMPTY: AssetAcquisitionFormValues = {
  title: "",
  category: "LANDED_PROPERTY",
  description: "",
  location: "",
  specification: "",
  acquisitionCost: "",
  acquisitionExpenses: "0",
  sellingPrice: "",
  totalUnits: "1",
  sellerName: "",
  sellerDetails: "",
  acquisitionDate: new Date().toISOString().slice(0, 10),
  fundingSourceAccountId: "",
  fundingSourceNote: "",
  surveyPlanRef: "",
  certificateOfOccupancyRef: "",
  deedOfAssignmentRef: "",
  titleRegistrationRef: "",
};

export function AssetAcquisitionForm({ accounts, initial }: { accounts: AccountOption[]; initial?: AssetAcquisitionFormValues }) {
  const router = useRouter();
  const [values, setValues] = useState<AssetAcquisitionFormValues>(initial ?? EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const fundingAccounts = accounts.filter((a) => a.type !== "INCOME" && a.type !== "EXPENSE");
  const isSuspense = accounts.find((a) => a.id === values.fundingSourceAccountId)?.code === SUSPENSE_ACCOUNT_CODE;

  function set<K extends keyof AssetAcquisitionFormValues>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const payload = {
        title: values.title,
        category: values.category,
        description: values.description || undefined,
        location: values.location || undefined,
        specification: values.specification || undefined,
        acquisitionCost: Number(values.acquisitionCost),
        acquisitionExpenses: Number(values.acquisitionExpenses || 0),
        sellingPrice: Number(values.sellingPrice),
        totalUnits: Number(values.totalUnits || 1),
        sellerName: values.sellerName || undefined,
        sellerDetails: values.sellerDetails || undefined,
        acquisitionDate: values.acquisitionDate,
        fundingSourceAccountId: values.fundingSourceAccountId,
        fundingSourceNote: values.fundingSourceNote || undefined,
        surveyPlanRef: values.surveyPlanRef || undefined,
        certificateOfOccupancyRef: values.certificateOfOccupancyRef || undefined,
        deedOfAssignmentRef: values.deedOfAssignmentRef || undefined,
        titleRegistrationRef: values.titleRegistrationRef || undefined,
      };
      const r = values.id ? await updateAssetAction(values.id, payload) : await registerAssetAction(payload);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.push(values.id ? `/asset-acquisitions/${values.id}` : `/asset-acquisitions/${(r.data as { id: string }).id}`);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{values.id ? "Edit acquisition" : "Register a new acquisition"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title">
              <Input value={values.title} onChange={(e) => set("title", e.target.value)} required />
            </Field>
            <Field label="Category">
              <Select value={values.category} onChange={(e) => set("category", e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Location / Address">
              <Input value={values.location} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <Field label="Specification (plot size, building specs, etc.)">
              <Input value={values.specification} onChange={(e) => set("specification", e.target.value)} />
            </Field>
            <Field label="Description">
              <Textarea value={values.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Acquisition Cost (₦)">
              <Input type="number" min="0.01" step="0.01" value={values.acquisitionCost} onChange={(e) => set("acquisitionCost", e.target.value)} required />
            </Field>
            <Field label="Acquisition Expenses (₦)">
              <Input type="number" min="0" step="0.01" value={values.acquisitionExpenses} onChange={(e) => set("acquisitionExpenses", e.target.value)} />
            </Field>
            <Field label="Selling Price (₦)">
              <Input type="number" min="0.01" step="0.01" value={values.sellingPrice} onChange={(e) => set("sellingPrice", e.target.value)} required />
            </Field>
            <Field label="Total Units">
              <Input type="number" min="1" step="1" value={values.totalUnits} onChange={(e) => set("totalUnits", e.target.value)} disabled={!!values.id} required />
            </Field>
            <Field label="Acquisition Date">
              <Input type="date" value={values.acquisitionDate} onChange={(e) => set("acquisitionDate", e.target.value)} required />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Seller Name">
              <Input value={values.sellerName} onChange={(e) => set("sellerName", e.target.value)} />
            </Field>
            <Field label="Seller Details">
              <Input value={values.sellerDetails} onChange={(e) => set("sellerDetails", e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Funding Source">
              <Select value={values.fundingSourceAccountId} onChange={(e) => set("fundingSourceAccountId", e.target.value)} required>
                <option value="">Select an account…</option>
                {fundingAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            {isSuspense && (
              <Field label="Why is the funding source unknown?">
                <Input value={values.fundingSourceNote} onChange={(e) => set("fundingSourceNote", e.target.value)} required />
              </Field>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Survey Plan Reference">
              <Input value={values.surveyPlanRef} onChange={(e) => set("surveyPlanRef", e.target.value)} />
            </Field>
            <Field label="Certificate of Occupancy Reference">
              <Input value={values.certificateOfOccupancyRef} onChange={(e) => set("certificateOfOccupancyRef", e.target.value)} />
            </Field>
            <Field label="Deed of Assignment Reference">
              <Input value={values.deedOfAssignmentRef} onChange={(e) => set("deedOfAssignmentRef", e.target.value)} />
            </Field>
            <Field label="Title Registration Reference">
              <Input value={values.titleRegistrationRef} onChange={(e) => set("titleRegistrationRef", e.target.value)} />
            </Field>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={pending}>
            {values.id ? "Save changes" : "Register acquisition"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

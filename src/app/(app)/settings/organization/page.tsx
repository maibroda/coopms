import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getSettings, listLoanProducts, getAssetPurchaseSettings } from "@/lib/services/settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { SettingsForm } from "@/components/forms/settings-form";
import { AddLoanProductForm, ToggleLoanProductButton } from "@/components/forms/loan-product-manager";
import { ProductSalesToggle } from "@/components/forms/product-sales-toggle";
import { AppropriationRatesForm } from "@/components/forms/appropriation-rates-form";
import { DividendDistributionMethodToggle } from "@/components/forms/dividend-distribution-method-toggle";
import { AssetPurchaseSettingsForm } from "@/components/forms/asset-purchase-settings-form";

export default async function OrganizationSettingsPage() {
  const ctx = await requirePage("settings.manage");
  const [settings, products, assetPurchaseSettings] = await Promise.all([
    getSettings(ctx),
    listLoanProducts(false, ctx),
    getAssetPurchaseSettings(ctx),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Organization Settings</h1>
        <p className="text-sm text-muted-foreground">
          Cooperative-wide policy — changes here apply immediately to every new loan/purchase request.
        </p>
      </div>

      <SettingsForm settings={settings} />

      <Card>
        <CardHeader>
          <CardTitle>Product Sales window</CardTitle>
          <p className="text-xs text-muted-foreground">
            Product Sales runs as a seasonal campaign (e.g. the festive period), not year-round. While closed,
            neither a member&apos;s purchase request nor a staff-created sale can go through.
          </p>
        </CardHeader>
        <CardContent className="p-4">
          <ProductSalesToggle open={settings.productSalesOpen} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Surplus appropriation &amp; dividend policy</CardTitle>
          <p className="text-xs text-muted-foreground">
            Governs every <Link href="/dividends" className="underline">Dividends</Link> declaration going forward — a change here
            does not retroactively affect already-declared years, since each declaration snapshots the rates in force at the
            time it was computed.
          </p>
        </CardHeader>
        <CardContent className="p-4">
          <AppropriationRatesForm
            rates={{
              reserveFundRate: settings.reserveFundRate,
              educationFundRate: settings.educationFundRate,
              dividendRate: settings.dividendRate,
              honorariumRate: settings.honorariumRate,
              meetingExpensesRate: settings.meetingExpensesRate,
              dividendSavingsRatio: settings.dividendSavingsRatio,
              dividendRepaymentRatio: settings.dividendRepaymentRatio,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dividend distribution method</CardTitle>
          <p className="text-xs text-muted-foreground">
            The default method every new <Link href="/dividends" className="underline">Dividends</Link> declaration uses.
            Member Claim-Based requires each member to claim their dividend by a deadline; Automatic Bank Payment schedules
            every eligible member for payment with no claim step. Changing this only affects declarations drafted after the
            change — each declaration snapshots the method in force when it was drafted, so switching this never alters an
            existing declaration&apos;s workflow.
          </p>
        </CardHeader>
        <CardContent className="p-4">
          <DividendDistributionMethodToggle method={settings.dividendDistributionMethod} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Loan products</CardTitle>
          <p className="text-xs text-muted-foreground">
            Preset rate/duration combinations Treasurer and Admin can pick from when creating a loan, instead of
            always hand-typing them.
          </p>
        </CardHeader>
        <CardContent className="space-y-4 p-4">
          <AddLoanProductForm />
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Rate</TH>
                <TH>Duration</TH>
                <TH>Type</TH>
                <TH>Status</TH>
                <TH>Actions</TH>
              </TR>
            </THead>
            <TBody>
              {products.map((p) => (
                <TR key={p.id}>
                  <TD>{p.name}</TD>
                  <TD>{Number(p.interestRate)}%</TD>
                  <TD>{p.durationMonths} months</TD>
                  <TD>{p.repaymentType}</TD>
                  <TD>{p.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}</TD>
                  <TD>
                    <ToggleLoanProductButton id={p.id} isActive={p.isActive} />
                  </TD>
                </TR>
              ))}
              {products.length === 0 && (
                <TR>
                  <TD colSpan={6} className="py-6 text-center text-muted-foreground">
                    No loan products yet.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Asset purchase policy</CardTitle>
          <p className="text-xs text-muted-foreground">
            Eligibility and payment-policy knobs for the{" "}
            <Link href="/asset-acquisitions" className="underline">
              Asset Acquisition &amp; Ownership
            </Link>{" "}
            module. Interest rate, admin charges, late penalty and grace period are configured where the
            instalment schedule is generated.
          </p>
        </CardHeader>
        <CardContent className="p-4">
          <AssetPurchaseSettingsForm settings={assetPurchaseSettings} />
        </CardContent>
      </Card>
    </div>
  );
}

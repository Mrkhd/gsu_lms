import { FinanceTabs } from "@/app/admin/finance/finance-tabs"
import { PageHeader } from "@/components/dashboard-shell"
import { FinanceSettingsForm } from "@/components/finance/finance-forms"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requireAdmin } from "@/lib/auth/server"
import { getFinanceSettings, getPendingPayments } from "@/lib/finance"

export const metadata = { title: "Finance settings" }

export default async function FinanceSettingsPage() {
  await requireAdmin()
  const [settings, pending] = await Promise.all([getFinanceSettings(), getPendingPayments()])
  return (
    <div>
      <PageHeader title="Finance" description="How students pay, and when unpaid fees lock assignments." />
      <FinanceTabs active="/admin/finance/settings" pendingCount={pending.length} />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Payment settings</CardTitle>
          <CardDescription>
            An invoice marked “lock assignments” locks the student&apos;s assignments once it is unpaid
            past its due date plus the grace period. Lessons stay open. You can also lock a student
            manually from their finance page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FinanceSettingsForm settings={settings} />
        </CardContent>
      </Card>
    </div>
  )
}

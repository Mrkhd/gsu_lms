import { LoginForm } from "@/components/auth/login-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export const metadata = { title: "Sign in" }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const resetDone = params.reset === "1"
  const reauth = params.reauth === "1"

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Welcome back</CardTitle>
        <CardDescription>Sign in to continue learning.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {resetDone ? (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
            Your password has been updated. Sign in with your new password.
          </p>
        ) : reauth ? (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
            Your session has ended. Please sign in again.
          </p>
        ) : null}
        <LoginForm />
      </CardContent>
    </Card>
  )
}

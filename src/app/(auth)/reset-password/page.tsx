import Link from "next/link"

import { ResetPasswordForm } from "@/components/auth/reset-password-form"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { isValidResetToken } from "@/lib/auth/password-reset"

export const metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const token = typeof params.token === "string" ? params.token : ""
  const valid = token ? await isValidResetToken(token) : false

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">
          {valid ? "Choose a new password" : "Reset link expired"}
        </CardTitle>
        <CardDescription>
          {valid
            ? "Enter and confirm the new password for your account."
            : "This reset link is invalid or has expired. Reset links are valid for 30 minutes and can only be used once."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {valid ? (
          <ResetPasswordForm token={token} />
        ) : (
          <div className="space-y-4">
            <Button asChild className="w-full">
              <Link href="/forgot-password">Request a new reset link</Link>
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link href="/login">Back to sign in</Link>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

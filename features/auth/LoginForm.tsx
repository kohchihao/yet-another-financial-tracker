import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PasskeySignInButton } from "./passkeys/PasskeySignInButton";
import { SignInButton } from "./SignInButton";

export function LoginForm({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Welcome back</CardTitle>
          <CardDescription>Sign in to start planning</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {/* A full load also clears an earlier GitHub error, which the Passkeys page would show again. */}
          <PasskeySignInButton onSignedIn={() => window.location.replace("/dashboard")} />
          <SignInButton />
        </CardContent>
      </Card>
    </div>
  );
}

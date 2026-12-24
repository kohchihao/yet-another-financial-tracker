import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** A labelled text input. `children` go under it, for example an error. */
export function FormField({
  id,
  label,
  children,
  ...input
}: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...input} />
      {children}
    </div>
  );
}

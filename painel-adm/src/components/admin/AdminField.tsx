import type { PropsWithChildren } from "react";
import { cn } from "@/lib/utils";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/shadcn/field";

export function AdminField({ label, htmlFor, hint, className, children }: PropsWithChildren<{
  label: string;
  htmlFor?: string;
  hint?: string;
  className?: string;
}>) {
  return <Field className={cn("gap-1.5", className)}>
    <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
    <FieldContent>
      {children}
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </FieldContent>
  </Field>;
}

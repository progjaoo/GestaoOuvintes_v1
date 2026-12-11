import * as React from "react"
import { cn } from "@/lib/utils"

// Native checkbox semantics with the project's shadcn color and focus tokens.
const Checkbox = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type: _type, ...props }, ref) => (
    <input
      ref={ref}
      type="checkbox"
      data-slot="checkbox"
      className={cn("size-4 shrink-0 rounded-sm border border-input bg-background accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", className)}
      {...props}
    />
  ),
)
Checkbox.displayName = "Checkbox"

export { Checkbox }

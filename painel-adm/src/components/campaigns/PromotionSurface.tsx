import { useId, type PropsWithChildren } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/shadcn/dialog";

type PromotionSurfaceProps = PropsWithChildren<{
  inline?: boolean;
  title: string;
  description: string;
  className?: string;
  onClose?: () => void;
}>;

export function PromotionSurface({ inline, title, description, className, onClose, children }: PromotionSurfaceProps) {
  const headingId = useId();
  if (inline) return <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-5">
    <header className="flex flex-col gap-1">
      <h2 id={headingId} className="text-lg font-semibold">{title}</h2>
      <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">{description}</p>
    </header>
    {children}
  </section>;
  return <Dialog open onOpenChange={(open) => { if (!open) onClose?.(); }}><DialogContent className={`max-h-[90dvh] overflow-y-auto overscroll-contain ${className ?? ""}`}><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;
}

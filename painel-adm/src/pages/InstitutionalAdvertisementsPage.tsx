import { Link } from "react-router";
import { Megaphone } from "lucide-react";
import { AppShell, PageHeader } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/shadcn/card";
import { usePageTitle } from "@/hooks/usePageTitle";
import { INSTITUTIONAL_AD_PLACEMENTS } from "@/features/institutional-advertisements/placements";

export function InstitutionalAdvertisementsPage() {
  usePageTitle("Controle de Anúncios");

  return (
    <AppShell>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <PageHeader
          eyebrow="Conteúdo institucional"
          title="Controle de Anúncios"
          description="Gerencie neste módulo as posições publicitárias do site Institucional. Novos espaços poderão ser adicionados ao catálogo quando forem definidos."
        />
        <section aria-label="Posições de anúncios institucionais" className="grid gap-4 sm:grid-cols-2">
          {INSTITUTIONAL_AD_PLACEMENTS.map((placement) => (
            <Card key={placement.id} className="flex flex-col">
              <CardHeader className="gap-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Megaphone aria-hidden="true" className="size-5" />
                  </span>
                  <Badge variant="secondary">Disponível</Badge>
                </div>
                <div className="space-y-1">
                  <CardTitle>{placement.title}</CardTitle>
                  <CardDescription>{placement.description}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="mt-auto">
                <Button asChild variant="outline">
                  <Link to={placement.route}>Gerenciar posição</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      </div>
    </AppShell>
  );
}

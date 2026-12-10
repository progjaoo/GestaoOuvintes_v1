import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CalendarDays,
  Check,
  Clock3,
  Globe2,
  ImagePlus,
  Mic2,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  UsersRound,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/shadcn/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/shadcn/alert";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button } from "@/components/ui/shadcn/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/shadcn/empty";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/shadcn/field";
import { Input } from "@/components/ui/shadcn/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/shadcn/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs";
import { Textarea } from "@/components/ui/shadcn/textarea";

type CoverTheme = "blue" | "night" | "sky" | "graphite";
type DetailTab = "dados" | "horarios" | "locutores";

interface DemoSlot {
  id: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  validFrom: string;
  validUntil: string;
  active: boolean;
}

interface DemoHost {
  id: string;
  name: string;
  active: boolean;
  validFrom: string;
  validUntil: string;
}

interface DemoProgram {
  id: string;
  name: string;
  slug: string;
  description: string;
  presenters: string[];
  active: boolean;
  coverTheme: CoverTheme;
  coverUrl?: string;
  slots: DemoSlot[];
  hosts: DemoHost[];
}

interface DemoOverride {
  id: string;
  programId: string | null;
  startsAt: string;
  endsAt: string;
  reason: string;
  active: boolean;
}

interface ProgramDraft {
  id?: string;
  name: string;
  slug: string;
  description: string;
  presenters: string;
  active: boolean;
  coverTheme: CoverTheme;
  coverUrl?: string;
}

interface OverrideDraft {
  programId: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  active: boolean;
}

const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const COVER_THEMES: Array<{ id: CoverTheme; label: string; className: string }> = [
  { id: "blue", label: "Azul 88", className: "from-primary via-primary/80 to-slate-700" },
  { id: "night", label: "Noturno", className: "from-slate-950 via-slate-800 to-slate-600" },
  { id: "sky", label: "Céu", className: "from-sky-800 via-blue-700 to-primary" },
  { id: "graphite", label: "Grafite", className: "from-slate-700 via-slate-600 to-slate-400" },
];
const INTERRUPTION_VALUE = "__interruption__";
const WEEK_VALID_FROM = "2025-01-01";

const INITIAL_PROGRAMS: DemoProgram[] = [
  {
    id: "bom-dia-88",
    name: "Bom Dia 88",
    slug: "bom-dia-88",
    description: "Música, informação e companhia para começar a manhã.",
    presenters: ["Apresentadora de demonstração", "Locutor de demonstração"],
    active: true,
    coverTheme: "blue",
    slots: [1, 2, 3, 4, 5].map((weekday) => ({
      id: `bom-dia-${weekday}`,
      weekday,
      startMinute: 5 * 60,
      endMinute: 9 * 60 + 30,
      validFrom: WEEK_VALID_FROM,
      validUntil: "",
      active: true,
    })),
    hosts: [
      {
        id: "host-demo-a",
        name: "Apresentadora de demonstração",
        active: true,
        validFrom: "2025-01-01T05:00",
        validUntil: "",
      },
      {
        id: "host-demo-b",
        name: "Locutor de demonstração",
        active: true,
        validFrom: "2025-01-01T05:00",
        validUntil: "",
      },
    ],
  },
  {
    id: "fato-popular",
    name: "Fato Popular",
    slug: "fato-popular",
    description: "Jornalismo local, prestação de serviço e participação da comunidade.",
    presenters: ["Equipe de jornalismo de demonstração"],
    active: true,
    coverTheme: "night",
    slots: [1, 2, 3, 4, 5].map((weekday) => ({
      id: `fato-popular-${weekday}`,
      weekday,
      startMinute: 9 * 60 + 30,
      endMinute: 12 * 60,
      validFrom: WEEK_VALID_FROM,
      validUntil: "",
      active: true,
    })),
    hosts: [
      {
        id: "host-demo-c",
        name: "Equipe de jornalismo de demonstração",
        active: true,
        validFrom: "2025-01-01T09:30",
        validUntil: "",
      },
    ],
  },
  {
    id: "tarde-88",
    name: "Tarde 88",
    slug: "tarde-88",
    description: "Uma seleção leve para acompanhar a tarde.",
    presenters: ["Locutor de demonstração"],
    active: true,
    coverTheme: "sky",
    slots: [
      ...[1, 2, 3, 4, 5].map((weekday) => ({
        id: `tarde-88-${weekday}`,
        weekday,
        startMinute: 13 * 60,
        endMinute: 17 * 60,
        validFrom: WEEK_VALID_FROM,
        validUntil: "",
        active: true,
      })),
      {
        id: "tarde-88-sabado",
        weekday: 6,
        startMinute: 12 * 60,
        endMinute: 16 * 60,
        validFrom: WEEK_VALID_FROM,
        validUntil: "",
        active: true,
      },
    ],
    hosts: [],
  },
  {
    id: "noite-de-vozes",
    name: "Noite de Vozes",
    slug: "noite-de-vozes",
    description: "Canções e histórias para fechar o dia.",
    presenters: ["Vozes da Rádio 88"],
    active: false,
    coverTheme: "graphite",
    slots: [
      {
        id: "noite-vozes-sexta",
        weekday: 5,
        startMinute: 22 * 60,
        endMinute: 2 * 60,
        validFrom: WEEK_VALID_FROM,
        validUntil: "2027-01-31",
        active: false,
      },
      {
        id: "noite-vozes-sabado",
        weekday: 6,
        startMinute: 22 * 60,
        endMinute: 2 * 60,
        validFrom: WEEK_VALID_FROM,
        validUntil: "2027-01-31",
        active: false,
      },
    ],
    hosts: [
      {
        id: "host-demo-d",
        name: "Vozes da Rádio 88",
        active: false,
        validFrom: "2025-01-01T22:00",
        validUntil: "2027-01-31T02:00",
      },
    ],
  },
];

const INITIAL_OVERRIDES: DemoOverride[] = [
  {
    id: "demo-special",
    programId: "tarde-88",
    startsAt: "2026-12-12T13:00",
    endsAt: "2026-12-12T14:00",
    reason: "Edição especial de demonstração",
    active: true,
  },
  {
    id: "demo-interruption",
    programId: null,
    startsAt: "2026-12-09T04:00",
    endsAt: "2026-12-09T04:20",
    reason: "Interrupção técnica de demonstração",
    active: false,
  },
];

const DEMO_HOST_CANDIDATES = [
  { id: "candidate-demo-1", name: "Repórter de demonstração" },
  { id: "candidate-demo-2", name: "Apresentador convidado de demonstração" },
  { id: "candidate-demo-3", name: "Produtora de demonstração" },
];

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function toTime(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function formatDate(value: string): string {
  if (!value) return "sem término";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function formatDateTime(value: string): string {
  if (!value) return "—";
  const [date, time] = value.split("T");
  return `${formatDate(date)} às ${time ?? ""}`;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

function createProgramDraft(program?: DemoProgram): ProgramDraft {
  return program
    ? {
        id: program.id,
        name: program.name,
        slug: program.slug,
        description: program.description,
        presenters: program.presenters.join(", "),
        active: program.active,
        coverTheme: program.coverTheme,
        coverUrl: program.coverUrl,
      }
    : {
        name: "",
        slug: "",
        description: "",
        presenters: "",
        active: true,
        coverTheme: "blue",
      };
}

function ProgramCover({
  program,
  className = "",
  includeName = false,
}: {
  program: Pick<DemoProgram, "name" | "coverTheme" | "coverUrl">;
  className?: string;
  includeName?: boolean;
}) {
  const theme = COVER_THEMES.find((item) => item.id === program.coverTheme) ?? COVER_THEMES[0];
  return (
    <div
      className={`relative isolate grid min-w-0 place-items-center overflow-hidden rounded-lg bg-gradient-to-br ${theme.className} text-white ${className}`}
      aria-label={includeName ? `Capa do programa ${program.name}` : undefined}
      role={includeName ? "img" : undefined}
    >
      {program.coverUrl ? (
        <img src={program.coverUrl} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-black/0 via-black/0 to-black/35" />
      )}
      <div className="flex min-w-0 flex-col items-center px-3 text-center">
        <Radio aria-hidden="true" className="h-6 w-6 shrink-0 sm:h-8 sm:w-8" />
        {includeName && (
          <>
            <span className="mt-2 max-w-full break-words text-xs font-semibold uppercase tracking-[0.14em] text-white/80">
              Rádio 88 FM
            </span>
            <span className="mt-1 max-w-full break-words font-semibold leading-tight sm:text-lg">
              {program.name}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function ProgramsPreview() {
  const programEditorTrigger = useRef<HTMLButtonElement | null>(null);
  const slotEditorTrigger = useRef<HTMLButtonElement | null>(null);
  const [programs, setPrograms] = useState<DemoProgram[]>(INITIAL_PROGRAMS);
  const [overrides, setOverrides] = useState<DemoOverride[]>(INITIAL_OVERRIDES);
  const [selectedId, setSelectedId] = useState("bom-dia-88");
  const [activeTab, setActiveTab] = useState<DetailTab>("dados");
  const [programDraft, setProgramDraft] = useState<ProgramDraft | null>(null);
  const [slotEditingId, setSlotEditingId] = useState<string | null>(null);
  const [slotEditorOpen, setSlotEditorOpen] = useState(false);
  const [slotWeekday, setSlotWeekday] = useState(1);
  const [slotWeekdays, setSlotWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [slotStart, setSlotStart] = useState("05:00");
  const [slotEnd, setSlotEnd] = useState("09:30");
  const [slotValidFrom, setSlotValidFrom] = useState(WEEK_VALID_FROM);
  const [slotValidUntil, setSlotValidUntil] = useState("");
  const [hostSelection, setHostSelection] = useState("");
  const [hostValidFrom, setHostValidFrom] = useState("2026-12-08T05:00");
  const [hostValidUntil, setHostValidUntil] = useState("");
  const [overrideDraft, setOverrideDraft] = useState<OverrideDraft | null>(null);
  const [overrideEditingId, setOverrideEditingId] = useState<string | null>(null);
  const [simulationAt, setSimulationAt] = useState("2026-12-08T07:30");
  const [simulationResult, setSimulationResult] = useState("");
  const [publicationStatus, setPublicationStatus] = useState<"published" | "pending">("published");
  const [publicationRevision, setPublicationRevision] = useState(18);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [localStatus, setLocalStatus] = useState("");
  const objectUrls = useRef<Set<string>>(new Set());

  useEffect(
    () => () => {
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.current.clear();
    },
    [],
  );

  const selectedProgram = useMemo(
    () => programs.find((program) => program.id === selectedId) ?? null,
    [programs, selectedId],
  );
  function markPending(message: string) {
    setPublicationStatus("pending");
    setLocalStatus(message);
    setSimulationResult("");
  }

  function toggleProgram(programId: string) {
    const program = programs.find((item) => item.id === programId);
    if (!program) return;
    setPrograms((current) =>
      current.map((item) => (item.id === programId ? { ...item, active: !item.active } : item)),
    );
    markPending(`“${program.name}” ficou ${program.active ? "inativo" : "ativo"} nesta demonstração.`);
  }

  function openSlotEditor(program: DemoProgram, slot: DemoSlot) {
    setSlotEditingId(slot.id);
    setSlotWeekday(slot.weekday);
    setSlotWeekdays([slot.weekday]);
    setSlotStart(toTime(slot.startMinute));
    setSlotEnd(toTime(slot.endMinute));
    setSlotValidFrom(slot.validFrom);
    setSlotValidUntil(slot.validUntil);
    setActiveTab("horarios");
    setSelectedId(program.id);
    setSlotEditorOpen(true);
  }

  function resetSlotEditor() {
    setSlotEditorOpen(false);
    setSlotEditingId(null);
    setSlotWeekday(1);
    setSlotWeekdays([1, 2, 3, 4, 5]);
    setSlotStart("05:00");
    setSlotEnd("09:30");
    setSlotValidFrom(WEEK_VALID_FROM);
    setSlotValidUntil("");
  }

  function openNewSlotEditor(trigger: HTMLButtonElement) {
    slotEditorTrigger.current = trigger;
    resetSlotEditor();
    setSlotEditorOpen(true);
  }

  function saveSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProgram) return;
    const days = slotEditingId ? [slotWeekday] : slotWeekdays;
    if (days.length === 0) return;

    setPrograms((current) =>
      current.map((program) => {
        if (program.id !== selectedProgram.id) return program;
        const updated = program.slots.filter((slot) => slot.id !== slotEditingId);
        const newSlots = days.map((weekday, index) => ({
          id: slotEditingId && index === 0 ? slotEditingId : newId(`slot-${weekday}`),
          weekday,
          startMinute: toMinutes(slotStart),
          endMinute: toMinutes(slotEnd),
          validFrom: slotValidFrom,
          validUntil: slotValidUntil,
          active: slotEditingId
            ? program.slots.find((slot) => slot.id === slotEditingId)?.active ?? true
            : true,
        }));
        return {
          ...program,
          slots: [...updated, ...newSlots].sort(
            (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute,
          ),
        };
      }),
    );
    markPending(slotEditingId ? "O horário foi editado na demonstração." : "Horário(s) adicionado(s) à demonstração.");
    resetSlotEditor();
  }

  function toggleSlot(programId: string, slotId: string) {
    const slot = programs.flatMap((program) => program.slots).find((item) => item.id === slotId);
    if (!slot) return;
    setPrograms((current) =>
      current.map((program) =>
        program.id !== programId
          ? program
          : {
              ...program,
              slots: program.slots.map((item) =>
                item.id === slotId ? { ...item, active: !item.active } : item,
              ),
            },
      ),
    );
    markPending(`O horário de ${DAYS[slot.weekday]} foi ${slot.active ? "desativado" : "ativado"} na demonstração.`);
  }

  function addHost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProgram || !hostSelection) return;
    const candidate = DEMO_HOST_CANDIDATES.find((item) => item.id === hostSelection);
    if (!candidate) return;
    const host: DemoHost = {
      id: newId("host"),
      name: candidate.name,
      active: true,
      validFrom: hostValidFrom,
      validUntil: hostValidUntil,
    };
    setPrograms((current) =>
      current.map((program) =>
        program.id === selectedProgram.id ? { ...program, hosts: [...program.hosts, host] } : program,
      ),
    );
    setHostSelection("");
    markPending("Vínculo de locutor incluído na demonstração.");
  }

  function toggleHost(programId: string, hostId: string) {
    const host = programs
      .flatMap((program) => program.hosts)
      .find((item) => item.id === hostId);
    if (!host) return;
    setPrograms((current) =>
      current.map((program) =>
        program.id !== programId
          ? program
          : {
              ...program,
              hosts: program.hosts.map((item) =>
                item.id === hostId ? { ...item, active: !item.active } : item,
              ),
            },
      ),
    );
    markPending(`O vínculo de “${host.name}” foi ${host.active ? "desativado" : "ativado"} na demonstração.`);
  }

  function saveProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!programDraft) return;
    const slug = programDraft.slug.trim().toLowerCase();
    const duplicate = programs.some(
      (program) => program.id !== programDraft.id && program.slug.toLowerCase() === slug,
    );
    if (duplicate) {
      setLocalStatus("Este slug já está em uso na demonstração. Escolha outro.");
      return;
    }

    const updatedFields = {
      name: programDraft.name.trim(),
      slug,
      description: programDraft.description.trim(),
      presenters: programDraft.presenters
        .split(",")
        .map((presenter) => presenter.trim())
        .filter(Boolean),
      active: programDraft.active,
      coverTheme: programDraft.coverTheme,
      coverUrl: programDraft.coverUrl,
    };

    if (programDraft.id) {
      setPrograms((current) =>
        current.map((program) =>
          program.id === programDraft.id ? { ...program, ...updatedFields } : program,
        ),
      );
      setSelectedId(programDraft.id);
      markPending("Os dados do programa foram atualizados na demonstração.");
    } else {
      const id = newId("program");
      const created: DemoProgram = {
        id,
        ...updatedFields,
        slots: [],
        hosts: [],
      };
      setPrograms((current) => [...current, created]);
      setSelectedId(id);
      setActiveTab("dados");
      markPending("O programa foi criado na demonstração.");
    }
    setProgramDraft(null);
  }

  function changeProgramCover(file?: File) {
    if (!file || !programDraft) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      setLocalStatus("A prévia aceita JPEG, PNG, WebP ou AVIF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setLocalStatus("Escolha uma imagem de até 10 MiB.");
      return;
    }
    if (programDraft.coverUrl?.startsWith("blob:") && objectUrls.current.has(programDraft.coverUrl)) {
      URL.revokeObjectURL(programDraft.coverUrl);
      objectUrls.current.delete(programDraft.coverUrl);
    }
    const coverUrl = URL.createObjectURL(file);
    objectUrls.current.add(coverUrl);
    setProgramDraft({ ...programDraft, coverUrl });
    setLocalStatus("Prévia carregada localmente; o arquivo não foi enviado.");
  }

  function saveOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!overrideDraft) return;
    const item: DemoOverride = {
      id: overrideEditingId ?? newId("exception"),
      programId: overrideDraft.programId === INTERRUPTION_VALUE ? null : overrideDraft.programId,
      startsAt: overrideDraft.startsAt,
      endsAt: overrideDraft.endsAt,
      reason: overrideDraft.reason.trim(),
      active: overrideDraft.active,
    };
    setOverrides((current) =>
      overrideEditingId
        ? current.map((override) => (override.id === overrideEditingId ? item : override))
        : [...current, item].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    );
    setOverrideDraft(null);
    setOverrideEditingId(null);
    markPending(overrideEditingId ? "A exceção foi editada na demonstração." : "Exceção incluída na demonstração.");
  }

  function toggleOverride(overrideId: string) {
    const override = overrides.find((item) => item.id === overrideId);
    if (!override) return;
    setOverrides((current) =>
      current.map((item) =>
        item.id === overrideId ? { ...item, active: !item.active } : item,
      ),
    );
    markPending(`A exceção ficou ${override.active ? "inativa" : "ativa"} na demonstração.`);
  }

  function simulateNoAr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const instant = new Date(simulationAt);
    if (Number.isNaN(instant.getTime())) {
      setSimulationResult("Informe uma data e hora válidas para simular.");
      return;
    }

    const matchingOverride = overrides
      .filter(
        (override) =>
          override.active &&
          instant >= new Date(override.startsAt) &&
          instant < new Date(override.endsAt),
      )
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0];
    if (matchingOverride) {
      if (!matchingOverride.programId) {
        setSimulationResult(
          `Interrupção ativa: nenhum programa no ar às ${formatDateTime(simulationAt)} (horário local da demonstração).`,
        );
        return;
      }
      const specialProgram = programs.find((program) => program.id === matchingOverride.programId);
      setSimulationResult(
        specialProgram
          ? `Exceção ativa: ${specialProgram.name} às ${formatDateTime(simulationAt)} (horário local da demonstração).`
          : `Exceção ativa às ${formatDateTime(simulationAt)}; o programa especial não está no catálogo.`,
      );
      return;
    }

    const weekday = instant.getDay();
    const minute = instant.getHours() * 60 + instant.getMinutes();
    const currentDate = dateKey(instant);
    const previousDate = dateKey(new Date(instant.getTime() - 24 * 60 * 60 * 1000));
    const match = programs.find((program) => {
      if (!program.active) return false;
      return program.slots.some((slot) => {
        if (!slot.active || slot.startMinute === slot.endMinute) return false;
        const overnight = slot.endMinute < slot.startMinute;
        const belongsToPreviousDay = overnight && minute < slot.endMinute;
        const expectedWeekday = belongsToPreviousDay ? (weekday + 6) % 7 : weekday;
        const inTimeRange = belongsToPreviousDay
          ? minute < slot.endMinute
          : overnight
            ? minute >= slot.startMinute
            : minute >= slot.startMinute && minute < slot.endMinute;
        const scheduleDate = belongsToPreviousDay ? previousDate : currentDate;
        const inValidity =
          scheduleDate >= slot.validFrom &&
          (!slot.validUntil || scheduleDate <= slot.validUntil);
        return slot.weekday === expectedWeekday && inTimeRange && inValidity;
      });
    });

    setSimulationResult(
      match
        ? `No Ar: ${match.name} às ${formatDateTime(simulationAt)} (grade semanal de Brasília).`
        : `Nenhum programa no ar às ${formatDateTime(simulationAt)}; não há horário ativo neste instante.`,
    );
  }

  function confirmDemoPublication() {
    setPublicationRevision((revision) => revision + 1);
    setPublicationStatus("published");
    setPublishDialogOpen(false);
    setLocalStatus("Publicação demonstrativa concluída. Somente a fixture desta tela foi alterada.");
  }

  const weeklyPrograms = useMemo(
    () =>
      DAYS.map((day, weekday) => ({
        day,
        slots: programs
          .flatMap((program) =>
            program.slots.map((slot) => ({ ...slot, programId: program.id, programName: program.name, programActive: program.active })),
          )
          .filter((slot) => slot.weekday === weekday)
          .sort((a, b) => a.startMinute - b.startMinute || a.programName.localeCompare(b.programName)),
      })),
    [programs],
  );

  function editOverride(override: DemoOverride) {
    setOverrideEditingId(override.id);
    setOverrideDraft({
      programId: override.programId ?? INTERRUPTION_VALUE,
      startsAt: override.startsAt,
      endsAt: override.endsAt,
      reason: override.reason,
      active: override.active,
    });
  }

  return (
    <div className="flex flex-col gap-6 pb-10 text-foreground sm:gap-8">
      <header className="flex min-w-0 flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <Radio aria-hidden="true" className="size-4" />
            Programação
          </p>
          <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
            Programas e grade
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            Cadastre os programas, organize recorrências e confira como cada alteração aparece na semana.
          </p>
        </div>
        <Button className="min-h-11 w-full shrink-0 sm:w-auto" onClick={(event) => { programEditorTrigger.current = event.currentTarget; setProgramDraft(createProgramDraft()); }}>
          <Plus aria-hidden="true" />
          Novo programa
        </Button>
      </header>

      <p className="text-xs text-muted-foreground">
        Demonstração com dados sintéticos · ações locais a esta tela.
      </p>

      {localStatus && (
        <p className="rounded-md border border-border bg-card px-3 py-2 text-sm" role="status" aria-live="polite">
          {localStatus}
        </p>
      )}

      <section aria-labelledby="demo-publication-title" className="rounded-lg border border-primary/25 bg-primary/5 p-4 sm:p-5">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-background text-primary">
              <Globe2 aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 id="demo-publication-title" className="font-semibold">Publicação no institucional</h2>
              <p className="mt-1 text-sm font-medium">
                Revisão demonstrativa {publicationRevision} ·{" "}
                {publicationStatus === "published" ? "Publicada" : "Alterações pendentes"}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Este estado é fictício. A confirmação abaixo só troca o status desta fixture na tela.
              </p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              onClick={() => {
                setLocalStatus("Estado demonstrativo verificado localmente; nenhuma consulta foi feita.");
              }}
            >
              <RotateCcw aria-hidden="true" />
              Atualizar estado
            </Button>
            <Button className="min-h-11 w-full sm:w-auto" onClick={() => setPublishDialogOpen(true)}>
              <Globe2 aria-hidden="true" />
              Publicar demonstração
            </Button>
          </div>
        </div>
      </section>

      <section className="grid min-w-0 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <section aria-labelledby="program-catalog-title" className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Catálogo</p>
            <h2 id="program-catalog-title" className="mt-1 text-xl font-semibold">Programas cadastrados</h2>
            <p className="mt-1 text-sm text-muted-foreground">Escolha um programa.</p>
          </div>
          <div className="space-y-1.5">
            {programs.map((program) => {
              const isSelected = program.id === selectedId;
              return (
                <button
                  key={program.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedId(program.id);
                    setActiveTab("dados");
                    resetSlotEditor();
                    setSimulationResult("");
                  }}
                  className={`flex min-h-16 w-full min-w-0 items-center gap-2 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                    isSelected ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/60"
                  }`}
                >
                  <ProgramCover program={program} className="h-12 w-14 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold leading-5">{program.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={program.active ? "secondary" : "outline"}
                        className={program.active ? "bg-primary/10 px-1.5 py-0 text-primary" : "px-1.5 py-0"}
                      >
                        {program.active ? "Ativo" : "Inativo"}
                      </Badge>
                      <span className="text-[0.7rem] text-muted-foreground">
                        {program.slots.length} {program.slots.length === 1 ? "horário" : "horários"}
                      </span>
                    </span>
                  </span>
                  {isSelected && <span className="sr-only">Selecionado</span>}
                </button>
              );
            })}
            {programs.length === 0 && (
              <Empty className="min-h-52 rounded-lg border border-dashed border-border">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Radio aria-hidden="true" /></EmptyMedia>
                  <EmptyTitle>Nenhum programa</EmptyTitle>
                  <EmptyDescription>Crie um programa para montar a grade desta demonstração.</EmptyDescription>
                </EmptyHeader>
                <Button className="min-h-11" onClick={(event) => { programEditorTrigger.current = event.currentTarget; setProgramDraft(createProgramDraft()); }}>
                  <Plus aria-hidden="true" />
                  Novo programa
                </Button>
              </Empty>
            )}
          </div>
        </section>

        {selectedProgram ? (
          <section aria-labelledby="program-detail-title" className="min-w-0 space-y-4">
            <div className="grid min-w-0 gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-[minmax(10rem,0.62fr)_minmax(0,1fr)] sm:items-center sm:p-5">
              <ProgramCover
                program={selectedProgram}
                includeName
                className="aspect-[16/9] w-full min-w-0 sm:aspect-[4/3] sm:max-h-48"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={selectedProgram.active ? "secondary" : "outline"}
                    className={selectedProgram.active ? "bg-primary/10 text-primary" : ""}
                  >
                    {selectedProgram.active ? "Ativo" : "Inativo"}
                  </Badge>
                  <Badge variant="outline" className="max-w-full break-all">/{selectedProgram.slug}</Badge>
                </div>
                <h2 id="program-detail-title" className="mt-3 break-words text-2xl font-semibold tracking-tight">
                  {selectedProgram.name}
                </h2>
                <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">
                  {selectedProgram.description || "Este programa ainda não tem uma descrição."}
                </p>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <Button
                    variant="outline"
                    className="min-h-11 w-full sm:w-auto"
                    onClick={(event) => { programEditorTrigger.current = event.currentTarget; setProgramDraft(createProgramDraft(selectedProgram)); }}
                  >
                    <Pencil aria-hidden="true" />
                    Editar programa
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11 w-full sm:w-auto"
                    onClick={() => toggleProgram(selectedProgram.id)}
                  >
                    {selectedProgram.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                    {selectedProgram.active ? "Desativar" : "Ativar"}
                  </Button>
                </div>
              </div>
            </div>

            <Tabs
              value={activeTab}
              onValueChange={(value) => setActiveTab(value as DetailTab)}
              className="min-w-0"
            >
              <TabsList className="grid h-auto w-full grid-cols-3 gap-1 rounded-lg border border-border bg-muted/50 p-1">
                <TabsTrigger value="dados" className="min-h-11 whitespace-normal px-2">
                  Dados
                </TabsTrigger>
                <TabsTrigger value="horarios" className="min-h-11 whitespace-normal px-2">
                  Horários
                </TabsTrigger>
                <TabsTrigger value="locutores" className="min-h-11 whitespace-normal px-2">
                  Locutores
                </TabsTrigger>
              </TabsList>

              <TabsContent value="dados" className="mt-3 min-w-0">
                <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-start gap-3 border-b border-border pb-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                      <Radio aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold">Dados públicos do programa</h3>
                      <p className="mt-1 text-sm leading-5 text-muted-foreground">
                        Nome, endereço, descrição curta, nomes públicos, capa e estado do cadastro.
                      </p>
                    </div>
                  </div>
                  <dl className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-muted-foreground">Nome do programa</dt>
                      <dd className="mt-1 break-words font-medium">{selectedProgram.name}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-muted-foreground">Slug público</dt>
                      <dd className="mt-1 break-all font-mono text-sm">/{selectedProgram.slug}</dd>
                    </div>
                    <div className="min-w-0 sm:col-span-2">
                      <dt className="text-xs font-medium text-muted-foreground">Descrição curta</dt>
                      <dd className="mt-1 break-words text-sm leading-6">
                        {selectedProgram.description || "Sem descrição"}
                      </dd>
                    </div>
                    <div className="min-w-0 sm:col-span-2">
                      <dt className="text-xs font-medium text-muted-foreground">Locutores/apresentadores públicos</dt>
                      <dd className="mt-1 break-words text-sm leading-6">
                        {selectedProgram.presenters.length > 0
                          ? selectedProgram.presenters.join(" · ")
                          : "Nenhum nome público cadastrado"}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-5 rounded-md border border-border bg-muted/30 p-3">
                    <p className="text-sm font-medium">Status da grade</p>
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">
                      Salvar dados gera alterações pendentes na demonstração. A grade do institucional só muda ao confirmar a publicação demonstrativa.
                    </p>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="horarios" className="mt-3 min-w-0 space-y-4">
                <section aria-labelledby="program-slots-title" className="rounded-lg border border-border bg-card p-3 sm:p-4">
                  <div className="flex min-w-0 items-start justify-between gap-3 border-b border-border pb-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                        <Clock3 aria-hidden="true" className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 id="program-slots-title" className="font-semibold">Horários e vigências</h3>
                        <p className="mt-1 text-sm leading-5 text-muted-foreground">Recorrência, período válido e estado. Um fim anterior ao início atravessa a madrugada.</p>
                      </div>
                    </div>
                    <Button className="min-h-11 min-w-11 shrink-0" size="icon" aria-label="Adicionar horário" title="Adicionar horário" onClick={(event) => openNewSlotEditor(event.currentTarget)}>
                      <Plus aria-hidden="true" />
                    </Button>
                  </div>

                  {selectedProgram.slots.length === 0 ? (
                    <Empty className="mt-3 min-h-40 rounded-lg border border-dashed border-border">
                      <EmptyHeader>
                        <EmptyMedia variant="icon"><CalendarDays aria-hidden="true" /></EmptyMedia>
                        <EmptyTitle>Nenhum horário cadastrado</EmptyTitle>
                        <EmptyDescription>Use “Adicionar horário” para criar uma faixa recorrente.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <ul aria-label="Horários do programa" className="mt-3 divide-y divide-border rounded-md border border-border">
                      {selectedProgram.slots
                        .slice()
                        .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute)
                        .map((slot) => (
                          <li key={slot.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 px-2.5 py-2.5 sm:px-3">
                            <div className="min-w-0">
                              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-semibold">{DAYS[slot.weekday]}</span>
                                <span className="text-sm font-medium tabular-nums text-primary">{toTime(slot.startMinute)}–{toTime(slot.endMinute)}</span>
                                {slot.endMinute < slot.startMinute && <span className="text-xs text-muted-foreground">dia seguinte</span>}
                                <Badge variant={slot.active ? "secondary" : "outline"} className={slot.active ? "bg-primary/10 px-1.5 py-0 text-primary" : "px-1.5 py-0"}>{slot.active ? "Ativo" : "Inativo"}</Badge>
                              </div>
                              <p className="mt-1 break-words text-xs leading-4 text-muted-foreground">Vigência: {formatDate(slot.validFrom)} até {formatDate(slot.validUntil)}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={`Editar horário de ${DAYS[slot.weekday]}, ${toTime(slot.startMinute)} às ${toTime(slot.endMinute)}`} onClick={(event) => { slotEditorTrigger.current = event.currentTarget; openSlotEditor(selectedProgram, slot); }}><Pencil aria-hidden="true" /></Button>
                              <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={`${slot.active ? "Desativar" : "Ativar"} horário de ${DAYS[slot.weekday]}`} onClick={() => toggleSlot(selectedProgram.id, slot.id)}>{slot.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</Button>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}

                  <section aria-labelledby="no-ar-title" className="mt-5 border-t border-border pt-5">
                    <div className="flex items-start gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                        <Radio aria-hidden="true" className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h4 id="no-ar-title" className="font-semibold">Pré-visualizar o “No Ar”</h4>
                        <p className="mt-1 text-sm leading-5 text-muted-foreground">
                          Simulação local da recorrência e das exceções. Nada é salvo ou publicado por esta ação.
                        </p>
                      </div>
                    </div>
                    <form onSubmit={simulateNoAr} className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                      <Field>
                        <FieldLabel htmlFor="simulation-at">Instante da simulação (horário local)</FieldLabel>
                        <Input id="simulation-at" type="datetime-local" required value={simulationAt} onChange={(event) => setSimulationAt(event.target.value)} className="min-h-11 bg-background" />
                      </Field>
                      <Button type="submit" className="min-h-11 w-full sm:w-auto">Simular</Button>
                    </form>
                    {simulationResult && (
                      <p role="status" className="mt-3 rounded-md border border-border bg-background p-3 text-sm">
                        {simulationResult}
                      </p>
                    )}
                  </section>
                </section>
              </TabsContent>

              <TabsContent value="locutores" className="mt-3 min-w-0">
                <section aria-labelledby="program-hosts-title" className="rounded-lg border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-start gap-3 border-b border-border pb-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                      <UsersRound aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 id="program-hosts-title" className="font-semibold">Locutores vinculados</h3>
                      <p className="mt-1 text-sm leading-5 text-muted-foreground">
                        Vínculos têm período de validade e estado próprio. Não concedem nem alteram o papel de uma conta.
                      </p>
                    </div>
                  </div>
                  {selectedProgram.hosts.length === 0 ? (
                    <Empty className="mt-4 min-h-48 rounded-lg border border-dashed border-border">
                      <EmptyHeader>
                        <EmptyMedia variant="icon"><Mic2 aria-hidden="true" /></EmptyMedia>
                        <EmptyTitle>Nenhum locutor vinculado</EmptyTitle>
                        <EmptyDescription>Escolha um perfil fictício abaixo para demonstrar o vínculo operacional.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <ul className="mt-4 space-y-2">
                      {selectedProgram.hosts.map((host) => (
                        <li key={host.id} className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                              {host.name.slice(0, 1).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="break-words font-semibold">{host.name}</p>
                              <p className="mt-1 break-words text-sm text-muted-foreground">
                                Vínculo: {host.active ? "ativo" : "inativo"}
                              </p>
                              <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                                De {formatDateTime(host.validFrom)} até {formatDateTime(host.validUntil)}
                              </p>
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            className="min-h-11 w-full sm:w-auto"
                            onClick={() => toggleHost(selectedProgram.id, host.id)}
                          >
                            {host.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                            {host.active ? "Desvincular" : "Reativar"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form onSubmit={addHost} className="mt-5 space-y-4 border-t border-border pt-5">
                    <div>
                      <h4 className="font-semibold">Vincular locutor</h4>
                      <p className="mt-1 text-sm leading-5 text-muted-foreground">
                        Perfis fictícios para esta prévia. Na operação real, o vínculo segue permissões e escopos existentes.
                      </p>
                    </div>
                    <FieldGroup className="gap-4 sm:grid sm:grid-cols-2">
                      <Field className="sm:col-span-2">
                        <FieldLabel htmlFor="program-host">Perfil de demonstração</FieldLabel>
                        <Select value={hostSelection} onValueChange={setHostSelection}>
                          <SelectTrigger id="program-host" className="min-h-11 bg-background">
                            <SelectValue placeholder="Selecione um perfil" />
                          </SelectTrigger>
                          <SelectContent>
                            {DEMO_HOST_CANDIDATES.map((candidate) => (
                              <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="host-valid-from">Início do vínculo</FieldLabel>
                        <Input id="host-valid-from" type="datetime-local" required value={hostValidFrom} onChange={(event) => setHostValidFrom(event.target.value)} className="min-h-11 bg-background" />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="host-valid-until">Fim do vínculo (opcional)</FieldLabel>
                        <Input id="host-valid-until" type="datetime-local" value={hostValidUntil} onChange={(event) => setHostValidUntil(event.target.value)} className="min-h-11 bg-background" />
                      </Field>
                    </FieldGroup>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Período de demonstração em horário local. A operação real converte os instantes conforme o contrato existente.
                    </p>
                    <Button className="min-h-11 w-full sm:w-auto" type="submit" disabled={!hostSelection}>
                      <Plus aria-hidden="true" />
                      Salvar vínculo
                    </Button>
                  </form>
                </section>
              </TabsContent>
            </Tabs>
          </section>
        ) : (
          <Empty className="min-h-64 rounded-lg border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Radio aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>Escolha um programa</EmptyTitle>
              <EmptyDescription>Os dados, horários e locutores vinculados aparecem nesta área.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </section>

      <section aria-labelledby="week-view-title" className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="week-view-title" className="text-xl font-semibold">Grade semanal · 7 dias</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Horários de Brasília. Selecione um horário para abrir o programa.
            </p>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 min-[390px]:grid-cols-2 xl:grid-cols-7">
          {weeklyPrograms.map(({ day, slots }) => (
            <section key={day} aria-label={day} className="min-w-0 rounded-lg border border-border bg-card">
              <h3 className="flex min-h-10 items-center justify-between gap-2 border-b border-border px-2 py-2 text-sm font-semibold">
                <span>{day}</span>
                <Badge variant="secondary" className="shrink-0 tabular-nums">{slots.length}</Badge>
              </h3>
              <div className="space-y-1 p-1.5">
                {slots.length === 0 ? (
                  <p className="px-1.5 py-2 text-xs text-muted-foreground">Sem horários.</p>
                ) : (
                  slots.map((slot) => (
                    <button
                      key={slot.id}
                      type="button"
                      aria-label={`Abrir ${slot.programName}, ${day}, ${toTime(slot.startMinute)} às ${toTime(slot.endMinute)}`}
                      onClick={() => {
                        setSelectedId(slot.programId);
                        setActiveTab("horarios");
                        resetSlotEditor();
                        setSimulationResult("");
                      }}
                      className={`min-h-16 w-full min-w-0 rounded-md border px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
                        slot.programId === selectedId
                          ? "border-primary bg-primary/5"
                          : "border-border bg-background hover:bg-muted/60"
                      }`}
                    >
                      <span className="block break-words text-xs font-semibold tabular-nums text-primary">
                        {toTime(slot.startMinute)}–{toTime(slot.endMinute)}
                        {slot.endMinute < slot.startMinute && " · madrugada"}
                      </span>
                      <span className="mt-1 block break-words text-xs font-medium leading-4">
                        {slot.programName}
                      </span>
                      {(!slot.active || !slot.programActive) && (
                        <span className="mt-1 block text-[11px] text-muted-foreground">
                          {slot.programActive ? "Faixa inativa" : "Programa inativo"}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      </section>

      <section aria-labelledby="exceptions-title" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
              <Clock3 aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 id="exceptions-title" className="font-semibold">Exceções e programas especiais</h2>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-muted-foreground">
                Uma exceção substitui o programa da semana ou interrompe a programação. Quando ativa, tem prioridade sobre a recorrência padrão.
              </p>
            </div>
          </div>
          <Button
            className="min-h-11 w-full shrink-0 sm:w-auto"
            onClick={() => {
              setOverrideEditingId(null);
              setOverrideDraft({
                programId: INTERRUPTION_VALUE,
                startsAt: "2026-12-13T00:00",
                endsAt: "2026-12-13T01:00",
                reason: "",
                active: true,
              });
            }}
          >
            <Plus aria-hidden="true" />
            Nova exceção
          </Button>
        </div>

        {overrides.length === 0 ? (
          <Empty className="mt-4 min-h-48 rounded-lg border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Clock3 aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>Nenhuma exceção cadastrada</EmptyTitle>
              <EmptyDescription>Crie uma substituição temporária ou uma interrupção local de demonstração.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="mt-4 divide-y divide-border">
            {overrides
              .slice()
              .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
              .map((override) => {
                const overrideProgram = programs.find((program) => program.id === override.programId);
                return (
                  <li key={override.id} className="flex min-w-0 flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="break-words font-semibold">
                          {overrideProgram?.name ?? "Interrupção da programação"}
                        </h3>
                        <Badge variant={override.active ? "secondary" : "outline"} className={override.active ? "bg-primary/10 text-primary" : ""}>
                          {override.active ? "Ativa" : "Inativa"}
                        </Badge>
                      </div>
                      <p className="mt-1 break-words text-sm leading-5">
                        {formatDateTime(override.startsAt)} até {formatDateTime(override.endsAt)}
                      </p>
                      <p className="mt-1 break-words text-sm leading-5 text-muted-foreground">{override.reason}</p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {overrideProgram ? "Substitui a semana por um programa especial." : "Interrompe a programação durante o período."}
                      </p>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:shrink-0">
                      <Button variant="outline" className="min-h-11" onClick={() => editOverride(override)}>
                        <Pencil aria-hidden="true" />
                        Editar
                      </Button>
                      <Button variant="outline" className="min-h-11" onClick={() => toggleOverride(override.id)}>
                        {override.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                        {override.active ? "Desativar" : "Ativar"}
                      </Button>
                    </div>
                  </li>
                );
              })}
          </ul>
        )}

        {overrideDraft && (
          <form onSubmit={saveOverride} className="mt-5 space-y-4 rounded-lg border border-primary/25 bg-primary/5 p-4">
            <div>
              <h3 className="font-semibold">{overrideEditingId ? "Editar exceção" : "Nova exceção"}</h3>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">
                Informe o período completo. A justificativa é interna e não aparece no institucional.
              </p>
            </div>
            <FieldGroup className="gap-4 sm:grid sm:grid-cols-2">
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="override-program">Programa especial</FieldLabel>
                <Select
                  value={overrideDraft.programId}
                  onValueChange={(value) => setOverrideDraft({ ...overrideDraft, programId: value })}
                >
                  <SelectTrigger id="override-program" className="min-h-11 bg-background">
                    <SelectValue placeholder="Selecione o programa especial" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={INTERRUPTION_VALUE}>Interromper a grade (sem programa no ar)</SelectItem>
                    {programs.map((program) => (
                      <SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="override-start">Início da exceção</FieldLabel>
                <Input id="override-start" type="datetime-local" required value={overrideDraft.startsAt} onChange={(event) => setOverrideDraft({ ...overrideDraft, startsAt: event.target.value })} className="min-h-11 bg-background" />
              </Field>
              <Field>
                <FieldLabel htmlFor="override-end">Fim da exceção</FieldLabel>
                <Input id="override-end" type="datetime-local" min={overrideDraft.startsAt} required value={overrideDraft.endsAt} onChange={(event) => setOverrideDraft({ ...overrideDraft, endsAt: event.target.value })} className="min-h-11 bg-background" />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="override-reason">Justificativa interna</FieldLabel>
                <Textarea id="override-reason" required minLength={5} maxLength={500} value={overrideDraft.reason} onChange={(event) => setOverrideDraft({ ...overrideDraft, reason: event.target.value })} className="min-h-20 bg-background" />
                <FieldDescription>De 5 a 500 caracteres; visível apenas na operação do painel.</FieldDescription>
              </Field>
              <label className="flex min-h-11 items-center gap-3 rounded-md border border-border bg-background px-3 text-sm font-medium sm:col-span-2">
                <input type="checkbox" className="size-4 accent-primary" checked={overrideDraft.active} onChange={(event) => setOverrideDraft({ ...overrideDraft, active: event.target.checked })} />
                Exceção ativa
              </label>
            </FieldGroup>
            <p className="text-xs leading-5 text-muted-foreground">
              Instantes desta prévia usam o horário local do dispositivo; no institucional, a grade é exibida em Brasília.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="min-h-11 w-full sm:w-auto" type="submit">Salvar exceção</Button>
              <Button className="min-h-11 w-full sm:w-auto" variant="outline" type="button" onClick={() => { setOverrideDraft(null); setOverrideEditingId(null); }}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </section>

      <Sheet open={slotEditorOpen} onOpenChange={(open) => { setSlotEditorOpen(open); if (!open) setSlotEditingId(null); }}>
        <SheetContent onCloseAutoFocus={(event) => { event.preventDefault(); slotEditorTrigger.current?.focus(); }} side="right" className="inset-0 m-auto flex h-fit max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[34rem] flex-col gap-0 overflow-hidden rounded-xl border-border bg-background p-0 text-foreground">
          <SheetHeader className="border-b border-border p-4 pr-14 text-left sm:p-5 sm:pr-16">
            <SheetTitle>{slotEditingId ? "Editar horário" : "Adicionar horários"}</SheetTitle>
            <SheetDescription>{selectedProgram?.name ?? "Programa"} · {slotEditingId ? "edite uma recorrência" : "repita o período nos dias escolhidos"}</SheetDescription>
          </SheetHeader>
          {selectedProgram && (
            <form onSubmit={saveSlot} className="flex min-h-0 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                {!slotEditingId ? (
                  <FieldSet className="gap-2">
                    <FieldLegend variant="label">Dias da recorrência</FieldLegend>
                    <div className="grid min-w-0 grid-cols-2 gap-2 min-[390px]:grid-cols-3">
                      {DAYS.map((day, weekday) => (
                        <label key={day} className="flex min-h-10 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-2.5 text-sm font-medium">
                          <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={slotWeekdays.includes(weekday)} onChange={(event) => setSlotWeekdays((current) => event.target.checked ? [...current, weekday].sort((a, b) => a - b) : current.filter((item) => item !== weekday))} />
                          <span className="break-words">{day}</span>
                        </label>
                      ))}
                    </div>
                  </FieldSet>
                ) : (
                  <Field>
                    <FieldLabel htmlFor="slot-weekday">Dia</FieldLabel>
                    <Select value={String(slotWeekday)} onValueChange={(value) => setSlotWeekday(Number(value))}>
                      <SelectTrigger id="slot-weekday" className="min-h-11 bg-background"><SelectValue placeholder="Selecione o dia" /></SelectTrigger>
                      <SelectContent>{DAYS.map((day, weekday) => <SelectItem key={day} value={String(weekday)}>{day}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                )}
                <FieldGroup className="gap-3 sm:grid sm:grid-cols-2">
                  <Field><FieldLabel htmlFor="slot-start">Início</FieldLabel><Input id="slot-start" type="time" required value={slotStart} onChange={(event) => setSlotStart(event.target.value)} className="min-h-11 bg-background" /></Field>
                  <Field><FieldLabel htmlFor="slot-end">Fim</FieldLabel><Input id="slot-end" type="time" required value={slotEnd} onChange={(event) => setSlotEnd(event.target.value)} className="min-h-11 bg-background" /></Field>
                  <Field><FieldLabel htmlFor="slot-valid-from">Vigência inicial</FieldLabel><Input id="slot-valid-from" type="date" required value={slotValidFrom} onChange={(event) => setSlotValidFrom(event.target.value)} className="min-h-11 bg-background" /></Field>
                  <Field><FieldLabel htmlFor="slot-valid-until">Vigência final (opcional)</FieldLabel><Input id="slot-valid-until" type="date" min={slotValidFrom} value={slotValidUntil} onChange={(event) => setSlotValidUntil(event.target.value)} className="min-h-11 bg-background" /></Field>
                </FieldGroup>
                <p className="text-xs leading-5 text-muted-foreground">As demais faixas não mudam. Um fim anterior ao início atravessa a madrugada.</p>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-border bg-background p-4 sm:flex-row sm:justify-end sm:p-5">
                <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto" onClick={resetSlotEditor}>Cancelar</Button>
                <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!slotEditingId && slotWeekdays.length === 0}><Check aria-hidden="true" />{slotEditingId ? "Salvar horário" : "Adicionar horários"}</Button>
              </div>
            </form>
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={programDraft !== null} onOpenChange={(open) => { if (!open) setProgramDraft(null); }}>
        <SheetContent onCloseAutoFocus={(event) => { event.preventDefault(); programEditorTrigger.current?.focus(); }} side="right" className="flex h-dvh w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden border-border bg-background p-0 text-foreground sm:w-[min(42rem,calc(100vw-2rem))]">
          <SheetHeader className="border-b border-border p-5 pr-14 text-left sm:p-6 sm:pr-16">
            <SheetTitle>{programDraft?.id ? "Editar programa" : "Novo programa"}</SheetTitle>
            <SheetDescription>
              Edite os dados públicos, a capa e o estado. Salvar gera uma revisão pendente local.
            </SheetDescription>
          </SheetHeader>
          {programDraft && (
            <form onSubmit={saveProgram} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
                <FieldGroup className="gap-4 sm:grid sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="program-name">Nome do programa</FieldLabel>
                    <Input
                      id="program-name"
                      required
                      minLength={2}
                      maxLength={160}
                      value={programDraft.name}
                      onChange={(event) => setProgramDraft({ ...programDraft, name: event.target.value })}
                      className="min-h-11"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="program-slug">Slug</FieldLabel>
                    <Input
                      id="program-slug"
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      maxLength={120}
                      value={programDraft.slug}
                      onChange={(event) => setProgramDraft({ ...programDraft, slug: event.target.value })}
                      className="min-h-11"
                    />
                    <FieldDescription>Endereço curto e único; use letras minúsculas e hífens.</FieldDescription>
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="program-description">Descrição curta</FieldLabel>
                    <Textarea
                      id="program-description"
                      maxLength={1000}
                      value={programDraft.description}
                      onChange={(event) => setProgramDraft({ ...programDraft, description: event.target.value })}
                      className="min-h-24"
                    />
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="program-presenters">Locutores/apresentadores (nomes públicos)</FieldLabel>
                    <Input
                      id="program-presenters"
                      placeholder="Ex.: Nome público 1, Nome público 2"
                      value={programDraft.presenters}
                      onChange={(event) => setProgramDraft({ ...programDraft, presenters: event.target.value })}
                      className="min-h-11"
                    />
                    <FieldDescription>
                      Separe nomes por vírgula. Estes nomes públicos não concedem acesso operacional.
                    </FieldDescription>
                  </Field>
                </FieldGroup>

                <section aria-labelledby="program-cover-title" className="space-y-4 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
                  <div>
                    <h3 id="program-cover-title" className="flex items-center gap-2 text-sm font-semibold">
                      <ImagePlus aria-hidden="true" className="size-4 text-primary" />
                      Imagem, capa e cor
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      Prévia 16:9. A imagem escolhida fica no navegador e nunca é enviada por esta POC.
                    </p>
                  </div>
                  <ProgramCover
                    program={programDraft}
                    includeName
                    className="aspect-video w-full max-w-lg"
                  />
                  <Field>
                    <FieldLabel htmlFor="program-image-file">Selecionar imagem de capa (opcional)</FieldLabel>
                    <Input
                      id="program-image-file"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      onChange={(event) => changeProgramCover(event.target.files?.[0])}
                      className="min-h-11 cursor-pointer bg-background file:mr-3 file:rounded file:border-0 file:bg-primary/10 file:px-2 file:py-1 file:text-xs file:font-medium file:text-primary"
                    />
                    <FieldDescription>JPEG, PNG, WebP ou AVIF, até 10 MiB. Somente prévia local.</FieldDescription>
                  </Field>
                  <div>
                    <p className="mb-2 text-sm font-medium">Cor da capa</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {COVER_THEMES.map((theme) => (
                        <button
                          key={theme.id}
                          type="button"
                          aria-pressed={programDraft.coverTheme === theme.id}
                          onClick={() => setProgramDraft({ ...programDraft, coverTheme: theme.id })}
                          className={`flex min-h-11 min-w-0 items-center gap-2 rounded-md border px-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                            programDraft.coverTheme === theme.id ? "border-primary bg-primary/5" : "border-border bg-background"
                          }`}
                        >
                          <span className={`size-5 shrink-0 rounded-full bg-gradient-to-br ${theme.className}`} aria-hidden="true" />
                          <span className="break-words">{theme.label}</span>
                          {programDraft.coverTheme === theme.id && <Check aria-hidden="true" className="ml-auto size-4 shrink-0 text-primary" />}
                        </button>
                      ))}
                    </div>
                  </div>
                  {programDraft.coverUrl && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 w-full sm:w-auto"
                      onClick={() => setProgramDraft({ ...programDraft, coverUrl: undefined })}
                    >
                      Remover imagem local
                    </Button>
                  )}
                </section>

                <label className="flex min-h-11 items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={programDraft.active}
                    onChange={(event) => setProgramDraft({ ...programDraft, active: event.target.checked })}
                  />
                  Programa ativo
                </label>

                <Alert className="bg-muted/30">
                  <AlertDescription>
                    Salvar atualiza somente esta fixture. Na tela real, salvar e publicar são ações separadas.
                  </AlertDescription>
                </Alert>
              </div>
              <div className="flex flex-col gap-2 border-t border-border bg-background p-4 sm:flex-row sm:justify-end sm:p-5">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-full sm:w-auto"
                  onClick={() => setProgramDraft(null)}
                >
                  Cancelar
                </Button>
                <Button type="submit" className="min-h-11 w-full sm:w-auto">
                  <Check aria-hidden="true" />
                  Salvar programa
                </Button>
              </div>
            </form>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar publicação demonstrativa?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta confirmação muda somente o estado e a revisão das fixtures nesta tela. Não chama a API,
              não publica no institucional e não altera dados ou permissões reais.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Voltar</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={confirmDemoPublication}>
              Confirmar publicação demonstrativa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

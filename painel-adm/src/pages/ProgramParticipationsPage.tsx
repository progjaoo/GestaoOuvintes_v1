import { Navigate } from "react-router-dom";
export { PollParticipationsPanel as PollParticipations } from "@/components/polls/PollParticipationsPanel";
export function ProgramParticipationsPage() { return <Navigate to="/enquetes" replace />; }

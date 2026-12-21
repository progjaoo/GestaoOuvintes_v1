import { env } from '../config/env.js';
import { canSendTeamPreviewEmail } from '../config/team-preview.js';
export async function sendListenerEmail(input: {email:string;token:string;kind:'verify'|'reset';id:string}) {
  if (!canSendTeamPreviewEmail(env.TEAM_PREVIEW_ENABLED, input.email)) return 'not_configured';
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL || !env.LISTENER_APP_BASE_URL) return 'not_configured';
  const link = new URL('/minha-conta',env.LISTENER_APP_BASE_URL);
  link.hash = new URLSearchParams({action:input.kind,token:input.token}).toString();
  const subject = input.kind === 'verify' ? 'Confirme seu cadastro de ouvinte - Radio 88 FM' : 'Recupere seu acesso de ouvinte - Radio 88 FM';
  const text = `${subject}\n${link.toString()}\nLink de uso unico, valido por 30 minutos. Nunca compartilhe sua senha. Se nao solicitou, ignore esta mensagem.`;
  try {
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':'listener-account/'+input.id},
      body:JSON.stringify({from:env.RESEND_FROM_EMAIL,to:[input.email],subject,text}),signal:AbortSignal.timeout(8000),
    });
    if (!response.ok) return 'failed';
    // A successful HTTP status alone does not prove provider acceptance.
    const accepted = await response.json() as {id?: unknown};
    return typeof accepted.id === 'string' && accepted.id.length > 0 ? 'sent' : 'uncertain';
  } catch { return 'uncertain'; }
}

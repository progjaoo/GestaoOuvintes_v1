import { setTimeout } from 'node:timers/promises';
import { env } from '../config/env.js';
import { closeDatabase } from '../database/client.js';
import { cleanupListenerIdentity,dispatchListenerEmail } from '../services/listener-email-outbox.js';
if(!env.LISTENER_ACCOUNTS_ENABLED)throw new Error('Listener accounts are disabled.');
let stopping=false;
process.on('SIGTERM',()=>{stopping=true;});process.on('SIGINT',()=>{stopping=true;});
while(!stopping){
  try{await cleanupListenerIdentity();const result=await dispatchListenerEmail();if(result.processed && result.status!=='sent' && result.status!=='expired')console.error(JSON.stringify({component:'listener-email',status:result.status}));}catch{console.error('Listener email worker failed; will retry without logging payloads.');}
  if(!stopping)await setTimeout(5000);
}
await closeDatabase();

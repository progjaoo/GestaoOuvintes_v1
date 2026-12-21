import {randomBytes} from 'node:crypto';
import {pool} from '../../database/client.js';
import {CommercialIntakeError,type CommercialIntakeRepository} from './application.js';
import type {CommercialInquiryInput} from './schema.js';
export class PostgresCommercialIntake implements CommercialIntakeRepository {
 async findReceipt(key:string){const result=await pool.query<{receipt:string;payload_hash:string}>('SELECT receipt,payload_hash FROM commercial_inquiries WHERE idempotency_key=$1',[key]);const row=result.rows[0];return row?{receipt:row.receipt,hash:row.payload_hash}:null;}
 async receive(input:CommercialInquiryInput,key:string,hash:string,programSnapshot:unknown){
  const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
   const prior=await client.query<{payload_hash:string;receipt:string}>('SELECT payload_hash,receipt FROM commercial_inquiries WHERE idempotency_key=$1',[key]);
   if(prior.rows[0]){if(prior.rows[0].payload_hash!==hash)throw new CommercialIntakeError(409,'IDEMPOTENCY_CONFLICT','O pedido mudou. Inicie um novo envio.');await client.query('COMMIT');return {receipt:prior.rows[0].receipt,created:false};}
   const contact=await client.query<{id:string}>('INSERT INTO commercial_contacts(email_normalized,name) VALUES($1,$2) ON CONFLICT(email_normalized) DO UPDATE SET email_normalized=EXCLUDED.email_normalized RETURNING id',[input.contact.email,input.contact.name]);
   const contactId=contact.rows[0]!.id,receipt='88-'+randomBytes(16).toString('hex');
   const saved=await client.query<{id:string}>('INSERT INTO commercial_inquiries(receipt,idempotency_key,payload_hash,contact_id,payload,program_snapshot) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb) RETURNING id',[receipt,key,hash,contactId,JSON.stringify(input),JSON.stringify(programSnapshot)]);
   await client.query("INSERT INTO commercial_inquiry_history(inquiry_id,kind) VALUES($1,'received')",[saved.rows[0]!.id]);
   await client.query("INSERT INTO commercial_outbox(aggregate_id,kind) VALUES($1,'inquiry_received')",[saved.rows[0]!.id]);
   if(input.preferences.commercialUpdatesRequested){await client.query('INSERT INTO commercial_update_subscriptions(contact_id) VALUES($1) ON CONFLICT DO NOTHING',[contactId]);await client.query("INSERT INTO commercial_consent_events(contact_id,kind,notice_version,origin) VALUES($1,'intent',$2,'commercial_inquiry')",[contactId,input.privacyVersion]);}
   await client.query('COMMIT');return {receipt,created:true};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }
}

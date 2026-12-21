import {createHash} from 'node:crypto';
import type {CommercialInquiryInput} from './schema.js';
export interface CommercialIntakeRepository {
 findReceipt(key:string):Promise<{receipt:string;hash:string}|null>;
 receive(input:CommercialInquiryInput,key:string,hash:string,programSnapshot:unknown):Promise<{receipt:string;created:boolean}>;
}
export class CommercialIntakeError extends Error {constructor(public readonly status:number,public readonly code:string,message:string){super(message);}}
export async function receiveCommercialInquiry(input:CommercialInquiryInput,key:string,repository:CommercialIntakeRepository,programReader:(id:string)=>Promise<unknown|null>){
 const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
 const previous=await repository.findReceipt(key);
 if(previous){if(previous.hash!==hash)throw new CommercialIntakeError(409,'IDEMPOTENCY_CONFLICT','O pedido mudou. Inicie um novo envio.');return {receipt:previous.receipt,created:false};}
 const program=input.campaign.programId?await programReader(input.campaign.programId):null;
 if(input.campaign.programId&&!program)throw new CommercialIntakeError(400,'PROGRAM_UNAVAILABLE','Escolha um programa publicado.');
 return repository.receive(input,key,hash,program);
}

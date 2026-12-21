import {it,expect,vi} from 'vitest';
import {receiveCommercialInquiry} from '../../src/modules/commercial/application.js';
import {commercialInquirySchema} from '../../src/modules/commercial/schema.js';
const input=commercialInquirySchema.parse({schemaVersion:1,contact:{name:'Synthetic',email:'s@example.test',company:'Synthetic company',city:'Synthetic city',phone:null,role:null},campaign:{programId:null,format:null,desiredPeriod:null,message:null},preferences:{commercialUpdatesRequested:false},privacyVersion:'commercial-v1'});
it('checks persisted idempotency before asking a changed catalog',async()=>{
 const receive=vi.fn(),reader=vi.fn();const firstRepository={findReceipt:async()=>null,receive:async(_i:any,_k:string,hash:string)=>({receipt:hash,created:true})};
 const first=await receiveCommercialInquiry(input,'key',firstRepository,reader);
 const second=await receiveCommercialInquiry(input,'key',{findReceipt:async()=>({receipt:'existing',hash:first.receipt}),receive},reader);
 expect(second).toEqual({receipt:'existing',created:false});expect(reader).not.toHaveBeenCalled();expect(receive).not.toHaveBeenCalled();
});

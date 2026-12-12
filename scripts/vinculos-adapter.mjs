import {ID,copy,equal,serial,activeGM,esc} from './core.mjs';
import {read,save,ensure} from './db.mjs';
import {checkBusy} from './actor-links.mjs';
import {balance,money} from './model.mjs';
import {storageBusy} from './logistica.mjs';
const snapshot=(s,base,scene)=>({wallets:[balance(s,base.uuid),balance(s,scene.uuid)],currency:[s.walletCurrencies?.[base.uuid]??null,s.walletCurrencies?.[scene.uuid]??null],records:Object.values(s.records).filter(r=>[base.uuid,scene.uuid].includes(r.actorUuid))});
export const adaptadorVinculos={
 inspect({base,scene,related=[]}){const s=read();checkBusy(s,base,scene);for(const t of related)checkBusy(s,base,t.actor);if(storageBusy(s))throw Error('Confira a transferência pendente na Logística antes de vincular.');return snapshot(s,base,scene);},
 html(s){return `<p>Saques e Mercantes: escolha uma carteira, sem somar cópias do mesmo saldo.</p><label>Carteira<select name="wallet" required><option value="">Escolha o saldo</option><option value="base">Ficha principal: ${esc(money(s.wallets[0],read()))}</option><option value="scene">Token: ${esc(money(s.wallets[1],read()))}</option></select></label>`;},
 prepare({base,scene},expected,d){
  if(!['base','scene'].includes(d.wallet))throw Error('Escolha a carteira que será mantida.');
  const records=[];
  for(const id of new Set([...(d.expected.base.items??[]),...(d.expected.scene.items??[])].map(i=>i._id))){
   const b=d.expected.base.items?.find(i=>i._id===id),c=d.expected.scene.items?.find(i=>i._id===id),pick=equal(b,c)?'base':d.choices[id],item=pick==='base'?b:c;
   const rows=expected.records.filter(r=>r.itemId===id),source=pick==='base'?base.uuid:scene.uuid;
   const record=item?.flags?.[ID]?.record,selected=record?rows.find(r=>r.id===record):rows.find(r=>r.actorUuid===source);
   if(item?.flags?.[ID]?.record&&!selected)throw Error('Registro privado de item indisponível. Confira a identificação antes de vincular.');
   if(selected)records.push({...copy(selected),actorUuid:base.uuid});
  }
  return {baseUuid:base.uuid,sceneUuid:scene.uuid,expected:copy(expected),records,wallet:d.wallet==='base'?0:1};
 },
 async apply(plan,{operation}){return serial(async()=>{
  if(!activeGM())throw Error('Esta integração exige o Mestre ativo.');await ensure();const s=read();
  if(s.coreActorLinks?.[operation.id])return;
  const base=await fromUuid(plan.baseUuid),scene=await fromUuid(plan.sceneUuid);if(!base||!scene)throw Error('Ficha indisponível para conferir os registros comerciais.');
  checkBusy(s,base,scene);if(storageBusy(s)||!equal(snapshot(s,base,scene),plan.expected))throw Error('A carteira ou os registros comerciais mudaram. Confira antes de retomar o vínculo.');
  for(const r of plan.expected.records)delete s.records[r.id];for(const r of plan.records)s.records[r.id]=copy(r);
  s.wallets[plan.baseUuid]=plan.expected.wallets[plan.wallet];delete s.wallets[plan.sceneUuid];s.walletCurrencies??={};
  if(plan.expected.currency[plan.wallet])s.walletCurrencies[plan.baseUuid]=plan.expected.currency[plan.wallet];else delete s.walletCurrencies[plan.baseUuid];delete s.walletCurrencies[plan.sceneUuid];
  s.coreActorLinks??={};s.coreActorLinks[operation.id]={baseUuid:plan.baseUuid,sceneUuid:plan.sceneUuid};await save(s);
  if(!read().coreActorLinks?.[operation.id])throw Error('Registros comerciais não confirmados. Retome a conferência.');
 });}
};

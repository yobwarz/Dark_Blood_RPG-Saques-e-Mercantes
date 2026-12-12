import {isLinkStep,applyLinkStep,unchangedLinkStep} from './actor-links.mjs';
import {installedReason} from './instalados.mjs';
import {ID,uid,copy,equal,flag,ref,activeGM,esc} from './core.mjs';
import {read,save} from './db.mjs';
import {actor,clean,blocked} from './adapter.mjs';
export async function start(after,{steps=[],name,key}){if(!activeGM())throw Error('Somente o Mestre ativo executa a transferência.');const current=read();if(current.pending)throw Error('Confira a operação pendente.');for(const st of steps){const a=st.actorUuid?await actor(st.actorUuid):null,i=a?.items.get(st.id);const world=st.kind?.startsWith('world')&&st.kind!=='worldCreate'?await fromUuid('Item.'+st.id):null;const reason=['create','worldCreate'].includes(st.kind)?installedReason(st.data):world?blocked(world):i?blocked(i):'';if(reason)throw Error(reason);}const id=uid();steps=steps.map(step=>({...copy(step),id:step.id??uid()}));await save({...current,pending:{id,name,key,steps,after:copy(after),phase:'applying'}});return resume();}
export async function resume(){if(!activeGM())throw Error('Somente o Mestre ativo pode retomar.');let s=read(),tx=s.pending;if(!tx)return;
 if(tx.phase==='applying'){
  for(const st of tx.steps){if(!activeGM())throw Error('O Mestre ativo mudou. Retome no novo Mestre.');
   if(isLinkStep(st)){await applyLinkStep(st,tx);continue;}
   if(st.kind==='worldAccess'){const i=await ref('Item.'+st.id);if(equal(i.ownership,st.after))continue;if(!equal(i.ownership,st.before))throw Error('As permissões do item mudaram. Confira antes de retomar.');await i.update({ownership:copy(st.after)},{saquesTransaction:tx.id});continue;}
   if(st.kind==='worldCreate'){let i=await fromUuid('Item.'+st.id);if(i){if(flag(i,'transaction')!==tx.id)throw Error('ID de item da cena ocupado.');}else{await Item.create({...copy(st.data),_id:st.id,flags:{...st.data.flags,[ID]:{...st.data.flags?.[ID],transaction:tx.id,provisional:true}}},{keepId:true,saquesTransaction:tx.id});i=await fromUuid('Item.'+st.id);}if(!i||flag(i,'transaction')!==tx.id)throw Error('Item da cena não confirmado. Retome a operação.');continue;}
   if(st.kind==='worldDelete'||st.kind==='worldUpdate'){const i=await fromUuid('Item.'+st.id);if(!i){if(st.kind==='worldDelete')continue;throw Error('Item da cena removido durante a operação.');}const data=clean(i);if(st.kind==='worldUpdate'&&equal(data,st.after))continue;if(!equal(data,st.before))throw Error('O item da cena mudou. Confira antes de retomar.');const reason=blocked(i);if(reason)throw Error(reason);if(st.kind==='worldDelete')await i.delete({saquesTransaction:tx.id});else await i.update({system:copy(st.after.system),flags:copy(st.after.flags),name:st.after.name,img:st.after.img},{saquesTransaction:tx.id});continue;}
   if(st.kind==='sceneDelete'||st.kind==='actorDelete'){const doc=await fromUuid(st.uuid);if(!doc)continue;if(!equal(snapshot(doc),st.before))throw Error('O documento antigo mudou. Confira a migração antes de retomar.');await doc.delete({saquesTransaction:tx.id});continue;}
   if(st.kind==='tile'){const scene=await ref(st.sceneUuid);let old=scene.tiles.get(st.id);if(old){if(flag(old,'transaction')!==tx.id)throw Error('ID de imagem ocupado.');}else{await scene.createEmbeddedDocuments('Tile',[{...copy(st.data),_id:st.id,flags:{...st.data.flags,[ID]:{...st.data.flags?.[ID],transaction:tx.id}}}],{keepId:true,saquesTransaction:tx.id});old=scene.tiles.get(st.id);}if(!old||flag(old,'transaction')!==tx.id)throw Error('Imagem da pilha não confirmada. Retome a operação.');continue;}
   if(st.kind==='token'){
    const scene=await ref(st.sceneUuid);const old=scene.tokens.get(st.id);if(old){if(flag(old,'transaction')!==tx.id)throw Error('ID de token ocupado por outro documento.');}else await scene.createEmbeddedDocuments('Token',[{...st.data,_id:st.id,flags:{...st.data.flags,[ID]:{...st.data.flags?.[ID],transaction:tx.id}}}],{keepId:true,saquesTransaction:tx.id});continue;
   }
   const a=await actor(st.actorUuid),i=a.items.get(st.id);
   if(st.kind==='create'){
    if(i){if(flag(i,'transaction')!==tx.id)throw Error('ID de item ocupado por outro documento.');}
    else await a.createEmbeddedDocuments('Item',[{...copy(st.data),_id:st.id,flags:{...st.data.flags,[ID]:{...st.data.flags?.[ID],transaction:tx.id,provisional:true}}}],{keepId:true,saquesTransaction:tx.id});
   }else if(st.kind==='delete'){
    if(!i)continue;const reason=blocked(i);if(reason)throw Error(reason);if(!equal(clean(i),st.before))throw Error('A origem mudou; confira '+i.name+' antes de retomar.');await a.deleteEmbeddedDocuments('Item',[i.id],{saquesTransaction:tx.id});if(a.items.get(i.id))throw Error('A remoção do item não foi confirmada. Retome a conferência.');
   }else if(st.kind==='update'){
    if(!i)throw Error('A origem foi removida. Confira a operação.');const data=clean(i);if(equal(data,st.after))continue;const reason=blocked(i);if(reason)throw Error(reason);if(!equal(data,st.before))throw Error('O item mudou durante a transferência: '+i.name);
    await a.updateEmbeddedDocuments('Item',[{_id:i.id,system:copy(st.after.system),flags:copy(st.after.flags),name:st.after.name,img:st.after.img}],{saquesTransaction:tx.id});
   }else throw Error('Etapa de transação inválida.');
  }
  const after=copy(tx.after);after.pending={...tx,phase:'committed',after:null};await save(after);s=read();tx=s.pending;
 }
 if(tx.phase==='committed'){
  for(const st of tx.steps.filter(st=>['create','worldCreate'].includes(st.kind))){const a=st.kind==='create'?await actor(st.actorUuid):null,i=a?a.items.get(st.id):await fromUuid('Item.'+st.id);if(!i||flag(i,'transaction')!==tx.id)throw Error('Produto entregue indisponível; confira antes de liberar.');if(flag(i,'provisional'))await i.update({['flags.'+ID+'.provisional']:false},{saquesTransaction:tx.id});}
  const after=read();after.pending=null;await save(after);
 }
}
export async function cancel(){if(!activeGM())throw Error('Somente o Mestre ativo pode cancelar.');const s=read(),t=s.pending;if(!t)return;if(t.phase!=='applying')throw Error('A operação já foi confirmada. Retome para liberar os itens.');for(const st of t.steps){if(isLinkStep(st)){if(!await unchangedLinkStep(st))throw Error('A unificação já começou. Retome a conferência.');continue;}if(st.kind==='worldAccess'){const i=await ref('Item.'+st.id);if(!equal(i.ownership,st.before))throw Error('As permissões já mudaram. Retome a operação.');continue;}if(st.kind==='worldCreate'){if(await fromUuid('Item.'+st.id))throw Error('Item já criado. Retome a operação.');continue;}if(['worldDelete','worldUpdate'].includes(st.kind)){const d=await fromUuid('Item.'+st.id);if(!d||!equal(clean(d),st.before))throw Error('Item da cena alterado. Retome a operação.');continue;}if(['sceneDelete','actorDelete'].includes(st.kind)){const d=await fromUuid(st.uuid);if(!d||!equal(snapshot(d),st.before))throw Error('Há efeito de migração aplicado. Retome a operação.');continue;}if(st.kind==='tile'){const scene=await ref(st.sceneUuid);if(scene.tiles.get(st.id))throw Error('Imagem já criada. Retome a operação.');continue;}if(st.kind==='token'){const scene=await ref(st.sceneUuid);if(scene.tokens.get(st.id))throw Error('Já existe um recipiente criado. Retome a operação.');continue;}const a=await actor(st.actorUuid),i=a.items.get(st.id);if(st.kind==='create'&&i)throw Error('Já existe um produto criado. Retome a operação.');if(st.kind!=='create'&&(!i||!equal(clean(i),st.before)))throw Error('A origem já mudou. Retome em vez de cancelar.');}s.pending=null;await save(s);}
export function protectItem(item,changes,options={}){if(flag(item,'lock')&&options.saquesStorageTransaction!==flag(item,'lock')){ui.notifications.warn('Item reservado para conferência na Logística.');return false;}if(flag(item,'provisional')&&options.saquesTransaction!==flag(item,'transaction')){ui.notifications.warn('Entrega pendente de conferência pelo Mestre.');return false;}}
export function protectAttack(a,item){if(flag(item,'provisional')||flag(item,'lock')){ui.notifications.warn('Conclua a entrega antes de usar este item.');return false;}}

export function snapshot(doc){const data=copy(doc.toObject());delete data._stats;return data;}

import {quickPile} from './piles.mjs';
import {ID,uid,copy,gm,ref,text,all,integer,owner} from './core.mjs';
import {entity} from './model.mjs';
import * as A from './adapter.mjs';
import {findEntity} from './commerce.mjs';
import {find} from './sessions.mjs';
async function reward(doc,rows,notes,seen,s,depth=0){if(depth>5||rows.length>300)throw Error('Limite de importação excedido.');if(doc.documentName==='RollTable'){if(seen.has(doc.uuid))throw Error('Tabela recursiva.');const chain=new Set([...seen,doc.uuid]),draw=await doc.draw({displayChat:false});for(const r of draw.results??[]){let uuid=r.documentUuid;if(!uuid&&r.documentCollection&&r.documentId)uuid=r.documentCollection.startsWith('Compendium.')?`${r.documentCollection}.${r.documentId}`:`${r.documentCollection}.${r.documentId}`;const target=uuid?await fromUuid(uuid):null;if(target)await reward(target,rows,notes,chain,s,depth+1);else notes.push(text(r.description??r.text??'Resultado textual sem documento',2000));}return;}
 if(doc.documentName==='Actor'){for(const i of all(doc.items))await reward(i,rows,notes,seen,s,depth+1);return;}
 if(doc.documentName!=='Item'||!A.physical(doc)||!A.qty(doc))return;
 const r=A.rowFromItem(s,doc);if(r.blocked)throw Error(r.blocked);if(doc.pack||doc.parent?.pack||(!doc.parent&&r.source?.kind!=='world'))r.source=null;r.id=uid();rows.push(r);
}
export async function dropped(s,d,user){gm(user);const doc=await ref(d.uuid),rows=[],notes=[];await reward(doc,rows,notes,new Set(),s);if(!rows.length&&!notes.length){if(doc.documentName==='Actor')throw Error(`O ator “${doc.name}” não possui Armas, Proteções ou Equipamentos transferíveis com quantidade disponível. Adicione-os ao inventário do ator ou arraste um Item de biblioteca para o conjunto. Habilidades, ataques naturais e itens virtuais não geram espólios.`);throw Error('Arraste uma Arma, Proteção ou Equipamento do Sangue Escuro com quantidade disponível. Habilidades, ataques naturais e itens virtuais não geram espólios.');}const steps=[];
 if(d.sessionId){const x=find(s,d.sessionId);if(x.status!=='draft')throw Error('Arraste itens antes de enviar.');const existing=new Set(x.extras.filter(r=>r.source).map(r=>(r.source.itemUuid??r.source.actorUuid+':'+r.source.itemId)));for(const r of rows){if(r.source&&existing.has((r.source.itemUuid??r.source.actorUuid+':'+r.source.itemId)))throw Error('Este item já está no conjunto.');x.extras.push(r);}x.notes.push(...notes);return {note:`${rows.length} lote(s) adicionados à distribuição.`};}
 const e=findEntity(s,d.entityId);if(notes.length)throw Error('A tabela contém texto sem item. Use uma distribuição para revisar: '+notes.join(' • '));
 for(const r of rows){if(r.source){if(r.source.kind==='world'&&e.itemUuids?.includes(r.source.itemUuid)||r.source.actorUuid&&r.source.actorUuid===e.actorUuid)throw Error('O item já pertence a este estoque.');A.consume(s,r,r.qty,steps);}if(e.storage==='world')A.worldDelivery(s,e,r,r.qty,steps);else if(e.virtual)e.items.push({...copy(r),id:uid(),source:null});else A.delivery(s,r,{uuid:e.actorUuid},r.qty,steps);}return {steps,note:`${rows.length} lote(s) adicionados a ${e.name}.`};
}
export const quick=quickPile;

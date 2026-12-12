// Compatibilidade de recuperação: aplica apenas etapas já gravadas por versões anteriores.
import {ID,all,copy,equal,gm,activeGM,ref,flag,esc,uid} from './core.mjs';
import {clean,blocked} from './adapter.mjs';
import {balance,money} from './model.mjs';

const withoutStats=v=>Array.isArray(v)?v.map(withoutStats):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>k!=='_stats').map(([k,x])=>[k,withoutStats(x)])):v;
const itemData=i=>withoutStats({...clean(i),_id:i.id});
const tokenState=t=>({actorId:t.actorId,actorLink:!!t.actorLink,delta:copy(t.toObject().delta??{})});
const inventory=a=>all(a.items).map(itemData).sort((a,b)=>a._id.localeCompare(b._id));
function sourceOf(t){return game.actors.get(t.actorId);}
export function independentTokens(){return all(game.scenes).flatMap(s=>all(s.tokens)).filter(t=>!t.actorLink&&t.actor?.type==='character'&&sourceOf(t)?.type==='character'&&!flag(sourceOf(t),'holder'));}
export function actorLabel(a){if(!a.isToken&&!a.token)return a.name;const t=a.token;return `${a.name} · ${t?.parent?.name??'Cena'} (independente)`;}
export function checkBusy(s,base,synthetic){
 const keys=new Set([base.uuid,synthetic.uuid]),has=k=>keys.has(k);
 if(s.pending)throw Error('Retome a operação pendente antes de unificar.');
 if(s.entities.some(e=>has(e.actorUuid)))throw Error('Este personagem está vinculado a um recipiente ou mercante. Remova esse vínculo antes de unificar.');
 if(s.sessions.some(x=>x.status!=='done'&&((x.participants??[]).some(has)||(x.sources??[]).some(r=>has(r.actorUuid)))))throw Error('Conclua ou remova as distribuições deste personagem antes de unificar.');
 if((s.offers??[]).some(o=>o.status==='pending'&&(has(o.source)||has(o.recipient))))throw Error('Conclua ou cancele as ofertas deste personagem antes de unificar.');
 if(s.buybacks.some(o=>o.status==='available'&&has(o.actorUuid)))throw Error('Encerre a sessão de recompra deste personagem antes de unificar.');
 if(s.identifications.some(o=>['pending','quoted'].includes(o.status)&&has(o.actorUuid)))throw Error('Conclua as identificações deste personagem antes de unificar.');
 if((s.serviceOrders??[]).some(o=>o.status==='paid'&&has(o.actor)))throw Error('Conclua os serviços deste personagem antes de unificar.');
 for(const a of [base,synthetic])for(const i of all(a.items)){const reason=blocked(i);if(reason)throw Error(`${i.name}: ${reason}. Libere o equipamento antes de unificar.`);}
}
export function isLinkStep(st){return ['reconcileItem','prototypeLink','linkToken'].includes(st.kind);}
export async function applyLinkStep(st,tx){
 if(st.kind==='linkToken'){const t=await ref(st.uuid);if(t.actorLink&&t.actorId===st.before.actorId)return;if(!equal(tokenState(t),st.before))throw Error('O token independente mudou. Confira a cópia anterior e retome.');await t.update({actorLink:true},{saquesTransaction:tx.id});if(!t.actorLink)throw Error('O vínculo do token não foi confirmado. Retome a conferência.');return;}
 const a=await ref(st.actorUuid);
 if(st.kind==='prototypeLink'){if(a.prototypeToken?.actorLink)return;await a.update({'prototypeToken.actorLink':true},{saquesTransaction:tx.id});if(!a.prototypeToken?.actorLink)throw Error('O vínculo do token padrão não foi confirmado. Retome.');return;}
 const i=a.items.get(st.id);if(!i)throw Error('O item foi removido durante a unificação.');if(equal(itemData(i),st.after))return;if(!equal(itemData(i),st.before))throw Error('O item mudou durante a unificação. Confira antes de retomar.');const reason=blocked(i);if(reason)throw Error(reason);const data=copy(st.after);delete data._id;await i.update(data,{diff:false,recursive:false,saquesTransaction:tx.id});if(!equal(itemData(i),st.after))throw Error('A atualização do item não foi confirmada. Retome a conferência.');
}
export async function unchangedLinkStep(st){if(st.kind==='linkToken'){const t=await ref(st.uuid);return equal(tokenState(t),st.before);}const a=await ref(st.actorUuid);return st.kind==='prototypeLink'?!!a.prototypeToken?.actorLink===st.before:equal(itemData(a.items.get(st.id)),st.before);}

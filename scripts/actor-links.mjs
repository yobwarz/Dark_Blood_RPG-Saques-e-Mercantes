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
function checkBusy(s,base,synthetic){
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
export async function linkReview(s,tokenUuid,user=game.user){
 gm(user);const t=await ref(tokenUuid),base=sourceOf(t),synthetic=t.actor;
 if(t.documentName!=='Token'||t.actorLink||base?.type!=='character'||synthetic?.type!=='character'||base.uuid===synthetic.uuid||flag(base,'holder'))throw Error('Escolha um token de sobrevivente independente com ficha principal existente.');
 checkBusy(s,base,synthetic);
 const baseItems=inventory(base),sceneItems=inventory(synthetic),ids=[...new Set([...baseItems,...sceneItems].map(i=>i._id))];
 const rows=ids.map(id=>{const a=baseItems.find(i=>i._id===id),b=sceneItems.find(i=>i._id===id);return {id,base:a??null,scene:b??null,same:!!a&&!!b&&equal(a,b)};});
 const expected={baseItems,sceneItems,token:tokenState(t),wallets:[balance(s,base.uuid),balance(s,synthetic.uuid)],currency:[s.walletCurrencies?.[base.uuid]??null,s.walletCurrencies?.[synthetic.uuid]??null]};
 return {tokenUuid:t.uuid,baseUuid:base.uuid,name:base.name,sceneName:t.parent.name,rows,expected};
}
export async function unifyActor(s,d,user){
 gm(user);if(!activeGM())throw Error('Somente o Mestre ativo pode unificar.');if(d.confirmed!==true)throw Error('Confirme a revisão de inventário e recursos.');
 const review=await linkReview(s,d.tokenUuid,user);if(!equal(review.expected,d.expected))throw Error('A ficha, o token ou a carteira mudou. Abra uma nova revisão.');
 const t=await ref(d.tokenUuid),base=sourceOf(t),synthetic=t.actor,steps=[],chosen=new Map();
 for(const row of review.rows){let pick=row.same?'base':d.choices?.[row.id];if(!['base','scene'].includes(pick)||!row[pick])throw Error('Escolha a origem de cada item divergente.');const data=copy(row[pick]);chosen.set(row.id,{pick,data});
  if(!row.base)steps.push({kind:'create',actorUuid:base.uuid,id:row.id,data});
  else if(!equal(row.base,data))steps.push({kind:'reconcileItem',actorUuid:base.uuid,id:row.id,before:row.base,after:data});
 }
 const [a,b]=review.expected.wallets;if(!['base','scene','sum'].includes(d.wallet))throw Error('Escolha o saldo que será mantido.');
 const amount=d.wallet==='base'?a:d.wallet==='scene'?b:a+b;if(!Number.isSafeInteger(amount)||amount>1e12)throw Error('Saldo total inválido.');
 const reportId=uid();s.actorLinkBackups??=[];s.actorLinkBackups.push({id:reportId,time:Date.now(),tokenUuid:t.uuid,baseUuid:base.uuid,name:base.name,base:copy(base.toObject()),token:copy(t.toObject()),synthetic:copy(synthetic.toObject()),wallets:copy(review.expected.wallets),currency:copy(review.expected.currency),records:copy(Object.values(s.records).filter(r=>[base.uuid,synthetic.uuid].includes(r.actorUuid))),choices:copy(d.choices),wallet:d.wallet});
 for(const row of review.rows){const {pick,data}=chosen.get(row.id),source=pick==='base'?base:synthetic;const records=Object.values(s.records).filter(r=>[base.uuid,synthetic.uuid].includes(r.actorUuid)&&r.itemId===row.id);const selected=records.find(r=>r.actorUuid===source.uuid);
  for(const r of records)delete s.records[r.id];
  if(selected)s.records[selected.id]={...selected,actorUuid:base.uuid};
  // Um registro herdado da ficha continua válido quando o item da cena mantém sua identidade.
  else if(data.flags?.[ID]?.record){const old=records.find(r=>r.id===data.flags[ID].record);if(old)s.records[old.id]={...old,actorUuid:base.uuid};}
 }
 s.wallets[base.uuid]=amount;delete s.wallets[synthetic.uuid];s.walletCurrencies??={};if(d.wallet==='scene'&&review.expected.currency[1])s.walletCurrencies[base.uuid]=review.expected.currency[1];delete s.walletCurrencies[synthetic.uuid];
 steps.push({kind:'prototypeLink',actorUuid:base.uuid,before:!!base.prototypeToken?.actorLink});
 steps.push({kind:'linkToken',actorUuid:base.uuid,uuid:t.uuid,before:review.expected.token});
 return {steps,note:`Inventário de ${base.name} unificado à ficha principal; cópia anterior ${reportId}.`};
}
export function isLinkStep(st){return ['reconcileItem','prototypeLink','linkToken'].includes(st.kind);}
export async function applyLinkStep(st,tx){
 if(st.kind==='linkToken'){const t=await ref(st.uuid);if(t.actorLink&&t.actorId===st.before.actorId)return;if(!equal(tokenState(t),st.before))throw Error('O token independente mudou. Confira a cópia anterior e retome.');await t.update({actorLink:true},{saquesTransaction:tx.id});if(!t.actorLink)throw Error('O vínculo do token não foi confirmado. Retome a conferência.');return;}
 const a=await ref(st.actorUuid);
 if(st.kind==='prototypeLink'){if(a.prototypeToken?.actorLink)return;await a.update({'prototypeToken.actorLink':true},{saquesTransaction:tx.id});if(!a.prototypeToken?.actorLink)throw Error('O vínculo do token padrão não foi confirmado. Retome.');return;}
 const i=a.items.get(st.id);if(!i)throw Error('O item foi removido durante a unificação.');if(equal(itemData(i),st.after))return;if(!equal(itemData(i),st.before))throw Error('O item mudou durante a unificação. Confira antes de retomar.');const reason=blocked(i);if(reason)throw Error(reason);const data=copy(st.after);delete data._id;await i.update(data,{diff:false,recursive:false,saquesTransaction:tx.id});if(!equal(itemData(i),st.after))throw Error('A atualização do item não foi confirmada. Retome a conferência.');
}
export async function unchangedLinkStep(st){if(st.kind==='linkToken'){const t=await ref(st.uuid);return equal(tokenState(t),st.before);}const a=await ref(st.actorUuid);return st.kind==='prototypeLink'?!!a.prototypeToken?.actorLink===st.before:equal(itemData(a.items.get(st.id)),st.before);}
const meaningful=v=>v!=null&&v!==''&&(typeof v!=='object'||(Array.isArray(v)?v.length>0:Object.entries(v).some(([k,x])=>k!=='_id'&&meaningful(x))));
export function defaultTokenLink(doc,data,options={}){
 if(game.system?.id!=='sangue-escuro'||game.settings.get(ID,'linkNewCharacters')===false||options.saquesIndependentToken||flag(doc,'independent'))return;
 const a=game.actors.get(data.actorId??doc.actorId);if(a?.type!=='character'||flag(a,'holder')||data.actorLink===true)return;
 if(meaningful(data.delta)){ui.notifications.warn('Este token contém dados independentes. Revise o vínculo em Saques e Mercantes para preservar o inventário.');return;}
 doc.updateSource({actorLink:true});
}
export function reviewHTML(r,s){const desc=i=>i?`${esc(i.name)}${i.type==='equipamento'?' × '+esc(i.system?.quantidade??0):''}`:'Ausente';
 return `<p><strong>${esc(r.name)}</strong> · ${esc(r.sceneName)}</p><p>Após confirmar, este token usará a ficha principal para inventário, PVs, condições e demais recursos. <strong>Os PVs e recursos atuais da ficha principal prevalecem.</strong> Não são copiados do token.</p><p>Revise cada origem. Itens com o mesmo ID não serão somados; itens exclusivos serão preservados. Os dados anteriores completos ficam guardados no Livro do Mestre.</p><div class="sem-link-items"><div class="sem-link-row sem-link-header"><strong>Ficha principal</strong><strong>Token na cena</strong><strong>Manter</strong></div>${r.rows.map((row,n)=>`<div class="sem-link-row"><span>${desc(row.base)}</span><span>${desc(row.scene)}</span>${row.same?'<span>Idêntico · uma cópia</span>':`<select name="pick${n}" aria-label="Origem do item ${esc((row.base??row.scene).name)}" required>${row.base&&row.scene?'<option value="">Escolher origem</option>':''}${row.base?'<option value="base">Ficha principal</option>':''}${row.scene?'<option value="scene">Token na cena</option>':''}</select>`}</div>`).join('')||'<p>Nenhum item.</p>'}</div><label>Saldo da carteira<select name="wallet" required>${r.expected.wallets[0]!==r.expected.wallets[1]?'<option value="">Escolher saldo</option>':''}<option value="base">Ficha: ${esc(money(r.expected.wallets[0],s))}</option><option value="scene">Token: ${esc(money(r.expected.wallets[1],s))}</option><option value="sum">Somar saldos distintos: ${esc(money(r.expected.wallets[0]+r.expected.wallets[1],s))}</option></select></label><label class="sem-check"><input type="checkbox" name="confirmed" required><span>Revisei os itens e o saldo; usarei os PVs e recursos da ficha principal.</span></label>`;
}

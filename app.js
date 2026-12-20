const navButtons=document.querySelectorAll('.bottom-nav button');
const homeCard=document.getElementById('homeCard'), productPanel=document.getElementById('productPanel'), salesPanel=document.getElementById('salesPanel');
const metrics=document.querySelector('.metrics'), hero=document.querySelector('.hero');
let products=[], currentTab='listing', editingId=null, salesMonth=0, productQuery='', productSort='default', chartStyle='mix';
const productSearch=document.getElementById('productSearch'), clearSearch=document.getElementById('clearSearch'), productSortSelect=document.getElementById('productSort');
const DATA_VERSION=412;
const MERCARI_SHIPPED_412_IDS=new Set(['mercari-draft-2071018648','mercari-draft-2106720811']);
const MERCARI_SYNC_411_IDS=new Set(['m001','m002','m003','m004','m005','mercari-m46864057037','mercari-draft-1042662180']);
const STORAGE_KEY='mstb_products_v3';
const SOLD_KEY='mstb_sold_records_v1';
function readSoldRecords(){try{return JSON.parse(localStorage.getItem(SOLD_KEY)||'{}')||{}}catch(e){return {}}}
function storeSoldRecords(){const records=readSoldRecords();for(const p of products){if(p.status==='sold')records[p.id]={status:'sold',price:p.price,shipping:p.shipping??null,soldYear:p.soldYear??null,soldMonth:p.soldMonth??null,savedAt:new Date().toISOString()};else if(records[p.id])delete records[p.id]}localStorage.setItem(SOLD_KEY,JSON.stringify(records))}
function applySoldRecords(){const records=readSoldRecords();for(const p of products){const v=records[p.id];if(v&&p.status!=='sold'){p.status='sold';p.price=v.price;p.shipping=v.shipping;p.soldYear=v.soldYear;p.soldMonth=v.soldMonth}}}

const yen=n=>'¥'+Number(n||0).toLocaleString('ja-JP');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function calcProfit(p){if(p.status!=='sold'||p.purchasePrice==null||p.shipping==null)return null;return Math.round(p.price*(1-(p.feeRate??.1))-p.shipping-p.purchasePrice)}
function estimatedShipping(p){
 if(p.shipping!=null)return Number(p.shipping);
 if(p.estimatedShipping!=null)return Number(p.estimatedShipping);
 const q=Number(p.quantity||1), n=(p.name||'').toLowerCase();
 if(q>=5||/5体|6体|大型|セット.*[5-9]/.test(n))return 870;
 if(q>=2||/2体|3体|セット/.test(n))return 750;
 return 450;
}
function quoteProfit(p,price,shipping=estimatedShipping(p)){
 const purchase=Number(p.purchasePrice||0), fee=Math.round(Number(price||0)*(p.feeRate??.1));
 const profit=Math.round(Number(price||0)-fee-Number(shipping||0)-purchase);
 const margin=Number(price)>0?profit/Number(price)*100:0;
 return {fee,profit,margin,shipping,purchase};
}
function recordPriceChange(p,from,to,kind='manual'){from=Number(from||0);to=Number(to||0);if(from===to)return;p.priceHistory=p.priceHistory||[];p.priceHistory.push({at:new Date().toISOString(),from,to,delta:to-from,kind});if(p.priceHistory.length>100)p.priceHistory=p.priceHistory.slice(-100);p.lastPriceUpdate=new Date().toISOString()}
function priceHistoryLabel(kind){return ({edit:'手動変更',individual:'クイック変更',bulk:'一括更新',sold:'販売確定'}[kind]||'価格変更')}
function renderPriceHistory(p){const hs=(p.priceHistory||[]).slice().reverse();if(!hs.length)return '<small class="history-empty">価格変更履歴なし（次回の価格変更から自動記録）</small>';return hs.map(h=>{const d=Number(h.delta??(Number(h.to||0)-Number(h.from||0))),dir=d>0?'up':d<0?'down':'same',sign=d>0?'+':'';return `<div class="price-history-row ${dir}"><span><b>${new Date(h.at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</b><em>${priceHistoryLabel(h.kind)}</em></span><span>${yen(h.from)} → <strong>${yen(h.to)}</strong><i>${sign}${yen(d).replace('¥','¥')}</i></span></div>`}).join('')}
function changePrice(p,delta,kind='manual'){const from=Number(p.price||0),to=Math.max(300,from+delta);recordPriceChange(p,from,to,kind);p.price=to}
async function loadProducts(){
 try{
  const res=await fetch('./products.json?v=408',{cache:'no-store'}), base=await res.json();
  const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
  const savedVersion=localStorage.getItem('mstb_data_version');
  if(Array.isArray(saved)){
   const byId=new Map(saved.map(x=>[x.id,x]));
   products=base.map(b=>{const old=byId.get(b.id);if(!old)return b;const merged={...b,...old};if(Number(savedVersion||0)<412&&MERCARI_SHIPPED_412_IDS.has(b.id)){merged.price=b.price;merged.shipping=b.shipping;merged.status='shipping';merged.mercariId=b.mercariId;merged.shippedAt=b.shippedAt;merged.memo=b.memo;}if(Number(savedVersion||0)<411&&MERCARI_SYNC_411_IDS.has(b.id)){merged.price=b.price;if(b.id==='mercari-draft-1042662180'){merged.status='shipping';merged.mercariId=b.mercariId;merged.shippingPlannedDate=b.shippingPlannedDate;merged.memo=b.memo;}}if(b.status==='sold'&&old.status!=='sold')return {...merged,status:'sold',soldYear:b.soldYear,soldMonth:b.soldMonth,shipping:b.shipping??merged.shipping,price:b.price};return merged});
   const ids=new Set(products.map(x=>x.id)); saved.forEach(x=>{if(!ids.has(x.id))products.push(x)});
  }else{
   // データ更新版ではproducts.jsonを正として再同期し、古い発送待ち/販売済み状態を残さない。
   products=base;
  }
  // Keep migrated waiting records separate from existing MTB IDs to avoid accidental overwrites.
  try{
   const waitingResponse=await fetch('./migration/waiting-batch-001.json',{cache:'no-store'});
   if(waitingResponse.ok){
    const waitingData=await waitingResponse.json();
    const known=new Set(products.map(p=>p.id));
    for(const entry of waitingData.items||[]){
     if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.sourceMercariId=entry.sourceMercariId||existing.sourceMercariId;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}
    }
   }
   const secondResponse=await fetch('./migration/waiting-batch-002.json',{cache:'no-store'});
   if(secondResponse.ok){const secondData=await secondResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of secondData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.sourceMercariId=entry.sourceMercariId||existing.sourceMercariId;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const thirdResponse=await fetch('./migration/waiting-batch-003.json',{cache:'no-store'});
   if(thirdResponse.ok){const thirdData=await thirdResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of thirdData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.sourceMercariId=entry.sourceMercariId||existing.sourceMercariId;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const fourthResponse=await fetch('./migration/waiting-batch-004.json',{cache:'no-store'});
   if(fourthResponse.ok){const fourthData=await fourthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of fourthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}}}
   const fifthResponse=await fetch('./migration/waiting-batch-005.json',{cache:'no-store'});
   if(fifthResponse.ok){const fifthData=await fifthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of fifthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.sourceMercariId=entry.sourceMercariId||existing.sourceMercariId;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const sixthResponse=await fetch('./migration/waiting-batch-006.json',{cache:'no-store'});
   if(sixthResponse.ok){const sixthData=await sixthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of sixthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.sourceMercariId=entry.sourceMercariId||existing.sourceMercariId;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   // Non-destructive enrichment: attach source images to existing inventory without changing prices, costs or statuses.
   const linksResponse=await fetch('./migration/verified-image-links.json',{cache:'no-store'});
   if(linksResponse.ok){const linksData=await linksResponse.json();const byId=new Map(products.map(p=>[p.id,p]));for(const link of linksData.links||[]){const old=byId.get(link.existingId),source=byId.get(link.waitingId);if(!old||!source||old.id===source.id)continue;if((!old.photoPaths?.length&&!old.photoUrls?.length)||old.photoSourceWaitingId===source.id){old.photoPaths=source.photoPaths||[];old.photoUrls=source.photoUrls||[];old.photosBackedUp=!!source.photosBackedUp;old.photoSourceWaitingId=source.id;old.photoSourceMercariId=source.sourceMercariId}}}
   const seventhResponse=await fetch('./migration/waiting-batch-007.json',{cache:'no-store'});
   if(seventhResponse.ok){const seventhData=await seventhResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of seventhData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const eighthResponse=await fetch('./migration/waiting-batch-008.json',{cache:'no-store'});
   if(eighthResponse.ok){const eighthData=await eighthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of eighthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const ninthResponse=await fetch('./migration/waiting-batch-009.json',{cache:'no-store'});
   if(ninthResponse.ok){const ninthData=await ninthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of ninthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
   const tenthResponse=await fetch('./migration/waiting-batch-010.json',{cache:'no-store'});
   if(tenthResponse.ok){const tenthData=await tenthResponse.json();const known=new Set(products.map(p=>p.id));for(const entry of tenthData.items||[]){if(!known.has(entry.id)){products.push({...entry});known.add(entry.id)}else{const existing=products.find(p=>p.id===entry.id);if(existing&&existing.status==='waiting'){existing.photoUrls=entry.photoUrls||existing.photoUrls;existing.photoPaths=entry.photoPaths||existing.photoPaths;existing.photosBackedUp=!!entry.photosBackedUp;existing.migrationStatus=entry.migrationStatus||existing.migrationStatus}}}}
  }catch(err){console.warn('Waiting migration unavailable',err)}
  applySoldRecords();
  persist()
  renderAll();
 }catch(e){console.warn(e)}
}
function persist(){localStorage.setItem(STORAGE_KEY,JSON.stringify(products));localStorage.setItem('mstb_data_version',String(DATA_VERSION));storeSoldRecords()}
function save(){persist();renderAll()}
function renderAll(){
 const listed=products.filter(p=>p.status==='listing'), sold=products.filter(p=>p.status==='sold'), shipping=products.filter(p=>p.status==='shipping');
 inventory.innerHTML=`${listed.length}<em>件</em>`;document.getElementById('listed').innerHTML=`${listed.length}<em>件</em>`;
 document.getElementById('shipping').innerHTML=`${shipping.length}<em>件</em>`;
 const now=new Date(), month=now.getMonth()+1, year=now.getFullYear(); const ms=sold.filter(p=>p.soldYear===year&&p.soldMonth===month);
 const profits=ms.map(calcProfit).filter(v=>v!=null);document.getElementById('profit').textContent=profits.length?yen(profits.reduce((a,b)=>a+b,0)):'—';
 renderProducts();renderSales();
}
function renderProducts(){
 const all=products.filter(p=>p.status===currentTab);
 const q=productQuery.trim().toLowerCase();
 let list=!q?all.slice():all.filter(p=>[p.name,p.series,p.pop,p.memo].some(v=>String(v??'').toLowerCase().includes(q)));
 const marginValue=p=>{if(p.purchasePrice==null)return null;const price=Number(p.price||0);if(price<=0)return null;const ship=p.status==='sold'&&p.shipping!=null?Number(p.shipping):estimatedShipping(p);return quoteProfit(p,price,ship).margin};
 if(productSort==='price-desc')list.sort((a,b)=>Number(b.price||0)-Number(a.price||0));
 else if(productSort==='price-asc')list.sort((a,b)=>Number(a.price||0)-Number(b.price||0));
 else if(productSort==='margin-desc')list.sort((a,b)=>{const av=marginValue(a),bv=marginValue(b);if(av==null&&bv==null)return 0;if(av==null)return 1;if(bv==null)return -1;return bv-av});
 else if(productSort==='margin-asc')list.sort((a,b)=>{const av=marginValue(a),bv=marginValue(b);if(av==null&&bv==null)return 0;if(av==null)return 1;if(bv==null)return -1;return av-bv});
 document.getElementById('productSummary').textContent=q?`${list.length}/${all.length}件`:`${all.length}件`;
 document.querySelector('.product-head b').textContent=currentTab==='waiting'?'🗂️ 出品待ちの商品':currentTab==='listing'?'📦 出品中の商品':currentTab==='shipping'?'🚚 発送待ちの商品':currentTab==='stopped'?'⏸ 出品停止中':'✅ 販売済み';
 document.getElementById('listingValue').textContent=yen(list.reduce((s,p)=>s+Number(p.price||0),0));
 const tabs=`<div class="tabs"><button class="tab-btn ${currentTab==='waiting'?'active':''}" data-tab="waiting">出品待ち</button><button class="tab-btn ${currentTab==='listing'?'active':''}" data-tab="listing">出品中</button><button class="tab-btn ${currentTab==='shipping'?'active':''}" data-tab="shipping">発送待ち</button><button class="tab-btn ${currentTab==='stopped'?'active':''}" data-tab="stopped">停止中</button><button class="tab-btn ${currentTab==='sold'?'active':''}" data-tab="sold">販売済み</button></div>`;
 const bulk=currentTab==='waiting'?'<div class="bulk-price"><button type="button" id="newWaitingRecord">＋ 出品待ちを登録</button></div>':currentTab==='listing'?`<div class="bulk-price"><b>一括価格更新</b><div><button data-bulk="300">全て +¥300</button><button data-bulk="-100">全て −¥100</button></div></div>`:'';
 const rows=list.map(p=>{const pr=calcProfit(p), ship=estimatedShipping(p);return `<article class="product-row" data-id="${p.id}"><div style="display:flex;align-items:center;gap:10px;min-width:0">${(Array.isArray(p.photoPaths)&&p.photoPaths.length||Array.isArray(p.photoUrls)&&p.photoUrls.length)?`<img src="${esc((p.photoPaths&&p.photoPaths.length?p.photoPaths:p.photoUrls)[0])}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:60px;height:60px;object-fit:contain;border-radius:8px;flex-shrink:0" onerror="this.hidden=true">`:p.status==='waiting'?'<span style="font-size:11px;opacity:.7">📷未取得</span>':''}<div><b>${esc(p.name)}${p.status==='sold'?'<span class="status-badge sold-badge">販売済</span>':p.status==='shipping'?'<span class="status-badge shipping-badge">発送待ち</span>':p.status==='stopped'?'<span class="status-badge stopped-badge">停止中</span>':p.status==='waiting'?'<span class="status-badge">出品待ち</span>':''}</b><small>${esc(p.series||'')}${p.pop?` ・ #${esc(p.pop)}`:''}</small>${p.status==='listing'?`<div class="estimate-mini">予想送料 ${yen(ship)}${p.purchasePrice!=null?` ・ 現在の予想利益 ${yen(quoteProfit(p,p.price,ship).profit)}`:''}</div>`:''}${p.status==='shipping'?`<div class="shipping-actions"><button type="button" onclick="event.stopPropagation();openSoldFor('${p.id}')">販売済みにする</button></div>`:''}${p.status==='sold'?`<div class="sold-info">${p.soldYear&&p.soldMonth?`${p.soldYear}年${p.soldMonth}月`:'販売日未確認'}${pr==null?' ・ 利益未確定':' ・ 利益 '+yen(pr)}</div>`:''}</div></div><strong>${yen(p.price)}</strong></article>`}).join('');
 productList.innerHTML=tabs+bulk+(rows||`<p class="empty">${q?'検索結果がありません':'商品はありません'}</p>`);
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{currentTab=b.dataset.tab;renderProducts()});
 document.querySelectorAll('.product-row[data-id]').forEach(r=>r.onclick=()=>openEdit(r.dataset.id));
 const addWaiting=document.getElementById('newWaitingRecord');if(addWaiting)addWaiting.onclick=()=>{const name=prompt('出品待ちの商品名');if(!name||!name.trim())return;const priceInput=prompt('予定出品価格（円・未定なら空欄）','');if(priceInput===null)return;const price=priceInput.trim()===''?0:Number(priceInput);if(!Number.isFinite(price)||price<0){alert('価格が不正です');return}const id='waiting-'+Date.now();products.push({id,name:name.trim(),pop:'',series:'',price,purchasePrice:null,status:'waiting',source:'manual_waiting',createdAt:new Date().toISOString()});save();openEdit(id)};
 document.querySelectorAll('[data-bulk]').forEach(b=>b.onclick=()=>{const d=Number(b.dataset.bulk);const targets=products.filter(p=>p.status==='listing');const action=d>0?'値上げ':'値下げ';const amount=yen(Math.abs(d));if(!targets.length)return;if(!confirm(`出品中の商品 ${targets.length}件を一括で${amount}${action}します。\n本当に${action}しますか？`))return;targets.forEach(p=>changePrice(p,d,'bulk'));save()});
}
function monthlyData(){return Array.from({length:12},(_,i)=>{const month=i+1,xs=products.filter(p=>p.status==='sold'&&p.soldYear===2026&&p.soldMonth===month),profits=xs.map(calcProfit).filter(v=>v!=null);return {month,count:xs.length,sales:xs.reduce((s,p)=>s+Number(p.price||0),0),profit:profits.reduce((a,b)=>a+b,0),known:profits.length}})}
function renderSales(){
 const sold=products.filter(p=>p.status==='sold'&&p.soldYear===2026), profits=sold.map(calcProfit).filter(v=>v!=null), md=monthlyData();
 yearSales.textContent=yen(sold.reduce((s,p)=>s+Number(p.price||0),0));yearProfit.textContent=yen(profits.reduce((a,b)=>a+b,0));yearSoldCount.textContent=`${sold.length}件`;yearProfitKnown.textContent=`${profits.length}/${sold.length}件`;
 const max=Math.max(...md.flatMap(x=>[x.sales,x.profit]),1), W=600,H=180,left=28,bottom=28,top=18,plotH=H-bottom-top,step=(W-left-8)/12,barW=Math.max(12,step*.46),baseY=H-bottom;
 let svg='';
 if(chartStyle==='line'){
  let salesPts=[],profitPts=[],salesPoints='',profitPoints='';
  md.forEach((d,i)=>{const x=left+i*step+step/2,sy=baseY-d.sales/max*plotH,py=baseY-d.profit/max*plotH;salesPts.push(`${x},${sy}`);profitPts.push(`${x},${py}`);salesPoints+=`<circle cx="${x}" cy="${sy}" r="3.8"/><text x="${x}" y="${H-9}">${i+1}月</text>`;profitPoints+=`<circle cx="${x}" cy="${py}" r="3.8"/>`});
  svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="2026年月別売上と利益"><g class="sales-grid"><line x1="${left}" y1="${top}" x2="${W}" y2="${top}"/><line x1="${left}" y1="${top+plotH/2}" x2="${W}" y2="${top+plotH/2}"/><line x1="${left}" y1="${baseY}" x2="${W}" y2="${baseY}"/></g><polyline class="sales-main-line" points="${salesPts.join(' ')}"/><polyline class="sales-profit-line" points="${profitPts.join(' ')}"/><g class="sales-main-points">${salesPoints}</g><g class="sales-profit-points">${profitPoints}</g></svg>`;
 }else if(chartStyle==='block'){
  let blocks='';
  md.forEach((d,i)=>{const x=left+i*step+step/2,bh=d.sales/max*plotH,ph=d.profit/max*plotH;blocks+=`<g class="sales-block"><rect class="block-bg" x="${x-barW/2}" y="${top}" width="${barW}" height="${plotH}" rx="${barW/2}"/><rect class="block-sales" x="${x-barW/2}" y="${baseY-bh}" width="${barW}" height="${bh}" rx="${barW/2}"/><rect class="block-profit" x="${x-barW/2+barW*.23}" y="${baseY-ph}" width="${barW*.54}" height="${ph}" rx="${barW*.27}"/><text x="${x}" y="${H-9}">${i+1}月</text></g>`});
  svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="2026年月別売上と利益">${blocks}</svg>`;
 }else{
  let bars='',linePts=[],points='';
  md.forEach((d,i)=>{const x=left+i*step+step/2,bh=d.sales/max*plotH,py=baseY-d.profit/max*plotH;bars+=`<rect x="${x-barW/2}" y="${baseY-bh}" width="${barW}" height="${bh}" rx="7"/><text x="${x}" y="${H-9}">${i+1}月</text>`;linePts.push(`${x},${py}`);points+=`<circle cx="${x}" cy="${py}" r="3.8"/>`});
  const firstX=left+step/2,lastX=left+11*step+step/2,areaPath=`M ${firstX} ${baseY} L ${linePts.join(' L ')} L ${lastX} ${baseY} Z`;
  svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="2026年月別売上と利益"><defs><linearGradient id="salesBarGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6678"/><stop offset="1" stop-color="#ffc3ca"/></linearGradient><linearGradient id="salesProfitArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4c9ff5" stop-opacity=".22"/><stop offset="1" stop-color="#4c9ff5" stop-opacity="0"/></linearGradient></defs><g class="sales-grid"><line x1="${left}" y1="${top}" x2="${W}" y2="${top}"/><line x1="${left}" y1="${top+plotH/2}" x2="${W}" y2="${top+plotH/2}"/><line x1="${left}" y1="${baseY}" x2="${W}" y2="${baseY}"/></g><path class="sales-profit-area" d="${areaPath}"/><g class="sales-bars">${bars}</g><polyline class="sales-profit-line" points="${linePts.join(' ')}"/><g class="sales-profit-points">${points}</g></svg>`;
 }
 salesChart.innerHTML=svg;
 const hint=document.getElementById('chartStyleHint');if(hint)hint.textContent=chartStyle==='mix'?'棒＝売上 / 線＝確定利益':chartStyle==='line'?'2本のラインで推移を比較':'カプセル棒で売上と利益を比較';
 document.querySelectorAll('[data-chart-style]').forEach(b=>{b.classList.toggle('active',b.dataset.chartStyle===chartStyle);b.onclick=()=>{chartStyle=b.dataset.chartStyle;localStorage.setItem('mstb_chart_style',chartStyle);renderSales()}});
 monthFilter.innerHTML=`<button class="${salesMonth===0?'active':''}" data-month="0">全部</button>`+md.filter(d=>d.count).map(d=>`<button class="${salesMonth===d.month?'active':''}" data-month="${d.month}">${d.month}月 <b>${d.count}</b></button>`).join('');
 document.querySelectorAll('[data-month]').forEach(b=>b.onclick=()=>{salesMonth=Number(b.dataset.month);renderSales()});
 const list=sold.filter(p=>!salesMonth||p.soldMonth===salesMonth).sort((a,b)=>(b.soldMonth||0)-(a.soldMonth||0));
 salesList.innerHTML=list.map(p=>{const pr=calcProfit(p);return `<article class="sale-row" data-id="${p.id}"><div><span>${p.soldMonth}月</span><b>${esc(p.name)}</b><small>売上 ${yen(p.price)}${p.purchasePrice==null?' ・ 仕入 未入力':' ・ 仕入 '+yen(p.purchasePrice)}${p.shipping==null?' ・ 送料 未入力':' ・ 送料 '+yen(p.shipping)}</small></div><strong class="${pr==null?'pending':''}">${pr==null?'利益未確定':yen(pr)}</strong></article>`}).join('')||'<p class="empty">販売データはまだありません</p>';
 document.querySelectorAll('.sale-row[data-id]').forEach(r=>r.onclick=()=>openEdit(r.dataset.id));
}
function showView(view){
 navButtons.forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 const isProducts=view==='products', isSales=view==='sales', isHome=view==='home';
 homeCard.hidden=!isHome;metrics.hidden=!isHome;hero.hidden=!isHome;productPanel.hidden=!isProducts;salesPanel.hidden=!isSales;
 document.querySelector('.dashboard').classList.toggle('products-view',isProducts);document.querySelector('.dashboard').classList.toggle('sales-view',isSales);
 if(isSales)renderSales();
}
function openEdit(id){editingId=id;const p=products.find(x=>x.id===id); editTitle.value=p.name||'';editPop.value=p.pop||'';editSeries.value=p.series||'';editPrice.value=p.price||'';editPurchase.value=p.purchasePrice??'';editMemo.value=p.memo||'';soldAction.hidden=!['listing','shipping'].includes(p.status);stopAction.hidden=p.status!=='listing';relistAction.hidden=p.status!=='stopped';document.getElementById('waitingListedAction').hidden=p.status!=='waiting';soldFields.hidden=p.status!=='sold';priceTools.hidden=p.status!=='listing';editSoldMonth.value=p.soldMonth||'';editShipping.value=p.shipping??(p.status==='sold'?estimatedShipping(p):'');estimatedShip.textContent=yen(estimatedShipping(p));priceHistoryBox.innerHTML=renderPriceHistory(p);const gallery=document.getElementById('waitingPhotoGallery');if(gallery){const pics=Array.isArray(p.photoPaths)&&p.photoPaths.length?p.photoPaths:(Array.isArray(p.photoUrls)?p.photoUrls:[]);gallery.style.display=pics.length||p.status==='waiting'?'block':'none';gallery.innerHTML=pics.length||p.status==='waiting'?'<b>商品画像</b><div style="display:flex;gap:8px;overflow-x:auto;margin-top:8px">'+(pics.length?pics.map((u,i)=>'<img alt="元画像 '+(i+1)+'" src="'+esc(u)+'" referrerpolicy="no-referrer" style="width:110px;height:110px;object-fit:contain;border-radius:8px" onerror="this.style.opacity=.25">').join(''):'<small>旧出品の画像は未取得</small>')+'</div><small>'+(p.photosBackedUp?'画像ファイルをバックアップ済み':'画像ファイルは未バックアップ。旧出品停止前に保管が必要')+'</small>':'';}editModal.hidden=false}
function closeModal(){editModal.hidden=true;soldModal.hidden=true;profitModal.hidden=true}
function applyBasic(){const p=products.find(x=>x.id===editingId);p.name=editTitle.value.trim();p.pop=editPop.value.trim();p.series=editSeries.value.trim();const np=Number(editPrice.value)||0;recordPriceChange(p,Number(p.price||0),np,'edit');p.price=np;p.purchasePrice=editPurchase.value===''?null:Number(editPurchase.value);p.memo=editMemo.value; if(p.status==='sold'){p.soldMonth=Number(editSoldMonth.value)||null;p.shipping=editShipping.value===''?estimatedShipping(p):Number(editShipping.value)}save();closeModal()}

function stopListing(){const p=products.find(x=>x.id===editingId);if(!p)return;p.status='stopped';p.stoppedAt=new Date().toISOString();save();closeModal();currentTab='stopped';showView('products')}
function markWaitingAsListed(){const p=products.find(x=>x.id===editingId);if(!p||p.status!=='waiting')return;if(!confirm('メルカリへの出品が完了していることを確認しましたか？\nMTBだけ「出品中」に変更します。メルカリへの出品操作は行いません。'))return;p.status='listing';p.listedAt=new Date().toISOString();save();closeModal();currentTab='listing';showView('products')}
function relistProduct(){const p=products.find(x=>x.id===editingId);if(!p)return;p.status='listing';delete p.stoppedAt;save();closeModal();currentTab='listing';showView('products')}
function openSold(){const p=products.find(x=>x.id===editingId);soldPrice.value=p.price||'';soldMonth.value=String(new Date().getMonth()+1);soldShipping.value=p.shipping??'';editModal.hidden=true;soldModal.hidden=false}
function openSoldFor(id){editingId=id;openSold()}
function confirmSold(){const p=products.find(x=>x.id===editingId);const soldFinal=Number(soldPrice.value)||Number(p.price||0);recordPriceChange(p,Number(p.price||0),soldFinal,'sold');p.status='sold';p.price=soldFinal;p.soldYear=new Date().getFullYear();p.soldMonth=Number(soldMonth.value)||null;p.shipping=soldShipping.value===''?null:Number(soldShipping.value);p.feeRate=.1;save();closeModal();currentTab='sold';showView('products');renderProducts()}
function quickPrice(delta){const p=products.find(x=>x.id===editingId);changePrice(p,delta,'individual');save();openEdit(p.id)}
function openProfitCalc(){const p=products.find(x=>x.id===editingId);profitAskPrice.value=p.price||'';profitShip.value=estimatedShipping(p);editModal.hidden=true;profitModal.hidden=false;updateProfitCalc()}
function updateProfitCalc(){const p=products.find(x=>x.id===editingId);if(!p)return;const q=quoteProfit(p,Number(profitAskPrice.value),Number(profitShip.value));profitResult.innerHTML=`<div><small>販売価格</small><b>${yen(profitAskPrice.value)}</b></div><div><small>手数料 10%</small><b>−${yen(q.fee)}</b></div><div><small>予想送料</small><b>−${yen(q.shipping)}</b></div><div><small>仕入れ</small><b>−${yen(q.purchase)}</b></div><div class="profit-main"><small>予想実利益</small><b>${yen(q.profit)}</b><em>利益率 ${q.margin.toFixed(1)}%</em></div>`}
function closeProfit(){profitModal.hidden=true;editModal.hidden=false}

if(productSearch){productSearch.addEventListener('input',()=>{productQuery=productSearch.value;clearSearch.hidden=!productQuery;renderProducts()});}
if(productSortSelect){productSortSelect.addEventListener('change',()=>{productSort=productSortSelect.value;renderProducts()});}
if(clearSearch){clearSearch.addEventListener('click',()=>{productQuery='';productSearch.value='';clearSearch.hidden=true;renderProducts();productSearch.focus()});}
navButtons.forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.view)showView(btn.dataset.view)}));
document.addEventListener('click',e=>{if(e.target.matches('[data-close]'))closeModal()});
chartStyle=localStorage.getItem('mstb_chart_style')||'mix';
window.markWaitingAsListed=markWaitingAsListed;window.applyBasic=applyBasic;window.stopListing=stopListing;window.relistProduct=relistProduct;window.openSold=openSold;window.openSoldFor=openSoldFor;window.confirmSold=confirmSold;window.quickPrice=quickPrice;window.openProfitCalc=openProfitCalc;window.updateProfitCalc=updateProfitCalc;window.closeProfit=closeProfit;loadProducts();
if('serviceWorker' in navigator){window.addEventListener('load',async()=>{try{const reg=await navigator.serviceWorker.register('./sw.js?v=408');await reg.update()}catch(e){}})}

// v408: home shipping card opens shipping queue
const shippingMetric=document.getElementById('shippingMetric');
if(shippingMetric){const openShipping=()=>{currentTab='shipping';showView('products');renderProducts()};shippingMetric.onclick=openShipping;shippingMetric.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openShipping()}}}

/* Forno Vivo Pro — shared.js */
(function () {
  'use strict';

  const MENU_KEY = 'fv_menu_v2';
  const ORDERS_KEY = 'fv_orders_v2';
  const OVEN_CAPACITY = 10;

  const STORAGE_OK = (() => {
    try { localStorage.setItem('__t','1'); localStorage.removeItem('__t'); return true; }
    catch { return false; }
  })();

  const uid = (p='id') => p + '_' + Math.random().toString(36).slice(2,10) + Date.now().toString(36);

  const DEFAULT_MENU = [
    { id:'margherita', name:'Margherita', description:'Tomate, mozzarella, basilic frais.', price:9.5, prepMinutes:2, cookMinutes:3, category:'Classiques', ingredients:['Tomate','Mozzarella','Basilic'], tags:['veg'], popular:true, image:'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=600&q=70' },
    { id:'diavola', name:'Diavola', description:'Tomate, mozzarella, salami piquant.', price:11.5, prepMinutes:2, cookMinutes:3, category:'Classiques', ingredients:['Tomate','Mozzarella','Salami piquant'], tags:['hot'], popular:true, image:'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=600&q=70' },
    { id:'quattro', name:'Quattro Formaggi', description:'Mozzarella, gorgonzola, parmesan, chèvre.', price:12.5, prepMinutes:3, cookMinutes:3, category:'Classiques', ingredients:['Mozzarella','Gorgonzola','Parmesan','Chèvre'], tags:['veg'], image:'https://images.unsplash.com/photo-1548365328-8c6db3220e4c?w=600&q=70' },
    { id:'vegetale', name:'Végétale', description:'Légumes grillés de saison, huile d’olive.', price:11, prepMinutes:3, cookMinutes:3, category:'Végé', ingredients:['Courgette','Poivron','Aubergine','Tomate cerise'], tags:['veg'], image:'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&q=70' },
    { id:'capricciosa', name:'Capricciosa', description:'Jambon, champignons, artichauts, olives.', price:12.5, prepMinutes:3, cookMinutes:3, category:'Classiques', ingredients:['Jambon','Champignons','Artichauts','Olives'], tags:[], image:'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=600&q=70' },
    { id:'calzone', name:'Calzone', description:'Chausson garni jambon, ricotta, mozzarella.', price:11.5, prepMinutes:3, cookMinutes:4, category:'Spéciales', ingredients:['Jambon','Ricotta','Mozzarella'], tags:[], image:'https://images.unsplash.com/photo-1541745537411-b8046dc6d66c?w=600&q=70' }
  ];

  function loadMenu(){ if(!STORAGE_OK) return structuredClone(DEFAULT_MENU); try{const r=localStorage.getItem(MENU_KEY); return r?JSON.parse(r):structuredClone(DEFAULT_MENU);}catch{return structuredClone(DEFAULT_MENU);} }
  function saveMenu(m){ if(STORAGE_OK) localStorage.setItem(MENU_KEY, JSON.stringify(m)); }
  function loadOrders(){ if(!STORAGE_OK) return []; try{const r=localStorage.getItem(ORDERS_KEY); return r?JSON.parse(r):[];}catch{return [];} }
  function saveOrders(o){ if(STORAGE_OK) localStorage.setItem(ORDERS_KEY, JSON.stringify(o)); }

  const escapeHtml = (s='') => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatPrice = n => (Number(n)||0).toFixed(2).replace('.',',') + ' €';
  const formatTime = d => d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  const formatDuration = m => m==null?'—':(m<60?`${m} min`:`${Math.floor(m/60)}h${String(m%60).padStart(2,'0')}`);

  // Statut agrégé d'une commande à partir des phases de ses plats
  function orderStatusFromItems(order){
    const phases = order.items.map(i=>i.phase);
    if (phases.every(p=>p==='ready'||p==='served')) return 'ready';
    if (phases.some(p=>p==='prep'||p==='oven')) return 'preparing';
    return 'waiting';
  }

  const countOvenItems = orders => orders.reduce((s,o)=>s+o.items.filter(i=>i.phase==='oven').length,0);

  // Planification FIFO simplifiée : chaque plat a un temps de prep + cook, four limité à 10 simultanés.
  function computeSchedule(orders){
    const itemTimes = {};
    let prepFree = 0;          // temps où la préparation est libre
    const ovenSlots = [];      // minutes de libération des 10 slots four
    for (let i=0;i<OVEN_CAPACITY;i++) ovenSlots.push(0);
    for (const o of orders){
      for (const it of o.items){
        if (it.phase==='ready'||it.phase==='served'){ itemTimes[it.itemId]={done:true,totalWait:0}; continue; }
        const prepStart = prepFree;
        const prepEnd = prepStart + it.prepMinutes;
        prepFree = prepEnd;
        ovenSlots.sort((a,b)=>a-b);
        const ovenStart = Math.max(prepEnd, ovenSlots[0]);
        const ovenEnd = ovenStart + it.cookMinutes;
        ovenSlots[0] = ovenEnd;
        itemTimes[it.itemId] = { done:false, totalWait: ovenEnd, ovenEnd };
      }
    }
    return { itemTimes };
  }

  function getNextReadyMinutes(orders){
    const { itemTimes } = computeSchedule(orders);
    let min = null;
    for (const t of Object.values(itemTimes)) if (!t.done) min = min==null?t.ovenEnd:Math.min(min,t.ovenEnd);
    return min;
  }

  // Progression d'un plat
  const NEXT = { waiting:'prep', prep:'oven', oven:'ready', ready:'served' };
  function advanceItemPhase(orders, orderId, itemId, targetPhase){
    const o = orders.find(x=>x.id===orderId);
    if (!o) return { ok:false, message:'Commande introuvable', type:'error' };
    const it = o.items.find(x=>x.itemId===itemId);
    if (!it) return { ok:false, message:'Plat introuvable', type:'error' };
    const next = targetPhase || NEXT[it.phase];
    if (!next) return { ok:false, message:'Action impossible', type:'warn' };
    if (next==='oven' && countOvenItems(orders) >= OVEN_CAPACITY && it.phase!=='oven')
      return { ok:false, message:'Four plein (10/10)', type:'warn' };
    it.phase = next;
    if (next==='prep' && !o.startedAt) o.startedAt = new Date().toISOString();
    if (next==='ready' && !o.readyAt) o.readyAt = new Date().toISOString();
    o.status = orderStatusFromItems(o);
    return { ok:true, message:`${it.pizzaName} → ${next}`, type:'success' };
  }

  function getOrderTotal(o){ return o.items.reduce((s,it)=>s+it.price,0); }
  function getOrderPrepMinutes(o){ return o.items.reduce((s,it)=>s+it.prepMinutes,0); }
  function getOrderCookMinutes(o){ return o.items.reduce((s,it)=>s+it.cookMinutes,0); }

  function getOrderPosition(orders, order){
    const active = orders.filter(o=>['waiting','preparing'].includes(o.status));
    return active.findIndex(o=>o.id===order.id) + 1;
  }

  function buildTicketDetails(order, orders){
    const total = getOrderTotal(order);
    const pos = getOrderPosition(orders, order);
    const wait = order.estimatedWaitMinutes || 0;
    return {
      number: order.number,
      customer: order.customerName,
      time: formatTime(new Date(order.createdAt)),
      positionText: pos>0 ? `${pos}e dans la file` : 'Servie',
      wait: formatDuration(wait),
      waitNote: 'Estimation indicative selon la file et le four.',
      total: formatPrice(total),
      note: order.note || '',
      itemsHtml: order.items.map(it=>{
        const ing = it.ingredients.filter(i=>i.included).map(i=>i.name).join(', ');
        return `<div class="row"><span>${escapeHtml(it.pizzaName)} ×1</span><span>${formatPrice(it.price)}</span></div>
                <div class="row" style="color:#666;font-size:11px"><span>${escapeHtml(ing)}</span><span></span></div>`;
      }).join('')
    };
  }

  function exportData(){
    const payload = { version:2, exportedAt:new Date().toISOString(), menu:loadMenu(), orders:loadOrders() };
    const blob = new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'forno-vivo-export-' + Date.now() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importData(file){
    return new Promise((resolve,reject)=>{
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          if (data.menu) saveMenu(data.menu);
          if (data.orders) saveOrders(data.orders);
          resolve(data);
        } catch(e){ reject(e); }
      };
      r.onerror = () => reject(r.error);
      r.readAsText(file);
    });
  }

  window.FornoVivo = {
    MENU_KEY, ORDERS_KEY, OVEN_CAPACITY, STORAGE_OK,
    loadMenu, saveMenu, loadOrders, saveOrders,
    escapeHtml, formatPrice, formatTime, formatDuration, uid,
    orderStatusFromItems, countOvenItems, computeSchedule,
    getNextReadyMinutes, advanceItemPhase, getOrderTotal,
    getOrderPrepMinutes, getOrderCookMinutes, getOrderPosition,
    buildTicketDetails, exportData, importData
  };
})();
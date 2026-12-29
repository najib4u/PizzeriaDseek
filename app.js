/* Forno Vivo Pro — app.js */
(function () {
  'use strict';
  const FV = window.FornoVivo;
  const {
    OVEN_CAPACITY, STORAGE_OK, escapeHtml, formatPrice, formatTime, formatDuration, uid,
    loadMenu, saveMenu, loadOrders, saveOrders, exportData, importData,
    orderStatusFromItems, countOvenItems, computeSchedule, getNextReadyMinutes,
    advanceItemPhase, getOrderTotal, getOrderPosition, buildTicketDetails
  } = FV;

  const $ = id => document.getElementById(id);
  let menu = loadMenu();
  let orders = loadOrders();
  let selectedPizza = null;
  let currentIngredients = [];
  let cart = [];
  let activeCategory = 'Toutes';
  let searchQuery = '';
  let activeView = 'pos';

  const toast = (msg, type='') => {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(()=>el.remove(), 3000);
  };

  const getPizza = id => menu.find(p=>p.id===id) || null;

  // ---------- NAVIGATION ----------
  function setView(view){
    activeView = view;
    document.querySelectorAll('.nav-btn').forEach(b=>{
      const on = b.dataset.view===view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
    document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active', v.id==='view-'+view));
    if (view==='kitchen') renderKitchen();
    if (view==='admin') renderAdmin();
  }

  // ---------- MENU (Caisse) ----------
  function renderCategories(){
    const cats = ['Toutes', ...new Set(menu.map(p=>p.category||'Autres'))];
    $('menu-cats').innerHTML = cats.map(c=>{
      const active = c===activeCategory;
      return `<button class="cat-btn ${active?'active':''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`;
    }).join('');
  }

  function renderMenu(){
    renderCategories();
    const q = searchQuery.toLowerCase();
    const list = menu.filter(p=>{
      const okCat = activeCategory==='Toutes' || (p.category||'Autres')===activeCategory;
      const okQ = !q || p.name.toLowerCase().includes(q) || (p.description||'').toLowerCase().includes(q);
      return okCat && okQ;
    });
    $('menu-grid').innerHTML = list.map(p=>`
      <button class="pizza ${selectedPizza===p.id?'selected':''}" data-id="${escapeHtml(p.id)}">
        <img class="pizza-img" src="${escapeHtml(p.image||'')}" alt="${escapeHtml(p.name)}" loading="lazy">
        <div class="pizza-body">
          <p class="pizza-name">${escapeHtml(p.name)}</p>
          <p class="pizza-desc">${escapeHtml(p.description)}</p>
          <div class="pizza-foot">
            <span>${p.prepMinutes}+${p.cookMinutes} min</span>
            <span class="price">${formatPrice(p.price)}</span>
          </div>
        </div>
      </button>`).join('') || '<p class="muted">Aucun plat ne correspond.</p>';
  }

  function selectPizza(id){
    selectedPizza = id;
    const p = getPizza(id);
    currentIngredients = p.ingredients.map(n=>({name:n,included:true,custom:false}));
    $('customizer').hidden = false;
    $('cust-empty').hidden = true;
    $('cust-name').textContent = p.name;
    $('cust-price').textContent = formatPrice(p.price);
    $('cust-desc').textContent = p.description;
    $('cust-qty').value = 1;
    $('cust-note').value = '';
    renderIngredients();
    renderMenu();
  }

  function renderIngredients(){
    $('cust-ingredients').innerHTML = currentIngredients.map((ing,i)=>{
      const cls = ['chip']; if(!ing.included) cls.push('off'); if(ing.custom) cls.push('custom');
      return `<button class="${cls.join(' ')}" data-ing="${i}">${escapeHtml(ing.name)}</button>`;
    }).join('') + `<button class="chip custom" id="chip-add">+ ajouter</button>`;
  }

  function toggleIngredient(i){
    if(!currentIngredients[i]) return;
    currentIngredients[i].included = !currentIngredients[i].included;
    renderIngredients();
  }

  function addCustomIngredient(){
    const name = prompt('Nom de l’ingrédient ?');
    if(!name) return;
    currentIngredients.push({ name:name.trim(), included:true, custom:true });
    renderIngredients();
  }

  // ---------- TICKET ----------
  function renderTicket(){
    const count = cart.length;
    $('ticket-count').textContent = count + (count>1?' plats':' plat');
    const total = cart.reduce((s,it)=>s+it.price,0);
    $('ticket-total').textContent = formatPrice(total);
    $('ticket-list').innerHTML = cart.map((it,idx)=>{
      const ing = it.ingredients.filter(i=>i.included).map(i=>i.name).join(', ');
      return `<li class="ticket-item">
        <div>
          <strong>${escapeHtml(it.pizzaName)}</strong>
          <div class="meta">${escapeHtml(ing)}</div>
          ${it.note?`<div class="meta">📝 ${escapeHtml(it.note)}</div>`:''}
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="price">${formatPrice(it.price)}</span>
          <button data-remove="${idx}" aria-label="Retirer">✕</button>
        </div>
      </li>`;
    }).join('') || '<li class="muted" style="padding:8px">Aucun plat dans le ticket.</li>';

    const name = $('customer-name').value.trim();
    $('btn-validate').disabled = !(count>0 && name);
  }

  function addToTicket(){
    const p = getPizza(selectedPizza);
    if(!p) return toast('Sélectionnez un plat.','warn');
    const included = currentIngredients.filter(i=>i.included);
    if(!included.length) return toast('Au moins un ingrédient.','warn');
    const qty = Math.max(1, Math.min(20, parseInt($('cust-qty').value,10)||1));
    const note = $('cust-note').value.trim();
    for(let n=0;n<qty;n++){
      cart.push({
        itemId: uid('it'), pizzaId: p.id, pizzaName: p.name, price: p.price,
        prepMinutes: p.prepMinutes, cookMinutes: p.cookMinutes,
        ingredients: currentIngredients.map(i=>({...i})), note
      });
    }
    toast(`${qty} × ${p.name} ajouté(s).`,'success');
    renderTicket();
  }

  // ---------- VALIDATION ----------
  function validateOrder(){
    const name = $('customer-name').value.trim();
    if(!name || !cart.length) return;
    const now = new Date();
    let max = 0;
    orders.forEach(o=>{ const m=String(o.number||'').match(/(\d+)/); if(m) max=Math.max(max,+m[1]); });
    const order = {
      id: uid('ord'), number:'#'+String(max+1).padStart(3,'0'),
      customerName:name, note:$('order-note').value.trim(),
      status:'waiting', createdAt:now.toISOString(),
      startedAt:null, readyAt:null, servedAt:null, estimatedWaitMinutes:0,
      items: cart.map(it=>({...it, ingredients:it.ingredients.map(x=>({...x})), phase:'waiting'}))
    };
    const sched = computeSchedule(orders.concat([order]));
    let eta = 0;
    order.items.forEach(it=>{ const t=sched.itemTimes[it.itemId]; if(t&&!t.done) eta=Math.max(eta,t.ovenEnd); });
    order.estimatedWaitMinutes = eta;

    orders.push(order); saveOrders(orders);
    cart = []; selectedPizza = null; currentIngredients = [];
    $('customer-name').value = ''; $('order-note').value = '';
    $('customizer').hidden = true; $('cust-empty').hidden = false;
    renderMenu(); renderTicket(); renderStats(); renderKitchen();
    showTicketModal(order);
    toast(`Commande ${order.number} validée.`,'success');
  }

  // ---------- MODAL TICKET ----------
  function showTicketModal(order){
    const d = buildTicketDetails(order, orders);
    $('ticket-preview').innerHTML = `
      <div class="ticket-preview">
        <h3>🔥 Forno Vivo Pro</h3>
        <div class="row"><span>N°</span><strong>${escapeHtml(d.number)}</strong></div>
        <div class="row"><span>Client</span><span>${escapeHtml(d.customer)}</span></div>
        <div class="row"><span>Heure</span><span>${escapeHtml(d.time)}</span></div>
        <div class="row"><span>File</span><span>${escapeHtml(d.positionText)}</span></div>
        <div class="sep"></div>
        ${d.itemsHtml}
        ${d.note?`<div class="sep"></div><div class="row"><span>Note</span><span>${escapeHtml(d.note)}</span></div>`:''}
        <div class="sep"></div>
        <div class="row total"><span>Total</span><span>${escapeHtml(d.total)}</span></div>
        <div class="sep"></div>
        <div style="text-align:center;font-size:11px">Attente estimée : ${escapeHtml(d.wait)}</div>
        <div style="text-align:center;font-size:11px;margin-top:4px">Merci !</div>
      </div>`;
    $('modal-ticket').hidden = false;
  }
  function closeModal(){ $('modal-ticket').hidden = true; }

  // ---------- CUISINE (kanban) ----------
  const PHASES = ['waiting','prep','oven','ready'];
  function renderKitchen(){
    PHASES.forEach(ph=>{ $('kcol-'+ph).innerHTML=''; $('kcount-'+ph).textContent='0'; });
    orders.forEach(o=>{
      o.items.forEach(it=>{
        const ph = it.phase==='served' ? 'ready' : it.phase;
        const col = $('kcol-'+ph); if(!col) return;
        const card = document.createElement('div');
        card.className = 'kcard';
        const nextMap = { waiting:['prep','Démarrer'], prep:['oven','Au four'], oven:['ready','Sortir du four'], ready:['served','Servie'] };
        const [nextPhase, label] = nextMap[it.phase] || [];
        const ing = it.ingredients.filter(i=>i.included).map(i=>i.name).join(', ');
        card.innerHTML = `
          <div class="kcard-head">
            <span class="num">${escapeHtml(o.number)}</span>
            <span class="client">${escapeHtml(o.customerName)}</span>
          </div>
          <ul class="kcard-items">
            <li><strong>${escapeHtml(it.pizzaName)}</strong><span>${it.prepMinutes}+${it.cookMinutes} min</span></li>
            <li style="display:block;color:var(--muted);font-size:11px">${escapeHtml(ing)}</li>
            ${it.note?`<li style="display:block;color:var(--gold);font-size:11px">📝 ${escapeHtml(it.note)}</li>`:''}
          </ul>
          <div class="timer">Commande ${formatTime(new Date(o.createdAt))}</div>
          <div class="kcard-actions">
            ${nextPhase?`<button class="btn btn-primary" data-adv="${o.id}" data-item="${it.itemId}" data-phase="${nextPhase}">${label}</button>`:''}
          </div>`;
        col.appendChild(card);
      });
    });
    PHASES.forEach(ph=>{ $('kcount-'+ph).textContent = $('kcol-'+ph).children.length; });
    updatePills();
  }

  // ---------- ADMIN ----------
  function renderAdmin(){
    const today = new Date(); today.setHours(0,0,0,0);
    const todays = orders.filter(o=>new Date(o.createdAt)>=today);
    const revenue = todays.reduce((s,o)=>s+getOrderTotal(o),0);
    const itemsSold = todays.reduce((s,o)=>s+o.items.length,0);
    const served = todays.filter(o=>o.readyAt);
    const avg = served.length ? Math.round(served.reduce((s,o)=>{
      return s + (new Date(o.readyAt)-new Date(o.createdAt))/60000;
    },0)/served.length) : null;

    $('stat-revenue').textContent = formatPrice(revenue);
    $('stat-orders').textContent = todays.length;
    $('stat-avg').textContent = avg==null?'—':formatDuration(avg);
    $('stat-items').textContent = itemsSold;

    const counts = {};
    orders.forEach(o=>o.items.forEach(it=>{ counts[it.pizzaName]=(counts[it.pizzaName]||0)+1; }));
    const top = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5);
    $('top-pizzas').innerHTML = top.length ? top.map(([n,c])=>`<li><span>${escapeHtml(n)}</span><strong>${c}</strong></li>`).join('')
      : '<li class="muted">Aucune vente enregistrée.</li>';

    $('menu-admin').innerHTML = menu.map(p=>`
      <div class="row">
        <div><strong>${escapeHtml(p.name)}</strong><div class="muted">${escapeHtml(p.description||'')}</div></div>
        <span class="price">${formatPrice(p.price)}</span>
      </div>`).join('');
  }

  // ---------- PILLS / CLOCK ----------
  function updatePills(){
    const oven = countOvenItems(orders);
    $('oven-count').textContent = oven + '/' + OVEN_CAPACITY;
    $('oven-pill').style.borderColor = oven>=OVEN_CAPACITY ? 'var(--danger)' : '';
    const waiting = orders.filter(o=>o.status==='waiting').length;
    $('queue-count').textContent = waiting;
    $('queue-pill').style.borderColor = waiting>0 ? 'var(--gold)' : '';
  }
  function renderStats(){ updatePills(); }

  function tickClock(){ $('clock').textContent = formatTime(new Date()); }

  // ---------- EVENTS ----------
  function bind(){
    document.querySelectorAll('.nav-btn').forEach(b=>{
      b.addEventListener('click', ()=>setView(b.dataset.view));
    });
    $('menu-cats').addEventListener('click', e=>{
      const b = e.target.closest('[data-cat]'); if(!b) return;
      activeCategory = b.dataset.cat; renderMenu();
    });
    $('menu-search').addEventListener('input', e=>{ searchQuery = e.target.value; renderMenu(); });
    $('menu-grid').addEventListener('click', e=>{
      const b = e.target.closest('[data-id]'); if(!b) return;
      selectPizza(b.dataset.id);
    });
    $('cust-ingredients').addEventListener('click', e=>{
      if(e.target.id==='chip-add') return addCustomIngredient();
      const b = e.target.closest('[data-ing]'); if(!b) return;
      toggleIngredient(+b.dataset.ing);
    });
    $('btn-add-item').addEventListener('click', addToTicket);
    $('ticket-list').addEventListener('click', e=>{
      const b = e.target.closest('[data-remove]'); if(!b) return;
      cart.splice(+b.dataset.remove,1); renderTicket();
    });
    $('customer-name').addEventListener('input', renderTicket);
    $('btn-validate').addEventListener('click', validateOrder);

    // Cuisine : avancement des phases
    document.querySelector('.kitchen-board').addEventListener('click', e=>{
      const b = e.target.closest('[data-adv]'); if(!b) return;
      const res = advanceItemPhase(orders, b.dataset.adv, b.dataset.item, b.dataset.phase);
      if(res.ok){ saveOrders(orders); renderKitchen(); renderStats(); if(activeView==='admin') renderAdmin(); }
      toast(res.message, res.type);
    });

    // Modal
    $('modal-close').addEventListener('click', closeModal);
    $('btn-new-order').addEventListener('click', ()=>{ closeModal(); setView('pos'); $('customer-name').focus(); });
    $('btn-print-ticket').addEventListener('click', ()=>window.print());
    $('modal-ticket').addEventListener('click', e=>{ if(e.target.id==='modal-ticket') closeModal(); });
    document.addEventListener('keydown', e=>{ if(e.key==='Escape' && !$('modal-ticket').hidden) closeModal(); });

    // Export / import
    $('btn-export').addEventListener('click', exportData);
    $('btn-import').addEventListener('click', ()=>$('import-file').click());
    $('import-file').addEventListener('change', async e=>{
      const f = e.target.files[0]; if(!f) return;
      try { await importData(f); menu = loadMenu(); orders = loadOrders(); renderAll(); toast('Données importées.','success'); }
      catch { toast('Fichier invalide.','error'); }
      e.target.value = '';
    });

    // Synchro multi-onglets
    window.addEventListener('storage', e=>{
      if(e.key===FV.MENU_KEY) menu = loadMenu();
      if(e.key===FV.ORDERS_KEY) orders = loadOrders();
      renderAll();
    });

    if(!STORAGE_OK) toast('Stockage local indisponible : les données ne seront pas conservées.','warn');
  }

  function renderAll(){ renderMenu(); renderTicket(); renderKitchen(); renderStats(); if(activeView==='admin') renderAdmin(); }

  function init(){
    if(orders.length===0 && menu.length){
      // Jeu de démonstration minimal
      const now = Date.now();
      const p1 = menu[0], p2 = menu[1] || menu[0];
      const mk = (p, phase) => ({ itemId:uid('it'), pizzaId:p.id, pizzaName:p.name, price:p.price,
        prepMinutes:p.prepMinutes, cookMinutes:p.cookMinutes,
        ingredients:p.ingredients.map(n=>({name:n,included:true,custom:false})), note:'', phase });
      orders = [
        { id:uid('ord'), number:'#001', customerName:'Sophie', note:'', status:'preparing',
          createdAt:new Date(now-5*60000).toISOString(), startedAt:new Date(now-4*60000).toISOString(),
          readyAt:null, servedAt:null, estimatedWaitMinutes:5, items:[mk(p1,'prep')] },
        { id:uid('ord'), number:'#002', customerName:'Marc', note:'À emporter', status:'waiting',
          createdAt:new Date(now-3*60000).toISOString(), startedAt:null, readyAt:null, servedAt:null,
          estimatedWaitMinutes:8, items:[mk(p2,'waiting')] }
      ];
      saveOrders(orders);
    }
    bind();
    renderAll();
    tickClock();
    setInterval(tickClock, 15000);
    setInterval(()=>{ // rafraîchit les vues cuisine/admin sans polling agressif
      if(activeView==='kitchen') renderKitchen();
      if(activeView==='admin') renderAdmin();
    }, 5000);
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
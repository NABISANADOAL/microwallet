/* MicroWallet frontend. Supabase publishable/anon key only; never place service-role keys here. */
(() => {
  const cfg = window.MICROWALLET_CONFIG || {};
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  let sb = null, currentUser = null, currentProfile = null, isAdmin = false, allUsers = [], selectedUser = null;
  const titles = {overview:"Overview",wallets:"Wallet addresses",ledger:"Credit history",topup:"Request credit",transfer:"Transfer credit",withdraw:"Withdrawal requests",topups:"Credit requests",users:"Manage users",audit:"Audit log", "wallet-admin":"Assign addresses","withdraw-admin":"Withdrawal review","mail-admin":"Email users"};
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fmt = n => Number(n || 0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}) + " USDT";
  const ASSETS=["USDT","USDC_BEP20","BTC","ETH","TRX"],marketPrices={USDT:1,USDC_BEP20:1,BTC:0,ETH:0,TRX:0},assetBalances={USDT:0,USDC_BEP20:0,BTC:0,ETH:0,TRX:0};
  const usd=n=>"$"+Number(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  const tokenFmt=(n,a)=>Number(n||0).toLocaleString("en-US",{minimumFractionDigits:0,maximumFractionDigits:a==="USDT"?2:(String(a||"").startsWith("USDC")?6:8)})+" "+a;
  async function sendNotice(action, payload={}){if(!sb)return {ok:false};try{const {data,error}=await sb.functions.invoke("microwallet-notifications",{body:{action,...payload}});if(error||data?.error){console.warn("Email notification failed:",data?.error||error?.message);return {ok:false,error:data?.error||error?.message};}return {ok:true};}catch(err){console.warn("Email notification failed:",err);return {ok:false,error:String(err)};}}
  function showWithdrawalWait(){let el=document.getElementById("withdrawWaitOverlay");if(!el){el=document.createElement("div");el.id="withdrawWaitOverlay";el.className="modal-backdrop";el.style.zIndex="9999";el.innerHTML=`<section class="modal" style="text-align:center"><img src="/microwallet-logo.png" alt="MicroWallet" style="width:72px;height:72px;object-fit:contain"><h2>Request received</h2><p class="muted">Please wait while MicroWallet records your first withdrawal request.</p><div style="height:8px;background:#e5eaf1;border-radius:8px;overflow:hidden;margin:22px 0"><div id="withdrawWaitBar" style="height:100%;width:0;background:#20b6a5;transition:width 1s linear"></div></div><strong id="withdrawWaitClock">03:00</strong><p class="tiny muted">Your request remains Pending during the initial review. This screen does not indicate that a blockchain payment has been sent.</p><button id="withdrawWaitClose" class="secondary" style="margin-top:14px">Close and continue</button></section>`;document.body.appendChild(el);}el.classList.remove("hidden");let left=180;const clock=el.querySelector("#withdrawWaitClock"),bar=el.querySelector("#withdrawWaitBar"),close=el.querySelector("#withdrawWaitClose");if(el._timer)clearInterval(el._timer);const finish=()=>{clearInterval(el._timer);el.classList.add("hidden")};close.onclick=finish;const tick=()=>{left=Math.max(0,left-1);clock.textContent=`${String(Math.floor(left/60)).padStart(2,"0")}:${String(left%60).padStart(2,"0")}`;bar.style.width=((180-left)/180*100)+"%";if(left===0){clearInterval(el._timer);clock.textContent="Request recorded · Pending";}};clock.textContent="03:00";bar.style.width="0%";el._timer=setInterval(tick,1000);}
  $("#mailAudience")?.addEventListener("change",()=>{const all=$("#mailAudience").value==="all";$("#mailRecipient").disabled=all;$("#mailRecipient").required=!all;});
  $("#adminMailForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!isAdmin){toast("Administrator access required.");return;}const btn=$("#mailSendBtn"),result=$("#mailResult");btn.disabled=true;btn.textContent="Sending…";result.classList.add("hidden");try{const {data,error}=await sb.functions.invoke("microwallet-notifications",{body:{action:"admin_custom_email",audience:$("#mailAudience").value,recipient:$("#mailRecipient").value.trim(),subject:$("#mailSubject").value.trim(),message:$("#mailBody").value}});if(error||data?.error)throw new Error(data?.error||error.message);result.textContent=`Accepted: ${data.sent||0} · Failed: ${data.failed||0}`;result.className="message";if(data.failed===0)$("#adminMailForm").reset();}catch(err){result.textContent="Email send failed: "+String(err.message||err);result.className="message error";}finally{result.classList.remove("hidden");btn.disabled=false;btn.textContent="Send email";}});
  function updateAssetUI(){for(const a of ASSETS){const effectiveBalance=a==="USDT"?(Number(assetBalances.USDT||0)+Number($("#balance")?.dataset.legacyBalance||0)):Number(assetBalances[a]||0);const b=$("#assetBalance"+a),v=$("#assetUsd"+a);if(b)b.textContent=tokenFmt(effectiveBalance,a);if(v)v.textContent=usd(effectiveBalance*marketPrices[a]);}const sel=$("#topupAsset"),amt=$("#topupAmount"),q=$("#topupQuote");if(sel&&amt&&q){const a=sel.value,d=Number(amt.value||0),p=marketPrices[a];q.textContent=p>0?`Estimated credit: ${tokenFmt(d/p,a)} · ${usd(p)} per ${a}. Final amount is set at review.`:`Price for ${a} is unavailable; estimate pending.`;}updateTotalBalance();}
  function updateTotalBalance(){
    const oldBalance=Number($("#balance")?.dataset.legacyBalance||0);
    const multi=ASSETS.reduce((sum,a)=>sum+((Number(assetBalances[a]||0)+(a==="USDT"?oldBalance:0))*Number(marketPrices[a]||0)),0);
    const total=multi;
    const el=$("#balance");if(el)el.textContent=usd(total);
  }
  async function loadAssetBalances(){if(!sb||!currentUser)return;const {data,error}=await sb.from("asset_balances").select("asset_code,balance").eq("user_id",currentUser.id);if(error){console.warn("Apply supabase/migrations_multi_asset_wallet.sql to enable separate asset balances",error.message);return;}for(const a of ASSETS)assetBalances[a]=0;(data||[]).forEach(r=>{if(ASSETS.includes(r.asset_code))assetBalances[r.asset_code]=Number(r.balance||0)});updateAssetUI();}
  async function refreshMarketPrices(){try{const r=await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tron,usd-coin&vs_currencies=usd",{cache:"no-store"});if(!r.ok)throw Error();const d=await r.json();marketPrices.BTC=Number(d.bitcoin?.usd||0);marketPrices.ETH=Number(d.ethereum?.usd||0);marketPrices.TRX=Number(d.tron?.usd||0);marketPrices.USDT=1;marketPrices.USDC_BEP20=Number(d['usd-coin']?.usd||1);$('[data-price]').forEach(el=>{const p=marketPrices[el.dataset.price];if(p>0)el.textContent=usd(p)});const s=$("#marketStatus");if(s)s.textContent="Prices refresh periodically";updateAssetUI()}catch{const s=$("#marketStatus");if(s)s.textContent="Market prices unavailable"}}

  const date = d => d ? new Date(d).toLocaleString() : "â€”";
  function message(text, kind="success"){const el=$("#authMessage");el.className="message "+kind;el.textContent=text;}
  function clearMessage(){const el=$("#authMessage");el.className="message hidden";el.textContent="";}
  function toast(text){const t=$("#toast");t.textContent=text;t.classList.remove("hidden");clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.add("hidden"),3200);}
  function authTab(tab){clearMessage();$$("[data-auth-tab]").forEach(b=>b.classList.toggle("active",b.dataset.authTab===tab));$("#loginForm").classList.toggle("hidden",tab!=="login");$("#signupForm").classList.toggle("hidden",tab!=="signup");}
  $$("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>authTab(b.dataset.authTab)));
  function showPage(page){if(page==="users"||page==="audit"||page==="topups"||page==="wallet-admin"||page==="withdraw-admin"||page==="mail-admin"){if(!isAdmin){toast("Administrator access required.");return;}}$$(".page").forEach(p=>p.classList.add("hidden"));$("#page-"+page)?.classList.remove("hidden");$$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("#crumb").textContent=titles[page]||"Overview";$("#sidebar").classList.remove("open");if(page==="ledger")loadLedger();if(page==="users")loadUsers();if(page==="audit")loadAudit();if(page==="topup")loadMyTopups();if(page==="withdraw")loadWithdrawals();if(page==="transfer"){$("#transferBalance").textContent=fmt(currentProfile?.balance||0);}if(page==="topups")loadTopups();if(page==="wallets")loadMyWallets();if(page==="wallet-admin")loadAdminWallets();if(page==="withdraw-admin")loadAdminWithdrawals();if(page==="mail-admin"){$("#mailResult").classList.add("hidden");}window.scrollTo({top:0,behavior:"smooth"});}
  $$("[data-page]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.page)));
  $$("[data-copy]").forEach(b=>b.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);toast("Address format copied.");}catch(e){toast(b.dataset.copy);}}));
  $("#menuToggle").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
  $("#loginForm").addEventListener("submit",async e=>{e.preventDefault();clearMessage();if(!sb){message("Set the Supabase URL and publishable key in config.js first.","error");return;}const {error}=await sb.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});if(error){message(error.message,"error");return;}});
  $("#signupForm").addEventListener("submit",async e=>{e.preventDefault();clearMessage();if(!sb){message("Set the Supabase URL and publishable key in config.js first.","error");return;}const email=$("#signupEmail").value.trim(),password=$("#signupPassword").value;if(password!==$("#signupConfirm").value){message("Passwords do not match.","error");return;}const {data,error}=await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin}});if(error){message(error.message,"error");return;}if(data.session){message("Account created. Your access is pending administrator approval.");}else{message("Check your email to confirm the address. After confirmation, an administrator must approve your account.");}e.target.reset();});
  $("#logoutBtn").addEventListener("click",async()=>{if(sb)await sb.auth.signOut();});
  async function init(){if(!cfg.supabaseUrl||!cfg.supabaseAnonKey||!window.supabase?.createClient){return;}sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});sb.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>route(session?.user||null),0)});const {data:{session}}=await sb.auth.getSession();await route(session?.user||null);}
  async function route(user){currentUser=user;if(!user){$("#authShell").classList.remove("hidden");$("#appShell").classList.add("hidden");return;}const {data:profile,error}=await sb.from("profiles").select("id,email,status,balance,created_at").eq("id",user.id).maybeSingle();if(error||!profile){await sb.auth.signOut();message("Account profile could not be loaded. Please contact the administrator.","error");$("#authShell").classList.remove("hidden");return;}currentProfile=profile;if(profile.status!=="approved"){await sb.auth.signOut();authTab("login");message(profile.status==="pending"?"Your email is confirmed. Your account is awaiting administrator approval.":"This account is not currently approved. Contact the administrator.","error");return;}const {data:adminFlag,error:adminError}=await sb.rpc("is_current_user_admin");isAdmin=!adminError&&adminFlag===true;$("#authShell").classList.add("hidden");$("#appShell").classList.remove("hidden");$("#welcomeEmail").textContent=profile.email;$("#avatar").textContent=(profile.email||"M").slice(0,1).toUpperCase();$("#roleLabel").textContent=isAdmin?"Administrator":"Member";$("#accountStatus").textContent=profile.status;$("#accountStatus").className="tag "+profile.status;$("#statusValue").textContent=profile.status[0].toUpperCase()+profile.status.slice(1);$("#balance").dataset.legacyBalance=String(Number(profile.balance||0));$("#balance").textContent=usd(profile.balance);$$(".admin-only").forEach(el=>el.classList.toggle("hidden",!isAdmin));await loadLedger();if(isAdmin){await loadUsers();await loadAdminWallets();}await loadMyWallets();await loadAssetBalances();const ref="MW-"+(user.id||"").replaceAll("-","").slice(0,12).toUpperCase();const refEl=$("#walletReference");if(refEl)refEl.textContent=ref;showPage("overview");}
  async function loadMyWallets(){if(!sb||!currentUser)return;const {data,error}=await sb.from("wallet_addresses").select("id,asset_code,network,address,created_at").eq("user_id",currentUser.id).order("asset_code");if(error){$("#myWalletRows").innerHTML=`<tr><td colspan="5" class="empty">Could not load registered wallet addresses: ${esc(error.message)}</td></tr>`;return;}$("#myWalletRows").innerHTML=(data||[]).map(w=>`<tr><td><strong>${esc(w.asset_code)}</strong></td><td>${esc(w.network)}</td><td><code class="wallet-address-full">${esc(w.address)}</code> <button class="small-btn" data-copy-wallet="${esc(w.id)}">Copy address</button></td><td>${esc(date(w.created_at))}</td><td><div class="action-group"><button class="small-btn" data-wallet-receive="${esc(w.id)}">Receive</button><button class="small-btn" data-wallet-send="${esc(w.id)}">Send</button></div></td></tr>`).join("")||'<tr><td colspan="5" class="empty">No addresses have been assigned to your account yet. Contact the administrator.</td></tr>';$$('[data-copy-wallet]').forEach(b=>b.addEventListener('click',async()=>{const w=(data||[]).find(x=>x.id===b.dataset.copyWallet);if(!w)return;try{await navigator.clipboard.writeText(w.address);toast("Registered wallet address copied.");}catch(e){toast("Copy unavailable. Select the address to copy it.");}}));$$('[data-wallet-receive]').forEach(b=>b.addEventListener('click',()=>{const w=(data||[]).find(x=>x.id===b.dataset.walletReceive);if(!w)return;const amount=prompt(`Receive ${w.asset_code} on ${w.network}\nRegistered address:\n${w.address}\n\nEnter the USD amount you want to request as account credit:`);if(amount===null)return;const usdAmount=Number(amount);if(!Number.isFinite(usdAmount)||usdAmount<1){toast('Enter a valid USD amount of at least $1.');return;}showPage('topup');const assetSel=$('#topupAsset'),amt=$('#topupAmount');if(assetSel&&[...assetSel.options].some(o=>o.value===w.asset_code))assetSel.value=w.asset_code;if(amt)amt.value=usdAmount;updateAssetUI();toast(`Request form prepared for ${w.asset_code}. Submit it to send the request to the administrator.`);}));$$('[data-wallet-send]').forEach(b=>b.addEventListener('click',()=>{const w=(data||[]).find(x=>x.id===b.dataset.walletSend);if(!w)return;toast(`Registered ${w.asset_code} address: ${w.address}. The Send feature transfers account credit, not blockchain assets; use Transfer account credit to send to another MicroWallet user.`);showPage('transfer');}));}
  async function loadAdminWallets(){if(!isAdmin)return;const {data,error}=await sb.from("wallet_addresses").select("id,user_id,asset_code,network,address,created_at").order("created_at",{ascending:false}).limit(500);if(error){$("#adminWalletRows").innerHTML='<tr><td colspan="5" class="empty">Apply the wallet-address database migration first.</td></tr>';return;}const ids=[...new Set((data||[]).map(w=>w.user_id))];let emails={};if(ids.length){const {data:profiles}=await sb.from("profiles").select("id,email").in("id",ids);(profiles||[]).forEach(x=>emails[x.id]=x.email);}$("#adminWalletRows").innerHTML=(data||[]).map(w=>`<tr><td>${esc(emails[w.user_id]||w.user_id)}</td><td>${esc(w.asset_code)}</td><td>${esc(w.network)}</td><td><code>${esc(w.address)}</code></td><td>${esc(date(w.created_at))}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No addresses registered yet.</td></tr>';}
  $("#assignWalletForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!isAdmin){toast("Administrator access required.");return;}const email=$("#walletUser").value.trim().toLowerCase(),asset=$("#walletAsset").value,network=$("#walletNetwork").value,address=$("#walletAddress").value.trim();if(!confirm(`Permanently register ${asset} / ${network} for ${email}? This entry cannot be edited or deleted.`))return;const {data,error}=await sb.rpc("admin_register_wallet_address",{p_user_email:email,p_asset_code:asset,p_network:network,p_address:address});if(error){toast(error.message);return;}$("#assignWalletForm").reset();toast("Wallet address registered and locked.");const mail=await sendNotice("wallet_assigned",{userEmail:email,assetCode:asset,network,address});if(!mail.ok)toast("Address saved, but notification failed: "+(mail.error||"unknown email error"));await loadAdminWallets();});
  async function loadLedger(){
    if(!sb||!currentUser)return;
    const [legacyResult,assetResult,profileResult]=await Promise.all([
      sb.from("credit_ledger").select("id,created_at,description,amount,balance_after").eq("user_id",currentUser.id).order("created_at",{ascending:false}).limit(100),
      sb.from("asset_credit_ledger").select("id,created_at,asset_code,entry_type,asset_amount,usd_amount,description").eq("user_id",currentUser.id).order("created_at",{ascending:false}).limit(100),
      sb.from("profiles").select("balance,status").eq("id",currentUser.id).single()
    ]);
    if(legacyResult.error){
      $("#ledgerRows").innerHTML=`<tr><td colspan="4" class="empty">Could not load credit history: ${esc(legacyResult.error.message)}</td></tr>`;
      return;
    }
    if(assetResult.error) console.warn("Multi-asset history is unavailable until migrations_history_withdrawal_cooldown.sql is applied.",assetResult.error.message);
    const legacy=(legacyResult.data||[]).map(r=>({...r,_kind:"legacy",_sort:r.created_at,_amount:Number(r.amount||0),_amountLabel:fmt(r.amount),_balanceLabel:fmt(r.balance_after)}));
    const multi=(assetResult.data||[]).map(r=>{
      const sign=r.entry_type==="debit"?-1:1,usdAmount=Number(r.usd_amount||0)*sign,assetAmount=Number(r.asset_amount||0)*sign;
      return {...r,_kind:"asset",_sort:r.created_at,_amount:usdAmount,_amountLabel:`${usd(usdAmount)} · ${assetAmount>=0?"+":""}${tokenFmt(assetAmount,r.asset_code)}`,_balanceLabel:"—"};
    });
    const rows=[...legacy,...multi].sort((a,b)=>new Date(b._sort)-new Date(a._sort));
    $("#ledgerRows").innerHTML=rows.map(r=>`<tr><td>${esc(date(r.created_at))}</td><td>${esc(r.description)}${r._kind==="asset"?`<br><small>${esc(r.asset_code)} account</small>`:""}</td><td class="${r._amount>=0?"amount-positive":"amount-negative"}">${r._kind==="asset"?(r._amount>=0?"+":"")+esc(r._amountLabel):`${r._amount>=0?"+":""}${esc(r._amountLabel)}`}</td><td>${esc(r._balanceLabel)}</td></tr>`).join("")||'<tr><td colspan="4" class="empty">No credit activity yet.</td></tr>';
    $("#entryCount").textContent=String(rows.length);
    if(profileResult.data){
      const p=profileResult.data;currentProfile={...currentProfile,...p};
      $("#balance").dataset.legacyBalance=String(Number(p.balance||0));
      $("#statusValue").textContent=p.status[0].toUpperCase()+p.status.slice(1);
      $("#accountStatus").textContent=p.status;$("#accountStatus").className="tag "+p.status;
      updateAssetUI();
    }
  }

  function ensureWithdrawalReportModal(){
    let el=document.getElementById("withdrawalReportBackdrop");
    if(el)return el;
    el=document.createElement("div");
    el.id="withdrawalReportBackdrop";
    el.className="modal-backdrop hidden";
    el.innerHTML='<section class="modal" role="dialog" aria-modal="true" aria-labelledby="wrTitle" style="width:min(1120px,96vw);max-width:1120px;max-height:92vh;overflow:auto"><button class="close" id="wrClose" aria-label="Close">×</button><h2 id="wrTitle">User withdrawal report</h2><p class="muted" id="wrSubtitle"></p><div id="wrStatus" class="message hidden" role="status"></div><div class="table-card" style="margin:14px 0;max-height:42vh;overflow:auto"><div class="table-scroll"><table><thead><tr><th>REQUESTED</th><th>ASSET / AMOUNT</th><th>DESTINATION</th><th>STATUS</th><th>STATUS HISTORY</th><th>STAGE HISTORY</th></tr></thead><tbody id="wrRows"><tr><td colspan="6" class="empty">Loading…</td></tr></tbody></table></div></div><label class="field-label" for="wrSubject">Email subject</label><input id="wrSubject" maxlength="180" value="Your MicroWallet withdrawal report"><label class="field-label" for="wrMessage" style="margin-top:12px">Message to include in the email</label><textarea id="wrMessage" rows="4" maxlength="10000" placeholder="Write an optional message for this user…"></textarea><p class="tiny muted">The report is sent only to the email address saved in this user’s MicroWallet profile. CSV includes all withdrawal records and their available history.</p><div class="modal-actions" style="justify-content:flex-end;gap:8px;flex-wrap:wrap"><button class="secondary" id="wrCancel" type="button">Close</button><button class="secondary" id="wrDownload" type="button" disabled>Download CSV</button><button class="primary" id="wrSend" type="button" disabled>Send report email</button></div></section>';
    document.body.appendChild(el);
    const close=()=>el.classList.add("hidden");
    el.querySelector("#wrClose").addEventListener("click",close);
    el.querySelector("#wrCancel").addEventListener("click",close);
    el.addEventListener("click",e=>{if(e.target===el)close();});
    el.querySelector("#wrDownload").addEventListener("click",downloadUserWithdrawalCsv);
    el.querySelector("#wrSend").addEventListener("click",sendUserWithdrawalReport);
    return el;
  }
  let activeWithdrawalReport=null;
  async function fetchAllWithdrawalRows(userId){
    const rows=[];let offset=0;
    while(true){
      const {data,error}=await sb.from("withdrawal_requests")
        .select("id,user_id,asset_code,amount,destination_address,status,requested_at,available_after,admin_note,reviewed_at,paid_at,payout_reference,setup_started_at,setup_ready_at,monitor_started_at")
        .eq("user_id",userId).order("requested_at",{ascending:true}).range(offset,offset+999);
      if(error)throw new Error("Could not load withdrawals: "+error.message);
      rows.push(...(data||[]));
      if(!data||data.length<1000)break;
      offset+=1000;
    }
    return rows;
  }
  async function fetchWithdrawalHistory(table,columns,ids,sortColumn){
    const rows=[];
    for(let i=0;i<ids.length;i+=100){
      const batch=ids.slice(i,i+100);let offset=0;
      while(true){
        const {data,error}=await sb.from(table).select(columns).in("withdrawal_id",batch)
          .order(sortColumn,{ascending:true}).range(offset,offset+999);
        if(error)throw new Error("Could not load "+table+": "+error.message);
        rows.push(...(data||[]));
        if(!data||data.length<1000)break;
        offset+=1000;
      }
    }
    return rows;
  }
  async function openUserWithdrawalReport(userId){
    if(!isAdmin){toast("Administrator access required.");return;}
    const user=allUsers.find(u=>u.id===userId);
    if(!user){toast("User record not found. Refresh the user list.");return;}
    const modal=ensureWithdrawalReportModal();
    modal.classList.remove("hidden");
    modal.querySelector("#wrTitle").textContent="Withdrawal report";
    modal.querySelector("#wrSubtitle").textContent=user.email+" · Loading complete withdrawal history…";
    modal.querySelector("#wrRows").innerHTML='<tr><td colspan="6" class="empty">Loading withdrawal records and history…</td></tr>';
    modal.querySelector("#wrStatus").className="message hidden";
    modal.querySelector("#wrDownload").disabled=true;
    modal.querySelector("#wrSend").disabled=true;
    activeWithdrawalReport=null;
    try{
      const withdrawals=await fetchAllWithdrawalRows(userId);
      const ids=withdrawals.map(w=>w.id);
      let statusRows=[],stageRows=[];
      if(ids.length){
        [statusRows,stageRows]=await Promise.all([
          fetchWithdrawalHistory("withdrawal_status_history","withdrawal_id,old_status,new_status,changed_at,note,payout_reference",ids,"changed_at"),
          fetchWithdrawalHistory("withdrawal_stage_history","withdrawal_id,stage_number,stage_name,planned_at,stage_status,created_at",ids,"created_at")
        ]);
      }
      const statuses=new Map(),stages=new Map();
      for(const h of statusRows){const a=statuses.get(h.withdrawal_id)||[];a.push(h);statuses.set(h.withdrawal_id,a);}
      for(const h of stageRows){const a=stages.get(h.withdrawal_id)||[];a.push(h);stages.set(h.withdrawal_id,a);}
      activeWithdrawalReport={user,withdrawals,statusRows,stageRows,statuses,stages};
      modal.querySelector("#wrSubtitle").textContent=user.email+" · "+withdrawals.length+" withdrawal record(s)";
      modal.querySelector("#wrRows").innerHTML=withdrawals.map(w=>{
        const sh=(statuses.get(w.id)||[]).map(h=>esc(date(h.changed_at))+" · "+esc(h.old_status||"—")+" → "+esc(h.new_status)+(h.note?" · "+esc(h.note):"")+(h.payout_reference?" · Ref: "+esc(h.payout_reference):"")).join("<br>")||"—";
        const gh=(stages.get(w.id)||[]).map(h=>esc(h.stage_number)+". "+esc(h.stage_name)+" · "+esc(h.stage_status)+" · "+esc(date(h.planned_at||h.created_at))).join("<br>")||"—";
        return '<tr><td>'+esc(date(w.requested_at))+'</td><td>'+esc(tokenFmt(w.amount,w.asset_code))+'</td><td><code class="wallet-address-full">'+esc(w.destination_address)+'</code></td><td><span class="status '+esc(w.status)+'">'+esc(w.status)+'</span></td><td><small>'+sh+'</small></td><td><small>'+gh+'</small></td></tr>';
      }).join("")||'<tr><td colspan="6" class="empty">No withdrawal records for this user.</td></tr>';
      modal.querySelector("#wrDownload").disabled=false;
      modal.querySelector("#wrSend").disabled=false;
    }catch(err){
      modal.querySelector("#wrRows").innerHTML='<tr><td colspan="6" class="empty">'+esc(err.message||err)+'</td></tr>';
      modal.querySelector("#wrStatus").textContent="Report could not be loaded.";
      modal.querySelector("#wrStatus").className="message error";
    }
  }
  function withdrawalReportCsv(){
    if(!activeWithdrawalReport)return "";
    const r=activeWithdrawalReport;
    const csvCell=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
    const statusMap=new Map(),stageMap=new Map();
    for(const h of r.statusRows){const a=statusMap.get(h.withdrawal_id)||[];a.push([h.changed_at,h.old_status||"",h.new_status,h.note||"",h.payout_reference||""].join(" | "));statusMap.set(h.withdrawal_id,a);}
    for(const h of r.stageRows){const a=stageMap.get(h.withdrawal_id)||[];a.push([h.created_at,h.stage_number,h.stage_name,h.stage_status,h.planned_at].join(" | "));stageMap.set(h.withdrawal_id,a);}
    const headers=["withdrawal_id","requested_at","amount","asset_code","status","destination_address","available_after","reviewed_at","paid_at","payout_reference","admin_note","setup_started_at","setup_ready_at","monitor_started_at","status_history","stage_history"];
    const lines=[headers,...r.withdrawals.map(w=>[w.id,w.requested_at,w.amount,w.asset_code,w.status,w.destination_address,w.available_after,w.reviewed_at,w.paid_at,w.payout_reference,w.admin_note,w.setup_started_at,w.setup_ready_at,w.monitor_started_at,(statusMap.get(w.id)||[]).join(" || "),(stageMap.get(w.id)||[]).join(" || ")])];
    return "\uFEFF"+lines.map(row=>row.map(csvCell).join(",")).join("\r\n");
  }
  function downloadUserWithdrawalCsv(){
    if(!activeWithdrawalReport)return;
    const blob=new Blob([withdrawalReportCsv()],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="microwallet-withdrawals-"+activeWithdrawalReport.user.id+".csv";
    document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
  }
  async function sendUserWithdrawalReport(){
    if(!isAdmin||!activeWithdrawalReport)return;
    const modal=ensureWithdrawalReportModal(),btn=modal.querySelector("#wrSend"),status=modal.querySelector("#wrStatus");
    const messageText=modal.querySelector("#wrMessage").value.trim(),subject=modal.querySelector("#wrSubject").value.trim();
    if(!subject){toast("Enter an email subject.");return;}
    btn.disabled=true;btn.textContent="Sending…";status.className="message hidden";
    try{
      const {data,error}=await sb.functions.invoke("admin-withdrawal-report-email",{body:{user_id:activeWithdrawalReport.user.id,message:messageText,subject,format:"CSV"}});
      if(error||data?.error)throw new Error(data?.error||error.message||"Email sending failed.");
      status.textContent="Report accepted by email provider · "+data.withdrawal_count+" withdrawal(s) · "+data.recipient;
      status.className="message success";
      toast("Withdrawal report sent to the profile email address.");
    }catch(err){
      status.textContent="Email failed: "+String(err.message||err);
      status.className="message error";
    }finally{btn.disabled=false;btn.textContent="Send report email";}
  }

  async function loadUsers(){if(!isAdmin)return;const {data,error}=await sb.from("profiles").select("id,email,status,balance,created_at").order("created_at",{ascending:false}).limit(500);if(error){toast("Unable to load users. Verify admin access and database policies.");return;}allUsers=data||[];renderUsers();}
  function renderUsers(){const q=($("#userSearch").value||"").toLowerCase(),status=$("#statusFilter").value;const list=allUsers.filter(u=>(status==="all"||u.status===status)&&(u.email||"").toLowerCase().includes(q));$("#usersRows").innerHTML=list.map(u=>`<tr><td>${esc(u.email)}</td><td>${esc(date(u.created_at))}</td><td><span class="status ${esc(u.status)}">${esc(u.status)}</span></td><td>${esc(fmt(u.balance))}</td><td><div class="action-group">${u.status==="pending"?`<button class="small-btn" data-approve="${esc(u.id)}">Approve</button>`:""}${u.status==="approved"?`<button class="small-btn danger" data-suspend="${esc(u.id)}">Suspend</button>`:""}${u.status==="suspended"?`<button class="small-btn" data-approve="${esc(u.id)}">Reactivate</button>`:""}<button class="small-btn" data-credit="${esc(u.id)}">Adjust credit</button><button class="small-btn" data-user-withdrawals="${esc(u.id)}">Withdrawal report</button></div></td></tr>`).join("")||'<tr><td colspan="5" class="empty">No matching users.</td></tr>';$$("[data-approve]").forEach(b=>b.addEventListener("click",()=>changeStatus(b.dataset.approve,"approved")));$$("[data-suspend]").forEach(b=>b.addEventListener("click",()=>changeStatus(b.dataset.suspend,"suspended")));$("[data-credit]").forEach(b=>b.addEventListener("click",()=>openCredit(b.dataset.credit)));$("[data-user-withdrawals]").forEach(b=>b.addEventListener("click",()=>openUserWithdrawalReport(b.dataset.userWithdrawals)));}
  $("#userSearch").addEventListener("input",renderUsers);$("#statusFilter").addEventListener("change",renderUsers);
  async function changeStatus(id,status){if(!confirm(`${status==="approved"?"Approve/reactivate":"Suspend"} this account?`))return;const {error}=await sb.rpc("admin_set_user_status",{target_user_id:id,new_status:status});if(error){toast(error.message);return;}toast("Account status updated.");await loadUsers();}
  function openCredit(id){selectedUser=allUsers.find(u=>u.id===id);if(!selectedUser)return;$("#modalTitle").textContent="Adjust credit";$("#modalSubtitle").textContent=selectedUser.email+" Â· Current balance "+fmt(selectedUser.balance);$("#modalContent").innerHTML=`<label class="field-label" for="creditAmount">Adjustment amount (+ to add, âˆ’ to subtract)</label><input id="creditAmount" type="number" step="0.01" min="-100000000" max="100000000" placeholder="e.g. 25.00" required><label class="field-label" for="creditReason">Reason (required)</label><textarea id="creditReason" rows="3" maxlength="300" placeholder="Explain why this adjustment is being made" required></textarea>`;$("#modalBackdrop").classList.remove("hidden");}
  async function submitCredit(){if(!selectedUser)return;const amount=Number($("#creditAmount").value),reason=$("#creditReason").value.trim();if(!Number.isFinite(amount)||amount===0||Math.abs(amount)>100000000||!reason){toast("Enter a non-zero amount and a reason.");return;}if(!confirm(`Apply ${fmt(amount)} to ${selectedUser.email}?`))return;$("#modalSubmit").disabled=true;const {error}=await sb.rpc("admin_adjust_credit",{target_user_id:selectedUser.id,adjustment_amount:amount,adjustment_reason:reason});$("#modalSubmit").disabled=false;if(error){toast(error.message);return;}$("#modalBackdrop").classList.add("hidden");selectedUser=null;toast("Credit adjustment recorded.");await loadUsers();await loadAudit();}
  $("#modalSubmit").addEventListener("click",submitCredit);$("#modalClose").addEventListener("click",()=>$("#modalBackdrop").classList.add("hidden"));$("#modalCancel").addEventListener("click",()=>$("#modalBackdrop").classList.add("hidden"));$("#modalBackdrop").addEventListener("click",e=>{if(e.target===$("#modalBackdrop"))$("#modalBackdrop").classList.add("hidden")});
  $("#topupAsset")?.addEventListener("change",updateAssetUI);$("#topupAmount")?.addEventListener("input",updateAssetUI);
  $("#topupForm")?.addEventListener("submit",async e=>{e.preventDefault();const asset=$("#topupAsset").value,usdAmount=Number($("#topupAmount").value);if(!ASSETS.includes(asset)||!Number.isFinite(usdAmount)||usdAmount<1){toast("Enter a valid USD amount of at least $1.");return;}const {error}=await sb.rpc("create_asset_topup_request",{p_asset_code:asset,p_usd_amount:usdAmount});if(error){toast("Could not submit. Apply the multi-asset SQL migration first: "+error.message);return;}$("#topupAmount").value="";updateAssetUI();toast("Credit request submitted for review.");const mail=await sendNotice("topup_created",{assetCode:asset,usdAmount});if(!mail.ok)toast("Request saved, but email notification failed. The request remains recorded.");await loadMyTopups();await loadAssetBalances();});
  let transferChallengeId=null;
  $("#transferRequestForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!sb||!currentUser)return;const recipientAddress=$("#transferRecipient").value.trim(),amount=Number($("#transferAmount").value);if(!recipientAddress||!Number.isFinite(amount)||amount<=0){toast("Enter a valid recipient and amount.");return;}const btn=$("#requestTransferCode");btn.disabled=true;btn.textContent="Checking address…";const {data:recipientRef,error:resolveError}=await sb.rpc("resolve_wallet_recipient",{p_address:recipientAddress});if(resolveError||!recipientRef){btn.disabled=false;btn.textContent="Send verification code";toast(resolveError?.message||"That wallet address is not registered to a MicroWallet account.");return;}btn.textContent="Sending code…";const {data,error}=await sb.functions.invoke("transfer-email-otp",{body:{action:"request",recipientAddress:recipientRef,amount}});btn.disabled=false;btn.textContent="Send verification code";if(error){toast(data?.error||error.message||"Could not send verification code.");return;}if(data?.error){toast(data.error);return;}transferChallengeId=data.challengeId;$("#transferVerifyForm").classList.remove("hidden");$("#transferCodeHint").textContent="A code was sent to your registered email. It expires in 5 minutes; 5 attempts maximum.";$("#transferCode").focus();toast("Verification code sent to your registered email.");});
  $("#transferVerifyForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!sb||!transferChallengeId)return;const code=$("#transferCode").value.trim();if(!/^\d{6}$/.test(code)){toast("Enter the 6-digit code.");return;}const btn=$("#confirmTransfer");btn.disabled=true;btn.textContent="Verifyingâ€¦";const {data,error}=await sb.functions.invoke("transfer-email-otp",{body:{action:"verify",challengeId:transferChallengeId,code}});btn.disabled=false;btn.textContent="Confirm transfer";if(error||data?.error){toast(data?.error||error.message||"Transfer verification failed.");return;}transferChallengeId=null;$("#transferVerifyForm").classList.add("hidden");$("#transferRequestForm").reset();$("#transferCode").value="";toast("Transfer completed successfully.");await loadLedger();const {data:profile}=await sb.from("profiles").select("balance,status").eq("id",currentUser.id).single();if(profile){currentProfile={...currentProfile,...profile};$("#balance").dataset.legacyBalance=String(Number(profile.balance||0));$("#balance").textContent=usd(profile.balance);$("#transferBalance").textContent=fmt(profile.balance);}}
  );
  $("#cancelTransfer")?.addEventListener("click",()=>{transferChallengeId=null;$("#transferVerifyForm").classList.add("hidden");$("#transferCode").value="";});
  $("#withdrawForm")?.addEventListener("submit",async e=>{
    e.preventDefault();if(!sb||!currentUser)return;
    const asset=$("#withdrawAsset").value,amount=Number($("#withdrawAmount").value),address=$("#withdrawAddress").value.trim();
    if(!ASSETS.includes(asset)||!Number.isFinite(amount)||amount<=0||address.length<10){toast("Enter a valid asset, amount, and destination address.");return;}
    const btn=$("#withdrawSubmit");btn.disabled=true;btn.textContent="Submitting…";
    const {data,error}=await sb.rpc("create_withdrawal_request",{p_asset_code:asset,p_amount:amount,p_destination_address:address});
    btn.disabled=false;btn.textContent="Submit withdrawal request";
    if(error){toast(error.message);return;}
    const requestId=data;$("#withdrawForm").reset();toast("Withdrawal request registered successfully. Status: Pending. The first withdrawal may take longer during initial review.");showWithdrawalWait();const mail=await sendNotice("withdrawal_created",{requestId});if(!mail.ok)toast("Request saved as Pending, but email notification failed. Check email configuration.");await loadWithdrawals();
  });
  async function loadWithdrawals(){
    if(!sb||!currentUser)return;
    const {data,error}=await sb.from("withdrawal_requests").select("id,asset_code,amount,destination_address,status,requested_at,available_after").eq("user_id",currentUser.id).order("requested_at",{ascending:false}).limit(100);
    if(error){$("#withdrawRows").innerHTML=`<tr><td colspan="5" class="empty">Could not load withdrawal requests. Apply supabase/migrations_history_withdrawal_cooldown.sql first: ${esc(error.message)}</td></tr>`;return;}
    $("#withdrawRows").innerHTML=(data||[]).map(r=>`<tr><td>${esc(date(r.requested_at))}</td><td>${esc(tokenFmt(r.amount,r.asset_code))}</td><td><code class="wallet-address-full">${esc(r.destination_address)}</code></td><td><span class="status ${esc(r.status)}">${esc(r.status)}</span></td><td>${esc(date(r.available_after))}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No withdrawal requests yet.</td></tr>';
  }
  async function loadMyTopups(){if(!sb||!currentUser)return;const {data,error}=await sb.from("topup_requests").select("id,created_at,asset_code,amount,wallet_reference,status,admin_note,usd_amount,asset_quantity,price_usd").eq("user_id",currentUser.id).order("created_at",{ascending:false}).limit(100);if(error){$("#myTopupRows").innerHTML='<tr><td colspan="5" class="empty">Could not load requests. Check that the latest database migration is applied.</td></tr>';return;}$("#myTopupRows").innerHTML=(data||[]).map(r=>`<tr><td>${esc(date(r.created_at))}</td><td>${esc(r.wallet_reference)}</td><td>${esc(usd(r.usd_amount ?? r.amount))} USD<br><small>${esc(r.asset_quantity != null ? tokenFmt(r.asset_quantity,r.asset_code) : r.asset_code + " · quantity pending review")}</small></td><td><span class="status ${esc(r.status)}">${esc(r.status)}</span></td><td>${esc(r.admin_note||"â€”")}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No requests yet.</td></tr>';}
  async function loadTopups(){if(!isAdmin)return;const {data,error}=await sb.from("topup_requests").select("id,user_id,created_at,asset_code,amount,usd_amount,asset_quantity,price_usd,wallet_reference,status,admin_note").order("created_at",{ascending:false}).limit(300);if(error){$("#topupsRows").innerHTML=`<tr><td colspan="5" class="empty">Unable to load requests: ${esc(error.message)}. Run the admin top-up access SQL migration.</td></tr>`;return;}const ids=[...new Set((data||[]).map(r=>r.user_id))];let emails={};if(ids.length){const {data:profiles}=await sb.from("profiles").select("id,email").in("id",ids);(profiles||[]).forEach(p=>emails[p.id]=p.email);}$("#topupsRows").innerHTML=(data||[]).map(r=>`<tr><td>${esc(date(r.created_at))}</td><td>${esc(emails[r.user_id]||r.user_id)}<br><small>${esc(r.wallet_reference)}</small></td><td>${esc(usd(r.usd_amount ?? r.amount))} USD<br><small>${esc(r.asset_quantity != null ? tokenFmt(r.asset_quantity,r.asset_code) : r.asset_code + " · quantity pending review")}</small></td><td><span class="status ${esc(r.status)}">${esc(r.status)}</span>${r.admin_note?`<br><small>${esc(r.admin_note)}</small>`:""}</td><td>${r.status==="pending"?`<div class="action-group"><button class="small-btn" data-topup-approve="${esc(r.id)}">Approve</button><button class="small-btn danger" data-topup-reject="${esc(r.id)}">Reject</button></div>`:"Reviewed"}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No credit requests yet.</td></tr>';$$('[data-topup-approve]').forEach(b=>b.addEventListener('click',()=>reviewTopup(b.dataset.topupApprove,'approved')));$$('[data-topup-reject]').forEach(b=>b.addEventListener('click',()=>reviewTopup(b.dataset.topupReject,'rejected')));}
  async function reviewTopup(id,decision){const {data:req,error:readErr}=await sb.from('topup_requests').select('asset_code,usd_amount,amount').eq('id',id).maybeSingle();if(readErr||!req){toast(readErr?.message||'Request not found.');return;}const note=prompt(decision==='approved'?'Optional admin note for approval:':'Reason for rejecting this request:');if(decision==='rejected'&&!note?.trim()){toast('A reason is required to reject.');return;}let price=null;if(decision==='approved'&&req.asset_code!=='USDT'){const suggested=marketPrices[req.asset_code]>0?String(marketPrices[req.asset_code]):'';const entered=prompt(`USD price per ${req.asset_code} to use for this credit (verify before approving):`,suggested);if(entered===null)return;price=Number(entered);if(!Number.isFinite(price)||price<=0){toast('A valid market price is required.');return;}}if(!confirm(`${decision==='approved'?'Approve':'Reject'} this ${req.asset_code} credit request?`))return;const {error}=await sb.rpc('admin_review_asset_topup',{p_request_id:id,p_decision:decision,p_note:note?.trim()||null,p_price_usd:price});if(error){toast(error.message);return;}toast(`Request ${decision}.`);const mail=await sendNotice("topup_reviewed",{requestId:id});if(!mail.ok)toast(`Request ${decision}; email notification failed. Check email configuration.`);await loadTopups();await loadAudit();await loadUsers();if(decision==='approved')await loadAssetBalances();}
  async function loadAdminWithdrawals(){if(!isAdmin)return;const {data,error}=await sb.from("withdrawal_requests").select("id,user_id,asset_code,amount,destination_address,status,requested_at,available_after,admin_note").order("requested_at",{ascending:false}).limit(300);if(error){$("#adminWithdrawRows").innerHTML=`<tr><td colspan="6" class="empty">Unable to load withdrawal requests: ${esc(error.message)}. Apply the updated migration.</td></tr>`;return;}const ids=[...new Set((data||[]).map(r=>r.user_id))];let emails={};if(ids.length){const {data:profiles}=await sb.from("profiles").select("id,email").in("id",ids);(profiles||[]).forEach(p=>emails[p.id]=p.email);}$("#adminWithdrawRows").innerHTML=(data||[]).map(r=>`<tr><td>${esc(date(r.requested_at))}</td><td>${esc(emails[r.user_id]||r.user_id)}</td><td>${esc(tokenFmt(r.amount,r.asset_code))}</td><td><code>${esc(r.destination_address)}</code></td><td><span class="status ${esc(r.status)}">${esc(r.status)}</span>${r.admin_note?`<br><small>${esc(r.admin_note)}</small>`:""}</td><td>${r.status==="pending"?`<div class="action-group"><button class="small-btn" data-withdraw-review="${esc(r.id)}" data-decision="approved">Approve</button><button class="small-btn danger" data-withdraw-review="${esc(r.id)}" data-decision="rejected">Reject</button></div>`:r.status==="approved"?`<button class="small-btn" data-withdraw-review="${esc(r.id)}" data-decision="paid">Mark paid</button>`:"Reviewed"}</td></tr>`).join("")||'<tr><td colspan="6" class="empty">No withdrawal requests.</td></tr>';$$('[data-withdraw-review]').forEach(b=>b.addEventListener('click',()=>reviewWithdrawal(b.dataset.withdrawReview,b.dataset.decision)));}
  async function reviewWithdrawal(id,decision){const note=prompt(decision==="rejected"?"Reason for rejecting this withdrawal:":decision==="paid"?"Optional payout reference / admin note:":"Optional approval note:");if(decision==="rejected"&&!note?.trim()){toast("A rejection reason is required.");return;}if(!confirm(`${decision==="paid"?"Mark this request as paid":decision+" this withdrawal request"}? This only updates MicroWallet records; it does not send a blockchain transaction.`))return;const {error}=await sb.rpc("admin_review_withdrawal_request",{p_request_id:id,p_decision:decision,p_note:note?.trim()||null});if(error){toast(error.message);return;}toast(`Withdrawal ${decision}.`);const mail=await sendNotice("withdrawal_reviewed",{requestId:id});if(!mail.ok)toast("Status updated, but email notification failed.");await loadAdminWithdrawals();await loadAudit();}
  async function loadAudit(){if(!isAdmin)return;const {data,error}=await sb.from("admin_audit_log").select("id,created_at,admin_email,target_email,action,details").order("created_at",{ascending:false}).limit(300);if(error){$("#auditRows").innerHTML='<tr><td colspan="5" class="empty">Unable to load audit log.</td></tr>';return;}$("#auditRows").innerHTML=(data||[]).map(r=>`<tr><td>${esc(date(r.created_at))}</td><td>${esc(r.admin_email)}</td><td>${esc(r.target_email||"â€”")}</td><td>${esc(r.action)}</td><td>${esc(r.details)}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No administrator actions yet.</td></tr>';}
  if(!cfg.supabaseUrl||!cfg.supabaseAnonKey){message("Setup required: edit config.js with your Supabase project URL and publishable key. No data is collected until configured.","error");}
  init().catch(err=>{console.error(err);message("Unable to initialize authentication. Check Supabase configuration.","error");});
  refreshMarketPrices();setInterval(refreshMarketPrices,60000);
})();

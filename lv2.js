/* Lv.2 match engine. Kept separate from app.js so Lv.1 state and handlers stay intact. */
(() => {
  "use strict";
  const CURRENT = "volley-note-lv2-current-v1";
  const SAVED = "volley-note-lv2-matches-v1";
  const TEAM_KEY = "volley-note-teams-v1";
  const $ = (id) => document.getElementById(id);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const esc = (x) => String(x ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const id = () => crypto.randomUUID?.() || `lv2-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  let match = read(CURRENT, null);
  let saved = read(SAVED, []);
  if (!Array.isArray(saved)) saved = [];
  let selectedPlay = "サーブ", playIsManual = false, selectedTeam = "A", inputMode = "touch", manualPlayer = null, courseFilter = {team:"A", player:""};

  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
  function write() { if (!match) return; match.updatedAt=new Date().toISOString(); localStorage.setItem(CURRENT, JSON.stringify(match)); render(); }
  function teamTemplates() { const x = read(TEAM_KEY, []); return Array.isArray(x) ? x : []; }
  function notify(message) { const el = $("toast"); if (el) { el.textContent = message; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 2600); } }
  function showLv2() {
    ["home-view", "team-view", "saved-view", "match-view"].forEach(x => { if ($(x)) $(x).hidden = true; });
    $("level2-view").hidden = false;
    $("current-level-label").textContent = "試合記録 · Lv.2";
    if(match){const last=match.pending.at(-1);selectedTeam=!last?match.serveTeam:( ["サーブ","スパイク","ブロック"].includes(last.play)?(last.team==="A"?"B":"A"):last.team );selectedPlay=autoPlay(selectedTeam);playIsManual=false;}
    render(); window.scrollTo({top:0, behavior:"smooth"});
  }
  function showHome() { document.querySelector('[data-action="go-home"]')?.click(); }
  function openDialog(title, html, saveLabel = "決定") {
    let dlg = $("lv2-ops-dialog");if(!dlg){dlg=document.createElement("dialog");dlg.id="lv2-ops-dialog";dlg.className="lv2-ops-dialog";document.body.append(dlg);}
    dlg.innerHTML = `<form method="dialog" class="lv2-ops-form"><h2>${esc(title)}</h2>${html}<div class="dialog-actions"><button class="button button-quiet" value="cancel">キャンセル</button><button class="button button-primary" value="ok">${esc(saveLabel)}</button></div></form>`;
    dlg.showModal(); return dlg.querySelector("form");
  }
  function player(team, pid) { return match?.teams[team]?.find(p => p.id === pid); }
  function playerName(team, pid) { const p = player(team, pid); return p ? `${p.number ? `#${p.number} ` : ""}${p.name}` : "選手"; }
  function teamName(team) { return match?.teamNames?.[team] || `${team}チーム`; }
  function activeAt(team, slot) { return player(team, match.lineup[team][slot]); }
  function positionOrder(player) { return player?.position || "—"; }
  function rostersFromTemplate(template, team) {
    const source = template?.players?.length ? template.players : [
      ["OH① 選手","OH"],["OH② 選手","OH"],["MB① 選手","MB"],["MB② 選手","MB"],["OP 選手","OP"],["S 選手","S"],["L 選手","L"]
    ].map(([name,position],i)=>({name,position,number:String(i+1)}));
    return source.map((p,i)=>({id:`${team}-${id()}`, name:String(p.name||`${i+1}番`), position:String(p.position||"OH").replace(/[①②]/g,""), number:String(p.number ?? p.jerseyNumber ?? p.backNumber ?? i+1)}));
  }
  function selector(team, current = "") {
    const selected=new Set(match.selectedPlayerIds?.[team]||[]);
    return match.teams[team].filter(p=>p.position!=="L"&&selected.has(p.id)).map(p=>`<option value="${esc(p.id)}" ${p.id===current?"selected":""}>${esc(p.position)} · ${esc(p.name)}${p.number?` (#${esc(p.number)})`:""}</option>`).join("");
  }
  function beginFromMatchForm(form) {
    const data = new FormData(form), templates = teamTemplates();
    const getTemplate = t => templates.find(x=>x.id===data.get(`template${t}`));
    const templatesByTeam = {A:getTemplate("A"), B:getTemplate("B")};
    match = {
      id:id(), mode:"lv2", matchName:String(data.get("matchName")||"練習試合").trim(), matchNote:"",
      teamNames:Object.fromEntries(["A","B"].map(t=>[t,templatesByTeam[t]?.teamName||templatesByTeam[t]?.title||`${t}チーム`])),
      teams:{A:rostersFromTemplate(templatesByTeam.A,"A"),B:rostersFromTemplate(templatesByTeam.B,"B")},
      lineup:{A:[],B:[]}, selectedPlayerIds:{A:[],B:[]}, liberoOriginal:{A:Array(6).fill(null),B:Array(6).fill(null)},
      courtSides:{A:"left",B:"right"}, scores:{A:0,B:0}, setNo:1, rallyNo:1, sets:[], rallies:[], events:[], pending:[],
      serveTeam:"A", serverId:null, finished:false, createdAt:new Date().toISOString()
    };
    const previous = read(CURRENT, null);
    if (previous?.id) { saved = saved.filter(x => x.id !== previous.id); saved.push(previous); localStorage.setItem(SAVED, JSON.stringify(saved)); }
    showLv2();
    openParticipantSetup();
  }
  function abortMatchSetup(){match=null;localStorage.removeItem(CURRENT);$("lv2-ops-dialog").close();showHome();}
  function openParticipantSetup(){
    const group=team=>{
      const players=match.teams[team], defaultIds=new Set(match.selectedPlayerIds?.[team]?.length?match.selectedPlayerIds[team]:players.filter(p=>p.position!=="L").slice(0,6).map(p=>p.id));
      const choices=players.map(p=>`<label class="participant-option"><input type="checkbox" name="active-${team}" value="${esc(p.id)}" ${defaultIds.has(p.id)?"checked":""}><span><small>${p.position==="L"?"L・リベロ":esc(p.position)}${p.number?` · #${esc(p.number)}`:""}</small>${esc(p.name)}</span></label>`).join("");
      return `<fieldset class="participant-group"><legend>${esc(teamName(team))}</legend><div class="participant-options">${choices}</div></fieldset>`;
    };
    const html=`<p>各チーム、出場する選手を選んでください。リベロ以外は6人、リベロは追加で最大2人まで選べます。選んだ6人から次の画面でローテーション順を設定します。</p><div class="participant-groups">${group("A")}${group("B")}</div>`;
    $("lv2-ops-dialog").innerHTML=`<form method="dialog" class="lv2-ops-form"><h2>出場選手を選ぶ</h2>${html}<div class="dialog-actions"><button class="button button-quiet" value="cancel">キャンセル</button><button class="button button-primary" value="ok">次へ</button></div></form>`;
    const form=$("lv2-ops-dialog").querySelector("form");
    form.addEventListener("submit",e=>{
      if(e.submitter?.value!=="ok"){e.preventDefault();e.stopPropagation();abortMatchSetup();return;}
      e.preventDefault();e.stopPropagation();const fd=new FormData(form);
      for(const t of ["A","B"]){const ids=fd.getAll(`active-${t}`).map(String),chosen=ids.map(pid=>player(t,pid)).filter(Boolean),nonLibero=chosen.filter(p=>p.position!=="L").length,libero=chosen.filter(p=>p.position==="L").length;if(nonLibero!==6||libero>2){notify(`${teamName(t)}はリベロ以外6人、リベロは追加で最大2人選んでください`);return;}match.selectedPlayerIds[t]=ids;}
      $("lv2-ops-dialog").close();openStartingLineup();
    });
    $("lv2-ops-dialog").showModal();
  }
  function openStartingLineup(){
    const html=`<p>選んだ選手をローテーション1～6番に割り当てます。最初にサーブするチームを選んでください。</p><label>最初にサーブするチーム</label><select name="serveTeam"><option value="A">${esc(match.teamNames.A)}</option><option value="B">${esc(match.teamNames.B)}</option></select>${["A","B"].map(t=>{const starters=match.selectedPlayerIds[t].filter(pid=>player(t,pid)?.position!=="L");return `<fieldset class="lv2-setup-team"><legend>${esc(match.teamNames[t])}</legend>${[0,1,2,3,4,5].map(i=>`<label>${i+1}番${i===0?" · サーバー":""}<select name="lineup-${t}-${i}" required>${selector(t,starters[i]||"")}</select></label>`).join("")}</fieldset>`;}).join("")}<p class="formula">リベロは選手交代からコートに入れられます。</p>`;
    $("lv2-ops-dialog").innerHTML=`<form method="dialog" class="lv2-ops-form"><h2>スターティングメンバー</h2>${html}<div class="dialog-actions"><button class="button button-quiet" value="cancel">戻る</button><button class="button button-primary" value="ok">試合を始める</button></div></form>`;
    const form=$("lv2-ops-dialog").querySelector("form");
    form.addEventListener("submit",e=>{
      if(e.submitter?.value!=="ok"){e.preventDefault();e.stopPropagation();$("lv2-ops-dialog").close();openParticipantSetup();return;}
      e.preventDefault();e.stopPropagation();const fd=new FormData(form);
      for(const t of ["A","B"]){const lineup=Array.from({length:6},(_,i)=>String(fd.get(`lineup-${t}-${i}`)||""));if(lineup.some(x=>!x)||new Set(lineup).size!==6){notify(`${match.teamNames[t]}の6人を重複なく設定してください`);return;}match.lineup[t]=lineup;}
      match.serveTeam=String(fd.get("serveTeam"));match.serverId=match.lineup[match.serveTeam][0];$("lv2-ops-dialog").close();selectedTeam=match.serveTeam;selectedPlay="サーブ";playIsManual=false;match.rallyBefore=snapshot();write();showLv2();notify("出場選手とスターティングメンバーを設定しました");
    });
    $("lv2-ops-dialog").showModal();
  }
  function snapshot() { return {scores:clone(match.scores),setNo:match.setNo,rallyNo:match.rallyNo,serveTeam:match.serveTeam,serverId:match.serverId,lineup:clone(match.lineup),liberoOriginal:clone(match.liberoOriginal),courtSides:clone(match.courtSides),eventCount:match.events.length}; }
  function restore(s) { const state=clone(s); const eventCount=state.eventCount; delete state.eventCount; Object.assign(match,state); if(Number.isInteger(eventCount))match.events=match.events.slice(0,eventCount); }
  function slotIndex(team,pid){return match.lineup[team].indexOf(pid);}
  function positionLabel(p){return p?.position||"—";}
  // Coordinates are measured from each team's own baseline and right sideline.
  // The attack line is one third of each half-court from the net.
  function attackTypeAt(team,x) {
    const depth=match.courtSides[team]==="left"?x*2:(1-x)*2;
    return depth<2/3?"バックアタック":"スパイク";
  }
  function playLabel(p) {
    return p.play==="スパイク"&&(p.attackType==="バックアタック")?"バックアタック":p.play;
  }
  const RECEPTION_KEY="volley-note-lv2-reception-v1";
  function receptionMode(team){
    return match.receptionModes?.[team]||read(RECEPTION_KEY,{})[teamName(team)]||"OH2L";
  }
  function receptionCandidate(team,x,y){
    const left=match.courtSides[team]==="left",across=left?1-y:y,depth=left?x*2:(1-x)*2;
    const lineup=match.lineup[team],players=lineup.map(id=>player(team,id));
    const byRole=role=>players.map((p,i)=>({p,i})).filter(v=>v.p?.position===role);
    const oh=byRole("OH"),lib=byRole("L"),op=byRole("OP");
    let receivers;
    if(receptionMode(team)==="OHL_OP"){
      const backOH=oh.filter(v=>[0,4,5].includes(v.i));
      receivers=[...(backOH.length?backOH:oh).slice(0,1),...lib.slice(0,1),...op.slice(0,1)];
    } else receivers=[...oh.slice(0,2),...lib.slice(0,1)];
    // Fill missing roles when a libero is not on court or a lineup is unusual.
    const fallback=[...oh,...lib,...op,...players.map((p,i)=>({p,i}))];
    for(const v of fallback)if(receivers.length<3&&v.p&&!receivers.some(q=>q.i===v.i))receivers.push(v);
    if(!receivers.length)return null;
    // Place the three receivers from left to right, using their rotation positions to break ties.
    const lateral=[0,.0,.5,1,1,.5];
    receivers.sort((a,b)=>lateral[b.i]-lateral[a.i]);
    let best=null,dist=Infinity;
    receivers.forEach((v,i)=>{const a=1-(i+.5)/receivers.length,d=(across-a)**2+(depth-.27)**2;if(d<dist){dist=d;best=v;}});
    return best?{id:lineup[best.i],slot:best.i}:null;
  }
  function openReceptionSettings(){
    const groups=["A","B"].map(t=>`<label>${esc(teamName(t))}<select name="reception-${t}"><option value="OH2L" ${receptionMode(t)==="OH2L"?"selected":""}>OH 2人＋L</option><option value="OHL_OP" ${receptionMode(t)==="OHL_OP"?"selected":""}>後衛OH＋L＋OP</option></select></label>`).join("");
    const f=openDialog("レセプションの守備方式",groups);
    f.addEventListener("submit",e=>{if(e.submitter?.value!=="ok")return;e.preventDefault();
      const data=new FormData(f),stored=read(RECEPTION_KEY,{});match.receptionModes={};
      for(const t of ["A","B"]){const mode=String(data.get(`reception-${t}`));match.receptionModes[t]=mode;stored[teamName(t)]=mode;}
      localStorage.setItem(RECEPTION_KEY,JSON.stringify(stored));$("lv2-ops-dialog").close();write();notify("レセプションの方式を保存しました");
    });
  }
  const DIG_KEY="volley-note-lv2-dig-layouts-v1";
  const defaultDig=()=>["OH","MB","S/OP","L/MB","OH","S/OP"];
  function digLayout(team){
    if(match.digLayouts?.[team]?.length===6)return match.digLayouts[team];
    const stored=read(DIG_KEY,{});
    return stored[teamName(team)]?.length===6?stored[teamName(team)]:defaultDig();
  }
  function digCandidate(team,x,y){
    const left=match.courtSides[team]==="left";
    const depth=left?x*2:(1-x)*2, across=left?1-y:y;
    // From the team's baseline: left to right, front row then back row.
    const points=digPoints(team);
    const roles=digLayout(team).map(v=>String(v).split("/"));
    const ids=match.lineup[team], players=ids.map(id=>player(team,id));
    let best=Infinity, assignment=null;
    function visit(slot,used,cost,order){
      if(cost>=best)return;
      if(slot===6){best=cost;assignment=order.slice();return;}
      for(let i=0;i<6;i++){
        if(used.has(i)||!players[i])continue;
        const role=String(players[i].position).toUpperCase();
        const rank=roles[slot].indexOf(role);
        const penalty=rank<0?5:rank*.3;
        // Use rotation only to break ties between players with the same role.
        const rotationPenalty=(slot<3)===(i>=1&&i<=3)?0:.08;
        used.add(i);order.push(i);visit(slot+1,used,cost+penalty+rotationPenalty,order);order.pop();used.delete(i);
      }
    }
    visit(0,new Set(),0,[]);
    if(!assignment)return null;
    let closest=0, distance=Infinity;
    points.forEach(([d,a],i)=>{const v=(depth-d)**2+(across-a)**2;if(v<distance){distance=v;closest=i;}});
    const slot=assignment[closest];
    return {id:ids[slot],slot};
  }
  const DIG_POINTS_KEY="volley-note-lv2-dig-points-v1";
  const defaultDigPoints=()=>[[.82,.83],[.82,.5],[.82,.17],[.22,.83],[.22,.5],[.22,.17]];
  function digPoints(team){
    return match.digPoints?.[team]||read(DIG_POINTS_KEY,{})[teamName(team)]||defaultDigPoints();
  }
  function openDigSettings(){
    const layouts={},points={};
    for(const t of ["A","B"]){layouts[t]=clone(digLayout(t));points[t]=clone(digPoints(t));}
    const options=["OH","MB","S","OP","L","S/OP","L/MB"];
    const f=openDialog("ディグの守備配置",`<p>エンドラインからネットを見る向きです。丸をドラッグして移動できます。丸を選んでコートをタップしても移動できます。</p>
      <label>チーム<select name="dig-team"><option value="A">${esc(teamName("A"))}</option><option value="B">${esc(teamName("B"))}</option></select></label>
      <div class="lv2-dig-board"><div class="lv2-dig-net">ネット</div><div class="lv2-dig-surface"></div></div>
      <label>選択した丸のポジション<select name="dig-role">${options.map(v=>`<option>${v}</option>`).join("")}</select></label>
      <button type="button" class="button button-quiet" name="dig-reset">このチームを初期配置に戻す</button>`);
    const board=f.querySelector(".lv2-dig-surface"),teamSelect=f.elements["dig-team"],roleSelect=f.elements["dig-role"];
    let selected=0,drag=null;
    const team=()=>teamSelect.value;
    function draw(){
      const t=team();board.innerHTML=points[t].map(([d,a],i)=>`<button type="button" class="lv2-dig-dot ${i===selected?"selected":""}" data-index="${i}" style="left:${(1-a)*100}%;top:${(1-d)*100}%">${esc(layouts[t][i])}</button>`).join("");
      roleSelect.value=layouts[t][selected];
    }
    function move(e){
      const rect=board.getBoundingClientRect(),clamp=v=>Math.max(.04,Math.min(.96,v));
      points[team()][selected]=[1-clamp((e.clientY-rect.top)/rect.height),1-clamp((e.clientX-rect.left)/rect.width)];
      const dot=board.querySelector(`[data-index="${selected}"]`),[d,a]=points[team()][selected];
      if(dot){dot.style.left=`${(1-a)*100}%`;dot.style.top=`${(1-d)*100}%`;}
    }
    board.addEventListener("pointerdown",e=>{
      const dot=e.target.closest("[data-index]");
      if(dot){selected=Number(dot.dataset.index);draw();}
      drag=e.pointerId;board.setPointerCapture(e.pointerId);
      if(!dot)move(e);
      e.preventDefault();
    });
    board.addEventListener("pointermove",e=>{if(drag===e.pointerId)move(e);});
    const finish=e=>{if(drag===e.pointerId){move(e);drag=null;}};
    board.addEventListener("pointerup",finish);
    board.addEventListener("pointercancel",()=>{drag=null;});
    teamSelect.addEventListener("change",()=>{selected=0;draw();});
    roleSelect.addEventListener("change",()=>{layouts[team()][selected]=roleSelect.value;draw();});
    f.elements["dig-reset"].addEventListener("click",()=>{layouts[team()]=defaultDig();points[team()]=defaultDigPoints();selected=0;draw();});
    draw();
    f.addEventListener("submit",e=>{
      if(e.submitter?.value!=="ok")return;
      e.preventDefault();
      const stored=read(DIG_KEY,{}),storedPoints=read(DIG_POINTS_KEY,{});
      match.digLayouts=layouts;match.digPoints=points;
      for(const t of ["A","B"]){stored[teamName(t)]=layouts[t];storedPoints[teamName(t)]=points[t];}
      localStorage.setItem(DIG_KEY,JSON.stringify(stored));localStorage.setItem(DIG_POINTS_KEY,JSON.stringify(storedPoints));
      $("lv2-ops-dialog").close();write();notify("ディグの守備配置を保存しました");
    });
  }
  // Slots 1–6 follow the official rotation, independently of registered positions.
  function predict(team,x,y,play) {
    const left=match.courtSides[team]==="left";
    const lastTouch=match.pending.at(-1);
    if(play==="レシーブ" && lastTouch?.play==="サーブ"){
      const reception=receptionCandidate(team,x,y);if(reception)return reception;
    }
    if(play==="レシーブ" && lastTouch && lastTouch.play!=="サーブ"){
      const dig=digCandidate(team,x,y);if(dig)return dig;
    }
    if(play!=="サーブ" && (x<0 || x>1 || y<0 || y>1)) {
      // Compare distances in court units, including the runoff area.
      const depth=left?x*2:(1-x)*2, across=left?1-y:y;
      const slots=[[.20,0],[.80,0],[.80,.5],[.80,1],[.20,1],[.20,.5]];
      return match.lineup[team].map((id,slot)=>({id,slot,score:(depth-slots[slot][0])**2+(across-slots[slot][1])**2}))
        .filter(c=>player(team,c.id)).sort((a,b)=>a.score-b.score||a.slot-b.slot)[0]||{id:null,slot:-1};
    }
    const depth=Math.max(0,Math.min(1,left?x*2:(1-x)*2));
    const across=Math.max(0,Math.min(1,left?1-y:y));
    const slots=[[.20,0],[.80,0],[.80,.5],[.80,1],[.20,1],[.20,.5]];
    const last=match.pending.at(-1);
    const normalize=p=>String(p?.position||"").toUpperCase().replace(/[①②]/g,"");
    const candidates=match.lineup[team].map((pid,i)=>{
      const p=player(team,pid), pos=normalize(p), front=i>=1&&i<=3;
      let [d,a]=slots[i], penalty=0;
      if(play==="サーブ") return {id:pid,slot:i,score:i===0?0:100};
      if(play==="トス"){
        penalty=pos==="S"?0:2;
        // The setter normally moves toward the net even from the back row.
        if(pos==="S"){d=.88;a=.30;}
      } else if(play==="スパイク"){
        if(attackTypeAt(team,x)==="バックアタック"){
          // From the right prefer OP, from the middle or left prefer OH.
          const preferred=across<1/3?"OP":"OH";
          penalty=pos===preferred?0:pos==="OH"||pos==="OP"?.8:1.8;
          if(front)penalty+=.65;
          d=front?.65:.30;
          a=pos==="OP"?0:pos==="OH"?(across<.5?.30:.85):a;
        } else {
          penalty=["OH","OP"].includes(pos)?0:pos==="MB"?(.15+Math.abs(across-.5)*1.5):pos==="S"?1.8:2.5;
          if(!front) penalty+=.65;
          if(pos==="OH"&&front)a= i===1?0: i===3?1:a;
          if(pos==="OP"&&front)a=0;
          if(pos==="MB"&&front)a=.5;
          d=front?.85:.35;
        }
      } else if(play==="ブロック"){
        penalty=pos==="MB"?0:["OH","OP"].includes(pos)?.25:1.5;
        if(!front)penalty+=2;
        d=front?.95:.2;
        if(pos==="MB")a=.5;
      } else if(play==="レシーブ"){
        penalty=pos==="L"?-.55:pos==="OH"?-.2:pos==="S"?.5:pos==="MB"?.35:0;
        d=front?.60:.25;
      }
      if(last?.team===team&&last.playerId===pid)penalty+=1.1;
      const score=(depth-d)**2+(across-a)**2+penalty;
      return {id:pid,slot:i,score};
    }).filter(c=>player(team,c.id));
    candidates.sort((a,b)=>a.score-b.score||a.slot-b.slot);
    return candidates[0]||{id:null,slot:-1};
  }
  function autoPlay(team, nearNet=false) {
    const last=match.pending.at(-1);
    if(!last) return "サーブ";
    if(last.play==="サーブ") return team===last.team?"サーブ":"レシーブ";
    if(last.play==="レシーブ") return team===last.team?"トス":"レシーブ";
    if(last.play==="トス") return team===last.team?"スパイク":"レシーブ";
    if(last.play==="スパイク") return team===last.team?"レシーブ":(nearNet?"ブロック":"レシーブ");
    if(last.play==="ブロック") return "レシーブ";
    return "レシーブ";
  }
  function recordTouch(team,x,y,isOut=false) {
    if(!match||match.finished)return;
    if(!match.pending.length && team!==match.serveTeam){notify("最初はサーブするチーム側をタップしてください");return;}
    const nearNet=Math.abs(x-.5)<.075;
    const play=!match.pending.length?"サーブ":autoPlay(team,nearNet);
    const suggested=predict(team,x,y,play);
    const chosenId=match.pending.length&&manualPlayer?.team===team?manualPlayer.id:suggested.id;
    // Rotation slot 1 is always the server, including after substitutions.
    const p=!match.pending.length?activeAt(match.serveTeam,0):player(team,chosenId);
    if(!p){notify("プレーする選手を選んでください");return;}
    const next={team,playerId:p.id,registeredPosition:p.position,rotationSlot:slotIndex(team,p.id)+1,courtPosition:{x,y,zone:zoneAt(x,y,team),out:isOut},play};
    if(play==="スパイク") next.attackType=attackTypeAt(team,x);
    if(play==="エラー") { recordError(team,p.id); return; }
    match.pending.push(next); manualPlayer=null; playIsManual=false;
    // Position is the first input. Keep the just-detected side and play visible
    // so the user can correct this contact before entering the next one.
    selectedTeam=team;selectedPlay=play;playIsManual=false; saveRallyDraft(); write();
  }
  const COURT_ZONE_NUMBERS=[[3,6,9,7,4,1],[2,5,8,8,5,2],[1,4,7,9,6,3]];
  function zoneAt(x,y){
    const col=Math.max(0,Math.min(5,Math.floor(x*6))), row=Math.max(0,Math.min(2,Math.floor(y*3)));
    return String(COURT_ZONE_NUMBERS[row][col]);
  }
  function saveRallyDraft(){match.draftUpdatedAt=new Date().toISOString();}
  function addDrop(x,y,out){
    if(!match.pending.length){notify("先にプレーを記録してください");return;}
    const targetTeam=x<.5?(match.courtSides.A==="left"?"A":"B"):(match.courtSides.A==="left"?"B":"A");
    match.pendingDrop={x,y,out,team:targetTeam,zone:out?"コート外":zoneAt(x,y,targetTeam)}; inputMode="touch"; write();
  }
  function recordError(team,pid){
    match.pending.push({team,playerId:pid,registeredPosition:player(team,pid)?.position,rotationSlot:slotIndex(team,pid)+1,play:"エラー",outcome:"ミス"});
    commitRally(team==="A"?"B":"A", "エラー");
  }
  function rotate(team){
    const old=match.lineup[team]; const oldLib=match.liberoOriginal[team];
    const next=[old[1],old[2],old[3],old[4],old[5],old[0]];
    const lib=[oldLib[1],oldLib[2],oldLib[3],oldLib[4],oldLib[5],oldLib[0]];
    for(let i=1;i<=3;i++) if(lib[i]){next[i]=lib[i];lib[i]=null;}
    match.lineup[team]=next; match.liberoOriginal[team]=lib;
    match.events.push({set:match.setNo,rally:match.rallyNo,type:"ローテーション",team,detail:`${teamName(team)}がローテーション`});
    if(team===match.serveTeam) match.serverId=next[0];
  }
  function commitRally(winner, why="") {
    if(!match)return;
    // The final court tap is the landing point. Do not count it as a player contact.
    if(why!=="エラー" && !match.pendingDrop && match.pending.length>1){
      const lastTap=match.pending.pop(), point=lastTap.courtPosition;
      if(point){const team=point.x<.5?(match.courtSides.A==="left"?"A":"B"):(match.courtSides.A==="left"?"B":"A");match.pendingDrop={x:point.x,y:point.y,out:!!point.out,team,zone:point.out?"コート外":zoneAt(point.x,point.y,team)};}
    }
    const plays=clone(match.pending);
    const server=plays.find(p=>p.play==="サーブ");
    if(server){
      const receive=plays.find((p,i)=>i>plays.indexOf(server)&&p.team!==server.team&&p.play==="レシーブ");
      const receivingTeam=server.team==="A"?"B":"A";
      const setterTouch=plays.some(p=>p.team===receivingTeam&&p.registeredPosition==="S");
      if(setterTouch)delete server.outcome;else server.outcome=winner===server.team?"エース":receive?"効果":"ミス";
      if(receive){const i=plays.indexOf(receive),next=plays[i+1];receive.outcome=next?.team===receive.team&&next.play==="トス"&&next.registeredPosition==="S"?"成功":"ミス";}
    }
    const lastAttack=[...plays].reverse().find(p=>p.play==="スパイク");
    if(lastAttack){
      const blockAfter=plays.slice(plays.indexOf(lastAttack)+1).find(p=>p.team!==lastAttack.team&&p.play==="ブロック");
      if(blockAfter&&winner===blockAfter.team)lastAttack.outcome="ミス";
      else if(winner===lastAttack.team)lastAttack.outcome="得点";
      else if(!lastAttack.outcome)lastAttack.outcome="継続";
    }
    for(const p of plays) if(p.play==="ブロック"&&!p.outcome)p.outcome=p.team===winner?"得点":"継続";
    if(match.pendingDrop?.out){const last=plays.at(-1);if(last&&last.team!==winner){const blockout=last.play==="ブロック"&&[...plays.slice(0,-1)].reverse().some(p=>p.play==="スパイク"&&p.team===winner);if(blockout){const attack=[...plays].reverse().find(p=>p.play==="スパイク"&&p.team===winner);if(attack)attack.outcome="得点";}else last.outcome="ミス";}}
    const before=match.rallyBefore||snapshot();
    match.rallies.push({number:match.rallyNo,set:match.setNo,winner,plays,drop:clone(match.pendingDrop||null),why,before,scoreAfter:{A:match.scores.A+(winner==="A"?1:0),B:match.scores.B+(winner==="B"?1:0)}});
    match.scores[winner]++;
    if(winner!==match.serveTeam){rotate(winner);match.serveTeam=winner;}
    match.serverId=match.lineup[match.serveTeam][0];
    match.rallyNo++;match.pending=[];match.pendingDrop=null;match.rallyBefore=snapshot();
    selectedPlay="サーブ";selectedTeam=match.serveTeam;manualPlayer=null;playIsManual=false;write();
    // Return to both rosters after every completed rally so substitutions are available.
    if(!$('lv2-entry-screen').hidden)document.querySelector('#lv2-entry-screen [data-action="lv2-back-main"]')?.click();
  }
  function undoPlay(){
    if(match.pendingDrop){match.pendingDrop=null;inputMode="touch";write();return;}
    if(match.pending.length){match.pending.pop();selectedPlay=autoPlay(match.pending.at(-1)?.team||match.serveTeam);write();return;}
    const rally=match.rallies.at(-1);if(!rally){notify("戻せるプレーがありません");return;}
    match.rallies.pop();restore(rally.before);match.pending=clone(rally.plays).slice(0,-1);match.rallyBefore=clone(rally.before);selectedPlay=autoPlay(match.pending.at(-1)?.team||match.serveTeam);write();
  }
  function undoRally(){
    if(match.pending.length||match.pendingDrop){match.pending=[];match.pendingDrop=null;selectedPlay="サーブ";write();return;}
    const rally=match.rallies.pop();if(!rally){notify("戻せるラリーがありません");return;}restore(rally.before);match.rallyBefore=clone(rally.before);write();
  }
  function playerMenu(team,pid){
    const p=player(team,pid);if(!p)return;
    const html=`<p><strong>${esc(p.name)}</strong> · ${esc(p.position)} · 背番号 ${esc(p.number||"—")}</p><div class="lv2-menu-grid"><button type="button" data-lv2-menu="choose" data-team="${team}" data-player="${esc(pid)}">次のプレー選手に指定</button><button type="button" data-lv2-menu="regular" data-team="${team}" data-player="${esc(pid)}">通常交代</button><button type="button" data-lv2-menu="libero" data-team="${team}" data-player="${esc(pid)}">リベロ交代</button><button type="button" data-lv2-menu="info" data-team="${team}" data-player="${esc(pid)}">選手情報</button><button type="button" data-lv2-menu="stats" data-team="${team}" data-player="${esc(pid)}">試合中の個人成績</button></div>`;
    openDialog("選手メニュー",html,"閉じる");
  }
  function chooseBench(team,outId,libero=false){
    const slot=slotIndex(team,outId);if(slot<0){notify("現在コート上にいない選手です");return;}
    if(libero){
      if(slot!==0&&slot<4){notify("リベロ交代は後衛の選手を選んでください");return;}
      const selectedOrder=new Map((match.selectedPlayerIds?.[team]||[]).map((id,index)=>[id,index]));
      const liberos=match.teams[team].filter(p=>p.position==="L"&&!match.lineup[team].includes(p.id))
        .sort((a,b)=>(selectedOrder.get(a.id)??Number.MAX_SAFE_INTEGER)-(selectedOrder.get(b.id)??Number.MAX_SAFE_INTEGER));
      if(!liberos.length){notify("登録されたベンチリベロがいません");return;}
      const f=openDialog("リベロを選択",`<label>コートに入るリベロ<select name="libero">${liberos.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} (#${esc(p.number)})</option>`).join("")}</select></label>`);
      f.addEventListener("submit",e=>{if(e.submitter?.value!=="ok")return;e.preventDefault();const incoming=String(new FormData(f).get("libero"));match.liberoOriginal[team][slot]=outId;match.lineup[team][slot]=incoming;match.events.push({set:match.setNo,rally:match.rallyNo,type:"リベロ交代",team,detail:`${playerName(team,outId)} → ${playerName(team,incoming)}`});$("lv2-ops-dialog").close();write();});return;
    }
    const bench=match.teams[team].filter(p=>p.position!=="L"&&!match.lineup[team].includes(p.id));
    if(!bench.length){notify("ベンチに交代できる選手がいません");return;}
    const f=openDialog("通常交代",`<p>${esc(playerName(team,outId))} と同じローテーション枠に入ります。</p><label>交代選手<select name="incoming">${bench.map(p=>`<option value="${esc(p.id)}">${esc(p.position)} · ${esc(p.name)} (#${esc(p.number)})</option>`).join("")}</select></label>`);
    f.addEventListener("submit",e=>{if(e.submitter?.value!=="ok")return;e.preventDefault();const incoming=String(new FormData(f).get("incoming"));match.lineup[team][slot]=incoming;match.events.push({set:match.setNo,rally:match.rallyNo,type:"選手交代",team,detail:`${playerName(team,outId)} → ${playerName(team,incoming)}`});$("lv2-ops-dialog").close();write();});
  }
  function liberoOut(team,pid){const slot=slotIndex(team,pid),original=match.liberoOriginal[team][slot];if(slot<0||!original){notify("この選手はリベロ交代中ではありません");return;}match.lineup[team][slot]=original;match.liberoOriginal[team][slot]=null;match.events.push({set:match.setNo,rally:match.rallyNo,type:"リベロ交代",team,detail:`${playerName(team,pid)} → ${playerName(team,original)}`});write();}
  function stats(team,pid=null){
    const players=pid?[player(team,pid)].filter(Boolean):match.teams[team];
    return players.map(p=>{const touches=match.rallies.flatMap(r=>r.plays).filter(x=>x.playerId===p.id);const attempts=touches.filter(x=>x.play==="スパイク");const kills=attempts.filter(x=>x.outcome==="得点").length,errs=attempts.filter(x=>x.outcome==="ミス").length;const allServes=touches.filter(x=>x.play==="サーブ"),serves=allServes.filter(x=>["エース","効果","ミス"].includes(x.outcome)),aces=serves.filter(x=>x.outcome==="エース").length,seff=serves.filter(x=>x.outcome==="効果").length,serr=serves.filter(x=>x.outcome==="ミス").length;const blocks=touches.filter(x=>x.play==="ブロック"&&x.outcome==="得点").length;const rec=touches.filter(x=>x.play==="レシーブ"),rs=rec.filter(x=>x.outcome==="成功").length,rm=rec.filter(x=>x.outcome==="ミス").length;return {p,attempts:attempts.length,kills,errs,killRate:attempts.length?Math.round(kills/attempts.length*100):null,eff:attempts.length?Math.round((kills-errs)/attempts.length*100):null,serves:allServes.length,aces,seff,serr,serveRate:serves.length?Math.round((aces*100+seff*25-serr*25)/serves.length):null,blocks,rec:rec.length,rs,rm,recRate:rec.length?Math.round(rs/rec.length*100):null};});
  }
  function statsTable(team){
    const data=stats(team),sum=key=>data.reduce((n,s)=>n+(s[key]||0),0),att=sum("attempts"),spikeRate=att?Math.round(sum("kills")/att*100):0,allServes=sum("serves"),ratedServes=data.reduce((n,s)=>n+s.aces+s.seff+s.serr,0),serveRate=ratedServes?Math.round((sum("aces")*100+sum("seff")*25-sum("serr")*25)/ratedServes):0,rec=sum("rec");
    const rows=data.map(s=>`<tr><td>${esc(s.p.position)} · ${esc(s.p.name)} #${esc(s.p.number)}</td><td>${s.attempts}</td><td>${s.kills}</td><td>${s.errs}</td><td>${s.killRate==null?"—":`${s.killRate}%`}</td><td>${s.serves}</td><td>${s.aces}</td><td>${s.seff}</td><td>${s.serr}</td><td>${s.serveRate==null?"—":`${s.serveRate}%`}</td><td>${s.blocks}</td><td>${s.rec}</td><td>${s.rs}</td><td>${s.rm}</td><td>${s.recRate==null?"—":`${s.recRate}%`}</td></tr>`).join("");
    const total=`<tr class="lv2-total-row"><th>チーム合計</th><th>${att}</th><th>${sum("kills")}</th><th>${sum("errs")}</th><th>${att?`${spikeRate}%`:"—"}</th><th>${allServes}</th><th>${sum("aces")}</th><th>${sum("seff")}</th><th>${sum("serr")}</th><th>${ratedServes?`${serveRate}%`:"—"}</th><th>${sum("blocks")}</th><th>${rec}</th><th>${sum("rs")}</th><th>${sum("rm")}</th><th>${rec?`${Math.round(sum("rs")/rec*100)}%`:"—"}</th></tr>`;
    return `<details class="lv2-team-stats"><summary>${esc(teamName(team))} · チーム合計と選手成績</summary><div class="table-scroll"><table><thead><tr><th>選手</th><th>アタック</th><th>決定</th><th>ミス</th><th>決定率</th><th>サーブ</th><th>エース</th><th>効果</th><th>ミス</th><th>効果率</th><th>ブロック得点</th><th>レセプション</th><th>成功</th><th>ミス</th><th>成功率</th></tr></thead><tbody>${total}${rows}</tbody></table></div></details>`;
  }
  // Display each team from behind its own court. Keep rotation indices unchanged.
  function rotationCards(team,card){
    return [3,2,1,4,5,0].map((slot,index)=>{
      const label=index===0?'<p class="lv2-rotation-label">前衛</p>':index===3?'<p class="lv2-rotation-label">後衛</p>':'';
      return label+card(match.lineup[team][slot],slot);
    }).join("");
  }
  function rosterItems(team){return rotationCards(team,(pid,i)=>{const p=player(team,pid);return `<div role="button" tabindex="0" class="lv2-roster-member" data-lv2="player-menu" data-team="${team}" data-player="${esc(pid)}"><small>${i+1}番 · ${esc(positionLabel(p))}${match.liberoOriginal[team][i]?" · L":""}</small><strong>${esc(p?.name||"—")}</strong><span>背番号 ${esc(p?.number||"—")}</span></div>`;});}
  function courtSidesInDom(screen){const left=match.courtSides.A==="left"?"A":"B",right=left==="A"?"B":"A";const root=$(screen);if(!root)return;const halves=root.querySelectorAll(".court-half");[left,right].forEach((team,i)=>{const half=halves[i];if(!half)return;half.dataset.physicalTeam=team;half.dataset.team=team;half.setAttribute("aria-label",`${teamName(team)}のコート`);const label=half.querySelector(".court-team-label");if(label)label.textContent=`${teamName(team)}コート`;});}
  function setEntrySlot(team){const last=match.pending.at(-1);const chosenId=manualPlayer?.team===team?manualPlayer.id:last?.team===team?last.playerId:!last&&team===match.serveTeam?match.lineup[team][0]:null;const roster=`<div class="lv2-roster-heading"><h2>${esc(teamName(team))} · 出場6人</h2><span>${!last&&team===match.serveTeam?"1番がサーブ · ":""}ローテーション順 · 背番号</span></div><div class="lv2-player-strip">${rotationCards(team,(pid,i)=>{const p=player(team,pid),chosen=chosenId===pid;return `<button class="lv2-player-choice${chosen?" is-selected":""}" aria-pressed="${chosen}" data-lv2="player-menu" data-team="${team}" data-player="${esc(pid)}"><strong>${esc(p?.name||"—")}</strong><small>${i+1}番 · ${esc(p?.position||"—")} · #${esc(p?.number||"—")}</small></button>`;})}</div>`;const plays=`<div class="lv2-roster-heading"><h2>${esc(teamName(team))} · プレー内容</h2><span>${esc(selectedPlay)} · 選択中</span></div><div class="lv2-play-grid">${["サーブ","レシーブ","トス","スパイク","ブロック"].map(p=>`<button class="button operation lv2-play-button${p===selectedPlay?" is-selected":""}" data-lv2="set-play" data-play="${p}" aria-pressed="${p===selectedPlay}">${p}</button>`).join("")}<button class="button button-error lv2-play-button" data-lv2="error">エラー</button></div>`;const active=$(team==="A"?"lv2-entry-slot-a":"lv2-entry-slot-b"),other=$(team==="A"?"lv2-entry-slot-b":"lv2-entry-slot-a");if(active)active.innerHTML=roster;if(other)other.innerHTML=plays;}
  function operations(){return `<section class="match-controls lv2-match-controls"><div class="section-heading"><div><span class="step">03</span><h2>試合操作</h2></div></div><div class="operation-grid"><button class="button operation" data-lv2="timeout" data-team="A">⏱ ${esc(teamName("A"))} タイムアウト</button><button class="button operation" data-lv2="timeout" data-team="B">⏱ ${esc(teamName("B"))} タイムアウト</button><button class="button operation" data-lv2="sub-select">選手交代</button><button class="button operation" data-lv2="change-court">コートチェンジ</button><button class="button operation" data-lv2="dig-settings">ディグ守備配置</button><button class="button operation" data-lv2="reception-settings">レセプション設定</button><button class="button operation" data-lv2="end-set">セット終了</button></div><div class="operation-grid extra-operations"><button class="button operation" data-lv2="match-info">試合名・メモ</button><button class="button operation" data-lv2="save">試合を保存</button><button class="button operation" data-lv2="finish">試合終了</button><button class="button operation" data-lv2="new">新しい試合</button></div><div class="match-meta"><strong>${esc(match.matchName)}</strong><span>${match.finished?"試合終了":"試合中"}</span><p>${esc(match.matchNote||"試合メモはまだありません。")}</p></div></section>`;}
  function render(){
    if(!match)return;
    const root=$("level2-view");if(!root)return;
    root.querySelector(".level2-heading h1").textContent=match.matchName;
    root.querySelector(".level2-heading p").textContent=`${teamName("A")} vs ${teamName("B")}`;
    const label=root.querySelector(".lv2-match-label");label.querySelector("strong").textContent=match.matchName;label.querySelector("span").textContent=`第${match.setNo}セット · Rally ${String(match.rallyNo).padStart(3,"0")}`;
    root.querySelectorAll(".lv2-score-team strong").forEach((el,i)=>el.textContent=match.scores[i?"B":"A"]);
    root.querySelectorAll(".lv2-score-team span").forEach((el,i)=>el.textContent=teamName(i?"B":"A"));
    for(const t of ["A","B"]){const card=root.querySelector(`#lv2-main-screen .lv2-roster-${t.toLowerCase()}`);if(card){card.querySelector(".lv2-roster-heading h2").textContent=teamName(t);card.querySelector(".lv2-roster-heading span").textContent="出場6人 · ローテーション順";card.querySelector(".lv2-roster-list").innerHTML=rosterItems(t);}}
    courtSidesInDom("lv2-main-screen");courtSidesInDom("lv2-entry-screen");
    const entryCourt=$("lv2-entry-screen").querySelector(".lv2-entry-court");entryCourt.dataset.lv2="court";
    const serveStart=!match.pending.length&&!match.pendingDrop, dropReady=match.pending.length>0;
    const mainRunoff=$("lv2-main-screen").querySelector(".lv2-court-runoff");mainRunoff.dataset.lv2="main-runoff";mainRunoff.dataset.serveStart=String(serveStart);mainRunoff.dataset.dropReady=String(dropReady);mainRunoff.dataset.hint=serveStart?"サーブ位置 · コート外の帯をタップ":dropReady?"落下地点 · コート外をタップ": "コート外";
    const runoff=$("lv2-entry-screen").querySelector(".lv2-court-runoff");runoff.dataset.lv2="runoff";runoff.dataset.serveStart=String(serveStart);runoff.dataset.dropReady=String(dropReady);runoff.dataset.hint=serveStart?"サーブ位置 · コート外の帯をタップ":dropReady?"落下地点 · コート外をタップ":"コート外";
    const allHalves=$("lv2-entry-screen").querySelectorAll(".court-half");allHalves.forEach(h=>{h.removeAttribute("data-action");h.dataset.physicalTeam=h.dataset.team;});
    const selectedRoster=match.lineup[selectedTeam]||match.lineup[match.serveTeam];setEntrySlot(selectedTeam);
    const title=$("lv2-entry-title");if(title)title.textContent=`${teamName(selectedTeam)}のプレー`;
    const step=root.querySelector("#lv2-entry-screen .step");if(step)step.textContent=`RALLY ${String(match.rallyNo).padStart(3,"0")}`;
    const help=root.querySelector(".lv2-entry-help"),lastContact=match.pending.at(-1);if(help)help.textContent=match.pendingDrop?`落下地点：${match.pendingDrop.zone} · 得点チームを選択`:match.pending.length>1?`最後のタップを落下地点として使います · 得点チームを選択`:lastContact?`位置から判定：${teamName(lastContact.team)} · ${playerName(lastContact.team,lastContact.playerId)} · ${lastContact.play}（違えば下で修正） · 最後に落下地点をタップ`:`プレー位置を順にタップし、最後に落下地点をタップしてください`;
    root.querySelectorAll(".lv2-main-score-controls").forEach(area=>area.querySelectorAll(".button").forEach((b,i)=>{if(i===0){b.dataset.lv2="award";b.dataset.team="A";b.textContent=`${teamName("A")}に得点`;b.disabled=!match.pending.length&&!match.pendingDrop;}else if(i===1){b.dataset.lv2="undo-play";b.textContent="↶ 1プレー戻る";b.disabled=!match.pending.length&&!match.pendingDrop;}else if(i===2){b.dataset.lv2="miss";b.textContent="ミス";b.disabled=false;}else if(i===3){b.dataset.lv2="undo-rally";b.textContent="↶ 1ラリー戻る";b.disabled=!match.rallies.length;}else{b.dataset.lv2="award";b.dataset.team="B";b.textContent=`${teamName("B")}に得点`;b.disabled=!match.pending.length&&!match.pendingDrop;}}));
    const netLabel=root.querySelector("#lv2-entry-screen .lv2-court-heading span");if(netLabel)netLabel.textContent=match.pending.length>1?"最後に落下地点をタップして得点を選択":"プレー位置を順にタップし、最後に落下地点をタップ";
    root.querySelectorAll(".lv2-drop-toggle").forEach(button=>button.remove());
    root.querySelectorAll(".lv2-notice").forEach(el=>{const detected=match.pending.map((p,i)=>`${i+1}. ${teamName(p.team)} · ${playerName(p.team,p.playerId)} ${playLabel(p)}`).join("　→　");el.textContent=match.pending.length?`位置から自動判定：${detected}。違えば選手・プレーを修正できます。ボールが落ちた場所を最後にタップし、A/Bの得点ボタンを押してください。最後の位置は接触記録ではなく落下地点として保存します。`:`プレー位置を順にタップし、ボールが落ちた場所を最後にタップしてからA/Bの得点ボタンを押してください。コート外に落ちた場合は外側の帯をタップします。`;});
    const controls=root.querySelectorAll("[data-lv2-postcourt]");
    const history=[...match.events.map(e=>({set:e.set,rally:e.rally,order:1,text:`第${e.set}セット · ${e.rally}ラリー · ${teamName(e.team)} · ${e.type} · ${e.detail}`})),...match.rallies.map(r=>({set:r.set,rally:r.number,order:0,text:`第${r.set}セット · Rally ${r.number} · ${r.scoreAfter?.A??"—"}-${r.scoreAfter?.B??"—"} · ${teamName(r.winner)}に得点 · ${r.plays.map(p=>`${playerName(p.team,p.playerId)} ${playLabel(p)}`).join(" → ")}`}))].sort((a,b)=>a.set-b.set||a.rally-b.rally||a.order-b.order).map(x=>`<div class="history-row">${esc(x.text)}</div>`).join("");
    controls.forEach(c=>c.innerHTML=`${operations()}<section class="stats-section lv2-live-stats"><div class="section-heading"><div><span class="step">04</span><h2>選手成績</h2></div><button class="button button-primary" data-lv2="course-stats">コース統計を見る</button></div><div class="lv2-team-stats-grid">${statsTable("A")}${statsTable("B")}</div></section><details class="history-section lv2-history" open><summary>ラリー履歴・試合イベント · ${match.rallies.length+match.events.length}</summary>${history||'<p class="empty-feed">まだ履歴がありません。</p>'}</details>`);
    const savedContainer=document.getElementById("lv2-saved-matches");if(savedContainer)renderSaved();
  }
  function courseStats(){
    const attacks=match.rallies.flatMap(r=>r.plays.map((p,index)=>({p,index})).filter(x=>x.p.play==="スパイク"||x.p.play==="サーブ").map(x=>({...x.p,index:x.index,winner:r.winner,drop:r.drop,plays:r.plays})));
    const team=courseFilter.team, roster=match.teams[team].filter(p=>attacks.some(a=>a.team===team&&a.playerId===p.id));
    if(!roster.some(p=>p.id===courseFilter.player))courseFilter.player=roster[0]?.id||"";
    const routes=attacks.filter(p=>p.team===team&&p.playerId===courseFilter.player&&p.courtPosition).map(p=>{
      const next=p.plays[p.index+1];
      const block=p.play==="スパイク"&&next?.team!==p.team&&next?.play==="ブロック"&&next.courtPosition?next:null;
      const following=block?p.plays[p.index+2]:next;
      const end=following?.courtPosition||p.drop;
      const landing=Boolean(end&&!following?.courtPosition&&p.drop);
      const color=p.outcome==="得点"||p.outcome==="エース"?"#111":p.outcome==="ミス"?"#e32f3c":"#fff";
      return {p,block,end,landing,color};
    }).filter(route=>route.end);
    const mapPoint=point=>{const clamp=n=>Math.max(-.2,Math.min(1.2,Number(n)||0));return{x:(clamp(point.x)+.2)/1.4*1000,y:(clamp(point.y)+.2)/1.4*500};};
    const points=routes.map(({p,block,end,landing,color})=>{
      const source=mapPoint(p.courtPosition),dest=mapPoint(end),mid=block?mapPoint(block.courtPosition):null;
      const d=mid?`M${source.x} ${source.y} L${mid.x} ${mid.y} L${dest.x} ${dest.y}`:`M${source.x} ${source.y} L${dest.x} ${dest.y}`;
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="4" marker-end="url(#arr)"/>${landing&&end.out?`<circle class="lv2-course-out-point" cx="${dest.x}" cy="${dest.y}" r="8"/>`:""}`;
    }).join("");
    const dlg=$("lv2-course-stats-dialog");dlg.innerHTML=`<div class="lv2-course-stats-content"><div class="lv2-course-stats-heading"><h2>コース統計 · ${routes.length}本</h2><button class="button button-quiet" data-lv2="close-course">閉じる</button></div><div class="lv2-course-filters"><label>チーム<select data-lv2="course-team"><option value="A" ${team==="A"?"selected":""}>${esc(teamName("A"))}</option><option value="B" ${team==="B"?"selected":""}>${esc(teamName("B"))}</option></select></label><label>選手<select data-lv2="course-player">${roster.map(p=>`<option value="${esc(p.id)}" ${p.id===courseFilter.player?"selected":""}>${esc(p.position)} · ${esc(p.name)}</option>`).join("")||'<option value="">記録なし</option>'}</select></label></div><p class="formula">打点から次の接触位置へ線を表示します。最後のプレーは落下地点まで表示します。</p><div class="lv2-course-fullcourt lv2-real-map"><div class="lv2-course-bounds"><div class="lv2-course-zone-grid">${COURT_ZONE_NUMBERS.flat().map((number,i)=>`<i data-side="${i%6<3?"left":"right"}">${number}</i>`).join("")}</div><span class="lv2-course-net"></span></div><svg class="lv2-course-lines" viewBox="0 0 1000 500" preserveAspectRatio="none"><defs><marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0L0 7L7 3.5z" fill="context-stroke"/></marker></defs>${points}</svg></div><p>${routes.length?"黒=決定・白=継続・赤=失点 · 外側の丸印=コート外への落下":"この選手の位置記録はありません。"}</p></div>`;if(!dlg.open)dlg.showModal();
  }
  function renderSaved(){const el=$("lv2-saved-matches");if(!el)return;el.innerHTML=saved.length?saved.slice().reverse().map(m=>`<article class="saved-match"><strong>${esc(m.matchName)}</strong><small>${esc(m.teamNames.A)} ${m.scores.A} - ${m.scores.B} ${esc(m.teamNames.B)} · ${m.finished?"終了":"試合中"}</small><div class="saved-actions"><button class="button button-primary" data-lv2="open-saved" data-id="${esc(m.id)}">開く</button><button class="button button-error" data-lv2="delete-saved" data-id="${esc(m.id)}">削除</button></div></article>`).join(""):'<p class="empty-feed">保存したLv.2の試合はありません。</p>';}
  function saveMatch(finish=false){const now=new Date().toISOString();match.updatedAt=now;match.savedAt=now;if(finish){match.finished=true;match.finishedAt=now;}const savedMatch=clone(match);saved=saved.filter(x=>x.id!==match.id);saved.push(savedMatch);localStorage.setItem(SAVED,JSON.stringify(saved));localStorage.setItem(CURRENT,JSON.stringify(match));renderSaved();render();notify(finish?"試合を終了して保存しました":"試合を保存しました");}
  function loadTemplatesIntoLegacyDialog(){/* app.js owns the standard start form */}

  document.addEventListener("submit",e=>{
    const form=e.target.closest("#form-content");if(!form)return;
    if(new FormData(form).get("recordMode")==="lv2"){
      e.preventDefault();e.stopImmediatePropagation();form.closest("dialog")?.close();beginFromMatchForm(form);
    }
  },true);
  document.addEventListener("click",e=>{
    const lv=e.target.closest("[data-lv2]");
    if(lv){if(lv.tagName==="SELECT")return;e.preventDefault();e.stopImmediatePropagation();const action=lv.dataset.lv2,team=lv.dataset.team,pid=lv.dataset.player;
      if(action==="player-menu"){
        if(!$("lv2-entry-screen").hidden){const last=match.pending.at(-1);if(!last){if(team!==match.serveTeam){notify("最初のサーブチームの選手を選んでください");return;}if(pid!==match.lineup[team][0]){notify("サーブはローテーション1番の選手が打ちます");return;}manualPlayer=null;selectedTeam=team;selectedPlay="サーブ";playIsManual=false;render();return;}if(last.team!==team){notify("直前の接触と同じチームの選手を選んでください");return;}last.playerId=pid;last.registeredPosition=player(team,pid)?.position;last.rotationSlot=slotIndex(team,pid)+1;manualPlayer={team,id:pid};selectedTeam=team;render();}
        else playerMenu(team,pid);
      }
      else if(action==="resume"){const latest=read(CURRENT,null);if(latest){match=latest;showLv2();}else notify("続きから再開できる試合がありません");}
      else if(action==="play-select"){selectedPlay=lv.value;playIsManual=true;}
      else if(action==="set-play"){const last=match.pending.at(-1);if(!last){notify("先にコート上の位置をタップしてください");return;}if(last.team!==selectedTeam){notify("直前の接触と同じチームのプレーを選んでください");return;}last.play=lv.dataset.play;if(last.play==="スパイク"&&last.courtPosition)last.attackType=attackTypeAt(last.team,last.courtPosition.x);else delete last.attackType;selectedPlay=last.play;playIsManual=false;render();}
      else if(action==="court"||action==="runoff"||action==="main-runoff"){
        const mainHalf=action==="main-runoff"?e.target.closest("#lv2-main-screen .court-half"):null;
        if(mainHalf){selectedTeam=mainHalf.dataset.physicalTeam||mainHalf.dataset.team||"A";selectedPlay=match.pending.length?autoPlay(selectedTeam):"サーブ";inputMode="touch";$("lv2-main-screen").hidden=true;$("lv2-entry-screen").hidden=false;render();return;}
        const view=action==="main-runoff"?"lv2-main-screen":"lv2-entry-screen";
        const surfaceEl=lv.closest(".volley-court")||$(view).querySelector(".volley-court"), surface=surfaceEl.getBoundingClientRect();
        const x=(e.clientX-surface.left)/surface.width,y=(e.clientY-surface.top)/surface.height;
        const out=e.clientX<surface.left||e.clientX>surface.right||e.clientY<surface.top||e.clientY>surface.bottom;
        const px=Math.max(-.35,Math.min(1.35,x)),py=Math.max(-.35,Math.min(1.35,y));
        if(action==="main-runoff" || action==="runoff"){
          if(action==="main-runoff"){
            $("lv2-main-screen").hidden=true;$("lv2-entry-screen").hidden=false;inputMode="touch";
          }
          const leftTeam=match.courtSides.A==="left"?"A":"B";
          const touchTeam=!match.pending.length?match.serveTeam:(px<.5?leftTeam:(leftTeam==="A"?"B":"A"));
          recordTouch(touchTeam,px,py,true);
        }
        else {const half=e.target.closest(".court-half"),leftTeam=match.courtSides.A==="left"?"A":"B";const t=half?.dataset.physicalTeam||(x<.5?leftTeam:(leftTeam==="A"?"B":"A"));recordTouch(t,px,py,out);}
      }
      else if(action==="award")commitRally(team);
      else if(action==="undo-play")undoPlay();else if(action==="undo-rally")undoRally();
      else if(action==="dig-settings")openDigSettings();
      else if(action==="reception-settings")openReceptionSettings();
      else if(action==="timeout"){match.events.push({set:match.setNo,rally:match.rallyNo,type:"タイムアウト",team,detail:`${teamName(team)}がタイムアウト`});write();}
      else if(action==="change-court"){match.courtSides={A:match.courtSides.B,B:match.courtSides.A};match.events.push({set:match.setNo,rally:match.rallyNo,type:"コートチェンジ",team:"A",detail:"両チームのコートを交換"});write();}
      else if(action==="end-set"){if(match.pending.length||match.pendingDrop){notify("ラリーを得点確定するか、取り消してからセットを終了してください");return;}const f=openDialog("セット終了",`<label>セットを取ったチーム<select name="winner"><option value="A">${esc(teamName("A"))}</option><option value="B">${esc(teamName("B"))}</option></select></label>`);f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();const winner=String(new FormData(f).get("winner"));match.sets.push({set:match.setNo,A:match.scores.A,B:match.scores.B,winner});match.events.push({set:match.setNo,rally:match.rallyNo,type:"セット終了",team:winner,detail:`${teamName("A")} ${match.scores.A} - ${match.scores.B} ${teamName("B")}`});match.setNo++;match.scores={A:0,B:0};match.rallyNo=1;match.pending=[];match.pendingDrop=null;match.rallyBefore=snapshot();$("lv2-ops-dialog").close();write();});}
      else if(action==="match-info"){const f=openDialog("試合名・メモ",`<label>試合名<input name="name" value="${esc(match.matchName)}"></label><label>メモ<textarea name="note">${esc(match.matchNote)}</textarea></label>`);f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();const d=new FormData(f);match.matchName=String(d.get("name")||"試合");match.matchNote=String(d.get("note")||"");$("lv2-ops-dialog").close();write();});}
      else if(action==="save")saveMatch();else if(action==="finish"){if(match.pending.length||match.pendingDrop){notify("ラリーを得点確定するか、取り消してから試合を終了してください");return;}saveMatch(true);}
      else if(action==="new"){if(match.pending.length)notify("現在のラリーを得点確定するか、取り消してから新しい試合を始めてください");else document.querySelector('[data-action="home-new-match"]')?.click();}
      else if(action==="course-stats")courseStats();else if(action==="close-course")$("lv2-course-stats-dialog").close();
      else if(action==="error"||action==="miss"){
        const all=["A","B"].flatMap(t=>match.lineup[t].map(pid=>({team:t,p:player(t,pid)})));
        const f=openDialog("ミスした選手を選択",`<p>コート上でファールした選手を選んでください。</p><label>選手<select name="who">${all.map(x=>`<option value="${x.team}|${esc(x.p.id)}">${esc(teamName(x.team))} · ${esc(x.p?.position)} ${esc(x.p?.name)} · ${x.p?.number?"#"+esc(x.p.number):"出場中"}</option>`).join("")}</select></label>`,"ミスを記録");
        f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();const [t,pid]=String(new FormData(f).get("who")).split("|");recordError(t,pid);$("lv2-ops-dialog")?.close();});
      }
      else if(action==="sub-select"){const t=selectedTeam,opts=["A","B"].map(side=>`<optgroup label="${esc(teamName(side))}">${match.lineup[side].map(pid=>`<option value="${side}|${esc(pid)}">${esc(playerName(side,pid))}</option>`).join("")}</optgroup>`).join("");const f=openDialog("交代する選手",`<label>コートから下がる選手<select name="who">${opts}</select></label>`);f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();const [side,out]=String(new FormData(f).get("who")).split("|");$("lv2-ops-dialog").close();chooseBench(side,out);});}
      else if(action==="edit-contact"){const ix=Number(lv.dataset.index),p=match.pending[ix];if(!p)return;const opts=match.teams[p.team].map(x=>`<option value="${esc(x.id)}" ${x.id===p.playerId?"selected":""}>${esc(x.position)} · ${esc(x.name)}</option>`).join("");const f=openDialog("プレー記録を修正",`<label>選手<select name="player">${opts}</select></label><label>プレー<select name="play">${["サーブ","レシーブ","トス","スパイク","ブロック","エラー"].map(x=>`<option ${p.play===x?"selected":""}>${x}</option>`).join("")}</select></label>`);f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();const d=new FormData(f);p.playerId=String(d.get("player"));p.registeredPosition=player(p.team,p.playerId)?.position;p.play=String(d.get("play"));if(p.play==="スパイク"&&p.courtPosition)p.attackType=attackTypeAt(p.team,p.courtPosition.x);else delete p.attackType;$("lv2-ops-dialog").close();write();});}
      else if(action==="open-saved"){const found=saved.find(m=>m.id===lv.dataset.id);if(found){if(match&&match.id!==found.id){saved=saved.filter(m=>m.id!==match.id);saved.push(clone(match));localStorage.setItem(SAVED,JSON.stringify(saved));}match=clone(found);localStorage.setItem(CURRENT,JSON.stringify(match));showLv2();}}
      else if(action==="delete-saved"){const idToDelete=lv.dataset.id,f=openDialog("Lv.2の保存試合を削除", "この保存試合を削除しますか？");f.addEventListener("submit",ev=>{if(ev.submitter?.value!=="ok")return;ev.preventDefault();saved=saved.filter(m=>m.id!==idToDelete);localStorage.setItem(SAVED,JSON.stringify(saved));$("lv2-ops-dialog").close();renderSaved();});}
      return;
    }
    const button=e.target.closest("button[data-action]");
    if(button?.dataset.action==="home-saved") setTimeout(()=>renderSaved(),0);
    if(button?.dataset.action==="home-new-match") setTimeout(()=>{
      const form=$("form-content");if(!form||form.querySelector('[name="recordMode"]'))return;
    },0);
    const menu=e.target.closest("[data-lv2-menu]");
    if(menu){e.preventDefault();e.stopImmediatePropagation();const a=menu.dataset.lv2Menu,t=menu.dataset.team,p=menu.dataset.player;$("lv2-ops-dialog").close();
      if(a==="choose"){manualPlayer={team:t,id:p};selectedTeam=t;notify(`${playerName(t,p)}を次のプレー選手に指定しました`);}
      else if(a==="regular")chooseBench(t,p,false);
      else if(a==="libero"){if(player(t,p)?.position==="L")liberoOut(t,p);else chooseBench(t,p,true);}
      else if(a==="info")openDialog("選手情報",`<p>${esc(teamName(t))}</p><p>${esc(playerName(t,p))}</p><p>登録ポジション：${esc(player(t,p)?.position||"—")}</p>` ,"閉じる");
      else if(a==="stats"){const s=stats(t,p)[0];openDialog("試合中の個人成績",`<p>${esc(playerName(t,p))}</p><p>スパイク ${s.kills}/${s.attempts} · 決定率 ${s.killRate}%</p><p>サーブ ${s.serves} · エース ${s.aces} · 効果 ${s.seff} · ミス ${s.serr}</p><p>ブロック得点 ${s.blocks} · レセプション ${s.rs}/${s.rec}</p>`,"閉じる");}
    }
  },true);
  document.addEventListener("click",e=>{
    const b=e.target.closest('[data-action="home-new-match"]');if(!b)return;
    setTimeout(()=>{
      const mode=$("form-content")?.querySelector('[name="recordMode"]');
      if(mode&&!mode.querySelector('option[value="lv2"]'))mode.insertAdjacentHTML("beforeend",'<option value="lv2">Lv.2 · コート位置と選手を記録</option>');
      const choices=teamTemplates();["A","B"].forEach(t=>{const sel=$("form-content")?.querySelector(`[name="template${t}"]`);if(!sel)return;const values=new Set(Array.from(sel.options).map(o=>o.value));choices.forEach(x=>{if(!values.has(x.id))sel.insertAdjacentHTML("beforeend",`<option value="${esc(x.id)}">${esc(x.title||x.teamName)}</option>`);});});
    },0);
  },true);
  document.addEventListener("click",e=>{const b=e.target.closest('[data-action="home-saved"]');if(b)setTimeout(()=>renderSaved(),0);},true);
  // Expose the separate Lv.2 archive in the existing saved-match page.
  document.addEventListener("click",e=>{const b=e.target.closest('[data-action="home-saved"]');if(!b)return;setTimeout(()=>{let box=$("lv2-saved-matches");if(!box){box=document.createElement("section");box.innerHTML='<h2>Lv.2の保存試合</h2><div id="lv2-saved-matches"></div>';$("saved-view")?.append(box);box=$("lv2-saved-matches");}renderSaved();},20);},true);
  // Main court side is used to enter Lv.2; actual taps occur in the dedicated court surface.
  document.addEventListener("click",e=>{const b=e.target.closest('[data-action="lv2-enter-input"]');if(!b)return;selectedTeam=b.dataset.team||"A";selectedPlay=match?.pending.length?autoPlay(selectedTeam):"サーブ";inputMode="touch";setTimeout(render,0);},true);
  document.addEventListener("click",e=>{if(e.target.closest('[data-action="go-home"]')){setTimeout(()=>{if(match)localStorage.setItem(CURRENT,JSON.stringify(match));},0);}},true);
  document.addEventListener("change",e=>{const select=e.target.closest('[data-lv2]');if(!select)return;if(select.dataset.lv2==="play-select"){selectedPlay=select.value;playIsManual=true;}else if(select.dataset.lv2==="course-team"){courseFilter.team=select.value;courseFilter.player="";courseStats();}else if(select.dataset.lv2==="course-player"){courseFilter.player=select.value;courseStats();}},true);
  if(match) { setTimeout(()=>{const label=$("current-level-label");if(label&&$("level2-view")&&!$("level2-view").hidden)render();},0); }
})();

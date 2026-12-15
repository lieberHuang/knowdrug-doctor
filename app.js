/* Doctor experience: local history, supplied videos, and streamed knowledge answers. */
const $=(selector,root=document)=>root.querySelector(selector);
const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
const icon=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const drugText=value=>esc(VideoDesk.drugNameText(value));
const doctorStorageKey=key=>`medlink-video-desk-${DoctorDemo.account()?.id||'guest'}:${key}`;
const storage={get(key,fallback){try{return JSON.parse(localStorage.getItem(doctorStorageKey(key)))??fallback;}catch{return fallback;}},set(key,value){try{localStorage.setItem(doctorStorageKey(key),JSON.stringify(value));return true;}catch{toast('保存失败，请检查浏览器存储空间');return false;}}};
let visibleVideos = [];
const defaultDoctor={name:'张医生',avatar:'',department:'',hospital:'',wechatAuthorized:false};
const demoWechatProfile={name:'张晨',avatar:'assets/wechat-profile.png'};
let doctor={...defaultDoctor},sessions=[],activeSession=null,currentPage='home',answering=false,requestSession=null,requestController=null,streamText='';
let paymentThinking=null,answerThinkingStep=0,answerThinkingTimer=null;
const EXPERTS={drug:{name:'药品专家',questions:['胸腺法新说明书应重点核对哪些项目？','胸腺法新在肿瘤治疗中的资料如何查阅？','胸腺法新用药安全信息从哪里核对？']},insurance:{name:'保险专家',questions:['胸腺法新支付方式查询','申请材料需要核对哪些内容？','如何查询服务申请进度？']}};
let expertKey='drug',expertDrafts={drug:'',insurance:''};
let activeVideo=0,muted=false,manuallyPaused=false,feedObserver,toastTimer,recognition=null,voiceEpoch=0,listening=false;
let playbackRate=1;
let playbackControlsTimer,seekPointerId=null;
const playbackSessions=new WeakMap();
let pendingBack=false;const ignoredCloses=new WeakSet();
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const pageTitles={home:'最新资料',mine:'我的',profile:'我的资料',history:'问答记录',settings:'设置'};
const timeLabel=value=>{const s=Number.isFinite(value)?Math.max(0,Math.floor(value)):0;return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;};
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3000);}
function answerFor(question){
 if(/支付|保险|申请|理赔|权益/.test(question))return {title:'创新支付资料核对',body:'可先核对具体服务规则、申请条件与材料清单，再梳理提交方式、审核进度与需要补充的资料。\n\n具体权益与服务结果需结合实际规则和审核反馈确认。',page:'drug',action:'查看药品资料'};
 if(/指南|文献|研究|循证/.test(question))return {title:'循证资料的阅读路径',body:'可以先明确临床问题，再核对资料来源、研究人群、结果与适用范围。\n\n阅读时记录原文出处、发表时间和资料版本，便于查阅与复核。',page:'drug',action:'查看药品资料'};
 if(/相互作用|合用|联合/.test(question))return {title:'药物相互作用资料核对',body:'先确认完整的合并用药信息，包括处方药、非处方药与补充剂，再查阅具体产品的获批说明书。\n\n可逐项记录资料来源、相关提示和限制条件。具体用药组合需结合患者背景，由医生进行专业评估。',page:'drug',action:'查看药品资料'};
 if(/剂量|用法|用量|特殊|人群|治疗|不良|反应|安全/.test(question))return {title:'胸腺法新用药资料核对要点',body:'请先核对具体产品的获批说明书及版本，再按问题查阅用法用量、注意事项、不良反应、特殊人群或相互作用条目。\n\n具体用药信息需以获批说明书为准，并结合患者背景核对相应资料。',page:'drug',action:'查看药品资料'};
 if(/代表|联系/.test(question))return {title:'与您的专属代表交流',body:'您可以在视频下方点击“联系我”，或从“我的”联系专属代表。\n\n也可以先整理您需要的资料名称、关注问题与原文出处，方便后续交流。',page:'contact',action:'联系我'};
 if(!/药|胸腺法新|阅读|资料|信息|你好|您好/.test(question))return {title:'我专注于胸腺法新相关资料',body:'您可以询问药品资料的查阅方式、用药信息核对要点与相关研究的阅读问题。',page:'drug',action:'查看药品资料'};
 return {title:'胸腺法新资料阅读清单',body:'可以按“药品基本信息 → 获批说明书 → 注意事项 → 关联证据”依次查阅。\n\n重点核对适应症、用法用量、禁忌、注意事项及相互作用，并保留资料版本与出处。',page:'drug',action:'查看药品资料'};
}
function followUps(question){const candidates=/支付|保险|申请|权益/.test(question)?['申请材料需要核对哪些内容？','如何整理服务进度的核对清单？','服务权益应如何确认？','材料不齐时需要补充什么？']:/指南|研究|文献|循证/.test(question)?['如何核对资料的原始出处？','如何判断研究人群是否适用？','如何记录资料版本和阅读要点？','研究结果不同应如何梳理？']:['合并用药需要核对哪些资料？','如何核对特殊人群的说明书条目？','胸腺法新资料版本与出处怎么核对？','用药安全有哪些资料核对要点？'];return candidates.filter(item=>item!==question).slice(0,3);}
function loadDoctorHistory(){
 if(!DoctorDemo.canUse())return;
 if(DoctorDemo.account().id===DoctorDemo.legacyAccountId){
  for(const key of ['doctor','sessions','content-version']){
   const oldKey='medlink-video-desk-'+key,oldValue=localStorage.getItem(oldKey);
   if(oldValue!==null){if(localStorage.getItem(doctorStorageKey(key))===null)localStorage.setItem(doctorStorageKey(key),oldValue);localStorage.removeItem(oldKey);}
  }
 }
 const savedProfile=storage.get('doctor',{});
 doctor={...defaultDoctor,...savedProfile};
 if(!Object.hasOwn(savedProfile,'avatar')){
  if(['上海市第一人民医院','医伴示范医院','医伴学术中心'].includes(doctor.hospital))doctor.hospital='';
  if(doctor.department==='心血管内科')doctor.department='';
 }
 const saved=storage.get('sessions',[]);
 sessions=Array.isArray(saved)?saved.filter(session=>Array.isArray(session.messages)):[];
 if(storage.get('content-version',0)<7){
  for(const session of sessions){let question='';for(const message of session.messages){if(message.role==='user')question=message.text||'';else if(message.role==='assistant'){message.answer=answerFor(question);message.followUps=followUps(question);}}}
  storage.set('sessions',sessions);storage.set('content-version',7);
 }
}
function state(){return history.state||{page:'home'};}
function commitState(next,replace=false){history[replace?'replaceState':'pushState'](next,'');applyState(next);}
function closeDialog(dialog){if(dialog.open){ignoredCloses.add(dialog);dialog.close();}}
function applyState(next){
 if(!DoctorDemo.canUse())next={page:'home',modal:next.modal==='phone'&&'phone'};
 const page=Object.prototype.hasOwnProperty.call(pageTitles,next.page)?next.page:'home',changed=page!==currentPage;
 currentPage=page;document.body.dataset.page=page;$('#page-subtitle').textContent=pageTitles[page];$('#home-page').hidden=page!=='home';$('#module-page').hidden=page==='home';
 if(changed||page==='history')renderModule(page);
 const locked=page!=='home'||!!next.answer||!!next.modal||!!next.drawer;$('#video-feed').inert=locked;$('#video-feed').classList.toggle('feed-locked',locked);$('#ask-open').setAttribute('aria-expanded',String(!!next.answer));$('#profile').setAttribute('aria-expanded',String(!!next.drawer));if(!next.drawer)closeDialog($('#profile-drawer'));else if(!$('#profile-drawer').open)$('#profile-drawer').showModal();
 if(!next.modal)closeDialog($('#modal'));else if(!$('#modal').open)$('#modal').showModal();
 if(!next.answer)closeDialog($('#answer-sheet'));else{if(next.sessionId){const saved=sessions.find(session=>session.id===next.sessionId);if(saved){activeSession=saved;expertKey=EXPERTS[saved.expert]?saved.expert:'drug';}}renderAnswers();if(!$('#answer-sheet').open)$('#answer-sheet').showModal();}
 if(locked){hideContactCard();pauseVideos();if(!next.answer)stopVoice();}else playActiveVideo();
 if(changed)window.scrollTo({top:0,behavior:'instant'});
 updateKeyboard();
}
function navigate(page,options={}){if(!Object.prototype.hasOwnProperty.call(pageTitles,page))page='home';stopVoice();if(options.fromHistory)applyState({...options,page});else{if(page===currentPage&&state().drawer){requestClose('drawer');return;}if(page===currentPage&&!state().answer&&!state().modal&&!state().drawer&&!options.replace)return;commitState({page},!!options.replace||!!state().drawer);}}
window.addEventListener('popstate',event=>{
 pendingBack=false;
 const next=event.state||{page:'home'},authorized=DoctorDemo.canUse();
 if((next.modal==='phone'&&authorized)||(next.modal==='wechat-profile'&&doctor.wechatAuthorized)||(!authorized&&next.modal!=='phone'&&(next.page!=='home'||next.modal||next.answer||next.drawer))){
  commitState({page:'home'},true);return;
 }
 applyState(next);
});
function requestClose(kind){if(kind==='answer')stopVoice();if(state()[kind]){if(!pendingBack){pendingBack=true;history.back();}}else applyState({...state(),[kind]:false});}
for(const [id,kind] of [['modal','modal'],['answer-sheet','answer'],['profile-drawer','drawer']]){
 const dialog=$('#'+id);dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose(kind);});
 dialog.addEventListener('close',()=>{if(ignoredCloses.has(dialog)){ignoredCloses.delete(dialog);return;}if(state()[kind])requestClose(kind);});
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)requestClose(kind);});
}
let sheetStart=null;
$('.answer-sheet-head').addEventListener('touchstart',event=>{sheetStart=event.touches[0].clientY;},{passive:true});
$('.answer-sheet-head').addEventListener('touchend',event=>{if(sheetStart!==null&&event.changedTouches[0].clientY-sheetStart>95)requestClose('answer');sheetStart=null;},{passive:true});
function showModal(title,body,kind='standard'){
 pauseVideos();stopVoice();
 $('#modal').classList.toggle('video-list-sheet',kind==='list');$('#modal').classList.toggle('contact-sheet',kind==='contact');$('#modal').classList.toggle('wechat-profile-sheet',kind==='wechat-profile');$('#modal-title').textContent=title;$('#modal-content').innerHTML=body;
 const previous=state();commitState({...previous,modal:kind},Boolean(previous.modal));
}
function representativeAvatar(rep){
 return rep.photo ? `<img src="${esc(rep.photo)}" alt="">` : `<span class="doctor-rep-avatar" aria-hidden="true">${esc(rep.name?.[0]||'代')}</span>`;
}
function openPhoneAuthorization(){
 if(DoctorDemo.canUse()||$('#modal').open)return;
 showModal('手机号授权',`<form id="doctor-phone-auth" class="doctor-phone-form">
  <p>授权手机号后，即可观看代表分享的完整视频并使用问答。</p>
  <label for="doctor-phone">手机号</label><input id="doctor-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" placeholder="请输入 11 位手机号" required>
  <p class="doctor-phone-error" role="alert" hidden></p>
  <button type="submit" class="primary-button">授权并继续</button>
 </form>`,'phone');
}
function openWechatProfileAuthorization(){
 showModal('微信资料授权',`<div class="doctor-wechat-consent">
  <p>知药医生版申请获取你的微信头像和昵称，用于展示个人资料。</p>
  <div class="doctor-wechat-identity"><span class="avatar">${doctorAvatarContent(demoWechatProfile)}</span><strong>${esc(demoWechatProfile.name)}</strong></div>
  <div class="doctor-wechat-actions"><button type="button" data-close-modal>暂不授权</button><button class="primary-button" type="button" data-accept-wechat-profile>允许</button></div>
 </div>`,'wechat-profile');
 $('#modal-close').focus({preventScroll:true});
}
function contactDetails(rep,dismiss){
 const dial=rep.relay?`<a class="doctor-contact-link" href="tel:${esc(rep.relay)}">使用虚拟号拨号</a>`:'';
 return `${rep.contactQr?`<figure class="doctor-contact-qr"><img src="${esc(rep.contactQr)}" alt="${esc(rep.name)}的联系二维码" draggable="false"><figcaption>长按上方二维码联系</figcaption></figure>`:''}
 ${!rep.contactQr&&!rep.relay?'<p>暂无联系方式</p>':''}
 <div class="doctor-contact-actions">${dial}<button type="button" ${dismiss}>取消</button></div>`;
}
function openDialer(rep=DoctorDemo.representative()){
 if(!DoctorDemo.canUse())return;
 showModal('联系方式',contactDetails(rep,'data-close-modal'),'contact');
}
function openMyRepresentatives(){
 const reps=DoctorDemo.reps();
 const rows=reps.map(rep=>`<button type="button" class="doctor-representative-row" data-contact-rep="${esc(rep.id)}">${representativeAvatar(rep)}<strong>${esc(rep.name)}</strong><span>联系方式</span></button>`).join('');
 showModal('我的专属代表',rows||'<p>暂无关联代表</p>');
}
function syncVideoLike(){
 const button=$('#like-video'),clip=visibleVideos[activeVideo];
 const liked=Boolean(clip&&DoctorDemo.canUse()&&storage.get('video-likes',{})[clip.id]);
 button.disabled=DoctorDemo.canUse()&&!clip;
 button.setAttribute('aria-label',liked?'取消点赞':'点赞');
 button.setAttribute('aria-pressed',String(liked));
 $('span',button).textContent=liked?'1':'点赞';
}
function toggleVideoLike(){
 const clip=visibleVideos[activeVideo];
 if(!clip||!DoctorDemo.canUse())return;
 const likes=storage.get('video-likes',{});
 if(likes[clip.id])delete likes[clip.id];else likes[clip.id]=true;
 if(storage.set('video-likes',likes))syncVideoLike();
}
function hideContactCard(){$('#rep-contact-card').hidden=true;}
function maybeShowContactCard(index,media,playback){
 const clip=visibleVideos[index];
 if(index!==activeVideo||!DoctorDemo.canUse()||!canPlay()||media.paused||media.seeking||playback.contactShown||clip.contactAt==null||media.currentTime<clip.contactAt)return;
 const rep=DoctorDemo.representative();
 playback.contactShown=true;
 const card=$('#rep-contact-card');
 card.innerHTML=contactDetails(rep,'data-close-contact');
 card.hidden=false;
}
function renderRepresentativeBar(){
 const bar=$('#doctor-rep-bar');
 const choices=DoctorDemo.canUse()?DoctorDemo.reps():[];
 const panel=$('#rep-video-panel');
 const picker=$('#doctor-rep-picker');
 picker.hidden=!choices.length;
 if(picker.hidden){bar.replaceChildren();panel.removeAttribute('role');panel.removeAttribute('aria-labelledby');return;}
 panel.setAttribute('role','tabpanel');
 const restoreFocus=bar.contains(document.activeElement);
 const representative=DoctorDemo.representative();
 bar.innerHTML=choices.map((rep,index)=>{
  const active=rep.id===representative.id;
  return `<button type="button" role="tab" id="rep-tab-${index}" data-rep-choice="${esc(rep.id)}" aria-controls="rep-video-panel" aria-selected="${active}" tabindex="${active?0:-1}">${representativeAvatar(rep)}<span>${esc(rep.name)}</span></button>`;
 }).join('');
 const selected=$('[aria-selected="true"]',bar);
 if(!selected){panel.removeAttribute('aria-labelledby');return;}
 panel.setAttribute('aria-labelledby',selected.id);
 if(restoreFocus)selected.focus({preventScroll:true});
 const left=selected.offsetLeft,right=left+selected.offsetWidth;
 if(left<bar.scrollLeft)bar.scrollLeft=left;
 if(right>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=right-bar.clientWidth;
}
function switchRepresentative(id){
 if(id===DoctorDemo.representative().id||!DoctorDemo.select(id))return;
 loadRepresentativeVideos();
}
function stepRepresentative(direction){
 const tabs=$$('[data-rep-choice]'), current=tabs.findIndex(tab=>tab.getAttribute('aria-selected')==='true');
 const next=tabs[current+direction];
 if(next)switchRepresentative(next.dataset.repChoice);
}
function loadRepresentativeVideos(preferredVideo='',resume=null){
 hideContactCard();
 pauseVideos();
 visibleVideos=DoctorDemo.videos();
 activeVideo=Math.max(0,visibleVideos.findIndex(video=>video.id===preferredVideo));
 manuallyPaused=resume?.paused??false;
 muted=resume?.muted??muted;
 renderRepresentativeBar();
 renderFeed(resume);
 $('#video-feed').scrollTop=activeVideo*$('#video-feed').clientHeight;
 if(activeVideo)requestAnimationFrame(()=>{$('#video-feed').scrollTop=activeVideo*$('#video-feed').clientHeight;});
 $$('.feed-slide').forEach((slide,index)=>slide.classList.toggle('is-active',index===activeVideo));
 activateVideo(activeVideo);
}
function showDrugInfo(){showModal('胸腺法新 · 药品资料','<h3>说明书信息</h3><p>药品名称、规格、适应症、用法用量、禁忌、注意事项、不良反应与相互作用。</p><h3>资料核对</h3><p>核对获批说明书及资料版本，保留来源与原文位置。</p>');}
function openVideoList(){const rows=visibleVideos.map((clip,index)=>`<button type="button" class="video-list-row ${index===activeVideo?'is-current':''}" data-video-choice="${index}" aria-current="${index===activeVideo}"><img src="${esc(clip.poster)}" alt="" loading="lazy"><span class="video-list-info"><strong>${drugText(clip.title)}</strong><small>${timeLabel(clip.duration)} · ${index===activeVideo?'正在播放':'播放视频'}</small></span>${icon('arrow')}</button>`).join('');showModal('全部视频',`<label class="video-search">${icon('search')}<input id="video-search" type="search" placeholder="搜索视频名称" autocomplete="off" aria-label="搜索视频名称"></label><div class="video-list-rows">${rows}</div><p class="video-list-empty" hidden>未找到相关视频</p>`,'list');}
const rates=[0.5,1,1.25,1.5,2];
function videoSlide(clip,index){
 const authorized=DoctorDemo.canUse();
 return `<article class="feed-slide" data-video-index="${index}" data-video-id="${esc(clip.id)}" data-intro="${clip.isIntroduction===true}" aria-label="${drugText(clip.title)}">
  <video class="feed-media" data-index="${index}" playsinline webkit-playsinline ${muted?'muted':''} preload="${index===0?'auto':index===1?'metadata':'none'}" poster="${esc(clip.poster)}" src="${esc(clip.src)}" data-fallback-src="${esc(clip.fallbackSrc)}" aria-label="${drugText(clip.title)}"></video>
  <div class="feed-shade"></div>
  <button type="button" class="feed-tap" data-playback-controls="${index}" aria-label="显示播放控件" aria-controls="feed-controls-${index}" aria-expanded="false"></button>
  <div class="feed-topline"><h2 class="feed-video-title">${drugText(clip.title)}</h2><button type="button" class="feed-list-trigger" data-video-list aria-haspopup="dialog" aria-controls="modal" aria-label="查看全部视频${authorized?`，当前第 ${index+1} 个，共 ${visibleVideos.length} 个`:''}">${authorized?`<span>${index+1}/${visibleVideos.length}</span>`:'<span>视频列表</span>'}${icon('grid')}</button></div>
  ${clip.filingNumber?`<span class="feed-filing">备案号 ${esc(clip.filingNumber)}</span>`:''}
  <button type="button" class="video-play" data-toggle-video="${index}" aria-label="播放视频">${icon('play')}</button>
  <div class="feed-story"><h2>${drugText(clip.title)}</h2>${clip.captions.length?`<p class="feed-caption" data-caption="${index}">${esc(clip.captions[0][1])}</p>`:''}</div>
  <div class="feed-progress" id="feed-controls-${index}" hidden>
   <button type="button" class="feed-control feed-volume" data-mute="${index}" aria-label="${muted?'开启声音':'静音'}" aria-pressed="${!muted}">${icon(muted?'muted':'volume')}</button>
   <div class="feed-timeline">
    <button type="button" class="feed-control feed-play-toggle" data-toggle-video="${index}" aria-label="播放视频">${icon('play')}</button>
    <span data-time="${index}">00:00</span><label class="sr-only" for="progress-${index}">视频进度</label>
    <input type="range" id="progress-${index}" data-seek="${index}" min="0" max="100" step="0.1" value="0">
    <span data-duration="${index}">${timeLabel(clip.duration)}</span>
    ${authorized?`<label class="feed-control feed-rate"><span class="sr-only">播放倍速</span><select data-rate="${index}">${rates.map(rate=>`<option value="${rate}" ${rate===playbackRate?'selected':''}>${rate}×</option>`).join('')}</select></label>`:'<button type="button" class="feed-control feed-rate" aria-label="播放倍速">1×</button>'}
   </div>
  </div><p class="feed-media-status" data-media-status="${index}" role="status" hidden></p></article>`;
}
function renderFeed(resume){
 feedObserver?.disconnect();
 clearTimeout(playbackControlsTimer);
 seekPointerId=null;
 syncVideoLike();
 if(!visibleVideos.length){
  const authorized=DoctorDemo.canUse();
  const title=authorized?'暂无可播放视频':'授权后查看代表的视频';
  const message=DoctorDemo.notice();
  $('#video-feed').innerHTML=`<div class="doctor-feed-empty"><h2>${title}</h2>${message?`<p>${esc(message)}</p>`:''}${authorized?'':'<button type="button" class="primary-button">手机号授权</button>'}</div>`;
  $('#feed-position').textContent='';
  return;
 }
 $('#video-feed').innerHTML=visibleVideos.map(videoSlide).join('');
 $$('.feed-media').forEach((media,index)=>{
  const clip=visibleVideos[index], repId=DoctorDemo.representative().id;
  const previous=clip.id===resume?.id?resume:null;
  const playback={id:previous?.playback.id||'',elapsed:previous?.playback.elapsed||0,contactShown:previous?.playback.contactShown||false};
  let lastTime=previous?.time||0;
  const report=(type,extra={})=>{if(media.isConnected)DoctorDemo.track(type,{repId,videoId:clip.id,playbackId:playback.id,...extra});};
  const saveDuration=()=>{if(playback.id&&playback.elapsed>0)report('watch',{seconds:playback.elapsed});};
  playbackSessions.set(media,{playback,saveDuration});
  if(previous?.time){
   const restore=()=>{media.currentTime=Math.min(previous.time,media.duration);};
   if(media.readyState)restore();else media.addEventListener('loadedmetadata',restore,{once:true});
  }
  media.muted=muted;
  media.playbackRate=playbackRate;
  const status=$(`[data-media-status="${index}"]`);
  const showLoading=text=>{if(index!==activeVideo||!canPlay())return;status.hidden=false;status.dataset.state='loading';status.textContent=text;};
  const clearStatus=()=>{status.hidden=true;status.textContent='';delete status.dataset.state;};
  media.addEventListener('loadstart',()=>showLoading('视频加载中…'));
  media.addEventListener('waiting',()=>showLoading('视频加载中…'));
  media.addEventListener('stalled',()=>showLoading('网络较慢，正在继续加载…'));
  media.addEventListener('playing',clearStatus);
  media.addEventListener('canplay',clearStatus);
  media.addEventListener('loadedmetadata',()=>{$(`[data-duration="${index}"]`).textContent=timeLabel(media.duration);});
  media.addEventListener('progress',()=>warmNextVideo(index));
  media.addEventListener('play',()=>{
   if(!media.isConnected)return;
   media.closest('.feed-slide').classList.remove('playback-needs-tap');
   if(!playback.id){playback.id=SaishengDemo.uid();playback.elapsed=0;playback.contactShown=false;report('play');}
   lastTime=media.currentTime;
   syncVideoState(index);
  });
  media.addEventListener('seeking',()=>{lastTime=media.currentTime;});
  media.addEventListener('ended',()=>{
   if(!media.isConnected||!playback.id)return;
   saveDuration();
   report('complete');
   playback.id='';
   if(index===activeVideo)manuallyPaused=true;
   syncVideoState(index);
  });
  media.addEventListener('pause',()=>{if(media.isConnected){saveDuration();clearStatus();syncVideoState(index);}});
  media.addEventListener('timeupdate',()=>{if(!media.isConnected)return;const delta=media.currentTime-lastTime;if(playback.id&&!media.seeking&&delta>0&&delta<=2)playback.elapsed+=delta;lastTime=media.currentTime;if(clip.captions.length){const caption=[...clip.captions].reverse().find(([start])=>media.currentTime>=start),target=$(`[data-caption="${index}"]`);if(target)target.textContent=caption?.[1]||clip.captions[0][1];}$(`[data-time="${index}"]`).textContent=timeLabel(media.currentTime);const seek=$(`[data-seek="${index}"]`);seek.value=media.duration?String(media.currentTime/media.duration*100):'0';seek.style.setProperty('--progress',seek.value+'%');maybeShowContactCard(index,media,playback);warmNextVideo(index);});
  media.addEventListener('error',()=>{if(!media.isConnected)return;const fallback=media.dataset.fallbackSrc;if(fallback&&media.src!==new URL(fallback,location.href).href){media.src=fallback;media.load();if(index===activeVideo)playActiveVideo();return;}status.hidden=false;status.dataset.state='error';status.textContent='视频暂时无法播放，请轻触重试或切换下一个视频';syncVideoState(index);});
 });
 $$('.feed-media').forEach((_,index)=>syncVideoState(index));
 if(window.IntersectionObserver){feedObserver=new IntersectionObserver(entries=>{if(!canPlay())return;const visible=entries.filter(entry=>entry.target.isConnected&&entry.isIntersecting&&entry.intersectionRatio>=.65).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];if(visible)activateVideo(Number(visible.target.dataset.videoIndex));},{root:$('#video-feed'),threshold:[.65,.85]});$$('.feed-slide').forEach(slide=>feedObserver.observe(slide));}
}
{let scrolling=false;$('#video-feed').addEventListener('scroll',()=>{if(scrolling)return;scrolling=true;requestAnimationFrame(()=>{scrolling=false;const height=$('#video-feed').clientHeight;if(height>0&&canPlay())activateVideo(Math.round($('#video-feed').scrollTop/height));});},{passive:true});
 $('#video-feed').addEventListener('keydown',event=>{if(event.target.matches('input,button'))return;if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();scrollToVideo(activeVideo+(event.key==='ArrowDown'?1:-1));}});
}
function warmNextVideo(index){
 const current=$$('.feed-media')[index],next=$$('.feed-media')[index+1];
 if(index!==activeVideo||!current||!next||next.preload==='auto'||!current.buffered.length)return;
 try{const buffered=current.buffered.end(current.buffered.length-1),duration=Number.isFinite(current.duration)?current.duration:visibleVideos[index].duration;if(buffered-current.currentTime>=8||buffered>=duration-.25)next.preload='auto';}catch{}
}
function syncVideoState(index){
 const media=$$('.feed-media')[index];if(!media)return;
 const slide=media.closest('.feed-slide'),glyph=icon(media.paused?'play':'pause'),label=media.paused?'播放':'暂停';
 const focusedPlayButton=document.activeElement===$('.video-play',slide);
 slide.classList.toggle('is-playing',!media.paused);
 $$('[data-toggle-video]',slide).forEach(control=>{
  const playLabel=slide.classList.contains('playback-needs-tap')&&!muted?'播放视频（有声）':label+'视频';
  control.setAttribute('aria-label',control.classList.contains('feed-play-toggle')?label:playLabel);
  control.setAttribute('aria-pressed',String(!media.paused));
  control.innerHTML=glyph;
 });
 if(focusedPlayButton&&!media.paused)$('.feed-tap',slide).focus({preventScroll:true});
}
function setPlaybackControls(slide,open){
 const tap=$('.feed-tap',slide);
 tap.setAttribute('aria-expanded',String(open));
 tap.setAttribute('aria-label',open?'收起播放控件':'显示播放控件');
 $('.feed-progress',slide).hidden=!open;
 if(!open)seekPointerId=null;
 restartPlaybackControlsTimer(slide);
}
function restartPlaybackControlsTimer(slide){
 clearTimeout(playbackControlsTimer);
 if(!slide||$('.feed-progress',slide).hidden||seekPointerId!==null)return;
 playbackControlsTimer=setTimeout(()=>{
  if(!slide.isConnected)return;
  const focusInControls=document.activeElement?.closest('.feed-progress,.video-play')?.closest('.feed-slide')===slide;
  setPlaybackControls(slide,false);
  if(focusInControls)$('.feed-tap',slide).focus({preventScroll:true});
 },5000);
}
function togglePlaybackControls(index){
 if(index!==activeVideo)return;
 const media=$$('.feed-media')[index];
 const slide=media.closest('.feed-slide');
 const open=$('.feed-progress',slide).hidden;
 setPlaybackControls(slide,open);
 if(open&&media.error){manuallyPaused=false;media.load();playActiveVideo();}
}
function pauseVideos(){for(const media of $$('.feed-media'))if(!media.paused)media.pause();}
function canPlay(){return visibleVideos.length>0&&currentPage==='home'&&!document.hidden&&!state().answer&&!state().modal&&!state().drawer;}
async function playActiveVideo(){
 if(!canPlay()||manuallyPaused)return;
 const index=activeVideo,media=$$('.feed-media')[index];
 if(!media||!media.paused)return;
 media.muted=muted;
 try{await media.play();}
 catch(error){
  if(!media.isConnected||index!==activeVideo||!canPlay())return;
  if(error.name==='NotAllowedError'&&!muted&&media.paused)media.closest('.feed-slide').classList.add('playback-needs-tap');
  syncVideoState(index);
 }
}
function activateVideo(index){
 if(!Number.isInteger(index)||index<0||index>=visibleVideos.length)return;
 if(index!==activeVideo){
  const slides=$$('.feed-slide');
  setPlaybackControls(slides[activeVideo],false);
  hideContactCard();
  pauseVideos();
  activeVideo=index;
  syncVideoLike();
  manuallyPaused=false;
  const media=$('.feed-media',slides[index]);
  try{media.currentTime=0;}catch{}
  slides.forEach((slide,i)=>slide.classList.toggle('is-active',i===index));
 }
 $('#feed-position').textContent=`第 ${index+1} 个视频，共 ${visibleVideos.length} 个`;
 playActiveVideo();
}
function scrollToVideo(index){index=Math.max(0,Math.min(visibleVideos.length-1,index));$('#video-feed').scrollTo({top:index*$('#video-feed').clientHeight,behavior:reduceMotion?'instant':'smooth'});if(!$('#video-feed').clientHeight)activateVideo(index);}
async function toggleVideo(index){if(!visibleVideos[index])return;if(index!==activeVideo){activateVideo(index);return;}const media=$$('.feed-media')[index];if(!media.paused){manuallyPaused=true;media.pause();return;}manuallyPaused=false;try{if(media.error)media.load();await media.play();}catch{manuallyPaused=true;syncVideoState(index);toast('视频暂时无法播放，请稍后重试');}}
function toggleMute(){muted=!muted;$$('.feed-media').forEach(media=>media.muted=muted);$$('[data-mute]').forEach(button=>{button.innerHTML=icon(muted?'muted':'volume');button.setAttribute('aria-label',muted?'开启声音':'静音');button.setAttribute('aria-pressed',String(!muted));});playActiveVideo();}
function agreementList(inSheet=false){
 const items=`<div class="doctor-agreement-items">
   <p>以下为协议预览。</p>
   <details>
    <summary>知药医生版用户服务协议</summary>
    <p>知药医生版提供数字人视频、药品资料与保险问答。请结合原始资料核对问答内容。</p>
   </details>
   <details>
    <summary>知药医生版隐私说明</summary>
    <p>问答记录保存在当前浏览器。使用在线问答时，问题和近期对话会发送至问答服务处理，请勿输入可识别患者身份的信息。可在「我的 → 设置」注销。历史记录仍归属原账号。</p>
   </details>
  </div>`;
 return inSheet?items:`<details class="doctor-agreements"><summary class="profile-row">${icon('book')}查看协议列表<span class="row-chevron" aria-hidden="true">›</span></summary>${items}</details>`;
}
function doctorAvatarContent(profile){
 return profile.avatar?`<img src="${esc(profile.avatar)}" alt="">`:esc(Array.from(profile.name||defaultDoctor.name)[0]);
}
function saveDoctorProfile(next){
 if(!DoctorDemo.canUse()||!storage.set('doctor',next))return false;
 doctor=next;
 updateDoctorHeader();
 return true;
}
async function profileAvatarFromFile(file){
 const url=URL.createObjectURL(file),image=new Image();
 try{
  image.src=url;
  await image.decode();
  const {naturalWidth:width,naturalHeight:height}=image;
  const side=Math.min(width,height),canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  canvas.getContext('2d').drawImage(image,(width-side)/2,(height-side)/2,side,side,0,0,256,256);
  return canvas.toDataURL('image/webp',.85);
 }finally{URL.revokeObjectURL(url);}
}
function renderDoctorProfile(root){
 root.innerHTML=`<form class="doctor-profile-form">
  <div class="doctor-profile-fields">
   <div class="doctor-profile-photo"><span class="avatar" data-profile-avatar aria-hidden="true">${doctorAvatarContent(doctor)}</span>
    <label class="doctor-avatar-picker"><span>更换头像</span><input type="file" name="avatar" accept="image/*" aria-label="更换头像"></label>
   </div>
   <label>昵称<input type="text" name="nickname" value="${esc(doctor.name)}" placeholder="请输入昵称" maxlength="32" required></label>
   <label>所在医院<input type="text" name="hospital" value="${esc(doctor.hospital)}" placeholder="请输入所在医院" maxlength="80"></label>
   <label>科室<input type="text" name="department" value="${esc(doctor.department)}" placeholder="请输入科室" maxlength="50"></label>
   <p class="doctor-profile-error" role="alert"></p>
  </div>
  <button type="submit" class="primary-button">保存</button>
 </form>`;
 const form=$('.doctor-profile-form',root),submit=$('[type="submit"]',form),error=$('.doctor-profile-error',form);
 const {nickname,hospital,department,avatar:avatarInput}=form.elements;
 let avatar=doctor.avatar,selection=0;
 avatarInput.addEventListener('change',async()=>{
  const file=avatarInput.files[0];
  if(!file)return;
  const current=++selection;
  submit.disabled=true;
  error.textContent='';
  try{
   const selectedAvatar=await profileAvatarFromFile(file);
   if(!form.isConnected||current!==selection)return;
   avatar=selectedAvatar;
   $('[data-profile-avatar]',form).innerHTML=doctorAvatarContent({avatar});
  }catch{
   if(form.isConnected&&current===selection)error.textContent='无法读取这张图片，请重新选择。';
  }finally{
   if(form.isConnected&&current===selection){avatarInput.value='';submit.disabled=false;}
  }
 });
 form.addEventListener('submit',event=>{
  event.preventDefault();
  if(submit.disabled)return;
  const name=nickname.value.trim();
  if(!name){error.textContent='请输入昵称。';nickname.focus();return;}
  const next={...doctor,name,avatar,hospital:hospital.value.trim(),department:department.value.trim()};
  if(!saveDoctorProfile(next))return;
  nickname.value=next.name;hospital.value=next.hospital;department.value=next.department;
  $('[data-profile-avatar]',form).innerHTML=doctorAvatarContent(doctor);
  error.textContent='';
  toast('资料已保存');
 });
}
function renderModule(page){
 const root=$('#module-page');if(page==='home')return;
 if(page==='mine'){
  const affiliation=[doctor.hospital,doctor.department].filter(Boolean).map(esc).join('<br>');
  root.innerHTML=`<div class="profile-card">
    <span class="avatar" aria-hidden="true">${doctorAvatarContent(doctor)}</span>
    <div><h2>${esc(doctor.name)}</h2>${affiliation?`<p>${affiliation}</p>`:''}</div>
   </div>
   <div class="profile-links">
    <button type="button" class="profile-row" data-page="profile">${icon('user')}我的资料<span class="row-chevron" aria-hidden="true">›</span></button>
    <button type="button" class="profile-row" data-page="history">${icon('clock')}问答记录<span class="row-chevron" aria-hidden="true">›</span></button>
    <button type="button" class="profile-row" data-contact>${icon('phone')}联系代表<span class="row-chevron" aria-hidden="true">›</span></button>
    ${agreementList()}
    <button type="button" class="profile-row" data-page="settings">${icon('settings')}设置<span class="row-chevron" aria-hidden="true">›</span></button>
   </div>`;
  return;
 }
 if(page==='profile'){renderDoctorProfile(root);return;}
 if(page==='settings'){
  root.innerHTML=`<div class="profile-links"><button type="button" class="profile-row doctor-logout" data-logout aria-haspopup="dialog">${icon('logout')}注销<span class="row-chevron" aria-hidden="true">›</span></button></div>`;
  return;
 }
 if(page==='history'){root.innerHTML=`<div class="history-toolbar"><h2>问答记录</h2><button class="text-button" data-new-chat>新建问答</button></div>`+(sessions.length?sessions.map(session=>`<button class="history-row" data-session="${esc(session.id)}"><div><b>${drugText(session.title)}</b><small>${new Date(session.time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} · ${session.messages.filter(message=>message.role==='user').length} 次提问</small></div>${icon('arrow')}</button>`).join(''):'<div class="empty-state"><h3>暂无问答记录</h3><button class="primary-button" data-new-chat>开始提问</button></div>');}
}
function confirmLogout(){
 showModal('确认注销',`<p class="doctor-logout-note">注销后当前账号将退出。历史记录仍归属原账号，再次通过邀请进入将创建新账号。</p>
  <div class="doctor-logout-actions">
   <button type="button" data-cancel-logout>取消</button>
   <button type="button" data-confirm-logout>确认注销</button>
  </div>`);
}
function updateDoctorHeader(){
 $('#doctor-header').textContent=doctor.name;
 $('#drawer-title').textContent=doctor.name;
 const avatar=doctorAvatarContent(doctor);
 $('#doctor-avatar').innerHTML=avatar;
 $('#drawer-avatar').innerHTML=avatar;
 $('#drawer-department').textContent=doctor.department;
 $('#drawer-department').hidden=!doctor.department;
 $('#drawer-hospital').textContent=doctor.hospital;
 $('#drawer-hospital').hidden=!doctor.hospital;
}
function logout(){
 pauseVideos();
 try{
  const archivedKeys=['doctor','sessions','content-version'].map(doctorStorageKey);
  DoctorDemo.closeAccount(sessions);
  for(const key of archivedKeys)localStorage.removeItem(key);
 }catch{
  toast('注销未完成，请重试');
  return;
 }
 requestController?.abort();
 requestController=null;
 requestSession=null;
 answering=false;
 streamText='';
 clearTimeout(answerThinkingTimer);
 answerThinkingTimer=null;
 answerThinkingStep=0;
 stopPaymentThinking();
 doctor={...defaultDoctor};
 sessions=[];
 activeSession=null;
 playbackRate=1;
 expertKey='drug';
 expertDrafts={drug:'',insurance:''};
 $('#question').value='';
 voiceStatus('');
 updateDoctorHeader();
 renderAnswers();
 navigate('home',{replace:true});
 loadRepresentativeVideos();
 toast('已注销');
}
function openAnswer(){if(!DoctorDemo.canUse())return;pauseVideos();stopVoice();if(state().answer){renderAnswers();return;}commitState({page:currentPage,answer:true,sessionId:activeSession?.id});}
function stopPaymentThinking(){if(paymentThinking){clearTimeout(paymentThinking.timer);paymentThinking=null;}}
function showLatestAnswerCard(selector){
 const scroll=$('#answer-content'),card=$$(selector,scroll).at(-1);
 if(!card)return;
 const top=scroll.scrollTop+card.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12;
 scroll.scrollTo({top,behavior:reduceMotion?'instant':'smooth'});
}
function newConversation(){if(answering){toast('请等待当前回答完成');return;}stopPaymentThinking();activeSession=null;expertDrafts[expertKey]='';$('#question').value='';if(state().answer)history.replaceState({...state(),sessionId:null},'');openAnswer();}
function selectExpert(key){if(!EXPERTS[key]||key===expertKey)return;if(answering){toast('请等待当前回答完成');return;}stopPaymentThinking();expertDrafts[expertKey]=$('#question').value;expertKey=key;activeSession=sessions.find(session=>(session.expert||'drug')===key)||null;$('#question').value=expertDrafts[key];if(state().answer)history.replaceState({...state(),sessionId:activeSession?.id},'');renderAnswers();}
function appendPaymentStage(stage){
 if(!DoctorDemo.canUse()||answering||expertKey!=='insurance'||!['overview','products','program'].includes(stage))return;
 stopPaymentThinking();stopVoice();pauseVideos();
 const prompt=stage==='overview'?PaymentQuery.question:stage==='products'?'查看可赔产品':'e路陪护项目申请条件是什么？';
 if(!activeSession||activeSession.expert!=='insurance'){activeSession={id:MobileCompat.uuid(),title:prompt,time:new Date().toISOString(),expert:'insurance',messages:[]};sessions.unshift(activeSession);}
 DoctorDemo.track('ask',{question:prompt,topic:'保险问答'});
 activeSession.messages.push({role:'user',text:prompt,expert:'insurance',videoId:visibleVideos[activeVideo]?.id,transport:'payment-card'});
 activeSession.messages.push({role:'assistant',paymentStage:stage,expert:'insurance',provider:'payment-card'});
 const current={sessionId:activeSession.id,messageIndex:activeSession.messages.length-1,stage,step:0,timer:null};paymentThinking=current;
 sessions=sessions.slice(0,30);storage.set('sessions',sessions);$('#question').value='';expertDrafts.insurance='';
 if(!state().answer)openAnswer();else renderAnswers();
 showLatestAnswerCard('.payment-query-card');
 const advance=()=>{
  if(paymentThinking!==current)return;
  current.step++;
  if(current.step>=PaymentQuery.thinkingSteps[stage].length)paymentThinking=null;
  if(activeSession?.id===current.sessionId&&$('#answer-sheet').open){renderAnswers();showLatestAnswerCard('.payment-query-card');}
  if(paymentThinking===current)current.timer=setTimeout(advance,PaymentQuery.thinkingInterval[stage]);
 };
 current.timer=setTimeout(advance,PaymentQuery.thinkingInterval[stage]);
 if(currentPage==='history')renderModule('history');
}
function renderAnswers(){
 let question='';const messages=activeSession?.messages||[];
 const welcome=`<div class="doctor-ai-welcome"><h3>猜你想问</h3><div class="doctor-suggestions">${EXPERTS[expertKey].questions.map((text,index)=>`<button type="button" data-suggestion="${index}"><i aria-hidden="true">#</i><span>${esc(text)}</span>${icon('chevron')}</button>`).join('')}</div></div>`;
 $('#answer-sheet').classList.toggle('has-conversation',messages.length>0);
 $('#answer-sheet').classList.toggle('is-full-page',Boolean(state().fullScreenAnswer));
 $('#answer-close').setAttribute('aria-label',state().fullScreenAnswer?'关闭问答':'收起问答');
 $('#answer-content').innerHTML=(messages.length?messages.map((message,index)=>{if(message.role==='user'){question=message.text;return `<div class="answer-question">${drugText(message.text)}</div>`;}if(message.role==='error')return `<div class="answer-error" role="status"><p>${drugText(message.text)}</p><button type="button" data-retry="${index}">重新回答</button></div>`;if(message.paymentStage)return paymentThinking?.sessionId===activeSession?.id&&paymentThinking.messageIndex===index?PaymentQuery.renderThinking(message.paymentStage,paymentThinking.step):PaymentQuery.render(message.paymentStage);const answer=message.answer||answerFor(question),related=Array.isArray(message.followUps)&&message.followUps.length===3?message.followUps:followUps(question),visibleRelated=expertKey==='insurance'?[PaymentQuery.question,...related.filter(text=>VideoDesk.drugNameText(text)!==PaymentQuery.question)].slice(0,3):related;return `<article class="answer-card"><div class="answer-person"><img src="assets/representative.jpg" alt="数字人助手"><strong>${drugText(answer.title)}</strong></div><p>${drugText(answer.body)}</p><div class="answer-tools">${answer.page?`<button data-answer-action="${esc(answer.page)}">${esc(answer.action||'查看药品资料')} ›</button>`:''}<button data-copy="${index}">复制回答</button></div><div class="answer-followups"><h3>猜你想问</h3>${visibleRelated.map((text,i)=>`<button data-followup="${i}" data-answer-index="${index}" ${answering?'disabled':''}>${drugText(text)}<span>›</span></button>`).join('')}</div></article>`;}).join(''):welcome)+(answering&&requestSession===activeSession?.id?PaymentQuery.renderThinking('answer',answerThinkingStep)+(streamText?`<article class="answer-card answer-streaming"><div class="answer-person"><img src="assets/representative.jpg" alt="数字人助手"><strong>${esc(EXPERTS[expertKey].name)}</strong></div><p id="answer-stream-body">${drugText(streamText)}</p><span class="stream-status">正在生成<span aria-hidden="true">▍</span></span></article>`:''):'');
 $$('.answer-expert-selector [data-expert]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.expert===expertKey)));$('#question').placeholder=`向${EXPERTS[expertKey].name}提问`;$('#send').disabled=answering;
}
async function askQuestion(raw,{record=true,fullScreen=false}={}){
 if(!DoctorDemo.canUse())return;
 const text=VideoDesk.drugNameText(raw).trim();if(!text||answering)return;stopVoice();pauseVideos();
 if(fullScreen&&state().answer&&!state().fullScreenAnswer)history.replaceState({...state(),fullScreenAnswer:true},'');
 if(expertKey==='insurance'&&text===PaymentQuery.question){appendPaymentStage('overview');return;}
 stopPaymentThinking();
 if(activeSession?.expert&&!EXPERTS[activeSession.expert])activeSession=null;
 if(!activeSession){activeSession={id:MobileCompat.uuid(),title:text,time:new Date().toISOString(),expert:expertKey,messages:[]};sessions.unshift(activeSession);}const session=activeSession,key=expertKey,controller=new AbortController();
 answering=true;requestSession=session.id;requestController=controller;streamText='';answerThinkingStep=0;clearTimeout(answerThinkingTimer);answerThinkingTimer=setTimeout(()=>{if(answering&&requestController===controller){answerThinkingStep=1;if($('#answer-sheet').open&&activeSession?.id===session.id)renderAnswers();}},700);if(record)DoctorDemo.track('ask',{question:text,topic:key==='insurance'?'保险问答':'胸腺法新问答'});session.messages.push({role:'user',text,expert:key,videoId:visibleVideos[activeVideo]?.id,transport:'deepseek'});sessions=sessions.slice(0,30);storage.set('sessions',sessions);$('#question').value='';expertDrafts[key]='';$('#send').disabled=true;
 if(!state().answer)openAnswer();else renderAnswers();$('#answer-content').scrollTop=$('#answer-content').scrollHeight;
 try{const result=await DoctorKnowledgeAPI.ask(key,text,session.messages,controller.signal,delta=>{if(requestController!==controller||controller.signal.aborted)return;streamText+=delta;if(answerThinkingStep===0){answerThinkingStep=1;clearTimeout(answerThinkingTimer);answerThinkingTimer=null;}if($('#answer-sheet').open&&activeSession?.id===session.id){const body=$('#answer-stream-body');if(body){body.textContent=VideoDesk.drugNameText(streamText);$('#answer-content').scrollTop=$('#answer-content').scrollHeight;}else renderAnswers();}});if(requestController!==controller)return;session.messages.push({role:'assistant',answer:result.answer,followUps:result.followUps,expert:key,provider:'deepseek'});storage.set('sessions',sessions);}catch(error){if(requestController!==controller)return;session.messages.push({role:'error',text:error.name==='AbortError'?'回答已中断，请重新提问':error.message||'暂时无法获取回答，请稍后重试'});storage.set('sessions',sessions);}finally{if(requestController===controller){clearTimeout(answerThinkingTimer);answerThinkingTimer=null;answerThinkingStep=0;answering=false;requestSession=null;requestController=null;streamText='';$('#send').disabled=false;if($('#answer-sheet').open&&activeSession?.id===session.id){renderAnswers();showLatestAnswerCard('.answer-card');}if(currentPage==='history')renderModule('history');}}
}
function voiceStatus(text){$('#voice-status').textContent=text;$('#voice-status').hidden=!text;}
function syncVoice(){const button=$('#voice-input');button.classList.toggle('listening',listening);button.setAttribute('aria-pressed',String(listening));button.setAttribute('aria-label',listening?'结束语音输入':'语音输入');$('span',button).textContent=listening?'结束录音':'语音输入';}
function stopVoice(){voiceEpoch++;const old=recognition;recognition=null;listening=false;if(old){old.onresult=old.onerror=old.onend=null;try{old.abort();}catch{}}syncVoice();}
function startVoice(){
 if(listening){stopVoice();voiceStatus($('#question').value.trim()?'可修改识别文字后发送':'语音输入已结束');return;}
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Recognition){voiceStatus('当前浏览器不支持语音识别，可使用手机键盘的语音输入');return;}
 pauseVideos();const base=$('#question').value,epoch=++voiceEpoch;let heard=false;
 try{recognition=new Recognition();recognition.lang='zh-CN';recognition.continuous=false;recognition.interimResults=true;recognition.maxAlternatives=1;
 recognition.onresult=event=>{if(epoch!==voiceEpoch||!state().answer)return;let transcript='';for(let i=0;i<event.results.length;i++)transcript+=event.results[i][0].transcript;$('#question').value=(base?base+' ':'')+transcript;heard=!!transcript.trim();voiceStatus('识别中，可在结束后修改文字');};
 recognition.onerror=event=>{if(epoch!==voiceEpoch)return;const message=event.error==='not-allowed'||event.error==='service-not-allowed'?'请允许麦克风权限，或改用文字输入':event.error==='no-speech'?'未听清，请再试一次':'语音识别暂时不可用，请重试或使用文字输入';stopVoice();voiceStatus(message);};
 recognition.onend=()=>{if(epoch!==voiceEpoch)return;recognition=null;listening=false;syncVoice();voiceStatus(heard?'识别完成，可修改后发送':'未识别到文字，请重试或直接输入');};
 recognition.start();listening=true;syncVoice();voiceStatus('正在聆听，请说出您的问题…');
 }catch{stopVoice();voiceStatus('无法启动语音识别，请重试或使用文字输入');}
}
function updateKeyboard(){const vv=window.visualViewport,offset=vv&&(!vv.scale||vv.scale<1.05)?Math.max(0,innerHeight-vv.height):0,active=state().answer&&offset>100;document.documentElement.style.setProperty('--keyboard-offset',active?offset+'px':'0px');document.body.classList.toggle('keyboard-open',active);}
updateDoctorHeader();
$('#profile').onclick=()=>{const wasListening=listening;stopVoice();if(wasListening)voiceStatus($('#question').value.trim()?'可修改识别文字后发送':'语音输入已结束');pauseVideos();if(!state().drawer)commitState({...state(),drawer:true});};
$('#ask-open').onclick=()=>{voiceStatus('');openAnswer();};$('#voice-input').onclick=startVoice;
$('#chat-form').onsubmit=event=>{event.preventDefault();askQuestion($('#question').value);};
$('#question').addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing){event.preventDefault();askQuestion(event.target.value);}});
$('#question').addEventListener('input',event=>{if(listening&&event.isTrusted)stopVoice();});
$('#question').addEventListener('focus',updateKeyboard);$('#question').addEventListener('blur',()=>setTimeout(updateKeyboard,0));window.visualViewport?.addEventListener('resize',updateKeyboard);window.visualViewport?.addEventListener('scroll',updateKeyboard);
$('#answer-close').onclick=()=>requestClose('answer');$('#modal-close').onclick=()=>requestClose('modal');$('#new-question').onclick=newConversation;
$('#back').onclick=()=>{if(currentPage!=='home'&&history.length>1)history.back();else navigate('home',{replace:true});};$('.brand').onclick=event=>{event.preventDefault();navigate('home');};
document.addEventListener('click',event=>{
 if(DoctorDemo.canUse()||event.target.closest('dialog,.feed-tap')||!event.target.closest('button,a,input,select'))return;
 if(event.target.closest('.feed-slide.is-active.playback-needs-tap .video-play'))return;
 event.preventDefault();event.stopImmediatePropagation();openPhoneAuthorization();
},true);
const feed=$('#video-feed');
$('#doctor-rep-bar').addEventListener('keydown',event=>{
 const keys={ArrowLeft:-1,ArrowRight:1};
 if(!Object.hasOwn(keys,event.key))return;
 event.preventDefault();stepRepresentative(keys[event.key]);
});
const home=$('#home-page');
let repGesture=null,suppressSwipeClick=false;
home.addEventListener('pointerdown',event=>{
 repGesture=null;suppressSwipeClick=false;
 if(!event.isPrimary||event.button!==0||!DoctorDemo.canUse()||DoctorDemo.reps().length<2)return;
 const area=event.target.closest('#doctor-rep-bar,.feed-tap');
 if(area)repGesture={id:event.pointerId,x:event.clientX,y:event.clientY};
});
home.addEventListener('pointerup',event=>{
 if(repGesture?.id!==event.pointerId)return;
 const dx=event.clientX-repGesture.x,dy=event.clientY-repGesture.y;
 repGesture=null;
 if(Math.abs(dx)<48||Math.abs(dx)<1.5*Math.abs(dy))return;
 suppressSwipeClick=true;stepRepresentative(dx<0?1:-1);
});
home.addEventListener('pointercancel',()=>{repGesture=null;});
home.addEventListener('click',event=>{
 if(!suppressSwipeClick||!event.detail)return;
 suppressSwipeClick=false;event.preventDefault();event.stopImmediatePropagation();
},true);
let previewTouchY=null;
feed.addEventListener('touchstart',event=>{if(!DoctorDemo.canUse())previewTouchY=event.touches[0]?.clientY??null;},{passive:true});
feed.addEventListener('touchend',event=>{
 const end=event.changedTouches[0]?.clientY;
 if(!DoctorDemo.canUse()&&previewTouchY!==null&&Math.abs(end-previewTouchY)>35)openPhoneAuthorization();
 previewTouchY=null;
},{passive:true});
feed.addEventListener('wheel',event=>{if(!DoctorDemo.canUse()&&Math.abs(event.deltaY)>0)openPhoneAuthorization();},{passive:true});
feed.addEventListener('keydown',event=>{if(!DoctorDemo.canUse()&&['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key)){event.preventDefault();openPhoneAuthorization();}});
$('#modal-content').addEventListener('submit',event=>{
 const form=event.target;
 if(form.id!=='doctor-phone-auth')return;
 event.preventDefault();
 if(DoctorDemo.canUse())return;
 try{
  const preferred=DoctorDemo.authorizePhone(form.elements.phone.value.trim());
  loadDoctorHistory();updateDoctorHeader();
  loadRepresentativeVideos(preferred);DoctorDemo.track('login');
  if(doctor.wechatAuthorized)requestClose('modal');else openWechatProfileAuthorization();
 }catch(err){const error=$('.doctor-phone-error',form);error.textContent=err.message;error.hidden=false;}
});
document.addEventListener('click',async event=>{
 const target=event.target.closest('button,a');if(!target)return;
 if(target.hasAttribute('data-close-contact')){hideContactCard();return;}
 if(target.hasAttribute('data-close-modal')){requestClose('modal');return;}
 if(target.hasAttribute('data-accept-wechat-profile')){
  const name=doctor.name===defaultDoctor.name?demoWechatProfile.name:doctor.name;
  const avatar=doctor.avatar||demoWechatProfile.avatar;
  if(saveDoctorProfile({...doctor,name,avatar,wechatAuthorized:true}))requestClose('modal');
  return;
 }
 if(target.hasAttribute('data-my-representatives')){openMyRepresentatives();return;}
 if(target.hasAttribute('data-agreements')){showModal('查看协议列表',agreementList(true));return;}
 if(target.dataset.contactRep){const rep=DoctorDemo.reps().find(item=>item.id===target.dataset.contactRep);if(rep)openDialer(rep);return;}
 if(target.id==='like-video'){toggleVideoLike();return;}
 if(target.hasAttribute('data-logout')){confirmLogout();return;}
 if(target.hasAttribute('data-cancel-logout')){requestClose('modal');return;}
 if(target.hasAttribute('data-confirm-logout')){logout();return;}
 if(target.dataset.expert){selectExpert(target.dataset.expert);return;}
 if(target.dataset.paymentNext){appendPaymentStage(target.dataset.paymentNext);return;}
 if(target.dataset.paymentScope!==undefined){const scope=target.closest('.payq-scope'),open=scope?.classList.toggle('is-open');target.setAttribute('aria-expanded',String(!!open));target.firstChild.textContent=open?'收起 ':'展开 ';return;}
 if(target.dataset.suggestion!==undefined){askQuestion(EXPERTS[expertKey].questions[Number(target.dataset.suggestion)],{fullScreen:true});return;}
 if(target.dataset.retry!==undefined){const index=Number(target.dataset.retry),previous=activeSession?.messages[index-1];if(previous?.role==='user'&&!answering){activeSession.messages.splice(index-1,2);askQuestion(previous.text,{record:false});}return;}
 if(target.dataset.page){navigate(target.dataset.page);return;}
 if(target.dataset.toggleVideo!==undefined){toggleVideo(Number(target.dataset.toggleVideo));return;}
 if(target.dataset.playbackControls!==undefined){togglePlaybackControls(Number(target.dataset.playbackControls));return;}
 if(target.hasAttribute('data-video-list')){openVideoList();return;}
 if(target.dataset.videoChoice!==undefined){const index=Number(target.dataset.videoChoice);if(Number.isInteger(index)&&index>=0&&index<visibleVideos.length){manuallyPaused=false;$('#video-feed').scrollTo({top:index*$('#video-feed').clientHeight,behavior:'instant'});activateVideo(index);requestClose('modal');}return;}
 if(target.dataset.mute!==undefined){toggleMute();return;}
 if(target.dataset.repChoice){switchRepresentative(target.dataset.repChoice);return;}
 if(target.hasAttribute('data-contact')){openDialer();return;}
 if(target.hasAttribute('data-new-chat')){newConversation();return;}
 if(target.dataset.session){if(answering){toast('请等待当前回答完成');return;}activeSession=sessions.find(session=>session.id===target.dataset.session)||null;if(activeSession)openAnswer();return;}
 if(target.dataset.followup!==undefined){const index=Number(target.dataset.answerIndex),message=activeSession?.messages[index],prior=activeSession?.messages[index-1];if(message?.answer){const related=message.followUps||followUps(prior?.text||''),visibleRelated=expertKey==='insurance'?[PaymentQuery.question,...related.filter(text=>VideoDesk.drugNameText(text)!==PaymentQuery.question)].slice(0,3):related;askQuestion(visibleRelated[Number(target.dataset.followup)],{fullScreen:true});}return;}
 if(target.dataset.answerAction){if(target.dataset.answerAction==='contact')openDialer();else showDrugInfo();return;}
 if(target.dataset.copy!==undefined){const answer=activeSession?.messages[Number(target.dataset.copy)]?.answer;if(answer){try{await navigator.clipboard.writeText(VideoDesk.drugNameText(answer.title+'\n'+answer.body));toast('回答已复制');}catch{toast('请长按回答文字复制');}}}
});
$('#modal-content').addEventListener('input',event=>{if(event.target.id!=='video-search')return;const query=event.target.value.trim().toLocaleLowerCase('zh-CN');let matches=0;$$('[data-video-choice]',$('#modal-content')).forEach(row=>{row.hidden=!visibleVideos[Number(row.dataset.videoChoice)].title.toLocaleLowerCase('zh-CN').includes(query);if(!row.hidden)matches++;});$('.video-list-empty',$('#modal-content')).hidden=matches>0;});
for(const type of ['pointerdown','click','focusin','keydown','input','change']){
 feed.addEventListener(type,event=>{
  const slide=event.target.closest('.feed-progress,.video-play')?.closest('.feed-slide.is-active');
  if(slide)restartPlaybackControlsTimer(slide);
 });
}
feed.addEventListener('pointerdown',event=>{
 if(!event.isPrimary||event.button!==0||!event.target.matches('.feed-slide.is-active [data-seek]'))return;
 seekPointerId=event.pointerId;
 clearTimeout(playbackControlsTimer);
});
for(const type of ['pointerup','pointercancel']){
 document.addEventListener(type,event=>{
  if(event.pointerId!==seekPointerId)return;
  seekPointerId=null;
  restartPlaybackControlsTimer($('.feed-slide.is-active',feed));
 });
}
feed.addEventListener('input',event=>{
 if(event.target.dataset.seek===undefined)return;
 if(!DoctorDemo.canUse()){openPhoneAuthorization();return;}
 event.target.style.setProperty('--progress',event.target.value+'%');
 const media=$$('.feed-media')[Number(event.target.dataset.seek)];if(Number.isFinite(media.duration))media.currentTime=Number(event.target.value)/100*media.duration;
});
feed.addEventListener('change',event=>{
 if(event.target.dataset.rate===undefined||!DoctorDemo.canUse())return;
 const rate=Number(event.target.value);
 if(rates.includes(rate)){playbackRate=rate;$$('.feed-media').forEach(media=>media.playbackRate=rate);$$('[data-rate]',feed).forEach(control=>control.value=String(rate));}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){pauseVideos();stopVoice();}else playActiveVideo();});
window.addEventListener('pagehide',()=>{pauseVideos();stopVoice();});
window.addEventListener('resize',()=>{const feed=$('#video-feed');if(feed.clientHeight)feed.scrollTo({top:activeVideo*feed.clientHeight,behavior:'instant'});});
SaishengDemo.watch(['doctors','published-videos','video-requests','video-player-settings','representatives'],()=>{
 if(!DoctorDemo.canUse()&&DoctorDemo.account()?.phoneAuthorizedAt){
  requestController?.abort();
  commitState({page:'home'},true);
 }
 const incoming=DoctorDemo.videos();
 if(incoming.length===visibleVideos.length&&incoming.every((clip,index)=>{
  const previous=visibleVideos[index];return clip.id===previous.id&&clip.title===previous.title&&clip.filingNumber===previous.filingNumber&&clip.contactAt===previous.contactAt;
 })){
  renderRepresentativeBar();
  return;
 }
 const previous=visibleVideos[activeVideo]?.id;
 const media=$$('.feed-media')[activeVideo];
 const session=media&&playbackSessions.get(media);
 session?.saveDuration();
 const resume=session&&incoming.some(clip=>clip.id===previous)
  ?{id:previous,time:media.currentTime,playback:session.playback,paused:manuallyPaused,muted}:null;
 loadRepresentativeVideos(previous,resume);
 applyState(state());
});
history.scrollRestoration='manual';
history.replaceState({page:'home'},'');
VideoDesk.ready.then(()=>{
 const invitedVideoId=DoctorDemo.applyInvitation();
 loadDoctorHistory();
 loadRepresentativeVideos(invitedVideoId);
 applyState({page:'home'});
 DoctorDemo.track('login');
});

// Cloud beta: use Supabase browser client; never use a service-role key.
let client, account, revision=0, dirty=false, busy=false, localMode=false, localKey='dino-study-v1';
const cloudStatus=t=>{document.getElementById('cloudStatus').textContent=t};
function stash(){if(!account)localStorage.setItem(localKey,JSON.stringify(S));}
let syncTimer;function cloudChanged(){if(!account)return;dirty=true;cloudStatus('미동기화 / 서버 저장 대기');clearTimeout(syncTimer);syncTimer=setTimeout(()=>cloudPush(),1200);}
async function cloudPush(){if(!account||busy)return false;busy=true;try{let snapshot=JSON.stringify(S),payload=JSON.parse(snapshot),q;if(revision===0)q=await client.from('dino_state').insert({user_id:account.id,payload,revision:1}).select('revision').single();else q=await client.from('dino_state').update({payload,revision:revision+1,updated_at:new Date().toISOString()}).eq('user_id',account.id).eq('revision',revision).select('revision').maybeSingle();if(q.error||!q.data)throw Error(q.error?.message||'다른 기기에서 변경됨. 백업 후 서버 불러오기를 사용하세요.');revision=q.data.revision;dirty=JSON.stringify(S)!==snapshot;cloudStatus(dirty?'변경사항 남음':'서버 저장 완료');if(!dirty)toast('서버 저장 완료');else {clearTimeout(syncTimer);syncTimer=setTimeout(()=>cloudPush(),1200)}return !dirty;}catch(e){cloudStatus('저장 실패 / '+e.message);toast('서버 저장 실패 · 설정에서 확인하고 백업하세요.');return false}finally{busy=false}}
async function cloudPull(force=false){if(!account||busy)return false;clearTimeout(syncTimer);if(dirty&&!force&&!confirm('미동기화 기록을 덮어쓸 수 있습니다. 먼저 JSON 백업하세요. 계속할까요?'))return false;busy=true;try{let q=await client.from('dino_state').select('payload,revision').eq('user_id',account.id).maybeSingle();if(q.error)throw q.error;if(q.data){S=normalize(q.data.payload);revision=q.data.revision}else{if(force)S=initial();revision=0}stash();dirty=false;render();cloudStatus(q.data?'서버 불러오기 완료':'새 계정 / 기록 없음');return true}catch(e){cloudStatus('불러오기 실패 / '+e.message);return false}finally{busy=false}}

// 0.4.0-dev.2: auth views, callback handling and UI loading states.
// The existing dino_state payload and optimistic-revision writes are unchanged.
let authReady=false, authBusy=false, authMode='login', passwordFlow=null;
let pendingUser=null, clientKeep=true, clientDetect=false;
const AUTH_MARKER='dino-password-flow-v1';
const authEl=id=>document.getElementById(id);
const authMessage=message=>{authEl('authMsg').textContent=message||''};
function syncAuthControls(){
  const disabled=!authReady||authBusy;
  document.querySelectorAll('[data-auth-action]').forEach(el=>{el.disabled=disabled});
  if(!client)document.querySelectorAll('[data-auth-action]').forEach(el=>{if(el.id!=='localButton')el.disabled=true});
}
function showAuth(mode,message=''){
  if(!['login','signup','reset','password','retry'].includes(mode))return;
  authMode=mode;
  const titles={login:'계정 / 로그인',signup:'회원가입',reset:'비밀번호 찾기',password:passwordFlow?.type==='invite'?'초대 계정 비밀번호 설정':'비밀번호 재설정',retry:'학습 기록 연결 실패'};
  const intros={login:'',signup:'이메일 인증을 완료하면 DINO를 사용할 수 있습니다.',reset:'가입한 이메일로 비밀번호 재설정 링크를 보내드립니다.',password:'',retry:'기존 기록을 보호하기 위해 동기화에 성공하기 전에는 학습 화면을 열지 않습니다.'};
  authEl('authTitle').textContent=titles[mode];
  authEl('authIntro').textContent=intros[mode];
  authEl('authIntro').hidden=!intros[mode];
  for(const [id,on] of Object.entries({loginForm:mode==='login',loginActions:mode==='login',signupForm:mode==='signup',resetForm:mode==='reset',setPasswordForm:mode==='password',authRetry:mode==='retry'}))authEl(id).hidden=!on;
  authEl('authPanel').hidden=false;authEl('workspace').hidden=true;
  if(mode==='signup'&&!authEl('signupEmail').value)authEl('signupEmail').value=authEl('email').value;
  if(mode==='reset'&&!authEl('resetEmail').value)authEl('resetEmail').value=authEl('email').value;
  authMessage(message);syncAuthControls();
  if(typeof animateView==='function')animateView(authEl('authPanel'));
}
function setAuthBusy(value){
  authBusy=value;syncAuthControls();
  if(typeof showDinoLoader!=='function'||typeof hideDinoLoader!=='function')return;
  if(value){
    const message={login:'로그인하고 있어요…',signup:'인증 메일을 준비하고 있어요…',reset:'재설정 메일을 준비하고 있어요…',password:'비밀번호를 설정하고 있어요…',retry:'학습 기록을 불러오고 있어요…'};
    showDinoLoader(message[authMode]||'처리하고 있어요…');
  }else hideDinoLoader();
}
function authError(e){
  const code=e?.code;
  if(code==='invalid_credentials')return '이메일 또는 비밀번호가 올바르지 않습니다.';
  if(code==='email_not_confirmed')return '먼저 이메일 인증을 완료해 주세요. 회원가입 화면에서 인증 메일을 다시 받을 수 있습니다.';
  if(code==='signup_disabled')return '현재 신규 회원가입이 열려 있지 않습니다.';
  if(code==='over_email_send_rate_limit'||code==='over_request_rate_limit')return '요청이 너무 많습니다. 잠시 기다린 후 다시 시도해 주세요.';
  if(code==='weak_password')return '비밀번호 조건을 확인해 주세요.';
  if(code==='same_password')return '기존 비밀번호와 다른 비밀번호를 입력해 주세요.';
  if(code==='otp_expired')return '인증 링크가 만료되었습니다. 새 메일을 요청해 주세요.';
  return '요청을 완료하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.';
}
function validPassword(p){return p.length>=8&&/[A-Za-z]/.test(p)&&/[0-9]/.test(p)}
function validPair(p,c){
  if(!validPassword(p)){authMessage('비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다.');return false}
  if(p!==c){authMessage('비밀번호 확인이 일치하지 않습니다.');return false}
  return true;
}
function authStorageKey(){return 'sb-'+new URL(DINO_CONFIG.url).hostname.split('.')[0]+'-auth-token'}
function makeClient(keep,detect=false){
  clientKeep=keep;clientDetect=detect;
  return window.supabase.createClient(DINO_CONFIG.url,DINO_CONFIG.key,{auth:{storage:keep?localStorage:sessionStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:detect,flowType:'implicit'}});
}
function clearOtherSession(keep){
  (keep?sessionStorage:localStorage).removeItem(authStorageKey());
}
async function selectClientStorage(keep){
  if(client&&clientKeep===keep&&!clientDetect)return;
  if(client)await client.auth.stopAutoRefresh();
  client=makeClient(keep,false);
}
async function enterAccount(user){
  pendingUser=user;account=user;localKey='dino-account-'+user.id;S=initial();revision=0;dirty=false;
  authEl('workspace').hidden=true;
  authMessage('학습 기록을 불러오는 중…');
  if(typeof showDinoLoader==='function')showDinoLoader('학습 기록을 불러오고 있어요…');
  const loaded=await cloudPull(true);
  if(!loaded){
    account=null;authEl('feedbackButton').hidden=true;authEl('cloudControls').hidden=true;
    showAuth('retry','기록을 불러오지 못했습니다. 다시 시도해 주세요.');return false;
  }
  pendingUser=null;authEl('accountLabel').textContent=user.email||'계정';
  authEl('authPanel').hidden=true;authEl('workspace').hidden=false;render();if(typeof animateView==='function')animateView(authEl('app'));return true;
}
async function retryAccount(){
  if(!authReady||authBusy||!client||!pendingUser)return;
  setAuthBusy(true);
  try{
    const q=await client.auth.getUser();
    if(q.error||q.data.user?.id!==pendingUser.id){showAuth('retry','로그인 세션이 유효하지 않습니다. 로그아웃하고 다시 로그인해 주세요.');return}
    await enterAccount(q.data.user);
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function login(e){
  e.preventDefault();if(!authReady||authBusy||!client||authMode!=='login')return;
  const keep=authEl('keep').checked;
  const email=authEl('email').value.trim(),password=authEl('password').value;
  setAuthBusy(true);authMessage('로그인 중…');
  try{
    await selectClientStorage(keep);
    const q=await client.auth.signInWithPassword({email,password});
    if(q.error)throw q.error;
    if(!q.data.session||!q.data.user)throw Error('session');
    authEl('password').value='';
    localStorage.setItem('dino-keep',keep?'yes':'no');clearOtherSession(keep);
    await enterAccount(q.data.user);
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function signup(e){
  e.preventDefault();if(!authReady||authBusy||!client||authMode!=='signup')return;
  const email=authEl('signupEmail').value.trim(),p=authEl('signupPassword').value;
  if(!validPair(p,authEl('signupConfirm').value))return;
  setAuthBusy(true);authMessage('인증 메일 요청 중…');
  try{
    const q=await client.auth.signUp({email,password:p});
    if(q.error)throw q.error;
    authEl('signupPassword').value='';authEl('signupConfirm').value='';
    if(q.data.session){
      // Fail closed if email confirmation was accidentally disabled on the server.
      await client.auth.signOut({scope:'local'});
      showAuth('signup','이메일 인증 설정을 확인해야 합니다. 관리자에게 문의해 주세요.');return;
    }
    authMessage('가입할 수 있는 주소라면 인증 메일이 도착합니다. 받은편지함과 스팸함을 확인해 주세요.');
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function resendSignup(){
  if(!authReady||authBusy||!client||authMode!=='signup')return;
  const field=authEl('signupEmail');if(!field.reportValidity())return;
  setAuthBusy(true);
  try{
    const q=await client.auth.resend({type:'signup',email:field.value.trim()});
    if(q.error)throw q.error;
    authMessage('인증이 필요한 주소라면 새 메일이 도착합니다. 스팸함도 확인해 주세요.');
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function requestPasswordReset(e){
  e.preventDefault();if(!authReady||authBusy||!client||authMode!=='reset')return;
  setAuthBusy(true);authMessage('재설정 메일 요청 중…');
  try{
    const q=await client.auth.resetPasswordForEmail(authEl('resetEmail').value.trim());
    if(q.error)throw q.error;
    authMessage('등록된 주소라면 재설정 메일이 도착합니다. 받은편지함과 스팸함을 확인해 주세요.');
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
function beginPasswordFlow(user,type){
  passwordFlow={type,userId:user.id};sessionStorage.setItem(AUTH_MARKER,JSON.stringify(passwordFlow));
  authEl('passwordAccount').textContent=user.email||'';
  authEl('newPassword').value='';authEl('newConfirm').value='';
  showAuth('password');
}
async function setNewPassword(e){
  e.preventDefault();if(!authReady||authBusy||!client||!passwordFlow||authMode!=='password')return;
  const p=authEl('newPassword').value;
  if(!validPair(p,authEl('newConfirm').value))return;
  setAuthBusy(true);authMessage('비밀번호 설정 중…');
  try{
    const u=await client.auth.getUser();
    if(u.error||u.data.user?.id!==passwordFlow.userId)throw Object.assign(Error('expired'),{code:'otp_expired'});
    const q=await client.auth.updateUser({password:p});
    if(q.error)throw q.error;
    authEl('newPassword').value='';authEl('newConfirm').value='';
    // After setting a password, require an ordinary login to verify it.
    const signedOut=await client.auth.signOut({scope:'local'});
    if(signedOut.error){authMessage('비밀번호는 변경됐지만 로그아웃하지 못했습니다. 취소를 눌러 다시 시도해 주세요.');return;}
    sessionStorage.removeItem(AUTH_MARKER);passwordFlow=null;pendingUser=null;
    localStorage.setItem('dino-keep','no');
    authEl('email').value=u.data.user.email||'';
    showAuth('login','비밀번호 설정 완료! 새 비밀번호로 로그인해 주세요.');
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function cancelPasswordFlow(){
  if(!authReady||authBusy||!client)return;
  setAuthBusy(true);
  try{
    const q=await client.auth.signOut({scope:'local'});if(q.error)throw q.error;
    sessionStorage.removeItem(AUTH_MARKER);passwordFlow=null;pendingUser=null;account=null;
    authEl('newPassword').value='';authEl('newConfirm').value='';
    showAuth('login');
  }catch(e){authMessage(authError(e))}finally{setAuthBusy(false)}
}
async function logout(){
  clearTimeout(syncTimer);if(busy)return alert('저장이 진행 중입니다.');
  if(dirty&&!confirm('서버에 저장하지 않은 변경사항이 있습니다. 로그아웃하면 이 변경사항을 잃을 수 있습니다. 계속할까요?'))return;
  if(typeof showDinoLoader==='function')showDinoLoader('로그아웃하고 있어요…');
  try{
    const q=await client.auth.signOut({scope:'local'});
    if(q.error){cloudStatus(q.error.message);return}
    localStorage.removeItem(localKey);account=null;S=initial();location.reload();
  }catch{cloudStatus('로그아웃하지 못했습니다. 연결을 확인해 주세요.')}
  finally{if(typeof hideDinoLoader==='function')hideDinoLoader()}

}
function useLocal(){
  if(!authReady||authBusy||authMode!=='login')return;
  localMode=true;account=null;localKey='dino-study-v1';
  try{S=normalize(JSON.parse(localStorage.getItem(localKey))||initial())}catch{S=initial()}
  authEl('authPanel').hidden=true;authEl('workspace').hidden=false;render();
}
function readCallback(){
  // Supabase implicit flow returns its tokens and type in the URL fragment.
  const h=new URLSearchParams(location.hash.slice(1)),q=new URLSearchParams(location.search);
  return {type:h.get('type')||q.get('type'),token:h.get('access_token'),refresh:h.get('refresh_token'),error:h.get('error_code')||h.get('error')||q.get('error_code')||q.get('error'),code:q.get('code')};
}
function removeCallback(){
  // Do not retain any auth token or error details in browser history.
  history.replaceState(null,'',location.pathname);
}
function authBootFailed(){authReady=true;setAuthBusy(false);showAuth('login','앱 초기 로그인 확인에 실패했습니다. 페이지를 새로고침해 주세요.')}
async function boot(){
  authEl('workspace').hidden=true;authReady=false;syncAuthControls();
  if(!window.supabase||!window.DINO_CONFIG||!DINO_CONFIG.url.includes('.supabase.co')||DINO_CONFIG.url.includes('YOUR_PROJECT')||DINO_CONFIG.key.includes('YOUR_')||DINO_CONFIG.key.startsWith('sb_secret_')){
    authReady=true;showAuth('login','config.js 또는 서버 연결 확인이 필요합니다. 로컬 테스트는 가능합니다.');return;
  }
  const callback=readCallback(),hasCallback=Boolean(callback.token||callback.refresh||callback.error||callback.code);
  const isPassword=callback.type==='invite'||callback.type==='recovery';
  if(hasCallback&&typeof showDinoLoader==='function')showDinoLoader('이메일 인증을 확인하고 있어요…');
  let keep=localStorage.getItem('dino-keep')!=='no';
  if(isPassword&&hasCallback){
    // Password setup/recovery is tab-scoped until the user signs in normally.
    keep=false;localStorage.setItem('dino-keep','no');
    sessionStorage.removeItem(AUTH_MARKER);
  }
  authEl('keep').checked=keep;
  client=makeClient(keep,hasCallback&&!callback.error&&!callback.code);
  try{
    if(hasCallback&&(callback.error||callback.code||!callback.token||!callback.refresh)){
      removeCallback();
      showAuth('login','인증 링크가 만료되었거나 올바르지 않습니다. 새 메일을 요청해 주세요.');return;
    }
    const q=await client.auth.getSession();
    if(q.error)throw q.error;
    let user=null;
    if(hasCallback){
      // Verify the specific link token and the resulting session; never use a
      // previous unrelated login to set a password after a failed callback.
      const linked=await client.auth.getUser(callback.token);
      removeCallback();
      if(linked.error||!linked.data.user||!q.data.session||linked.data.user.id!==q.data.session.user?.id){
        showAuth('login','인증 링크를 확인하지 못했습니다. 새 메일을 요청해 주세요.');return;
      }
      user=linked.data.user;
      clearOtherSession(keep);
      if(isPassword){beginPasswordFlow(user,callback.type);return;}
    }else if(q.data.session){
      const u=await client.auth.getUser();
      if(!u.error)user=u.data.user;
    }
    let marker=null;
    try{marker=JSON.parse(sessionStorage.getItem(AUTH_MARKER)||'null')}catch{}
    if(marker&&user?.id===marker.userId&&['invite','recovery'].includes(marker.type)){
      beginPasswordFlow(user,marker.type);return;
    }
    sessionStorage.removeItem(AUTH_MARKER);
    if(user){await enterAccount(user);return;}
    showAuth('login');
  }catch(e){
    if(hasCallback)removeCallback();
    showAuth('login',hasCallback?'인증 링크 확인에 실패했습니다. 새 메일을 요청해 주세요.':authError(e));
  }finally{authReady=true;setAuthBusy(false)}
}
window.addEventListener('beforeunload',e=>{if(account&&dirty){e.preventDefault();e.returnValue=''}});

/* Aperçu du design (V86) : AUCUN appel à la base. Les lectures viennent d'une copie anonymisée,
   les écritures sont ignorées. Ce fichier n'est jamais chargé par l'application en ligne. */
(function(){
  var DATA=window.APERCU_DATA||{};
  var OWNER=(DATA.profiles||[]).find(function(p){return p.role==='owner'})||{id:'apercu',full_name:'Propriétaire'};
  OWNER=Object.assign({},OWNER,{is_active:true,email:'apercu@exemple.cg'});
  DATA.profiles=(DATA.profiles||[]).map(function(p){return p.id===OWNER.id?OWNER:Object.assign({is_active:true},p)});
  var sing=function(t){return t.replace(/ies$/,'y').replace(/(ses|xes)$/,function(m){return m.slice(0,-2)}).replace(/s$/,'')};
  function splitTop(s){var out=[],d=0,cur='';for(var i=0;i<s.length;i++){var c=s[i];if(c==='(')d++;if(c===')')d--;if(c===','&&d===0){out.push(cur);cur=''}else cur+=c}if(cur.trim())out.push(cur);return out.map(function(x){return x.trim()})}
  function embed(table,rows,sel){
    if(!sel||sel.indexOf('(')<0)return rows;
    var parts=splitTop(sel).filter(function(p){return p.indexOf('(')>0});
    return rows.map(function(r){r=Object.assign({},r);parts.forEach(function(p){
      var m=p.match(/^([a-z_]+)(?::([a-z_]+))?(?:!([a-z_]+))?\((.*)\)$/s);if(!m)return;
      var alias=m[1],rel=m[2]||m[1],inner=m[4];
      if(!m[2]&&m[3]&&m[3]!=='inner'){}
      var relRows=DATA[rel]||[];var fk=sing(rel)+'_id';
      if(fk in r||(sing(alias)+'_id') in r){var key=(fk in r)?fk:sing(alias)+'_id';var one=relRows.find(function(x){return x.id===r[key]})||null;r[alias]=one?embed(rel,[one],inner)[0]:null}
      else{var back=sing(table)+'_id';r[alias]=embed(rel,relRows.filter(function(x){return x[back]===r.id}),inner)}
    });return r});
  }
  function Q(table){this.t=table;this.f=[];this.sel='*';this.mut=null;this.one=0;this.ord=[];this.rg=null;this.lim=null;this.headOnly=false;this.cnt=false}
  var P=Q.prototype;
  P.select=function(s,o){if(this.mut===null||this.mut==='select')this.sel=s||'*';if(o&&o.count)this.cnt=true;if(o&&o.head)this.headOnly=true;return this};
  ['insert','update','upsert','delete'].forEach(function(k){P[k]=function(){this.mut=k;return this}});
  P.eq=function(c,v){this.f.push(function(r){return String(r[c])===String(v)});return this};
  P.neq=function(c,v){this.f.push(function(r){return String(r[c])!==String(v)});return this};
  P.in=function(c,v){v=(v||[]).map(String);this.f.push(function(r){return v.indexOf(String(r[c]))>=0});return this};
  P.gte=function(c,v){this.f.push(function(r){return r[c]==null||r[c]>=v});return this};
  P.lte=function(c,v){this.f.push(function(r){return r[c]==null||r[c]<=v});return this};
  P.gt=function(c,v){this.f.push(function(r){return r[c]==null||r[c]>v});return this};
  P.lt=function(c,v){this.f.push(function(r){return r[c]==null||r[c]<v});return this};
  P.is=function(c,v){this.f.push(function(r){return v===null?r[c]==null:r[c]===v});return this};
  P.order=function(c,o){this.ord.push([c,!(o&&o.ascending===false)]);return this};
  P.range=function(a,b){this.rg=[a,b];return this};
  P.limit=function(n){this.lim=n;return this};
  P.single=P.maybeSingle=function(){this.one=1;return this};
  ['like','ilike','or','not','contains','containedBy','filter','match','textSearch','overlaps','abortSignal','returns','throwOnError','csv','explain'].forEach(function(k){P[k]=function(){return this}});
  P.run=function(){
    if(this.mut&&this.mut!=='select')return {data:this.one?null:[],error:null,count:0};
    var rows=(DATA[this.t]||[]).slice();var self=this;
    rows=rows.filter(function(r){return self.f.every(function(fn){try{return fn(r)}catch(_){return true}})});
    this.ord.slice().reverse().forEach(function(o){rows.sort(function(a,b){var x=a[o[0]],y=b[o[0]];if(x==y)return 0;if(x==null)return 1;if(y==null)return -1;return (x<y?-1:1)*(o[1]?1:-1)})});
    var total=rows.length;
    if(this.rg)rows=rows.slice(this.rg[0],this.rg[1]+1);if(this.lim!=null)rows=rows.slice(0,this.lim);
    rows=embed(this.t,rows,this.sel);
    if(this.headOnly)return {data:null,error:null,count:total};
    return {data:this.one?(rows[0]||null):rows,error:null,count:total};
  };
  P.then=function(ok,ko){var r=this.run();return Promise.resolve(r).then(ok,ko)};
  P.catch=function(fn){return Promise.resolve(this.run()).catch(fn)};
  var FY={"end":"2026-12-31","year":2026,"start":"2026-01-01","years":[{"year":2026,"status":"open"}],"result":-2200,"status":"open","totals":{"sales":57000,"returns":0,"expenses":56200,"collected":57000,"sales_count":17,"expenses_count":9},"accounts":[],"in_total":59200,"payables":0,"can_close":false,"out_total":59200,"receivables":0,"current_year":2026,"balance_total":0,"carried_total":0};FY.accounts=(DATA.cash_accounts||[]).map(function(a){return {id:a.id,name:a.name,type:a.account_type,in:0,out:0,balance:Number(a.current_balance||0),carried:0,opening:0,is_active:a.is_active}});
  var RPC={get_team_members:function(){return DATA.profiles},get_fiscal_year:function(){return FY}};
  function chan(){var c={on:function(){return c},subscribe:function(cb){try{cb&&cb('SUBSCRIBED')}catch(_){}return c},unsubscribe:function(){},send:function(){return Promise.resolve()}};return c}
  var session={access_token:'apercu',user:{id:OWNER.id,email:OWNER.email,user_metadata:{full_name:OWNER.full_name}}};
  var client={
    from:function(t){return new Q(t)},
    rpc:function(n){var v=RPC[n]?RPC[n]():(/^get_|^list_/.test(n)?[]:null);var q={then:function(a,b){return Promise.resolve({data:v,error:null}).then(a,b)},single:function(){return q},maybeSingle:function(){return q},select:function(){return q},abortSignal:function(){return q},catch:function(f){return Promise.resolve({data:v,error:null}).catch(f)}};return q},
    auth:{storageKey:'apercu-auth',getSession:function(){return Promise.resolve({data:{session:session},error:null})},getUser:function(){return Promise.resolve({data:{user:session.user},error:null})},
      onAuthStateChange:function(){return {data:{subscription:{unsubscribe:function(){}}}}},signOut:function(){return Promise.resolve({error:null})},
      signInWithPassword:function(){return Promise.resolve({data:{session:session,user:session.user},error:null})},updateUser:function(){return Promise.resolve({data:{},error:null})},refreshSession:function(){return Promise.resolve({data:{session:session},error:null})},
      mfa:{getAuthenticatorAssuranceLevel:function(){return Promise.resolve({data:{currentLevel:'aal2',nextLevel:'aal2'},error:null})},listFactors:function(){var f=[{id:'apercu',status:'verified',factor_type:'totp'}];return Promise.resolve({data:{all:f,totp:f},error:null})}}},
    channel:chan,removeChannel:function(){return Promise.resolve()},removeAllChannels:function(){},
    storage:{from:function(){return {getPublicUrl:function(){return {data:{publicUrl:''}}},list:function(){return Promise.resolve({data:[],error:null})},upload:function(){return Promise.resolve({data:null,error:null})},remove:function(){return Promise.resolve({data:null,error:null})},createSignedUrl:function(){return Promise.resolve({data:{signedUrl:''},error:null})}}}},
    functions:{invoke:function(){return Promise.resolve({data:null,error:null})}}
  };
  if(window.supabase)window.supabase.createClient=function(){return client};
  try{if(navigator.serviceWorker){navigator.serviceWorker.register=function(){return Promise.resolve({})};navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})})}}catch(_){}
  try{Object.keys(localStorage).filter(function(k){return /myra_bm_last_authenticated|myra_bm_offline/.test(k)}).forEach(function(k){localStorage.removeItem(k)})}catch(_){}
  try{localStorage.setItem('myra_push_ask_later',String(Date.now()))}catch(_){}
  window.APERCU=true;
})();

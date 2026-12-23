// Supabase Project URL is public. Service credentials stay in the Edge Function.
const diary = (() => {
  const endpoint = window.diaryEndpoint // Set to the deployed Supabase function URL before publishing.
  let account, current, preview
  const date = t => new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})
  function leave(){
    current=null
    if(preview)URL.revokeObjectURL(preview)
    preview=null
  }
  function page(html){
    leave()
    const root=document.createElement('div')
    current=root
    root.innerHTML=html+'<p class="warning" role="alert"></p>'
    section.replaceChildren(root)
    window.scrollTo(0,0)
    return root
  }
  function warn(root,text){root.querySelector('.warning').textContent=text}
  async function api(action,values={}){
    const form=new FormData()
    form.append('action',action)
    for(const [k,v] of Object.entries(values))form.append(k,v)
    const profile=account
    const response=await fetch(endpoint,{method:'POST',body:form,headers:profile?{'x-diary-session':profile.token}:{}})
    if(response.status===401&&profile===account){
      account=null
      if(current)signIn()
    }
    const result=await response.json()
    if(!response.ok)throw Error(result.error||'Please try again.')
    return result
  }
  function signIn(create=false){
    account=null
    const root=page(`<article class="paper">
      <h2>${create?'Create your diary':'Sign in to your diary'}</h2>
      <p>Save food photos and rate every bite.</p>
      <form><label>Username<input name="user" autocomplete="username" autocapitalize="none" minlength="2" maxlength="32" pattern="[A-Za-z0-9_.\\-]{2,32}" title="2–32 letters, numbers, dots, dashes or underscores" required></label>
      <label>4-digit PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="${create?'new':'current'}-password" required></label>
      <p class="warning" role="alert"></p>
      <button class="red wide">${create?'Create diary':'Sign in'}</button></form>
      <button class="subtle wide" id="toggle">${create?'Already have a diary? Sign in':'New here? Create a diary'}</button>
      <p class="note"><b>Sync across devices.</b> Saved photos go to private cloud storage. Use a unique PIN and avoid sensitive photos. A four-digit PIN offers limited protection. No email or PIN recovery.</p>
      </article>`)
    root.querySelector('#toggle').onclick=()=>signIn(!create)
    const form=root.querySelector('form')
    form.onsubmit=async event=>{
      event.preventDefault()
      const name=form.elements.user.value.trim(),pin=form.elements.pin.value
      if(!name||!/^\d{4}$/.test(pin))return warn(root,'Enter a username and exactly four digits.')
      if(!endpoint)return warn(root,'Cloud setup is still in progress.')
      root.querySelectorAll('button').forEach(b=>b.disabled=true)
      try{
        const profile=await api(create?'signup':'login',{user:name,pin})
        if(root!==current)return
        account=profile
        gallery()
      }catch(err){warn(root,err.message);root.querySelectorAll('button').forEach(b=>b.disabled=false)}
    }
  }
  async function resize(file){
    const bitmap=await createImageBitmap(file)
    try{
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
      return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error()),'image/jpeg',.85))
    }finally{bitmap.close()}
  }
  function picker(root,retake=false){
    root.querySelector('.tools').innerHTML=`<button class="red" id="take">${retake?'Retake':'Take photo'}</button><button id="upload">Choose photo</button>
      <input hidden type="file" accept="image/*" capture="environment"><input hidden type="file" accept="image/*">`
    const inputs=root.querySelectorAll('input[type=file]')
    root.querySelectorAll('.tools button').forEach((b,i)=>b.onclick=()=>inputs[i].click())
    for(const input of inputs)input.onchange=async()=>{
      const file=input.files[0]
      input.value=''
      if(!file)return
      const buttons=root.querySelectorAll('button')
      buttons.forEach(b=>b.disabled=true)
      try{
        const blob=await resize(file)
        if(root===current)editor(blob,root.querySelector('#dish')?.value,root.querySelector('#rating')?.value)
      }catch{warn(root,'Couldn’t open that image. Try a JPEG or PNG photo.')}
      finally{buttons.forEach(b=>b.disabled=false)}
    }
  }
  function editor(photo,dish='',wings=10){
    const root=page(`<article class="paper"><img class="shot" alt="Photo preview">
      <div class="tools"></div>
      <label>Dish name (optional)<input id="dish" type="text" maxlength="80" placeholder="What did you try?"></label>
      <div class="line"><b>Wicked Wings</b><b class="score"></b></div>
      <input id="rating" type="range" min="1" max="20" step="1" aria-label="Wicked Wings rating">
      <div class="legend"><small>1</small><small>10 · SWEET SPOT</small><small>20</small></div>
      <p class="note" id="meaning"></p><p class="warning" role="alert"></p>
      <nav><button id="cancel">Cancel</button><button id="save" class="red">Save to diary</button></nav></article>`)
    preview=URL.createObjectURL(photo)
    root.querySelector('.shot').src=preview
    const field=root.querySelector('#dish'),rating=root.querySelector('#rating')
    field.value=dish
    rating.value=wings
    rating.oninput=()=>{
      root.querySelector('.score').textContent='🍗 '+rating.value
      root.querySelector('#meaning').textContent=rating.value==10?'Perfect. I’d order it again!':rating.value>10?'Each bite gets a little less enjoyable.':'Below the sweet spot.'
    }
    rating.oninput()
    picker(root,true)
    root.querySelector('#cancel').onclick=gallery
    root.querySelector('#save').onclick=async()=>{
      const controls=root.querySelectorAll('button,input')
      controls.forEach(el=>el.disabled=true)
      root.querySelector('#save').textContent='Saving…'
      try{
        await api('save',{photo,wings:rating.value,dish:field.value.trim()})
        if(current===root)gallery()
      }catch(err){
        warn(root,err.message)
        controls.forEach(el=>el.disabled=false)
        root.querySelector('#save').textContent='Save to diary'
      }
    }
  }
  function detail(row){
    const root=page(`<article class="paper"><img class="shot" alt="Saved meal">
      <p></p><div class="line"><h2 class="caption"></h2><b class="score"></b></div>
      <nav><button id="back">← All photos</button><button class="danger">Delete</button></nav></article>`)
    root.querySelector('.shot').src=row.url
    root.querySelector('p').textContent=date(row.created_at)
    root.querySelector('h2').textContent=row.dish||'Untitled meal'
    root.querySelector('.score').textContent='🍗 '+row.wings
    root.querySelector('#back').onclick=gallery
    root.querySelector('.danger').onclick=async()=>{
      if(!confirm('Permanently delete this photo and rating from your diary on all devices?'))return
      try{await api('delete',{id:row.id});if(current===root)gallery()}catch(err){warn(root,err.message)}
    }
  }
  function gallery(){
    const root=page(`<div class="line account"><h2></h2><button id="out">Sign out</button></div>
      <div class="tools"></div>
      <article class="empty" hidden>
      <svg viewBox="0 0 120 96" aria-hidden="true"><g stroke="#241e1b" stroke-width="4">
      <path fill="#ffcc50" d="M8 26Q8 18 16 18H34L40 8H80L86 18H104Q112 18 112 26V78Q112 86 104 86H16Q8 86 8 78Z"/>
      <circle cx="60" cy="51" r="27" fill="#fffaf0"/><circle cx="60" cy="51" r="18" fill="#e64431"/>
      <circle cx="96" cy="32" r="4" fill="white"/></g><circle cx="54" cy="45" r="5" fill="#fff"/></svg>
      <h2>What’s on your plate?</h2><p>Your first meal photo will appear here.</p></article>
      <nav><h2>All photos</h2><button id="refresh" class="subtle">Refresh</button></nav>
      <div class="roll"></div><button class="wide" id="more" hidden>Show more</button>
      <p class="note">Photos sync to your diary when you tap Save.</p>`)
    root.querySelector('.account h2').textContent='@'+account.user
    root.querySelector('#out').onclick=()=>{api('logout').catch(()=>{});signIn()}
    root.querySelector('#refresh').onclick=gallery
    picker(root)
    const roll=root.querySelector('.roll'),more=root.querySelector('#more')
    async function load(){
      more.disabled=true
      try{
        const {rows}=await api('list',{start:roll.children.length})
        if(current!==root)return
        for(const row of rows){
          const card=document.createElement('button')
          card.innerHTML='<span><img loading="lazy" alt=""><b></b></span><em></em><time></time>'
          card.querySelector('img').src=row.url
          card.querySelector('b').textContent='🍗 '+row.wings
          card.querySelector('em').textContent=row.dish||'Untitled meal'
          card.querySelector('time').textContent=date(row.created_at)
          card.onclick=()=>detail(row)
          roll.append(card)
        }
        root.querySelector('.empty').hidden=roll.children.length>0
        more.hidden=rows.length<24
      }catch(err){warn(root,err.message)}
      finally{more.disabled=false}
    }
    more.onclick=load
    load()
  }
  return {leave,show(){if(account)gallery();else signIn()}}
})()

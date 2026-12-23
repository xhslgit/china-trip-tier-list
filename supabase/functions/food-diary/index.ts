import { createClient } from 'npm:@supabase/supabase-js@2.89.0'

const url = Deno.env.get('SUPABASE_URL')!
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(url, secret, {auth:{persistSession:false,autoRefreshToken:false}})
const bucket = 'wicked-diary-v1'
const files = db.storage.from(bucket)
const headers = {
  'Access-Control-Allow-Origin':'https://xhslgit.github.io',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'content-type, x-diary-session',
  'Cache-Control':'no-store',
}
const reply = (data:unknown,status=200) => Response.json(data,{headers,status})
const error = (message:string,status=400) => reply({error:message},status)
const bytes = (s:string)=>new TextEncoder().encode(s)
const hex = (value:ArrayBuffer)=>Array.from(new Uint8Array(value),x=>x.toString(16).padStart(2,'0')).join('')
const hash = async (value:string)=>hex(await crypto.subtle.digest('SHA-256',bytes(value)))
async function login(data:FormData,registering:boolean){
  const handle=String(data.get('user')??'').trim().toLowerCase()
  const pin=String(data.get('pin')??'')
  if(!/^[a-z0-9_.-]{2,32}$/.test(handle)||!/^\d{4}$/.test(pin))return error('Check username and 4-digit PIN.')
  const token=hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
  const pepper=Deno.env.get('DIARY_PEPPER')
  if(!pepper)throw Error('Missing secret')
  const key=await crypto.subtle.importKey('raw',bytes(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const pin_secret=hex(await crypto.subtle.sign('HMAC',key,bytes(handle+'|'+pin)))
  const result=await db.rpc('diary_login',{handle,pin_secret,registering,session_hash:await hash(token)})
  if(result.error)throw result.error
  switch(result.data){
    case 'ok':return reply({user:handle,token})
    case 'taken':return error('That username is taken. Sign in or choose another.',409)
    case 'busy':return error('Too many new profiles. Try again later.',429)
    case 'locked':return error('Too many attempts. Try again in 15 minutes.',429)
    default:return error('Incorrect username or PIN.')
  }
}

Deno.serve(async request=>{
  if(request.method==='OPTIONS')return new Response(null,{headers})
  if(request.method!=='POST')return error('POST required.',405)
  if(Number(request.headers.get('content-length'))>3300000)return error('Photo too large.',413)
  try{
    const form=await request.formData()
    const action=form.get('action')
    if(action==='signup'||action==='login')return await login(form,action==='signup')
    const raw=request.headers.get('x-diary-session')||''
    if(!/^[a-f0-9]{64}$/.test(raw))return error('Please sign in.',401)
    const token_hash=await hash(raw)
    const sessions=db.from('diary_sessions')
    const session=await sessions.select('owner').eq('token_hash',token_hash).gt('expires',new Date().toISOString()).maybeSingle()
    if(session.error)throw session.error
    if(!session.data)return error('Session expired. Please sign in again.',401)
    const {owner}=session.data
    if(action==='logout'){
      const result=await sessions.delete().eq('token_hash',token_hash)
      if(result.error)throw result.error
      return reply({ok:true})
    }
    const entries=db.from('diary_entries')
    if(action==='list'){
      const start=Number(form.get('start')||0)
      if(!Number.isSafeInteger(start)||start<0)return error('Invalid page.')
      const result=await entries.select('id,dish,wings,created_at').eq('owner',owner)
        .order('created_at',{ascending:false}).order('id').range(start,start+23)
      if(result.error)throw result.error
      const rows=result.data
      if(!rows.length)return reply({rows:[]})
      const links=await files.createSignedUrls(rows.map(row=>owner+'/'+row.id+'.jpg'),1800)
      if(links.error)throw links.error
      return reply({rows:rows.map((row,i)=>({...row,url:links.data[i].signedUrl}))})
    }
    if(action==='save'){
      const photo=form.get('photo'),dish=String(form.get('dish')??'').trim()
      const wings=Number(form.get('wings'))
      if(!Number.isInteger(wings)||wings<1||wings>20||dish.length>80)return error('Invalid rating or name.')
      if(!(photo instanceof File)||photo.size>3000000||photo.type!=='image/jpeg')return error('Choose a smaller photo.')
      const header=new Uint8Array(await photo.slice(0,3).arrayBuffer())
      if(header[0]!==255||header[1]!==216||header[2]!==255)return error('Invalid photo.')
      const count=await entries.select('id',{count:'exact',head:true}).eq('owner',owner)
      if(count.error)throw count.error
      if((count.count??0)>=500)return error('Your diary is full. Delete an entry to make space.')
      const id=crypto.randomUUID(),path=owner+'/'+id+'.jpg'
      const upload=await files.upload(path,photo,{contentType:'image/jpeg',cacheControl:'0'})
      if(upload.error)throw upload.error
      const saved=await entries.insert({id,owner,wings,dish})
      if(saved.error){
        await files.remove([path])
        throw saved.error
      }
      return reply({id})
    }
    if(action==='delete'){
      const id=String(form.get('id'))
      if(!/^[a-f0-9-]{36}$/.test(id))return error('Invalid entry.')
      const found=await entries.select('id').eq('owner',owner).eq('id',id).maybeSingle()
      if(!found.data)return error('Entry unavailable.',404)
      const removed=await files.remove([owner+'/'+id+'.jpg'])
      if(removed.error)throw removed.error
      const result=await entries.delete().eq('owner',owner).eq('id',id)
      if(result.error)throw result.error
      return reply({ok:true})
    }
    return error('Unknown action.')
  }catch{
    return error('Could not reach your diary. Please try again.',503)
  }
})

import { useEffect, useState } from "react";
import { Bot, Globe, Copy, ExternalLink, Eye, Save, Palette, Package, Sparkles } from "lucide-react";
import { supabase } from "./lib/supabase";

type Profile = { business_name:string; logo_url:string; slug:string; isPublished:boolean; brand_color:string; welcome_greeting:string; contact_phone:string };
const blank:Profile={business_name:"",logo_url:"",slug:"",isPublished:false,brand_color:"#176b4b",welcome_greeting:"",contact_phone:""};
const card:React.CSSProperties={background:"#fff",border:"1px solid #e5ece7",borderRadius:15,padding:20,minWidth:0};
const field:React.CSSProperties={display:"block",width:"100%",boxSizing:"border-box",padding:11,border:"1px solid #d7e5dc",borderRadius:9,marginTop:6,font:"inherit"};
const btn:React.CSSProperties={display:"inline-flex",alignItems:"center",gap:8,padding:"11px 14px",borderRadius:9,border:"1px solid #d7e5dc",background:"#fff",color:"#185b3c",fontWeight:700,cursor:"pointer",textDecoration:"none",fontSize:13};
export default function MerchantWebsite({tenantId,onGoSettings}:{tenantId:string;onGoSettings:()=>void}) {
 const [profile,setProfile]=useState<Profile>(blank),[draft,setDraft]=useState<Profile>(blank),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{let live=true;Promise.all([supabase.functions.invoke("xtop-dashboard?action=merchant-profile",{method:"GET"}),supabase.rpc("sabi_get_merchant_marketplace_status",{p_tenant_id:tenantId})]).then(([p,s])=>{if(!live)return;if(p.error||p.data?.error){setError(p.data?.error||p.error?.message||"Could not load website");return;}const status=Array.isArray(s.data)?s.data[0]:s.data;const next={...blank,...p.data,isPublished:status?.is_published===true};setProfile(next);setDraft(next);}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[tenantId]);
 const storeUrl=profile.slug?`https://${profile.slug}.sabibyxtop.com.ng`:"",aiUrl=profile.slug?`https://ai.sabibyxtop.com.ng/?shop=${encodeURIComponent(profile.slug)}`:"";
 async function copy(value:string){if(!value)return;try{await navigator.clipboard.writeText(value);setNotice("Link copied.");}catch{window.prompt("Copy link",value)}}
 async function save(e:React.FormEvent){e.preventDefault();setSaving(true);setError("");setNotice("");const {data,error}=await supabase.functions.invoke("xtop-dashboard?action=merchant-profile",{method:"POST",body:{business_name:draft.business_name,logo_url:draft.logo_url||null,brand_color:draft.brand_color,welcome_greeting:draft.welcome_greeting,contact_phone:draft.contact_phone}});setSaving(false);if(error||data?.error||!data?.success){setError(data?.error||error?.message||"Could not save changes.");return;}const next={...draft,...data};setProfile(v=>({...v,...next}));setDraft(v=>({...v,...next}));setNotice("Saved. Your live storefront has been updated.");}
 if(loading)return <div style={card}>Loading your website editor…</div>;
 return <div style={{display:"grid",gap:16,color:"#183329"}}>
 <section style={{...card,background:"linear-gradient(135deg,#103d2d,#176b4b)",color:"#fff",padding:25}}>
 <small style={{letterSpacing:1.2,fontWeight:800}}>ONE WEBSITE · ONE STOREFRONT</small><h2 style={{margin:"8px 0"}}>{profile.business_name||"Your business website"}</h2><p>Your landing page is your online store. Your products, brand, contact details and AI assistant all belong to this same website.</p><p>{profile.isPublished?"Published":"Not published yet"}</p>
 <div style={{display:"flex",gap:9,flexWrap:"wrap"}}><button style={btn} onClick={()=>copy(storeUrl)} disabled={!storeUrl}><Copy size={15}/>Copy website link</button><a style={btn} href={storeUrl||undefined} target="_blank" rel="noreferrer"><Eye size={15}/>Preview storefront <ExternalLink size={13}/></a></div>
 </section>
 <form onSubmit={save} style={{...card,display:"grid",gap:13}}>
 <h3 style={{margin:0}}>Edit your website</h3><p style={{margin:0,color:"#687970",fontSize:13}}>Changes update the same storefront customers visit.</p>
 {error&&<p role="alert" style={{color:"#b42318"}}>{error}</p>}{notice&&<p role="status" style={{color:"#176b4b"}}>{notice}</p>}
 <label>Business / website name<input required maxLength={80} style={field} value={draft.business_name} onChange={e=>setDraft(v=>({...v,business_name:e.target.value}))}/></label>
 <label>Business logo URL<input style={field} value={draft.logo_url} onChange={e=>setDraft(v=>({...v,logo_url:e.target.value}))} placeholder="Sabi business-logo image URL"/></label>
 <label>Welcome message / landing-page introduction<textarea rows={3} maxLength={500} style={field} value={draft.welcome_greeting} onChange={e=>setDraft(v=>({...v,welcome_greeting:e.target.value}))} placeholder="Introduce your business to customers"/></label>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12}}>
 <label><Palette size={15}/> Brand colour<input type="color" style={{...field,height:44,padding:4}} value={/^#[0-9a-f]{6}$/i.test(draft.brand_color)?draft.brand_color:"#176b4b"} onChange={e=>setDraft(v=>({...v,brand_color:e.target.value}))}/></label>
 <label>Business contact phone<input style={field} maxLength={30} value={draft.contact_phone} onChange={e=>setDraft(v=>({...v,contact_phone:e.target.value}))}/></label>
 </div>
 <button type="submit" disabled={saving} style={{...btn,background:"#176b4b",color:"#fff",borderColor:"#176b4b",justifySelf:"start"}}><Save size={16}/>{saving?"Saving…":"Save website changes"}</button>
 </form>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:14}}>
 <section style={card}><Package color="#176b4b"/><h3>Products on your website</h3><p style={{fontSize:13,color:"#687970"}}>Add products, photos, prices and stock in Products. They appear in this same storefront.</p><button style={btn} onClick={onGoSettings}>Store settings</button></section>
 <section style={card}><Bot color="#176b4b"/><h3>Website AI assistant</h3><p style={{fontSize:13,color:"#687970"}}>Customers can ask about your products and business from your store.</p><a style={btn} href={aiUrl||undefined} target="_blank" rel="noreferrer"><Sparkles size={15}/>Preview AI assistant</a><button style={{...btn,marginLeft:8}} onClick={()=>copy(aiUrl)}><Copy size={14}/>Copy AI link</button></section>
 </div>
 {storeUrl&&<section style={card}><strong>Your website address</strong><p style={{overflowWrap:"anywhere",color:"#176b4b"}}>{storeUrl}</p></section>}
 </div>;
}

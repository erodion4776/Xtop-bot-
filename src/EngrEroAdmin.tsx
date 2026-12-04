import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { BookOpen, CreditCard, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "./lib/supabase";

type Course = { id: string; course_code: string; course_name: string };
type Lesson = { id: string; order: number; title: string };
type Payment = {
  id?: string; amount_ngn?: number; status?: string; reference?: string; paid_at?: string | null;
  metadata?: { student_name?: string; matric_number?: string };
  students?: { name?: string; matric_number?: string; department?: string };
  courses?: { course_code?: string };
};

const panel: CSSProperties = { background:"#fff", border:"1px solid #e5e7eb", borderRadius:14, padding:18, marginBottom:16 };
const field: React.CSSProperties = { width:"100%", minWidth:0, padding:"12px 13px", border:"1px solid #cbd5e1", borderRadius:9, background:"#fff", color:"#172033", font:"inherit" };
const action: React.CSSProperties = { border:0, borderRadius:9, padding:"11px 15px", background:"#145c3b", color:"#fff", fontWeight:700, cursor:"pointer" };

export default function EngrEroAdmin() {
  const [courses,setCourses]=useState<Course[]>([]);
  const [lessons,setLessons]=useState<Lesson[]>([]);
  const [courseId,setCourseId]=useState("");
  const [lessonId,setLessonId]=useState("");
  const [payments,setPayments]=useState<Payment[]>([]);
  const [showPayments,setShowPayments]=useState(false);
  const [preview,setPreview]=useState<any>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  const request=useCallback(async(actionName:string,extra:Record<string,unknown>={})=>{
    const {data,error:invokeError}=await supabase.functions.invoke("engr-ero-portal",{body:{action:actionName,...extra}});
    if(invokeError){
      let message=invokeError.message||"Could not complete the Engr. Ero request.";
      try { const payload=await (invokeError as any).context?.json?.(); if(payload?.error) message=payload.error; } catch {}
      throw new Error(message);
    }
    if(data?.error) throw new Error(data.error);
    return data;
  },[]);

  const loadCourses=useCallback(async()=>{
    setBusy(true);setError("");setNotice("");
    try { const d=await request("admin_courses");setCourses(d.courses||[]);setNotice("Courses loaded."); }
    catch(e){setError(e instanceof Error?e.message:"Could not load courses.");}
    finally{setBusy(false);}
  },[request]);

  useEffect(()=>{void loadCourses();},[loadCourses]);

  async function loadLessons(id:string){
    setCourseId(id);setLessonId("");setLessons([]);setPreview(null);
    if(!id)return;
    setBusy(true);setError("");setNotice("");
    try{const d=await request("admin_lessons",{course_id:id});setLessons(d.lessons||[]);}
    catch(e){setError(e instanceof Error?e.message:"Could not load lectures.");}
    finally{setBusy(false);}
  }

  async function openPreview(){
    if(!courseId||!lessonId)return;
    setBusy(true);setError("");setNotice("");setPreview(null);
    try{const d=await request("admin_preview",{course_id:courseId,lesson_id:lessonId});setPreview(d);setNotice("Lecture preview loaded. Student completion, progress and CBT are not affected.");}
    catch(e){setError(e instanceof Error?e.message:"Could not open lecture preview.");}
    finally{setBusy(false);}
  }

  async function loadPayments(){
    setBusy(true);setError("");setNotice("");
    try{const d=await request("admin_access_payments");setPayments(d.payments||[]);setShowPayments(true);setNotice("Loaded "+(d.payments||[]).length+" access payment record(s).");}
    catch(e){setError(e instanceof Error?e.message:"Could not load access payments.");}
    finally{setBusy(false);}
  }

  const buttonDisabled=busy;
  return <div>
    <section style={panel}>
      <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}>
        <span style={{width:42,height:42,borderRadius:12,display:"grid",placeItems:"center",background:"#e8f4ee",color:"#145c3b"}}><BookOpen size={22}/></span>
        <div><h2 style={{margin:"0 0 3px",fontSize:20}}>Engr. Ero Learning Centre</h2><p style={{margin:0,color:"#64748b",fontSize:13}}>Native Sabi Super Admin workspace · Lecturer administration</p></div>
      </div>
      <div style={{display:"flex",gap:9,alignItems:"flex-start",padding:12,borderRadius:10,background:"#f0f8f3",color:"#28543c",fontSize:13,lineHeight:1.5,marginTop:14}}>
        <ShieldCheck size={18} style={{flexShrink:0,marginTop:1}}/>
        <span>Access is authenticated with your existing Sabi Super Admin session. No separate lecturer login is required. Student registration, restricted-student access and the separate ₦1,000 CBT payment flow are not changed here.</span>
      </div>
    </section>

    {(error||notice)&&<div role="status" style={{...panel,padding:12,marginBottom:14,borderColor:error?"#fecaca":"#bbf7d0",background:error?"#fef2f2":"#f0fdf4",color:error?"#991b1b":"#166534"}}>{error||notice}</div>}

    <section style={panel}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div><h3 style={{margin:"0 0 4px"}}>Course and lecture preview</h3><p style={{margin:0,color:"#64748b",fontSize:13}}>Preview published classroom material without changing student progress.</p></div>
        <button type="button" style={{...action,background:"#eef4f0",color:"#145c3b"}} disabled={buttonDisabled} onClick={()=>void loadCourses()}><RefreshCw size={15} style={{verticalAlign:"middle",marginRight:6}}/>Refresh</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,230px),1fr))",gap:12,marginTop:16}}>
        <label style={{fontSize:13,fontWeight:700}}>Select course
          <select value={courseId} onChange={e=>void loadLessons(e.target.value)} style={{...field,display:"block",marginTop:7}}><option value="">Choose a course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.course_code} — {c.course_name}</option>)}</select>
        </label>
        <label style={{fontSize:13,fontWeight:700}}>Select lecture
          <select value={lessonId} onChange={e=>{setLessonId(e.target.value);setPreview(null);}} disabled={!courseId||busy} style={{...field,display:"block",marginTop:7}}><option value="">Choose a lecture</option>{lessons.map(l=><option key={l.id} value={l.id}>{l.order}. {l.title}</option>)}</select>
        </label>
      </div>
      <button type="button" style={{...action,marginTop:8,opacity:!courseId||!lessonId||busy ? .55 : 1}} disabled={!courseId||!lessonId||busy} onClick={()=>void openPreview()}>{busy?"Please wait…":"Preview lecture"}</button>
    </section>

    <section style={panel}>
      <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:6}}><CreditCard size={20} color="#145c3b"/><h3 style={{margin:0}}>One-time classroom access payments</h3></div>
      <p style={{margin:"4px 0 12px",color:"#64748b",fontSize:13}}>Read-only payment records for restricted 400-level ELA401 students and their ₦2,000 classroom access fee. Verified payments update access through the existing backend.</p>
      <button type="button" style={action} disabled={buttonDisabled} onClick={()=>void loadPayments()}>{busy?"Loading…":"View access payment records"}</button>
      {showPayments&&<div style={{overflowX:"auto",marginTop:14}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,minWidth:760}}>
          <thead><tr>{["Student","Matric no.","Department","Course","Amount","Status","Reference","Paid at"].map(h=><th key={h} style={{textAlign:"left",padding:9,borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
          <tbody>{payments.map((p,i)=><tr key={p.id||p.reference||i}>{[
            p.students?.name||p.metadata?.student_name||"—",p.students?.matric_number||p.metadata?.matric_number||"—",p.students?.department||"—",p.courses?.course_code||"ELA401","₦"+Number(p.amount_ngn||0).toLocaleString("en-NG"),p.status||"—",p.reference||"—",p.paid_at?new Date(p.paid_at).toLocaleString():"—"
          ].map((v,j)=><td key={j} style={{padding:9,borderBottom:"1px solid #eef2f7",whiteSpace:"nowrap"}}>{v}</td>)}</tr>)}</tbody>
        </table>
        {!payments.length&&<p style={{color:"#64748b"}}>No access payment records yet.</p>}
      </div>}
    </section>

    {preview&&<section style={panel}>
      <div style={{color:"#64748b",fontSize:12}}>{preview.course?.course_code||""} · Lecture {preview.order} of {preview.total}</div>
      <h3 style={{margin:"7px 0"}}>{preview.lesson?.title||"Lecture preview"}</h3>
      {preview.lesson?.duration&&<p style={{color:"#64748b",fontSize:13}}>{preview.lesson.duration}</p>}
      {preview.presentation_html?<iframe title="Lecture presentation preview" sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer" srcDoc={preview.presentation_html} style={{width:"100%",height:"70vh",minHeight:480,border:"1px solid #dce5df",borderRadius:12,background:"#fff"}}/>:<>
        {preview.lesson?.objectives&&<p>{preview.lesson.objectives}</p>}
        {(preview.sections||[]).map((s:any,i:number)=><div key={s.id||i} style={{padding:"14px 0",borderTop:"1px solid #e5e7eb"}}><h4 style={{margin:"0 0 8px"}}>{s.title}</h4><div style={{whiteSpace:"pre-wrap",lineHeight:1.7}}>{s.content}</div></div>)}
        {(preview.media||[]).map((m:any,i:number)=><div key={m.id||i} style={{padding:"12px 0",borderTop:"1px solid #e5e7eb"}}>{m.file_url&&<img src={m.file_url} alt="" style={{maxWidth:"100%",borderRadius:10}}/>}<p>{m.caption||m.description||""}</p></div>)}
      </>}
      <p style={{fontSize:12,color:"#64748b",marginBottom:0}}>Preview mode: lesson completion, student progress and CBT are disabled.</p>
    </section>}
  </div>;
}

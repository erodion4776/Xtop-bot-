import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
async function sendTextMessage(to: string, body: string): Promise<string | null> {
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  if (!accessToken || !phoneNumberId) return null;
  try {
    const result = await fetch("https://graph.facebook.com/v21.0/" + encodeURIComponent(phoneNumberId) + "/messages", {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to,
        type: "text", text: { preview_url: false, body } }),
    });
    if (!result.ok) return null;
    const data = await result.json();
    return data?.messages?.[0]?.id || null;
  } catch { return null; }
}

// All student access is mediated by short-lived, hashed, WhatsApp-verified tokens.\n// The browser receives neither service credentials nor CBT answer keys.\n// Session deadlines are enforced by the database timestamp, never the client clock.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!supabaseUrl || !serviceKey) throw new Error("Missing Supabase service configuration");
const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function randomSecret(bytes = 32): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of raw) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function normalPhone(value: unknown): string {
  return String(value || "").replace(/\D/g, "");
}
function safeQuestion(question: any) {
  return {
    id: String(question.id),
    question: String(question.question || ""),
    option_a: String(question.option_a || ""),
    option_b: String(question.option_b || ""),
    option_c: String(question.option_c || ""),
    option_d: String(question.option_d || ""),
    marks: Number(question.marks || 1),
  };
}
async function loadLessons(courseId: string) {
  const { data: modules, error: moduleError } = await sb.from("course_modules")
    .select("id,title,module_order").eq("course_id", courseId).eq("status", "ACTIVE")
    .order("module_order", { ascending: true });
  if (moduleError) throw moduleError;
  const playlist: any[] = [];
  for (const module of modules || []) {
    const { data: slides, error } = await sb.from("module_slides").select("*")
      .eq("module_id", module.id).eq("status", "ACTIVE").eq("is_draft", false)
      .order("order_index", { ascending: true });
    if (error) throw error;
    for (const slide of slides || []) playlist.push({ ...slide, moduleTitle: module.title, moduleOrder: module.module_order });
  }
  return playlist;
}
async function requireSession(body: any) {
  const sessionToken = String(body.session_token || "");
  const deviceId = String(body.device_id || "");
  if (sessionToken.length < 30 || deviceId.length < 12) throw new Error("This browser session is not valid. Reopen the Engr. Ero classroom on this device.");
  const [sessionHash, deviceHash] = await Promise.all([hash(sessionToken), hash(deviceId)]);
  const { data, error } = await sb.from("engr_ero_portal_sessions").select("*")
    .eq("session_token_hash", sessionHash).eq("device_hash", deviceHash).maybeSingle();
  let isEla401Classroom = data?.payload_json?.course_mode === "ELA401_MTM_CLASSROOM";
  // Older ELA401 links may have the course recorded without the classroom-mode
  // marker. Verify the actual course before allowing a completed session to
  // reload its lecture; never infer access from the browser request alone.
  if (!isEla401Classroom && data?.purpose === "LESSON" && body.action === "lesson" && data.course_id) {
    const { data: course } = await sb.from("courses").select("course_code").eq("id", data.course_id).maybeSingle();
    isEla401Classroom = String(course?.course_code || "").toUpperCase() === "ELA401";
  }
  const completedLessonReadAllowed = isEla401Classroom && body.action === "lesson";
  if (error || !data) throw new Error("Your secure classroom session has expired or is not valid. Reopen the Engr. Ero classroom on this device.");
  if (data.purpose === "EXAM" && data.student_id && data.course_id) {
    const [{ data: examEnrollment, error: examEnrollmentError }, { data: examAccess, error: examAccessError }] = await Promise.all([
      sb.from("student_courses").select("status").eq("student_id", data.student_id).eq("course_id", data.course_id).maybeSingle(),
      sb.from("student_course_access").select("access_status").eq("student_id", data.student_id).eq("course_id", data.course_id).maybeSingle(),
    ]);
    if (examEnrollmentError || examAccessError) throw examEnrollmentError || examAccessError;
    const enrollmentStatus = String(examEnrollment?.status || "").toUpperCase();
    const accessStatus = String(examAccess?.access_status || "").toUpperCase();
    if (!examEnrollment || enrollmentStatus === "SUSPENDED" || enrollmentStatus === "BLOCKED" ||
        accessStatus === "BLOCKED" || accessStatus === "SUSPENDED") {
      throw new Error("Your classroom and CBT access has been blocked by the Learning Centre. Contact the administrator.");
    }
  }
  if (data.completed_at && data.purpose !== "EXAM" && !["save_mtm_simulation","web_create_cbt_payment","web_verify_cbt_payment"].includes(String(body.action || "")) && !completedLessonReadAllowed) {
    throw new Error("Your secure classroom session has already been completed. Contact the Learning Centre if you need assistance.");
  }

  // For web lesson sessions, student_courses is the source of truth for the
  // 48-hour classroom window. Older browser sessions may carry an earlier
  // expires_at value from before the enrolment timer was synchronized.
  // Reconcile that stale session deadline against the student's own course row.
  if (data.purpose === "LESSON" && data.student_id && data.course_id) {
    const { data: enrollment, error: enrollmentError } = await sb.from("student_courses")
      .select("id,status,web_access_started_at,web_access_expires_at")
      .eq("student_id", data.student_id).eq("course_id", data.course_id).maybeSingle();
    if (enrollmentError) throw enrollmentError;
    const isAccessPaymentAction = ["web_create_access_payment", "web_verify_access_payment"].includes(String(body.action || ""));
    if (!enrollment || (String(enrollment.status || "").toUpperCase() !== "ACTIVE" && !isAccessPaymentAction)) {
      throw new Error("Your course registration is not active. Contact the Learning Centre.");
    }
    if (enrollment && String(enrollment.status || "").toUpperCase() !== "ACTIVE" && isAccessPaymentAction) {
      const [{ data: courseForPayment }, { data: blockedAccess }] = await Promise.all([
        sb.from("courses").select("course_code").eq("id", data.course_id).maybeSingle(),
        sb.from("student_course_access").select("access_status").eq("student_id", data.student_id).eq("course_id", data.course_id).maybeSingle()
      ]);
      if (String(courseForPayment?.course_code || "").toUpperCase() !== "ELA401" ||
        String(blockedAccess?.access_status || "").toUpperCase() !== "BLOCKED") {
        throw new Error("Only students specifically blocked from ELA401 can use the one-time classroom access payment.");
      }
    }

    if (enrollment.web_access_started_at) {
      const authoritativeExpiry = enrollment.web_access_expires_at ||
        new Date(new Date(enrollment.web_access_started_at).getTime() + 48 * 60 * 60_000).toISOString();
      if (new Date(authoritativeExpiry).getTime() <= Date.now()) {
        throw new Error("Your 48-hour classroom access has expired. Your records remain saved.");
      }
      if (data.expires_at !== authoritativeExpiry || data.started_at !== enrollment.web_access_started_at) {
        const { error: syncError } = await sb.from("engr_ero_portal_sessions").update({
          started_at: enrollment.web_access_started_at,
          expires_at: authoritativeExpiry
        }).eq("id", data.id);
        if (syncError) throw syncError;
        data.started_at = enrollment.web_access_started_at;
        data.expires_at = authoritativeExpiry;
      }
    } else {
      // An unstarted registration has no 48-hour lecture deadline yet.
      // Refresh only the temporary browser-session lease; do not start the
      // student's 48-hour clock until the first lesson request.
      if (new Date(data.expires_at).getTime() <= Date.now()) {
        const refreshedExpiry = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
        const { error: refreshError } = await sb.from("engr_ero_portal_sessions")
          .update({ started_at: null, expires_at: refreshedExpiry }).eq("id", data.id);
        if (refreshError) throw refreshError;
        data.started_at = null;
        data.expires_at = refreshedExpiry;
      }
    }
  } else if (new Date(data.expires_at).getTime() <= Date.now() && !(data.purpose === "EXAM" && data.attempt_id)) {
    throw new Error("Your secure classroom session has expired. Reopen the classroom or contact the Learning Centre.");
  }
  return data;
}
async function finishExam(session: any, attempt: any) {
  if (attempt.submitted_at) return attempt;
  const questions = Array.isArray(session.payload_json?.questions) ? session.payload_json.questions : [];
  const totalMarks = questions.reduce((sum: number, q: any) => sum + Number(q.marks || 1), 0) || questions.length || 1;
  const score = Number(attempt.score || 0);
  const percentage = Math.max(0, Math.min(100, Math.round((score / totalMarks) * 100)));
  const submittedAt = new Date().toISOString();
  const { data: updated, error } = await sb.from("exam_attempts").update({
    score, percentage, pass_status: percentage >= 50 ? "PASS" : "FAIL",
    submitted_at: submittedAt,
    answers_json: Array.isArray(attempt.answers_json) ? attempt.answers_json : [],
    current_question_index: Number(attempt.current_question_index || 0),
  }).eq("id", attempt.id).is("submitted_at", null).select("*").maybeSingle();
  if (error) throw error;
  if (!updated) {
    const { data: latest } = await sb.from("exam_attempts").select("*").eq("id", attempt.id).maybeSingle();
    if (latest?.submitted_at) return latest;
    throw new Error("The exam could not be finalized. Please retry.");
  }
  const finalAttempt = updated;
  await sb.from("results").upsert({
    student_id: session.student_id, course_id: session.course_id,
    cbt_score: percentage, total_score: percentage, percentage,
    status: "RELEASED", released_at: submittedAt,
  });
  await sb.from("engr_ero_portal_sessions").update({ completed_at: submittedAt }).eq("id", session.id);
  if (session.conversation_id) {
    await sb.from("conversations").update({ current_module: "LEARNING", current_state: "COURSE_MENU" })
      .eq("id", session.conversation_id);
  }
  const [{ data: student }, { data: course }] = await Promise.all([
    sb.from("students").select("phone").eq("id", session.student_id).maybeSingle(),
    sb.from("courses").select("course_code,course_name").eq("id", session.course_id).maybeSingle(),
  ]);
  if (student?.phone && session.payload_json?.source !== "WEB_CHAT") {
    await sendTextMessage(student.phone,
      `🏁 *CBT EXAM COMPLETED*\n\nCourse: *${course?.course_code || "CBT"} — ${course?.course_name || ""}*\nScore: *${score}/${questions.length || attempt.total_questions || 50}*\nPercentage: *${percentage}%*\nResult: *${percentage >= 50 ? "PASSED" : "FAILED"}*\n\nYour result has been saved by Engr. Ero Learning Centre.`);
  }
  return finalAttempt;
}
function currentExamQuestion(session: any, attempt: any) {
  const questions = Array.isArray(session.payload_json?.questions) ? session.payload_json.questions : [];
  const index = Number(attempt.current_question_index || 0);
  if (attempt.submitted_at || index >= questions.length) return { completed: true, score: attempt.score, percentage: attempt.percentage, pass_status: attempt.pass_status };
  return { completed: false, index, total: questions.length, question: safeQuestion(questions[index]), expires_at: attempt.end_time || session.expires_at };
}


const ADMIN_EMAIL = "eroeliza1234@gmail.com";
async function requireAdmin(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new Error("Admin sign-in is required.");
  const { data, error } = await sb.auth.getUser(match[1]);
  const superAdminIds = (Deno.env.get("SUPER_ADMIN_USER_IDS") || "").split(",").map((id) => id.trim()).filter(Boolean);
  const isLecturer = String(data?.user?.email || "").toLowerCase() === ADMIN_EMAIL;
  const isSuperAdmin = Boolean(data?.user?.id && superAdminIds.includes(data.user.id));
  if (error || !data?.user || (!isLecturer && !isSuperAdmin)) {
    throw new Error("This account is not authorized to manage Engr. Ero Learning Centre.");
  }
  return data.user;
}
async function writeAdminAudit(user: any, action: string, entity: string, entityId: string, metadata: any = {}) {
  const { error } = await sb.from("audit_logs").insert({
    admin_user: String(user?.email || user?.id || "Sabi Super Admin"),
    action, entity, entity_id: entityId, metadata,
  });
  if (error) console.error("Engr Ero audit log failed:", error.message);
}
async function adminPreview(action: string, body: any, user: any) {
  if (action === "admin_access_payments") {
    const { data, error } = await sb.from("engr_ero_access_payments")
      .select("id,student_id,course_id,amount_ngn,reference,status,paid_at,created_at,paystack_transaction_id,metadata,students(name,matric_number,department,level),courses(course_code)")
      .order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    return response({ payments: data || [] });
  }
  if (action === "admin_courses") {
    const { data, error } = await sb.from("courses")
      .select("id,course_code,course_name,status,level,department").order("course_code", { ascending: true });
    if (error) throw error;
    return response({ courses: data || [] });
  }
  if (action === "admin_students") {
    const [{ data: students, error: studentError }, { data: courses, error: courseError }] = await Promise.all([
      sb.from("students").select("id,name,first_name,last_name,matric_number,phone,email,department,level,serial_number,status,registration_date,created_at,updated_at")
        .order("created_at", { ascending: false }).limit(1000),
      sb.from("courses").select("id,course_code,course_name").order("course_code"),
    ]);
    if (studentError || courseError) throw studentError || courseError;
    const ids = (students || []).map((s: any) => s.id);
    if (!ids.length) return response({ students: [], courses: courses || [] });
    const [{ data: enrollments, error: enrollmentError }, { data: access, error: accessError }] = await Promise.all([
      sb.from("student_courses").select("id,student_id,course_id,status,progress,started_at,completed_at,web_access_started_at,web_access_expires_at").in("student_id", ids),
      sb.from("student_course_access").select("id,student_id,course_id,access_status,granted_at,expires_at,granted_by").in("student_id", ids),
    ]);
    if (enrollmentError || accessError) throw enrollmentError || accessError;
    const rows = (students || []).map((s: any) => ({
      ...s,
      enrollments: (enrollments || []).filter((e: any) => e.student_id === s.id),
      course_access: (access || []).filter((a: any) => a.student_id === s.id),
    }));
    return response({ students: rows, courses: courses || [] });
  }
  if (action === "admin_student_detail") {
    const studentId = String(body.student_id || "");
    if (!studentId) return response({ error: "Student is required." }, 400);
    const [{ data: student, error: studentError }, { data: enrollments, error: enrollmentError },
      { data: access, error: accessError }, { data: attempts, error: attemptError },
      { data: cbtPayments, error: cbtError }, { data: accessPayments, error: accessPaymentError },
      { data: videos, error: videoError }, { data: attendance, error: attendanceError },
      { data: sessions, error: sessionError }] = await Promise.all([
      sb.from("students").select("*").eq("id", studentId).maybeSingle(),
      sb.from("student_courses").select("*,courses(course_code,course_name)").eq("student_id", studentId),
      sb.from("student_course_access").select("*,courses(course_code,course_name)").eq("student_id", studentId),
      sb.from("exam_attempts").select("id,course_id,score,total_questions,total_marks,percentage,passed,pass_status,started_at,submitted_at,created_at,is_locked,exam_id")
        .eq("student_id", studentId).order("created_at", { ascending: false }).limit(100),
      sb.from("payment_transactions").select("id,course_id,amount,status,reference,created_at,updated_at")
        .eq("student_id", studentId).order("created_at", { ascending: false }).limit(100),
      sb.from("engr_ero_access_payments").select("id,course_id,amount_ngn,status,reference,paid_at,created_at")
        .eq("student_id", studentId).order("created_at", { ascending: false }).limit(100),
      sb.from("engr_ero_video_progress").select("id,course_id,lesson_id,position_seconds,duration_seconds,progress_percent,started_at,last_watched_at,completed_at")
        .eq("student_id", studentId).order("last_watched_at", { ascending: false }).limit(200),
      sb.from("attendance").select("id,course_id,attendance_date,session_date,session_label,status,recorded_at")
        .eq("student_id", studentId).order("session_date", { ascending: false }).limit(100),
      sb.from("engr_ero_portal_sessions").select("id,course_id,purpose,lesson_order,payload_json,started_at,expires_at,completed_at,created_at,attempt_id")
        .eq("student_id", studentId).order("created_at", { ascending: false }).limit(100),
    ]);
    const err = studentError || enrollmentError || accessError || attemptError || cbtError || accessPaymentError || videoError || attendanceError || sessionError;
    if (err) throw err;
    if (!student) return response({ error: "Student not found." }, 404);
    const courseIds = [...new Set([...(enrollments || []).map((x: any) => x.course_id), ...(attempts || []).map((x: any) => x.course_id), ...(cbtPayments || []).map((x: any) => x.course_id), ...(accessPayments || []).map((x: any) => x.course_id), ...(videos || []).map((x: any) => x.course_id), ...(attendance || []).map((x: any) => x.course_id), ...(sessions || []).map((x: any) => x.course_id)].filter(Boolean))];
    const slideIds = [...new Set((videos || []).map((x: any) => x.lesson_id).filter(Boolean))];
    const [{ data: courses, error: coursesError }, { data: slides, error: slidesError }] = await Promise.all([
      courseIds.length ? sb.from("courses").select("id,course_code,course_name").in("id", courseIds) : Promise.resolve({ data: [], error: null }),
      slideIds.length ? sb.from("module_slides").select("id,title,module_id,order_index").in("id", slideIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (coursesError || slidesError) throw coursesError || slidesError;
    const courseMap = new Map((courses || []).map((c: any) => [c.id, c]));
    const slideMap = new Map((slides || []).map((x: any) => [x.id, x]));
    return response({
      student,
      enrollments: (enrollments || []).map((e: any) => ({ ...e, course: courseMap.get(e.course_id) || e.courses || null })),
      access: (access || []).map((a: any) => ({ ...a, course: courseMap.get(a.course_id) || a.courses || null })),
      attempts: (attempts || []).map((a: any) => ({ ...a, course: courseMap.get(a.course_id) || null })),
      cbt_payments: (cbtPayments || []).map((p: any) => ({ ...p, course: courseMap.get(p.course_id) || null })),
      classroom_access_payments: (accessPayments || []).map((p: any) => ({ ...p, course: courseMap.get(p.course_id) || null })),
      video_progress: (videos || []).map((v: any) => ({ ...v, lesson: slideMap.get(v.lesson_id) || null })),
      attendance: (attendance || []).map((a: any) => ({ ...a, course: courseMap.get(a.course_id) || null })),
      sessions: (sessions || []).map((x: any) => ({ ...x, course: courseMap.get(x.course_id) || null })),
    });
  }
  if (action === "admin_results") {
    const [{ data: attempts, error: attemptError }, { data: cbtPayments, error: paymentError },
      { data: accessPayments, error: accessPaymentError }] = await Promise.all([
      sb.from("exam_attempts").select("id,student_id,course_id,score,total_questions,total_marks,percentage,passed,pass_status,started_at,submitted_at,created_at,is_locked")
        .order("created_at", { ascending: false }).limit(500),
      sb.from("payment_transactions").select("id,student_id,course_id,amount,status,reference,created_at,updated_at")
        .eq("amount", 1000).order("created_at", { ascending: false }).limit(500),
      sb.from("engr_ero_access_payments").select("id,student_id,course_id,amount_ngn,status,reference,paid_at,created_at")
        .order("created_at", { ascending: false }).limit(500),
    ]);
    if (attemptError || paymentError || accessPaymentError) throw attemptError || paymentError || accessPaymentError;
    const ids = [...new Set([...(attempts || []).map((x: any) => x.student_id), ...(cbtPayments || []).map((x: any) => x.student_id), ...(accessPayments || []).map((x: any) => x.student_id)].filter(Boolean))];
    const [{ data: students, error: studentError }, { data: courses, error: courseError }] = await Promise.all([
      ids.length ? sb.from("students").select("id,name,matric_number,department,level").in("id", ids) : Promise.resolve({ data: [], error: null }),
      sb.from("courses").select("id,course_code,course_name"),
    ]);
    if (studentError || courseError) throw studentError || courseError;
    const sm = new Map((students || []).map((s: any) => [s.id, s]));
    const cm = new Map((courses || []).map((c: any) => [c.id, c]));
    return response({
      attempts: (attempts || []).map((x: any) => ({ ...x, student: sm.get(x.student_id) || null, course: cm.get(x.course_id) || null })),
      cbt_payments: (cbtPayments || []).map((x: any) => ({ ...x, student: sm.get(x.student_id) || null, course: cm.get(x.course_id) || null })),
      classroom_access_payments: (accessPayments || []).map((x: any) => ({ ...x, student: sm.get(x.student_id) || null, course: cm.get(x.course_id) || null })),
    });
  }
  if (action === "admin_bulk_access") {
    const courseId = String(body.course_id || "");
    const ids = Array.isArray(body.student_ids) ? [...new Set(body.student_ids.map((x: any) => String(x)).filter(Boolean))].slice(0, 200) : [];
    const mode = String(body.mode || "").toUpperCase();
    if (!courseId || !ids.length || !["BLOCK", "UNBLOCK"].includes(mode)) return response({ error: "Choose a course, at least one student and a valid access action." }, 400);
    const [{ data: course, error: courseError }, { data: enrollments, error: enrollmentError }] = await Promise.all([
      sb.from("courses").select("id,course_code").eq("id", courseId).maybeSingle(),
      sb.from("student_courses").select("id,student_id,status,completed_at").eq("course_id", courseId).in("student_id", ids),
    ]);
    if (courseError || enrollmentError) throw courseError || enrollmentError;
    if (!course) return response({ error: "Course not found." }, 404);
    const eligible = (enrollments || []).map((e: any) => e.student_id);
    if (!eligible.length) return response({ error: "None of the selected students are enrolled in this course." }, 400);
    const now = new Date().toISOString();
    const nextAccessStatus = mode === "BLOCK" ? "BLOCKED" : "ACTIVE";
    if (mode === "BLOCK") {
      const { error: updateEnrollmentError } = await sb.from("student_courses").update({ status: "SUSPENDED" })
        .eq("course_id", courseId).in("student_id", eligible);
      if (updateEnrollmentError) throw updateEnrollmentError;
    } else {
      const restoreRows = (enrollments || []).filter((e: any) => String(e.status).toUpperCase() === "SUSPENDED");
      for (const enrollment of restoreRows) {
        const restoredStatus = enrollment.completed_at ? "COMPLETED" : "ACTIVE";
        const { error: restoreError } = await sb.from("student_courses").update({ status: restoredStatus }).eq("id", enrollment.id);
        if (restoreError) throw restoreError;
      }
    }
    const { data: existingAccess, error: accessReadError } = await sb.from("student_course_access")
      .select("id,student_id,access_status").eq("course_id", courseId).in("student_id", eligible);
    if (accessReadError) throw accessReadError;
    const existingIds = new Set((existingAccess || []).map((x: any) => x.student_id));
    const { error: accessUpdateError } = await sb.from("student_course_access").update({
      access_status: nextAccessStatus, granted_by: mode === "BLOCK" ? "ADMIN_BLOCK" : "ADMIN_UNBLOCK",
      ...(mode === "UNBLOCK" ? { granted_at: now } : {}), updated_at: now,
    }).eq("course_id", courseId).in("student_id", eligible);
    if (accessUpdateError) throw accessUpdateError;
    const missing = eligible.filter((id: string) => !existingIds.has(id));
    if (missing.length) {
      const { error: insertError } = await sb.from("student_course_access").insert(missing.map((student_id: string) => ({
        student_id, course_id: courseId, access_status: nextAccessStatus,
        granted_by: mode === "BLOCK" ? "ADMIN_BLOCK" : "ADMIN_UNBLOCK",
        granted_at: mode === "UNBLOCK" ? now : null, updated_at: now,
      })));
      if (insertError) throw insertError;
    }
    await writeAdminAudit(user, mode === "BLOCK" ? "ENGR_ERO_BATCH_BLOCK" : "ENGR_ERO_BATCH_UNBLOCK",
      "student_course", courseId, { course_code: course.course_code, selected_count: ids.length, affected_count: eligible.length, student_ids: eligible });
    return response({ success: true, affected: eligible.length, skipped: ids.length - eligible.length, mode, course_code: course.course_code });
  }
  if (action === "admin_update_student") {
    const studentId = String(body.student_id || "");
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const matric = String(body.matric_number || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
    const department = String(body.department || "").trim().slice(0, 120);
    const level = String(body.level || "").trim().slice(0, 10);
    const phone = String(body.phone || "").trim().slice(0, 30);
    const serial = String(body.serial_number || "").trim().slice(0, 40);
    if (!studentId || name.length < 3 || matric.length < 4) return response({ error: "Enter a valid student name and matriculation number." }, 400);
    const { data: before, error: readError } = await sb.from("students").select("*").eq("id", studentId).maybeSingle();
    if (readError) throw readError;
    if (!before) return response({ error: "Student not found." }, 404);
    const { data: updated, error } = await sb.from("students").update({
      name, first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "),
      matric_number: matric, department, level, phone, serial_number: serial, updated_at: new Date().toISOString(),
    }).eq("id", studentId).select("*").single();
    if (error) throw error;
    await writeAdminAudit(user, "ENGR_ERO_STUDENT_CORRECTED", "student", studentId, {
      before: { name: before.name, matric_number: before.matric_number, department: before.department, level: before.level, phone: before.phone, serial_number: before.serial_number },
      after: { name, matric_number: matric, department, level, phone, serial_number: serial },
    });
    return response({ success: true, student: updated });
  }
  if (action === "admin_update_score") {
    const attemptId = String(body.attempt_id || "");
    const score = Number(body.score);
    const totalMarks = Number(body.total_marks);
    if (!attemptId || !Number.isInteger(score) || !Number.isInteger(totalMarks) || totalMarks <= 0 || score < 0 || score > totalMarks) {
      return response({ error: "Enter a valid score within the total marks." }, 400);
    }
    const { data: before, error: readError } = await sb.from("exam_attempts").select("*").eq("id", attemptId).maybeSingle();
    if (readError) throw readError;
    if (!before) return response({ error: "CBT attempt not found." }, 404);
    if (!before.submitted_at) return response({ error: "Only submitted CBT attempts can have their score corrected." }, 409);
    const percentage = Math.round((score / totalMarks) * 10000) / 100;
    const passStatus = percentage >= 50 ? "PASS" : "FAIL";
    const { data: updated, error } = await sb.from("exam_attempts").update({
      score: Math.round(score), total_marks: Math.round(totalMarks), percentage,
      pass_status: passStatus, passed: percentage >= 50,
    }).eq("id", attemptId).select("*").single();
    if (error) throw error;
    await writeAdminAudit(user, "ENGR_ERO_CBT_SCORE_CORRECTED", "exam_attempt", attemptId, {
      student_id: before.student_id, course_id: before.course_id,
      before: { score: before.score, total_marks: before.total_marks, percentage: before.percentage, pass_status: before.pass_status },
      after: { score: updated.score, total_marks: updated.total_marks, percentage: updated.percentage, pass_status: updated.pass_status },
    });
    return response({ success: true, attempt: updated });
  }
  if (action === "admin_activity") {
    const { data, error } = await sb.from("audit_logs").select("id,admin_user,action,entity,entity_id,metadata,created_at")
      .ilike("action", "ENGR_ERO_%").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return response({ activity: data || [] });
  }
  if (action === "admin_lessons") {
    const courseId = String(body.course_id || "");
    if (!courseId) return response({ error: "Select a course." }, 400);
    const lessons = await loadLessons(courseId);
    return response({ lessons: lessons.map((item, index) => ({
      id: item.id, title: item.title, order: index + 1,
      module_title: item.moduleTitle, duration: item.duration,
    })) });
  }
  if (action === "admin_preview") {
    const courseId = String(body.course_id || "");
    const lessonId = String(body.lesson_id || "");
    if (!courseId || !lessonId) return response({ error: "Select a lecture to preview." }, 400);
    const lessons = await loadLessons(courseId);
    const order = lessons.findIndex((item) => String(item.id) === lessonId);
    if (order < 0) return response({ error: "Lecture not found in this course." }, 404);
    const lesson = lessons[order];
    const [{ data: sections, error: sectionError }, { data: media, error: mediaError },
      { data: course, error: courseError }, { data: presentation, error: presentationError }] = await Promise.all([
      sb.from("lesson_sections").select("id,title,content,order_index").eq("lesson_id", lesson.id).order("order_index", { ascending: true }),
      sb.from("lesson_media").select("id,file_url,caption,description,order_index").eq("lesson_id", lesson.id).order("order_index", { ascending: true }),
      sb.from("courses").select("course_code,course_name").eq("id", courseId).maybeSingle(),
      sb.from("engr_ero_lecture_presentations").select("title,html_content").eq("lesson_id", lesson.id).maybeSingle(),
    ]);
    if (sectionError || mediaError || courseError || presentationError) throw sectionError || mediaError || courseError || presentationError;
    return response({
      course, order: order + 1, total: lessons.length,
      lesson: { id: lesson.id, title: presentation?.title || lesson.title,
        objectives: lesson.objectives, duration: presentation ? "70 minutes" : lesson.duration,
        image_url: lesson.image_url, module_title: lesson.moduleTitle },
      sections: sections || [], media: media || [],
      ...(presentation ? { presentation_html: presentation.html_content } : {}),
      preview_only: true,
    });
  }
  return response({ error: "Unsupported admin action." }, 400);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "POST required" }, 405);
  // Origin is not an authentication boundary. Admin actions validate the Supabase
  // access token and authorized user in requireAdmin(); student actions validate
  // their short-lived, device-bound portal session. CORS is handled separately.
  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action.startsWith("admin_")) {
      const adminUser = await requireAdmin(req);
      return await adminPreview(action, body, adminUser);
    }

    if (action === "sweep_expired_exams") {
      const cronSecret = Deno.env.get("ENGR_ERO_CRON_SECRET") || "";
      if (!cronSecret || req.headers.get("x-portal-cron-secret") !== cronSecret) {
        return response({ error: "Not authorized." }, 401);
      }
      const now = new Date().toISOString();
      const { data: expiredAttempts, error: expiredError } = await sb.from("exam_attempts")
        .select("*").is("submitted_at", null).not("started_at", "is", null)
        .lte("end_time", now).order("end_time", { ascending: true }).limit(100);
      if (expiredError) throw expiredError;
      let submitted = 0;
      for (const attempt of expiredAttempts || []) {
        const { data: session } = await sb.from("engr_ero_portal_sessions").select("*")
          .eq("attempt_id", attempt.id).eq("purpose", "EXAM").maybeSingle();
        if (!session || session.completed_at) continue;
        await finishExam(session, attempt);
        submitted += 1;
      }
      return response({ success: true, submitted, checked_at: now });
    }

    if (action === "web_register") {
      const name = String(body.name || "").trim().replace(/\\s+/g, " ").slice(0, 120);
      const matric = String(body.matric_number || "").trim().toUpperCase().replace(/\\s+/g, "");
      let phone = normalPhone(body.phone);
      if (phone.startsWith("0") && phone.length === 11) phone = "234" + phone.slice(1);
      if (phone.startsWith("2340") && phone.length === 14) phone = "234" + phone.slice(4);
      const level = String(body.level || "").replace(/\\D/g, "");
      const department = String(body.department || "Production Engineering").trim().slice(0, 120);
      const serialNumber = String(body.serial_number || "").trim().slice(0, 40);
      const deviceId = String(body.device_id || "");
      if (!["300", "400"].includes(level)) {
        return response({ error: "Please select either 300 Level or 400 Level." }, 400);
      }
      if (name.length < 3 || matric.length < 4 || phone.length < 10 || deviceId.length < 12 || serialNumber.length < 1) {
        return response({ error: "Enter your full name, matriculation number, valid phone number and class serial number." }, 400);
      }
      const courseCode = level === "400" ? "ELA401" : "ELA301";
      const { data: course, error: courseError } = await sb.from("courses").select("id,course_code,course_name,status")
        .eq("course_code", courseCode).eq("is_archived", false).maybeSingle();
      if (courseError || !course || !["ACTIVE","OPEN"].includes(String(course.status).toUpperCase())) {
        return response({ error: courseError?.message || courseCode + " is not currently open for registration." }, 404);
      }
      const { data: existingMatric, error: matricError } = await sb.from("students").select("id,phone,status")
        .eq("matric_number", matric).maybeSingle();
      if (matricError) throw matricError;
      if (existingMatric && String(existingMatric.status || "ACTIVE").toUpperCase() !== "ACTIVE") {
        return response({ error: "Your student registration is blocked or inactive. Contact the Learning Centre; this registration will not restore blocked access." }, 403);
      }
      if (existingMatric && normalPhone(existingMatric.phone) !== phone) {
        return response({ error: "This matriculation number is already registered with another phone number. Contact the Learning Centre for assistance." }, 409);
      }
      let student = existingMatric;
      if (!student) {
        const { data: byPhone, error: phoneError } = await sb.from("students").select("id,matric_number,status")
          .eq("phone", phone).maybeSingle();
        if (phoneError) throw phoneError;
        if (byPhone && String(byPhone.status || "ACTIVE").toUpperCase() !== "ACTIVE") {
          return response({ error: "Your student registration is blocked or inactive. Contact the Learning Centre; this registration will not restore blocked access." }, 403);
        }
        if (byPhone && byPhone.matric_number && byPhone.matric_number !== matric) {
          return response({ error: "This phone number is already linked to another student record. Contact the Learning Centre." }, 409);
        }
        student = byPhone;
      }
      let requiresAccessPayment = false;
      if (student) {
        const { data: existingAccess, error: accessCheckError } = await sb.from("student_course_access").select("access_status")
          .eq("student_id", student.id).eq("course_id", course.id).maybeSingle();
        if (accessCheckError) throw accessCheckError;
        requiresAccessPayment = level === "400" && courseCode === "ELA401" &&
          String(existingAccess?.access_status || "").toUpperCase() === "BLOCKED";
        if (String(existingAccess?.access_status || "").toUpperCase() === "BLOCKED" && !requiresAccessPayment) {
          return response({ error: "Your access to this course has been blocked by the lecturer. Contact the Learning Centre; registration cannot override this block." }, 403);
        }
        const { data: existingEnrollment, error: existingEnrollmentError } = await sb.from("student_courses").select("status")
          .eq("student_id", student.id).eq("course_id", course.id).maybeSingle();
        if (existingEnrollmentError) throw existingEnrollmentError;
        if (existingEnrollment && String(existingEnrollment.status || "").toUpperCase() !== "ACTIVE" && !requiresAccessPayment) {
          return response({ error: "Your course enrollment is suspended or inactive. Contact the Learning Centre." }, 403);
        }
        const { data: updated, error } = await sb.from("students").update({
          name, first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "),
          phone, matric_number: matric, department, level, serial_number: serialNumber, updated_at: new Date().toISOString()
        }).eq("id", student.id).select("id").single();
        if (error) throw error;
        student = updated;
      } else {
        const { data: created, error } = await sb.from("students").insert({
          name, first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "),
          phone, matric_number: matric, department, level, serial_number: serialNumber, status: "ACTIVE", registration_date: new Date().toISOString()
        }).select("id").single();
        if (error) throw error;
        student = created;
      }
      let { data: enrollment, error: enrollmentError } = await sb.from("student_courses")
        .select("id,status,web_access_started_at,web_access_expires_at").eq("student_id", student.id).eq("course_id", course.id).maybeSingle();
      if (enrollmentError) throw enrollmentError;
      if (enrollment && String(enrollment.status).toUpperCase() !== "ACTIVE" && !requiresAccessPayment) {
        return response({ error: "Your enrollment is not active. Please contact the Learning Centre." }, 403);
      }
      if (!enrollment) {
        const { data: createdEnrollment, error } = await sb.from("student_courses").insert({
          student_id: student.id, course_id: course.id, status: "ACTIVE", progress: {}
        }).select("id,status,web_access_started_at,web_access_expires_at").single();
        if (error) throw error;
        enrollment = createdEnrollment;
      }
      if (enrollment.web_access_expires_at && new Date(enrollment.web_access_expires_at).getTime() <= Date.now()) {
        return response({ error: "Your 48-hour classroom access has ended. Your registration and results remain on record. Contact the Learning Centre if you need assistance." }, 403);
      }
      const sessionToken = randomSecret();
      const sessionTokenHash = await hash(sessionToken);
      const deviceHash = await hash(deviceId);
      const { error: sessionError } = await sb.from("engr_ero_portal_sessions").insert({
        // access_token_hash is a legacy NOT NULL column still required by the
        // deployed table; store only the SHA-256 digest, never the raw token.
        access_token_hash: sessionTokenHash,
        session_token_hash: sessionTokenHash,
        device_hash: deviceHash,
        purpose: "LESSON", student_id: student.id, course_id: course.id,
        lesson_order: 1, started_at: enrollment.web_access_started_at || null,
        payload_json: { access_channel: "WEB_CHAT", level, matric_number: matric, ...(courseCode === "ELA401" ? { course_mode: "ELA401_MTM_CLASSROOM" } : {}) },
        otp_attempts: 0, expires_at: enrollment.web_access_expires_at || new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString()
      });
      if (sessionError) throw sessionError;
      return response({ success: true, session_token: sessionToken, purpose: "LESSON",
        payment_required: Boolean(requiresAccessPayment),
        student: { name, matric_number: matric, level, serial_number: serialNumber }, course: { course_code: course.course_code, course_name: course.course_name } });
    }

    if (action === "web_create_access_payment") {
      const session = await requireSession(body);
      if (session.purpose !== "LESSON") return response({ error: "Open your classroom registration before paying for access." }, 403);
      const [{ data: student }, { data: course }, { data: access }] = await Promise.all([
        sb.from("students").select("name,matric_number,phone,level").eq("id", session.student_id).maybeSingle(),
        sb.from("courses").select("course_code,course_name").eq("id", session.course_id).maybeSingle(),
        sb.from("student_course_access").select("access_status").eq("student_id", session.student_id).eq("course_id", session.course_id).maybeSingle()
      ]);
      if (!student || !course || String(course.course_code).toUpperCase() !== "ELA401" || String(student.level) !== "400") {
        return response({ error: "This one-time access payment is only available to eligible 400-level ELA401 students." }, 403);
      }
      if (String(access?.access_status || "").toUpperCase() !== "BLOCKED") return response({ success: true, already_unblocked: true });
      const { data: paid } = await sb.from("engr_ero_access_payments").select("id")
        .eq("student_id", session.student_id).eq("course_id", session.course_id).eq("status", "PAID").maybeSingle();
      if (paid) {
        const { error: paidEnrollmentError } = await sb.from("student_courses").update({
          status: "ACTIVE", web_access_started_at: null, web_access_expires_at: null
        }).eq("student_id", session.student_id).eq("course_id", session.course_id);
        if (paidEnrollmentError) throw paidEnrollmentError;
        const { error: paidAccessError } = await sb.from("student_course_access").update({
          access_status: "ACTIVE", granted_at: new Date().toISOString(), granted_by: "PAYSTACK_2000", updated_at: new Date().toISOString()
        }).eq("student_id", session.student_id).eq("course_id", session.course_id);
        if (paidAccessError) throw paidAccessError;
        return response({ success: true, already_unblocked: true });
      }
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
      if (!secret) return response({ error: "Paystack is temporarily unavailable. Please contact the Learning Centre." }, 503);
      const reference = "ENGR-ERO-ACCESS-" + crypto.randomUUID().replace(/-/g, "");
      const phone = normalPhone(student.phone);
      const email = phone.length >= 10 ? phone + "@student.engr.sabibyxtop.com.ng" : String(student.matric_number).toLowerCase().replace(/[^a-z0-9]/g, "") + "@student.engr.sabibyxtop.com.ng";
      const init = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ email, amount: 200000, currency: "NGN", reference,
          callback_url: "https://engr.sabibyxtop.com.ng/engr-ero-portal.html?token=" + encodeURIComponent(String(body.token || "")),
          metadata: { student_id: session.student_id, course_id: session.course_id, course_code: "ELA401",
            student_name: student.name, matric_number: student.matric_number, fee_type: "ONE_TIME_CLASSROOM_ACCESS", amount_naira: 2000 } })
      });
      const initData = await init.json().catch(() => ({}));
      if (!init.ok || !initData.status || !initData.data?.authorization_url) return response({ error: "Paystack could not create your access payment link. Please try again." }, 502);
      const { error: insertError } = await sb.from("engr_ero_access_payments").insert({
        student_id: session.student_id, course_id: session.course_id, reference, amount_ngn: 2000,
        status: "PENDING", metadata: { student_name: student.name, matric_number: student.matric_number, phone: student.phone }
      });
      if (insertError) throw insertError;
      return response({ success: true, payment_url: initData.data.authorization_url, reference, amount: 2000 });
    }

    if (action === "web_verify_access_payment") {
      const session = await requireSession(body);
      if (session.purpose !== "LESSON") return response({ error: "Your classroom session is not valid for this payment." }, 403);
      const reference = String(body.reference || "").trim();
      if (!reference) return response({ error: "The Paystack reference is missing." }, 400);
      const { data: payment, error: paymentError } = await sb.from("engr_ero_access_payments").select("*")
        .eq("reference", reference).eq("student_id", session.student_id).eq("course_id", session.course_id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || Number(payment.amount_ngn) !== 2000) return response({ error: "No matching ₦2,000 classroom access payment was found." }, 404);
      if (payment.status !== "PAID") {
        const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
        if (!secret) return response({ error: "Payment verification is temporarily unavailable." }, 503);
        const verify = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { Authorization: "Bearer " + secret } });
        const verified = await verify.json().catch(() => ({}));
        const tx = verified.data;
        if (!verify.ok || !verified.status || tx?.status !== "success" || String(tx.currency).toUpperCase() !== "NGN" || Number(tx.amount) !== 200000 || tx.reference !== reference) {
          return response({ error: "Paystack has not confirmed your ₦2,000 payment yet. If you were debited, wait briefly and verify again." }, 402);
        }
        const { error: updateError } = await sb.from("engr_ero_access_payments").update({
          status: "PAID", paystack_transaction_id: String(tx.id || ""), paid_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("id", payment.id);
        if (updateError) throw updateError;
      }
      const { error: enrollmentUnlockError } = await sb.from("student_courses").update({
        status: "ACTIVE", web_access_started_at: null, web_access_expires_at: null
      }).eq("student_id", session.student_id).eq("course_id", session.course_id);
      if (enrollmentUnlockError) throw enrollmentUnlockError;
      const { error: unlockError } = await sb.from("student_course_access").update({
        access_status: "ACTIVE", granted_at: new Date().toISOString(), granted_by: "PAYSTACK_2000", updated_at: new Date().toISOString()
      }).eq("student_id", session.student_id).eq("course_id", session.course_id).eq("access_status", "BLOCKED");
      if (unlockError) throw unlockError;
      return response({ success: true, access_unlocked: true, message: "Your one-time payment is confirmed. Your ELA401 classroom access is now active." });
    }

    if (action === "web_create_cbt_payment") {
      const session = await requireSession(body);
      if (session.purpose !== "LESSON") return response({ error: "Open your lesson classroom before requesting CBT payment." }, 403);
      const { data: student } = await sb.from("students").select("phone").eq("id", session.student_id).maybeSingle();
      const { data: course } = await sb.from("courses").select("course_code,course_name,test_price").eq("id", session.course_id).maybeSingle();
      const code = String(course?.course_code || "").toUpperCase();
      if (!student?.phone || !course || !["ELA301","ELA401"].includes(code)) return response({ error: "Your student or course record could not be verified." }, 403);
      const { data: enrollment } = await sb.from("student_courses").select("progress").eq("student_id",session.student_id).eq("course_id",session.course_id).eq("status","ACTIVE").maybeSingle();
      let completed = false;
      if (code === "ELA401") completed = Boolean(session.payload_json?.mtm_simulation_result);
      else {
        const lessons = await loadLessons(session.course_id);
        const done = Array.isArray(enrollment?.progress?.completed_lessons) ? enrollment.progress.completed_lessons : [];
        completed = lessons.length > 0 && lessons.every((lesson: any) => done.includes(lesson.id));
      }
      if (!completed) return response({ error: "Complete every required lecture and practical before paying for the final CBT." }, 403);
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
      if (!secret) return response({ error: "CBT payment is temporarily unavailable. Please contact the Learning Centre." }, 503);
      const reference = "ENGR-ERO-CBT-" + Date.now() + "-" + Math.floor(1000 + Math.random()*9000);
      const email = normalPhone(student.phone) + "@student.engr.sabibyxtop.com.ng";
      const init = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ email, amount: 100000, currency: "NGN", reference,
          callback_url: "https://engr.sabibyxtop.com.ng/cbt-payment-return.html",
          metadata: { student_id: session.student_id, course_id: session.course_id, course_code: code, phone: student.phone, exam_fee_naira: 1000, source: "ENGR_ERO_WEB" } })
      });
      const initData = await init.json().catch(() => ({}));
      if (!init.ok || !initData.status || !initData.data?.authorization_url) {
        return response({ error: "Paystack could not create the CBT payment link. Please try again." }, 502);
      }
      const { error: insertError } = await sb.from("payment_transactions").insert({
        student_id: session.student_id, course_id: session.course_id, reference,
        amount: 1000, status: "PENDING", phone: student.phone, payment_url: initData.data.authorization_url
      });
      if (insertError) throw insertError;
      return response({ success: true, payment_url: initData.data.authorization_url, reference, amount: 1000 });
    }

    if (action === "web_recover_cbt_payment") {
      const reference = String(body.reference || "").trim();
      const deviceId = String(body.device_id || "");
      if (!/^ENGR-ERO-CBT-[0-9]+-[0-9]{4}$/.test(reference) || deviceId.length < 12) {
        return response({ error: "The payment reference or browser identifier is invalid." }, 400);
      }
      const { data: payment, error: paymentError } = await sb.from("payment_transactions").select("*")
        .eq("reference", reference).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || Number(payment.amount) !== 1000) return response({ error: "No matching ₦1,000 CBT payment was found. Do not pay again; contact the Learning Centre." }, 404);
      if (payment.status !== "SUCCESSFUL") {
        const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
        if (!secret) return response({ error: "Payment verification is temporarily unavailable. Do not pay again." }, 503);
        const verify = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
          headers: { Authorization: "Bearer " + secret }
        });
        const verified = await verify.json().catch(() => ({}));
        const tx = verified.data;
        if (!verify.ok || !verified.status || tx?.status !== "success" || String(tx.currency).toUpperCase() !== "NGN" ||
          Number(tx.amount) !== 100000 || tx.reference !== reference) {
          return response({ error: "Paystack has not confirmed this ₦1,000 payment. If debited, do not pay again; contact the Learning Centre." }, 402);
        }
        const { error: updateError } = await sb.from("payment_transactions").update({ status: "SUCCESSFUL", updated_at: new Date().toISOString() })
          .eq("id", payment.id).eq("status", "PENDING");
        if (updateError) throw updateError;
      }
      const [{ data: enrollment, error: enrollmentError }, { data: course, error: courseError }, { data: student, error: studentError }] = await Promise.all([
        sb.from("student_courses").select("status,web_access_expires_at,web_access_started_at").eq("student_id", payment.student_id).eq("course_id", payment.course_id).maybeSingle(),
        sb.from("courses").select("course_code,course_name").eq("id", payment.course_id).maybeSingle(),
        sb.from("students").select("status").eq("id", payment.student_id).maybeSingle()
      ]);
      if (enrollmentError || courseError || studentError) throw enrollmentError || courseError || studentError;
      if (!enrollment || String(enrollment.status).toUpperCase() !== "ACTIVE" ||
          !course || !["ELA301","ELA401"].includes(String(course.course_code).toUpperCase()) ||
          !student || String(student.status || "ACTIVE").toUpperCase() !== "ACTIVE") {
        return response({ error: "Your payment is recorded, but your course registration needs Learning Centre assistance. Do not pay again." }, 403);
      }
      const { data: access } = await sb.from("student_course_access").select("access_status")
        .eq("student_id", payment.student_id).eq("course_id", payment.course_id).maybeSingle();
      if (String(access?.access_status || "").toUpperCase() === "BLOCKED") {
        return response({ error: "Your payment is recorded, but course access is currently restricted. Contact the Learning Centre. Do not pay again." }, 403);
      }
      const expiry = enrollment.web_access_expires_at ||
        (enrollment.web_access_started_at ? new Date(new Date(enrollment.web_access_started_at).getTime() + 48 * 60 * 60_000).toISOString() : null);
      // A verified CBT payment grants exam access independently of the 48-hour lesson window.
      // Keep the exam session alive for at least 24 hours so a paid student can complete the CBT.
      const examExpiry = new Date(Math.max(
        expiry ? new Date(expiry).getTime() : 0,
        Date.now() + 24 * 60 * 60_000
      )).toISOString();
      const { data: questions, error: questionError } = await sb.from("course_questions")
        .select("id,question,option_a,option_b,option_c,option_d,correct_answer,marks")
        .eq("course_id", payment.course_id).eq("status", "ACTIVE").order("question_order", { ascending: true }).limit(50);
      if (questionError) throw questionError;
      if (!questions || questions.length !== 50) return response({ error: "Your payment is recorded, but the 50-question CBT bank is not ready. Contact the Learning Centre. Do not pay again." }, 409);
      const examToken = randomSecret();
      const { error: examError } = await sb.from("engr_ero_portal_sessions").insert({
        session_token_hash: await hash(examToken), access_token_hash: await hash(randomSecret()), device_hash: await hash(deviceId),
        purpose: "EXAM", student_id: payment.student_id, course_id: payment.course_id,
        payload_json: { questions: questions.map((q: any) => ({ ...q, marks: Number(q.marks || 1) })), source: "WEB_CHAT" },
        payment_reference: reference, otp_attempts: 0, expires_at: examExpiry
      });
      if (examError) throw examError;
      return response({ success: true, session_token: examToken, purpose: "EXAM", course_code: course.course_code });
    }

    if (action === "web_verify_cbt_payment") {
      const lessonToken = String(body.session_token || "");
      const deviceId = String(body.device_id || "");
      if (lessonToken.length < 30 || deviceId.length < 12) return response({ error: "Your payment return session is not valid." }, 403);
      const [lessonHash, deviceHash] = await Promise.all([hash(lessonToken), hash(deviceId)]);
      const { data: lessonSession, error: lessonSessionError } = await sb.from("engr_ero_portal_sessions").select("*")
        .eq("session_token_hash", lessonHash).eq("device_hash", deviceHash).maybeSingle();
      if (lessonSessionError || !lessonSession || lessonSession.purpose !== "LESSON") {
        return response({ error: "Your payment return session could not be verified. Contact the Learning Centre before paying again." }, 403);
      }
      const reference = String(body.reference || "").trim();
      if (!reference) return response({ error: "The Paystack transaction reference is missing." }, 400);
      const { data: payment, error: paymentError } = await sb.from("payment_transactions").select("*")
        .eq("reference", reference).eq("student_id", lessonSession.student_id).eq("course_id", lessonSession.course_id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || Number(payment.amount) !== 1000) return response({ error: "No matching ₦1,000 CBT payment was found." }, 404);
      if (payment.status !== "SUCCESSFUL") {
        const secret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
        if (!secret) return response({ error: "Payment verification is temporarily unavailable." }, 503);
        const verify = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
          headers: { Authorization: "Bearer " + secret }
        });
        const verified = await verify.json().catch(() => ({}));
        const tx = verified.data;
        if (!verify.ok || !verified.status || tx?.status !== "success" || String(tx.currency).toUpperCase() !== "NGN" ||
          Number(tx.amount) !== 100000 || tx.reference !== reference) {
          return response({ error: "Paystack has not confirmed this ₦1,000 payment yet. If your account was debited, wait briefly and verify again." }, 402);
        }
        const { error: updateError } = await sb.from("payment_transactions").update({ status: "SUCCESSFUL", updated_at: new Date().toISOString() })
          .eq("id", payment.id).eq("status", "PENDING");
        if (updateError) throw updateError;
      }
      if (new Date(lessonSession.expires_at).getTime() <= Date.now()) {
        return response({ success: true, access_expired: true, message: "Your ₦1,000 payment has been verified and recorded. Your 48-hour classroom access has ended, so the examination remains locked. Contact the Learning Centre for assistance." });
      }
      const { data: questions, error: questionError } = await sb.from("course_questions")
        .select("id,question,option_a,option_b,option_c,option_d,correct_answer,marks")
        .eq("course_id", lessonSession.course_id).eq("status", "ACTIVE").order("question_order", { ascending: true }).limit(50);
      if (questionError) throw questionError;
      if (!questions || questions.length !== 50) return response({ error: "The CBT question bank is not ready. Your payment is recorded; contact the Learning Centre before attempting another payment." }, 409);
      const examToken = randomSecret();
      const { error: examError } = await sb.from("engr_ero_portal_sessions").insert({
        session_token_hash: await hash(examToken), device_hash: lessonSession.device_hash,
        purpose: "EXAM", student_id: lessonSession.student_id, course_id: lessonSession.course_id,
        payload_json: { questions: questions.map((q: any) => ({ ...q, marks: Number(q.marks || 1) })), source: "WEB_CHAT" },
        payment_reference: reference, otp_attempts: 0, expires_at: lessonSession.expires_at
      });
      if (examError) throw examError;
      return response({ success: true, session_token: examToken, purpose: "EXAM" });
    }

    if (action === "request_otp") {
      const token = String(body.token || "");
      if (token.length < 30) return response({ error: "Invalid access link." }, 400);
      const { data: session, error } = await sb.from("engr_ero_portal_sessions").select("*")
        .eq("access_token_hash", await hash(token)).maybeSingle();
      if (error || !session || session.redeemed_at || new Date(session.expires_at).getTime() <= Date.now()) {
        return response({ error: "This link is invalid, expired, or already used. Return to WhatsApp for a fresh link." }, 403);
      }
      if (session.otp_sent_at && Date.now() - new Date(session.otp_sent_at).getTime() < 60_000) {
        return response({ error: "A code was sent recently. Check WhatsApp and wait one minute before requesting another." }, 429);
      }
      const { data: student } = await sb.from("students").select("phone").eq("id", session.student_id).maybeSingle();
      if (!student?.phone) return response({ error: "The registered WhatsApp number could not be found. Contact the Learning Centre." }, 404);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      const sent = await sendTextMessage(student.phone,
        `🔐 *Engr. Ero Portal Verification*\n\nYour one-time code is: *${code}*\n\nEnter this code on the classroom page. It expires in 5 minutes. Do not share it with anyone.`);
      if (!sent) return response({ error: "WhatsApp could not deliver your verification code. Please try again shortly." }, 502);
      const { error: updateError } = await sb.from("engr_ero_portal_sessions").update({
        otp_hash: await hash(code), otp_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
        otp_sent_at: new Date().toISOString(), otp_attempts: 0,
      }).eq("id", session.id).is("redeemed_at", null);
      if (updateError) throw updateError;
      return response({ success: true, message: "A verification code has been sent to your registered WhatsApp number." });
    }

    if (action === "verify_otp") {
      const token = String(body.token || "");
      const code = String(body.code || "").replace(/\D/g, "");
      const deviceId = String(body.device_id || "");
      if (code.length !== 6 || deviceId.length < 12) return response({ error: "Enter the six-digit code on the same device where you requested it." }, 400);
      const { data: session } = await sb.from("engr_ero_portal_sessions").select("*")
        .eq("access_token_hash", await hash(token)).maybeSingle();
      if (!session || session.redeemed_at || !session.otp_hash || !session.otp_expires_at) return response({ error: "Request a new verification code from WhatsApp." }, 403);
      if (Number(session.otp_attempts || 0) >= 5) return response({ error: "Too many incorrect codes. Request a new link from WhatsApp." }, 429);
      if (new Date(session.otp_expires_at).getTime() <= Date.now() || session.otp_hash !== await hash(code)) {
        await sb.from("engr_ero_portal_sessions").update({ otp_attempts: Number(session.otp_attempts || 0) + 1 }).eq("id", session.id);
        return response({ error: "The code is incorrect or has expired." }, 403);
      }
      const sessionToken = randomSecret();
      const lessonExpiry = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
      const { error } = await sb.from("engr_ero_portal_sessions").update({
        session_token_hash: await hash(sessionToken), device_hash: await hash(deviceId),
        redeemed_at: new Date().toISOString(), otp_hash: null, otp_expires_at: null,
        expires_at: lessonExpiry,
      }).eq("id", session.id).is("redeemed_at", null);
      if (error) throw error;
      return response({ success: true, session_token: sessionToken, purpose: session.purpose });
    }

    const session = await requireSession(body);
    const [{ data: currentStudent, error: studentStatusError }, { data: courseAccess, error: accessError }] = await Promise.all([
      sb.from("students").select("status").eq("id", session.student_id).maybeSingle(),
      sb.from("student_course_access").select("access_status")
        .eq("student_id", session.student_id).eq("course_id", session.course_id).maybeSingle(),
    ]);
    if (studentStatusError || accessError) throw studentStatusError || accessError;
    if (!currentStudent || String(currentStudent.status || "ACTIVE").toUpperCase() !== "ACTIVE") {
      return response({ error: "Your student registration is not active. Contact the Learning Centre." }, 403);
    }
    if (String(courseAccess?.access_status || "").toUpperCase() === "BLOCKED") {
      return response({ error: "Your access to this course has been blocked by the lecturer." }, 403);
    }


    if (session.purpose === "LESSON" && action === "save_video_progress") {
      const { data: enrollment, error: enrollmentError } = await sb.from("student_courses")
        .select("id,status").eq("student_id", session.student_id)
        .eq("course_id", session.course_id).eq("status", "ACTIVE").maybeSingle();
      if (enrollmentError || !enrollment) return response({ error: "Your course access is not active." }, 403);
      const lessons = await loadLessons(session.course_id);
      const order = Number(session.lesson_order || 1);
      const lesson = lessons[order - 1];
      const lessonId = String(body.lesson_id || "");
      if (!lesson || String(lesson.id) !== lessonId || !lesson.video_url) {
        return response({ error: "This video is not the current lecture for your account." }, 409);
      }
      const duration = Math.max(0, Math.min(86400, Number(body.duration_seconds || 0)));
      const position = Math.max(0, Math.min(duration || 86400, Number(body.position_seconds || 0)));
      if (!Number.isFinite(duration) || !Number.isFinite(position) || duration <= 0) {
        return response({ error: "The video playback position is not valid yet." }, 400);
      }
      const percent = Math.max(0, Math.min(100, Number(((position / duration) * 100).toFixed(2))));
      const now = new Date().toISOString();
      const { data: saved, error: saveError } = await sb.from("engr_ero_video_progress").upsert({
        student_id: session.student_id,
        course_id: session.course_id,
        lesson_id: lesson.id,
        position_seconds: position,
        duration_seconds: duration,
        progress_percent: percent,
        last_watched_at: now,
        updated_at: now,
        ...(percent >= 98 ? { completed_at: now } : {}),
      }, { onConflict: "student_id,course_id,lesson_id" })
        .select("position_seconds,duration_seconds,progress_percent,started_at,last_watched_at,completed_at")
        .single();
      if (saveError) throw saveError;
      return response({ success: true, video_progress: saved });
    }

    if (session.purpose === "LESSON" && action === "save_mtm_simulation") {
      const { data: course, error: courseError } = await sb.from("courses")
        .select("course_code").eq("id", session.course_id).maybeSingle();
      if (courseError) throw courseError;
      if (String(course?.course_code || "").toUpperCase() !== "ELA401") {
        return response({ error: "This practical simulation is only available for the 400 Level course." }, 403);
      }
      const result = body.result && typeof body.result === "object" ? body.result : {};
      const steps = Array.isArray(result.steps) ? result.steps.slice(0, 20) : [];
      // The current 2D workbench records each completed operation by its operation name.
      // Accept the legacy label field as well so previously issued classroom links remain compatible.
      const validCompletedSteps = steps.length === 12 && steps.every((step: any) =>
        step && step.correct === true &&
        (typeof step.operation === "string" || typeof step.label === "string")
      );
      if (!validCompletedSteps) {
        return response({ error: "The server could not verify all 12 completed plug assembly operations. Please refresh the classroom and repeat the simulation." }, 400);
      }
      const elapsed = Math.max(0, Math.min(86400, Number(result.elapsed_seconds || 0)));
      const accuracy = Math.max(0, Math.min(100, Number(result.accuracy_percent || 0)));
      const payload = {
        ...(session.payload_json && typeof session.payload_json === "object" ? session.payload_json : {}),
        mtm_simulation_result: {
          ...result, elapsed_seconds: elapsed, accuracy_percent: accuracy,
          saved_at: new Date().toISOString(),
        },
      };
      const { error: saveError } = await sb.from("engr_ero_portal_sessions")
        .update({ payload_json: payload }).eq("id", session.id);
      if (saveError) throw saveError;
      if (session.conversation_id) {
        const { data: conversation, error: conversationError } = await sb.from("conversations")
          .select("context_json").eq("id", session.conversation_id).maybeSingle();
        if (conversationError) throw conversationError;
        await sb.from("conversations").update({
          current_module: "LEARNING",
          current_state: "COURSE_FINAL_READY",
          context_json: {
            ...(conversation?.context_json || {}),
            step: "COURSE_FINAL_READY",
            learningUnlocked: true,
            mtmSimulationCompleted: true
          }
        }).eq("id", session.conversation_id);
      }
      return response({ success: true, saved_at: payload.mtm_simulation_result.saved_at });
    }

    if (session.purpose === "LESSON" && action === "lesson" && !session.started_at) {
      const startedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 48 * 60 * 60_000).toISOString();
      const { data: enrollment, error: startError } = await sb.from("student_courses")
        .select("id,web_access_started_at,web_access_expires_at")
        .eq("student_id", session.student_id).eq("course_id", session.course_id).maybeSingle();
      if (startError || !enrollment) throw startError || new Error("Student course enrollment is missing.");
      const effectiveStart = enrollment.web_access_started_at || startedAt;
      const effectiveExpiry = enrollment.web_access_expires_at || new Date(new Date(effectiveStart).getTime() + 48 * 60 * 60_000).toISOString();
      if (new Date(effectiveExpiry).getTime() <= Date.now()) return response({ error: "Your 48-hour classroom access has ended. Your registration and results remain on record." }, 403);
      if (!enrollment.web_access_started_at) {
        const { error: lockError } = await sb.from("student_courses").update({
          web_access_started_at: effectiveStart, web_access_expires_at: effectiveExpiry
        }).eq("id", enrollment.id).is("web_access_started_at", null);
        if (lockError) throw lockError;
      }
      const { data: lockedEnrollment } = await sb.from("student_courses")
        .select("web_access_started_at,web_access_expires_at").eq("id", enrollment.id).maybeSingle();
      const finalStart = lockedEnrollment?.web_access_started_at || effectiveStart;
      const finalExpiry = lockedEnrollment?.web_access_expires_at || effectiveExpiry;
      if (new Date(finalExpiry).getTime() <= Date.now()) return response({ error: "Your 48-hour classroom access has ended. Your registration and results remain on record." }, 403);
      const { error: sessionStartError } = await sb.from("engr_ero_portal_sessions")
        .update({ started_at: finalStart, expires_at: finalExpiry }).eq("id", session.id).is("started_at", null);
      if (sessionStartError) throw sessionStartError;
      session.started_at = finalStart;
      session.expires_at = finalExpiry;
    }

    if (session.purpose === "LESSON" && action === "lesson") {
      const { data: enrollment, error: enrollmentError } = await sb.from("student_courses").select("id,progress,status")
        .eq("student_id", session.student_id).eq("course_id", session.course_id).eq("status", "ACTIVE").maybeSingle();
      if (enrollmentError || !enrollment) return response({ error: "Your course access is not active. Contact the Learning Centre." }, 403);
      if (session.payload_json?.course_mode === "ELA401_MTM_CLASSROOM") {
        const { data: course, error: courseError } = await sb.from("courses")
          .select("course_code,course_name").eq("id", session.course_id).maybeSingle();
        if (courseError) throw courseError;
        if (String(course?.course_code || "").toUpperCase() !== "ELA401") {
          return response({ error: "This classroom link is not valid for ELA401." }, 403);
        }
        return response({
          course, order: 1, total: 1,
          lesson: {
            id: "ELA401-EXP17",
            title: "Foundations of Time Measurement and Industrial Standard Time",
            duration: "Lecture 1",
            summary: "This lecture introduces time measurement and its role in production engineering. You will learn the difference between a scientific time standard and industrial standard time, common time units and instruments, repeated observations and average time, performance rating, normal time, allowances and standard time. It prepares you for the virtual Experiment 17 three-pin plug assembly practical.",
            objectives: "Explain time and time measurement; distinguish a time standard from standard time in work measurement; identify time units and instruments; calculate mean observed time, rating factor, normal time, allowances and standard time; explain how time measurement supports industrial production; and prepare for the Experiment 17 practical."
          },
          sections: [
            { title: "1. Meaning of time and time measurement", content: "Time is the continuous measure used to describe when an event happens, how long an activity lasts, and the order in which events occur. Time measurement is the process of determining the duration or interval between a defined start and end point using an agreed unit and a suitable instrument.\n\nIn engineering, a measurement must have a clear start point, end point, unit and method. For example, when timing an assembly task, start the watch at the agreed first operation and stop it at the agreed completion point. Different observers must use the same timing rules so that their results can be compared." },
            { title: "2. Time measurement in industries and production", content: "Industries measure time to plan how much work can be completed, estimate production capacity, schedule machines and workers, balance production lines, identify delays, estimate labour and operating costs, set realistic delivery dates and improve productivity.\n\nExample: if one operation takes too long, it may become a bottleneck. Measuring the operation helps the production engineer identify the delay, compare methods and plan a better workflow. Time measurement supports decisions; it does not mean workers should be rushed or safety ignored. Quality, safe working conditions and equipment limits must be maintained." },
            { title: "3. Units of time and conversions", content: "The SI base unit of time is the second (s). Common units are: 1 minute = 60 seconds; 1 hour = 60 minutes = 3,600 seconds; 1 day = 24 hours = 86,400 seconds. Smaller units include 1 millisecond (ms) = 0.001 s, 1 microsecond (µs) = 0.000001 s and 1 nanosecond (ns) = 0.000000001 s.\n\nChoose a unit suitable for the event: seconds for many manual operations, milliseconds for fast electronic events, and microseconds or nanoseconds for very short signal intervals. Always write the unit with the numerical result." },
            { title: "4. Time standards and standard time", content: "A time standard is an agreed reference used to define or realise a unit of time. The SI second is defined using the fixed frequency of radiation associated with a transition in the caesium-133 atom. National measurement laboratories maintain and compare high-accuracy time references so instruments and systems can be synchronised.\n\nStandard time in industrial work measurement has a different meaning: it is the time allowed for a qualified worker, using the specified method and working at the defined standard performance, to complete a task, including the stated allowances. Do not confuse a scientific time standard (the reference for measuring seconds) with an industrial standard time (the planned time for a job)." },
            { title: "5. Instruments and methods for measuring time", content: "Common instruments include mechanical stopwatches, digital stopwatches, electronic timers, counters, frequency meters and clock systems. A stopwatch can record the duration of a work cycle. An electronic counter can count repeated events. A frequency meter measures cycles per second. Quartz oscillators provide stable timing signals in many digital clocks and instruments. Atomic standards provide highly accurate references for scientific and national timekeeping.\n\nSelect an instrument according to the duration, required resolution, accuracy, environment and purpose. Check its condition and calibration status before use. Use the same start/stop definitions for repeated observations." },
            { title: "6. Repeated observations and mean (average) time", content: "A single observation may be affected by reaction time, reading error or an unusual interruption. Take several observations of the same defined task under comparable conditions. The arithmetic mean (average) is the sum of all valid observations divided by the number of observations.\n\nFormula: Mean time = (t₁ + t₂ + ... + tₙ) / n.\n\nWorked example: observed times are 12.4 s, 12.8 s, 12.6 s, 12.2 s and 12.5 s. Sum = 62.5 s; number of readings = 5; mean = 62.5 / 5 = 12.5 s. Record unusual interruptions separately rather than silently changing a reading." },
            { title: "7. Performance rating and normal time", content: "In a traditional stopwatch work study, the observed average time is adjusted by a performance rating to estimate the time for a worker performing at the defined standard pace. The rating factor is the rating percentage divided by 100.\n\nRating factor (RF) = Rating (%) / 100.\nNormal time (NT) = Mean observed time × RF.\n\nWorked example: mean observed time = 12.5 s and performance rating = 110%. RF = 110 / 100 = 1.10. Normal time = 12.5 × 1.10 = 13.75 s. A rating above 100% increases the normal-time estimate; a rating below 100% reduces it. The rating must be based on an established assessment method, not guesswork." },
            { title: "8. Allowances and standard time calculation", content: "Allowances recognise time that a worker reasonably needs for personal needs, recovery from fatigue and unavoidable delays under the defined working conditions. The allowance policy and percentage must be stated by the organisation or course problem. Allowances must not be invented or used to excuse unsafe conditions.\n\nFor this course, use the convention that allowance A is a fraction of the final standard time: Standard time (ST) = Normal time (NT) / (1 − A). Convert the allowance percentage to a decimal before substituting.\n\nWorked example: NT = 13.75 s and allowance = 15% = 0.15. ST = 13.75 / (1 − 0.15) = 13.75 / 0.85 = 16.176... s, approximately 16.18 s. Some textbooks define allowance as a percentage of normal time and use ST = NT × (1 + allowance). These conventions are not interchangeable; follow the convention stated in the question. This course's worked examples use ST = NT / (1 − A)." },
            { title: "9. Frequency, period and timing error", content: "For a repeating signal, frequency (f) is the number of cycles per second and is measured in hertz (Hz). Period (T) is the time taken for one complete cycle. Frequency and period are reciprocals: f = 1 / T and T = 1 / f. For example, a signal of 2 Hz has a period of 0.5 s.\n\nWhen comparing a timer with a reference, indication error = instrument indication − reference value. A positive error means the instrument reads higher than the reference; a negative error means it reads lower. Calibration compares an instrument with a suitable reference and records its performance. Do not assume a displayed reading is exact." },
            { title: "10. Applying time measurement to Experiment 17", content: "Experiment 17 is the virtual three-pin plug assembly practical. The student follows the twelve assembly stages, observes the defined task sequence and records the completed simulation result. The practical demonstrates why a task must be broken into clear elements and why the start point, finish point and method must be consistent.\n\nMethod-Time Measurement (MTM) is a predetermined motion-time system. It assigns time values to defined human motions using the official MTM tables. Add the applicable motion values to obtain total Time Measurement Units (TMU). For this course: 1 TMU = 0.0006 minute = 0.036 second; time in minutes = total TMU × 0.0006; time in seconds = total TMU × 0.036. Use the official MTM table supplied for the practical. Never guess motion symbols or TMU values. The phone simulation is a learning exercise and does not replace supervised physical laboratory practice." },
            { title: "11. Summary and preparation for the practical", content: "Remember the sequence: define the task and its start/end points; choose the correct unit and instrument; collect repeated readings; calculate the mean; apply the performance rating to obtain normal time; apply the stated allowance convention to obtain standard time; and interpret the result for production planning.\n\nBefore proceeding, make sure you can explain the difference between a time standard and industrial standard time, convert common time units, calculate a mean, calculate normal time, calculate standard time using the stated allowance convention, and explain why industries measure time. You will then complete the Experiment 17 plug-assembly simulation. After the lecture and simulation are saved, continue here to the ₦1,000 CBT payment and secure online examination." }
          ],
          media: [],
          classroom_mode: "ELA401_MTM_CLASSROOM"
        });
      }
      const lessons = await loadLessons(session.course_id);
      const completed = Array.isArray(enrollment.progress?.completed_lessons) ? enrollment.progress.completed_lessons : [];
      const highestCompletedOrder = lessons.reduce((highest, item, index) => completed.includes(item.id) ? Math.max(highest, index + 1) : highest, 0);
      const highWater = Math.min(lessons.length, Math.max(Number(enrollment.progress?.last_lesson_order || 0), highestCompletedOrder));
      if (highWater >= lessons.length) {
        const { data: completedCourse } = await sb.from("courses").select("course_code,course_name")
          .eq("id", session.course_id).maybeSingle();
        return response({ course_complete: true, total: lessons.length, course: completedCourse });
      }
      const order = Number(session.lesson_order || 1);
      if (order > highWater + 1 || order < 1 || order > lessons.length) return response({ error: "Complete the previous lecture before opening this one." }, 403);
      const lesson = lessons[order - 1];
      const [{ data: sections, error: sectionError }, { data: media, error: mediaError }, { data: course }, { data: presentation, error: presentationError }] = await Promise.all([
        sb.from("lesson_sections").select("id,title,content,order_index").eq("lesson_id", lesson.id).order("order_index", { ascending: true }),
        sb.from("lesson_media").select("id,file_url,caption,description,order_index").eq("lesson_id", lesson.id).order("order_index", { ascending: true }),
        sb.from("courses").select("course_code,course_name").eq("id", session.course_id).maybeSingle(),
        sb.from("engr_ero_lecture_presentations").select("title,html_content").eq("lesson_id", lesson.id).maybeSingle(),
      ]);
      if (sectionError || mediaError || presentationError) throw sectionError || mediaError || presentationError;
      let videoProgress: any = null;
      if (lesson.video_url) {
        const { data: savedProgress, error: progressError } = await sb.from("engr_ero_video_progress")
          .select("position_seconds,duration_seconds,progress_percent,started_at,last_watched_at,completed_at")
          .eq("student_id", session.student_id).eq("course_id", session.course_id)
          .eq("lesson_id", lesson.id).maybeSingle();
        if (progressError) throw progressError;
        videoProgress = savedProgress || null;
      }
      let signedVideoUrl: string | null = null;
      if (lesson.video_url) {
        const { data: signedVideo, error: signedVideoError } = await sb.storage
          .from("engr-ero-videos")
          .createSignedUrl(String(lesson.video_url), 2 * 60 * 60);
        if (signedVideoError) throw signedVideoError;
        signedVideoUrl = signedVideo?.signedUrl || null;
        if (!signedVideoUrl) throw new Error("The lecture video could not be prepared. Please refresh and try again.");
      }
      return response({
        course, order, total: lessons.length,
        lesson: {
          id: lesson.id, title: presentation?.title || lesson.title,
          objectives: lesson.objectives, summary: lesson.content,
          duration: presentation ? "70 minutes" : lesson.duration,
          image_url: lesson.image_url, module_title: lesson.moduleTitle,
          video_url: signedVideoUrl,
        },
        sections: sections || [], media: media || [],
        ...(presentation ? { presentation_html: presentation.html_content } : {}),
        completed_count: highWater,
        video_progress: videoProgress,
      });
    }

    if (session.purpose === "LESSON" && action === "complete_lesson") {
      const { data: enrollment } = await sb.from("student_courses").select("id,progress,status")
        .eq("student_id", session.student_id).eq("course_id", session.course_id).eq("status", "ACTIVE").maybeSingle();
      if (!enrollment) return response({ error: "Your course access is not active." }, 403);
      if (session.payload_json?.course_mode === "ELA401_MTM_CLASSROOM") {
        const { data: course, error: courseError } = await sb.from("courses")
          .select("course_code,course_name").eq("id", session.course_id).maybeSingle();
        if (courseError) throw courseError;
        if (String(course?.course_code || "").toUpperCase() !== "ELA401") {
          return response({ error: "This classroom link is not valid for ELA401." }, 403);
        }
        const completedAt = new Date().toISOString();
        const progress = enrollment.progress && typeof enrollment.progress === "object" ? enrollment.progress : {};
        const { error: progressError } = await sb.from("student_courses")
          .update({ progress: { ...progress, ela401_lecture_completed_at: completedAt } })
          .eq("id", enrollment.id);
        if (progressError) throw progressError;
        const payload = {
          ...(session.payload_json && typeof session.payload_json === "object" ? session.payload_json : {}),
          lecture_completed_at: completedAt
        };
        const { error: sessionError } = await sb.from("engr_ero_portal_sessions")
          .update({ completed_at: completedAt, payload_json: payload }).eq("id", session.id);
        if (sessionError) throw sessionError;
        return response({ course_complete: true, total: 1 });
      }
      const lessons = await loadLessons(session.course_id);
      const order = Number(session.lesson_order || 1);
      const completed = Array.isArray(enrollment.progress?.completed_lessons) ? enrollment.progress.completed_lessons : [];
      const highestCompletedOrder = lessons.reduce((highest, item, index) => completed.includes(item.id) ? Math.max(highest, index + 1) : highest, 0);
      const highWater = Math.min(lessons.length, Math.max(Number(enrollment.progress?.last_lesson_order || 0), highestCompletedOrder));
      const lesson = lessons[order - 1];
      if (order > highWater + 1 || !lesson || String(body.lesson_id || "") !== String(lesson.id)) return response({ error: "This lecture is not the current lesson for your account." }, 409);
      const { error } = await sb.rpc("mark_learning_lesson_complete", {
        p_student_course_id: enrollment.id, p_lesson_id: lesson.id, p_lesson_order: order,
      });
      if (error) throw error;
      const nextOrder = order + 1;
      if (nextOrder > lessons.length) {
        await sb.from("engr_ero_portal_sessions").update({ completed_at: new Date().toISOString() }).eq("id", session.id);
        const [{ data: student }, { data: course }] = await Promise.all([
          sb.from("students").select("phone").eq("id", session.student_id).maybeSingle(),
          sb.from("courses").select("course_code").eq("id", session.course_id).maybeSingle(),
        ]);
        if (session.conversation_id) {
          const { data: conversation } = await sb.from("conversations").select("context_json").eq("id", session.conversation_id).maybeSingle();
          await sb.from("conversations").update({
            current_module: "LEARNING",
            current_state: "COURSE_FINAL_READY",
            context_json: { ...(conversation?.context_json || {}), step: "COURSE_FINAL_READY", learningUnlocked: true },
          }).eq("id", session.conversation_id);
        }
        if (student?.phone && session.payload_json?.access_channel !== "WEB_CHAT") await sendTextMessage(student.phone,
          `🎉 You have completed all the online lectures for *${course?.course_code || "your course"}*. Return to this WhatsApp chat and choose *Final CBT Exam* when you are ready. CBT payment and exam access remain managed here on WhatsApp.`);
        return response({ course_complete: true, total: lessons.length });
      }
      await sb.from("engr_ero_portal_sessions").update({ lesson_order: nextOrder }).eq("id", session.id);
      return response({ course_complete: false, next_order: nextOrder });
    }

    if (session.purpose === "EXAM" && action === "exam_status") {
      if (!session.attempt_id) return response({ ready: true });
      const { data: existing, error } = await sb.from("exam_attempts").select("*").eq("id", session.attempt_id).maybeSingle();
      if (error || !existing) return response({ error: "Exam attempt not found." }, 404);
      if (existing.submitted_at) return response({ completed: true, score: existing.score, percentage: existing.percentage, pass_status: existing.pass_status });
      if (new Date(existing.end_time || session.expires_at).getTime() <= Date.now()) {
        const final = await finishExam(session, existing);
        return response({ completed: true, expired: true, score: final.score, percentage: final.percentage, pass_status: final.pass_status });
      }
      return response(await currentExamQuestion(session, existing));
    }

    if (session.purpose === "EXAM" && action === "start_exam") {
      if (session.attempt_id) {
        const { data: existing } = await sb.from("exam_attempts").select("*").eq("id", session.attempt_id).maybeSingle();
        if (existing) return response(await currentExamQuestion(session, existing));
      }
      const questions = Array.isArray(session.payload_json?.questions) ? session.payload_json.questions : [];
      if (questions.length !== 50 || !session.payment_reference) return response({ error: "The exam question set or confirmed payment reference is missing. Contact the Learning Centre." }, 409);
      const { data: payment } = await sb.from("payment_transactions").select("reference,status,student_id,course_id")
        .eq("reference", session.payment_reference).eq("student_id", session.student_id)
        .eq("course_id", session.course_id).eq("status", "SUCCESSFUL").maybeSingle();
      if (!payment) return response({ error: "A successful CBT payment could not be verified for this link." }, 403);
      const { count, error: countError } = await sb.from("exam_attempts").select("id", { count: "exact", head: true })
        .eq("student_id", session.student_id).eq("course_id", session.course_id);
      if (countError) throw countError;
      if (Number(count || 0) >= 3) return response({ error: "You have reached the three-attempt limit. Contact Engr. Ero for assistance." }, 403);
      const start = new Date();
      const end = new Date(start.getTime() + 30 * 60_000);
      const { data: startLock } = await sb.from("engr_ero_portal_sessions").update({
        started_at: start.toISOString(),
      }).eq("id", session.id).is("started_at", null).is("attempt_id", null).select("id").maybeSingle();
      if (!startLock) return response({ error: "Your exam is already starting in this browser. Refresh the page in a moment." }, 409);
      const { data: attempt, error } = await sb.from("exam_attempts").insert({
        student_id: session.student_id, course_id: session.course_id, score: 0,
        total_questions: questions.length, question_ids: questions.map((q: any) => q.id),
        questions_snapshot: questions,
        total_marks: questions.reduce((sum: number, q: any) => sum + Number(q.marks || 1), 0),
        percentage: 0, pass_status: "PENDING", is_locked: false,
        started_at: start.toISOString(), start_time: start.toISOString(), end_time: end.toISOString(),
        answers_json: [], current_question_index: 0,
      }).select("*").single();
      if (error) {
        await sb.from("engr_ero_portal_sessions").update({ started_at: null }).eq("id", session.id).is("attempt_id", null);
        throw error;
      }
      const { error: sessionUpdateError } = await sb.from("engr_ero_portal_sessions")
        .update({ attempt_id: attempt.id, started_at: start.toISOString(), expires_at: end.toISOString() }).eq("id", session.id);
      if (sessionUpdateError) throw sessionUpdateError;
      return response(await currentExamQuestion({ ...session, attempt_id: attempt.id }, attempt));
    }

    if (session.purpose === "EXAM" && (action === "exam_state" || action === "submit_answer")) {
      if (!session.attempt_id) return response({ error: "Tap Start Exam to begin your CBT." }, 409);
      const { data: attempt, error } = await sb.from("exam_attempts").select("*").eq("id", session.attempt_id).maybeSingle();
      if (error || !attempt) return response({ error: "Exam attempt not found." }, 404);
      if (attempt.submitted_at) return response({ completed: true, score: attempt.score, percentage: attempt.percentage, pass_status: attempt.pass_status });
      if (new Date(attempt.end_time || session.expires_at).getTime() <= Date.now()) {
        const final = await finishExam(session, attempt);
        return response({ completed: true, expired: true, score: final.score, percentage: final.percentage, pass_status: final.pass_status });
      }
      if (action === "submit_answer") {
        const questions = Array.isArray(session.payload_json?.questions) ? session.payload_json.questions : [];
        const index = Number(body.index);
        const selected = String(body.answer || "").toUpperCase();
        const currentIndex = Number(attempt.current_question_index || 0);
        if (index !== currentIndex || !["A", "B", "C", "D"].includes(selected)) return response({ error: "That answer does not match the current question. Refresh your exam." }, 409);
        const question = questions[currentIndex];
        if (!question) return response({ error: "No active question." }, 409);
        const answers = Array.isArray(attempt.answers_json) ? [...attempt.answers_json] : [];
        if (answers.some((answer: any) => String(answer.question_id) === String(question.id))) return response(await currentExamQuestion(session, attempt));
        const correct = selected === String(question.correct_answer || "").trim().toUpperCase();
        answers.push({ question_id: question.id, selected_option: selected, correct_option: question.correct_answer, is_correct: correct });
        const score = Number(attempt.score || 0) + (correct ? Number(question.marks || 1) : 0);
        const nextIndex = currentIndex + 1;
        // Compare-and-set the question index so duplicate taps, retrying mobile
        // networks or two tabs cannot award marks twice for the same question.
        const { data: updated, error: saveError } = await sb.from("exam_attempts").update({
          answers_json: answers, score, current_question_index: nextIndex,
        }).eq("id", attempt.id).eq("current_question_index", currentIndex)
          .is("submitted_at", null).select("*").maybeSingle();
        if (saveError) throw saveError;
        if (!updated) {
          // Another request may have saved this answer first. Return the durable
          // state rather than treating a harmless duplicate request as a failure.
          const { data: latest, error: latestError } = await sb.from("exam_attempts")
            .select("*").eq("id", attempt.id).maybeSingle();
          if (latestError) throw latestError;
          if (!latest) return response({ error: "Exam attempt not found." }, 404);
          if (latest.submitted_at) {
            return response({ completed: true, score: latest.score, percentage: latest.percentage, pass_status: latest.pass_status });
          }
          return response(await currentExamQuestion(session, latest));
        }
        if (nextIndex >= questions.length) {
          const final = await finishExam(session, updated);
          return response({ completed: true, score: final.score, percentage: final.percentage, pass_status: final.pass_status });
        }
        return response(await currentExamQuestion(session, updated));
      }
      return response(await currentExamQuestion(session, attempt));
    }

    return response({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("[engr-ero-portal]", error);
    return response({ error: error instanceof Error ? error.message : "Unexpected portal error." }, 400);
  }
});

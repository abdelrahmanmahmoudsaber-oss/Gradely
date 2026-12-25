import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { cacheManager, isSuperUser } from '../../utils/dataCache';
import { printStudentReportPDF } from '../../utils/pdfHelper';
import { getSectionInstructorName as resolveSectionTA } from '../../utils/sectionHelper';
import { getAdminBaseData, getBackupAttendanceAndGrades } from '../../utils/adminDataHelper';
import { getSubjectWeekStatus } from '../../utils/weekStatusHelper';
import { isStudentGradeWithheld, formatGradeNumber, parseGradeConfigs } from '../../utils/gradeConfigHelper';
import { 
  Search, Printer, Calendar, BookOpen, FileText, CheckCircle2, 
  XCircle, X, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, 
  Users, UserCheck, RefreshCw, Edit3, Save, Lock
} from 'lucide-react';

export default function StudentReportTab({ user }) {
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [allStudents, setAllStudents] = useState([]);
  const [allSubjects, setAllSubjects] = useState([]);
  const [allAdmins, setAllAdmins] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [studentAttendance, setStudentAttendance] = useState([]);
  const [studentGrades, setStudentGrades] = useState([]);
  const [selectedYearFilter, setSelectedYearFilter] = useState('all');
  const [selectedSectionFilter, setSelectedSectionFilter] = useState('all');
  const [refreshing, setRefreshing] = useState(false);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);

  // Quick-Edit Mode States (edit attendance & grades directly from Student Report)
  const [quickEditMode, setQuickEditMode] = useState(false);
  const [gradeDrafts, setGradeDrafts] = useState({}); // { [subId]: { quiz_1, quiz_2, project, attendance_score, ...custom } }
  const [dirtyGradeSubs, setDirtyGradeSubs] = useState({}); // { [subId]: true }
  const [savingSubId, setSavingSubId] = useState(null);
  const [savingAttKey, setSavingAttKey] = useState(null); // `${subId}_${effWeek}`
  const [subjectAttMode, setSubjectAttMode] = useState({}); // { [subId]: 'section' | 'lecture' }
  const [quickEditNotice, setQuickEditNotice] = useState('');
  const [parsedGradeConfigs, setParsedGradeConfigs] = useState({ customColumns: [], maxScores: {}, colLabels: {} });

  // PDF Export Modal State
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfOptions, setPdfOptions] = useState({
    includeAttendanceDetails: true,
    includeGrades: true,
    includeQuizzes: true,
    includeProject: true,
    includeAttendanceScore: true,
    includeTotal: true,
    selectedSubjectIds: []
  });

  const inferStudentYear = (stuId, rawLevel = '') => {
    const strId = String(stuId || '').trim();
    const digits = strId.replace(/\D/g, '');
    if (digits.length >= 6) {
      const prefix = digits.slice(0, 2);
      if (prefix === '26') return '1';
      if (prefix === '25') return '2';
      if (prefix === '24') return '3';
      if (prefix === '23' || prefix === '22' || prefix === '21' || prefix === '20') return '4';
    }
    if (rawLevel) {
      const s = rawLevel.toString().trim();
      if (/أول|الأولى/i.test(s) || s === '1') return '1';
      if (/ثاني|الثانية/i.test(s) || s === '2') return '2';
      if (/ثالث|الثالثة/i.test(s) || s === '3') return '3';
      if (/رابع|الرابعة/i.test(s) || s === '4') return '4';
    }
    return '1';
  };

  const normalizeYear = (yr) => {
    if (!yr) return '1';
    return yr.toString()
      .replace('الفرقة ', '')
      .replace('الأولى', '1')
      .replace('الثانية', '2')
      .replace('الثالثة', '3')
      .replace('الرابعة', '4')
      .trim();
  };

  const normalizeSection = (sec) => {
    if (!sec) return 'S1';
    const s = sec.toString().trim().toUpperCase().replace(/\s+/g, '');
    const match = s.match(/(\d+)/);
    if (match) return 'S' + parseInt(match[1], 10);
    return 'S1';
  };

  const formatDisplayDate = (dateStr) => {
    if (!dateStr) return '';
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const monthIndex = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
        if (monthIndex >= 0 && monthIndex < 12) {
          return day + ' ' + months[monthIndex];
        }
      }
      return dateStr;
    } catch (e) {
      return dateStr;
    }
  };

  const getSubjectWeekDate = (sub, weekNum, studentSec, record) => {
    if (sub && Array.isArray(sub.excluded_students)) {
      if (studentSec) {
        const sec = normalizeSection(studentSec);
        const secPrefix = 'WEEK_DATE_W' + weekNum + '_' + sec + ':';
        const secEntry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(secPrefix));
        if (secEntry) return secEntry.replace(secPrefix, '');
      }
      const genPrefix = 'WEEK_DATE_W' + weekNum + ':';
      const genEntry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(genPrefix));
      if (genEntry) return genEntry.replace(genPrefix, '');

      const lecPrefix = 'LEC_DATE_W' + weekNum + ':';
      const lecEntry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(lecPrefix));
      if (lecEntry) return lecEntry.replace(lecPrefix, '');
    }
    if (record && record.date) return record.date;
    if (record && record.created_at) {
      try {
        return record.created_at.split('T')[0];
      } catch (e) {}
    }
    return '';
  };

  const getSectionInstructorName = (subId, sec) => {
    return resolveSectionTA(subId, sec, allAdmins, allSubjects);
  };

  const getStudentSubSection = (student, subId) => {
    if (student && Array.isArray(student.assigned_subjects)) {
      const match = student.assigned_subjects.find(entry => typeof entry === 'string' && entry.startsWith(subId + ':'));
      if (match) return normalizeSection(match.split(':')[1]);
    }
    return normalizeSection(student?.section || 'S1');
  };

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async (forceRefresh = false) => {
    try {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);

      const isSuper = isSuperUser(user);

      if (forceRefresh) {
        cacheManager.invalidate('admin_users_base');
        cacheManager.invalidate('admin_subjects_base');
      }

      const { allUsersList, allSubList } = await getAdminBaseData(user, forceRefresh);
      const adminsList = allUsersList.filter(u => u.role === 'admin' || u.role === 'super_admin' || isSuperUser(u));
      setAllAdmins(adminsList);

      const freshCurrentUser = allUsersList.find(u => u.user_id === user.user_id) || user;
      const rawAssigned = Array.isArray(freshCurrentUser?.assigned_subjects) ? freshCurrentUser.assigned_subjects : [];
      const assignedSubIds = rawAssigned.map(entry => entry.split(':')[0]);

      // Keep full subjects list so report shows student's entire schedule
      setAllSubjects(allSubList);
      setParsedGradeConfigs(parseGradeConfigs(allSubList));
      const studentsOnly = allUsersList.filter(u => u.role === 'student');
      setAllStudents(studentsOnly);

      if (studentsOnly.length > 0) {
        const target = selectedStudent ? studentsOnly.find(s => s.user_id === selectedStudent.user_id) || studentsOnly[0] : studentsOnly[0];
        handleSelectStudent(target, forceRefresh);
      }
    } catch (err) {
      console.error('Fetch report initial data error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleSelectStudent = async (stu) => {
    if (!stu) return;
    setSelectedStudent(stu);
    setGradeDrafts({});
    setDirtyGradeSubs({});

    try {
      // Direct live queries to attendance & grades (include custom_grades so custom columns are never lost)
      const [attRes, grdRes] = await Promise.all([
        supabase.from('attendance').select('student_id, subject_id, week_number, status, created_at').eq('student_id', stu.user_id),
        supabase.from('grades').select('student_id, subject_id, quiz_1, quiz_2, project, attendance_score, final_grade, custom_grades').eq('student_id', stu.user_id)
      ]);

      let attData = attRes.data || [];
      let grdData = grdRes.data || [];

      // High-reliability fallback if direct table queries fail or are blocked by RLS
      if (attRes.error || grdRes.error || (attData.length === 0 && grdData.length === 0)) {
        try {
          const { attendance: backupAtt, grades: backupGrd } = await getBackupAttendanceAndGrades();
          if (attData.length === 0 && backupAtt.length > 0) {
            attData = backupAtt.filter(r => r.student_id === stu.user_id);
          }
          if (grdData.length === 0 && backupGrd.length > 0) {
            grdData = backupGrd.filter(r => r.student_id === stu.user_id);
          }
        } catch (fbErr) {
          console.warn('Student report fallback notice:', fbErr);
        }
      }

      setStudentAttendance(attData);
      setStudentGrades(grdData);
    } catch (err) {
      console.error('Fetch student report error:', err);
    }
  };

  const filteredStudents = allStudents.filter(s => {
    const matchSearch = s.name.toLowerCase().includes(searchTerm.toLowerCase()) || s.user_id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchYear = selectedYearFilter === 'all' || inferStudentYear(s.user_id, s.year_level) === selectedYearFilter;
    const matchSection = selectedSectionFilter === 'all' || normalizeSection(s.section || 'S1') === normalizeSection(selectedSectionFilter);
    return matchSearch && matchYear && matchSection;
  });

  const enrolledSubjects = allSubjects.filter(sub => {
    if (!selectedStudent) return false;
    const isEnrolledInSub = Array.isArray(sub.enrolled_students) && sub.enrolled_students.includes(selectedStudent.user_id);
    const hasAssignedEntry = Array.isArray(selectedStudent.assigned_subjects) && selectedStudent.assigned_subjects.some(e => typeof e === 'string' && e.startsWith(sub.id + ':'));
    return isEnrolledInSub || hasAssignedEntry;
  });

  // Mobile quick switcher navigation index
  const currentStudentIndex = filteredStudents.findIndex(s => s.user_id === selectedStudent?.user_id);
  const handlePrevStudent = () => {
    if (currentStudentIndex > 0) {
      handleSelectStudent(filteredStudents[currentStudentIndex - 1]);
    }
  };
  const handleNextStudent = () => {
    if (currentStudentIndex >= 0 && currentStudentIndex < filteredStudents.length - 1) {
      handleSelectStudent(filteredStudents[currentStudentIndex + 1]);
    }
  };

  const handleOpenPdfModal = () => {
    setPdfOptions({
      includeAttendanceDetails: true,
      includeGrades: true,
      includeQuizzes: true,
      includeProject: true,
      includeAttendanceScore: true,
      includeTotal: true,
      selectedSubjectIds: enrolledSubjects.map(s => s.id)
    });
    setShowPdfModal(true);
  };

  const handleGeneratePdf = () => {
    setShowPdfModal(false);
    printStudentReportPDF({
      student: { ...selectedStudent, year_level: inferStudentYear(selectedStudent.user_id, selectedStudent.year_level) },
      subjects: enrolledSubjects,
      grades: studentGrades,
      attendance: studentAttendance,
      options: {
        ...pdfOptions,
        getSectionInstructorName: (subId, sec) => getSectionInstructorName(subId, sec)
      }
    });
  };

  const togglePdfSubject = (subId) => {
    setPdfOptions(prev => {
      const exists = prev.selectedSubjectIds.includes(subId);
      return {
        ...prev,
        selectedSubjectIds: exists ? prev.selectedSubjectIds.filter(id => id !== subId) : [...prev.selectedSubjectIds, subId]
      };
    });
  };

  // ─── Quick-Edit Helpers & Handlers ───────────────────────────────────────────
  const getSessionToken = () => {
    let token = localStorage.getItem('gradely_session_token') || user?.session_token || null;
    if (!token) {
      try {
        const adminData = JSON.parse(localStorage.getItem('gradely_admin_session') || '{}');
        if (adminData?.session_token) token = adminData.session_token;
      } catch (_) {}
    }
    return token;
  };

  const canEditSubject = (sub) => {
    if (!sub || !user) return false;
    if (isSuperUser(user)) return true;
    const freshAdmin = allAdmins.find(a => a.user_id === user.user_id) || user;
    const rawAssigned = Array.isArray(freshAdmin?.assigned_subjects) ? freshAdmin.assigned_subjects : [];
    const assignedSubIds = rawAssigned.map(entry => String(entry).split(':')[0]);
    if (assignedSubIds.includes(sub.id)) return true;
    if (sub.instructor_id && String(sub.instructor_id).toLowerCase() === String(user.user_id).toLowerCase()) return true;
    if (user.name && sub.instructor_name && sub.instructor_name.trim().toLowerCase() === user.name.trim().toLowerCase()) return true;
    if (selectedStudent && user.name) {
      const secTA = getSectionInstructorName(sub.id, getStudentSubSection(selectedStudent, sub.id));
      if (secTA && secTA.trim().toLowerCase() === user.name.trim().toLowerCase()) return true;
    }
    return false;
  };

  const getSubCustomCols = (subId) => {
    return (parsedGradeConfigs.customColumns || []).filter(c => c.scope === 'global' || c.scope === subId);
  };

  const handleQuickCycleAttendance = async (sub, weekNum, mode = 'section') => {
    if (!selectedStudent || !canEditSubject(sub)) return;
    const effWeek = mode === 'lecture' ? 100 + weekNum : weekNum;
    const key = `${sub.id}_${effWeek}`;
    if (savingAttKey === key) return;

    const existingRec = studentAttendance.find(a => a.subject_id === sub.id && Number(a.week_number) === effWeek);
    const curStatus = existingRec?.status || 'unrecorded';
    const cycleOrder = ['unrecorded', 'present', 'absent', 'late', 'excused'];
    const curIdx = cycleOrder.indexOf(curStatus);
    const nextStatus = cycleOrder[(curIdx + 1) % cycleOrder.length];

    // Optimistic instant UI update
    const prevAttendance = studentAttendance;
    setStudentAttendance(prev => {
      const idx = prev.findIndex(a => a.subject_id === sub.id && Number(a.week_number) === effWeek);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], status: nextStatus };
        return copy;
      }
      return [...prev, {
        student_id: selectedStudent.user_id,
        subject_id: sub.id,
        week_number: effWeek,
        status: nextStatus,
        created_at: new Date().toISOString()
      }];
    });

    setSavingAttKey(key);
    try {
      const token = getSessionToken();
      let saved = false;
      try {
        const { error: rpcErr } = await supabase.rpc('save_attendance_record', {
          p_student_id: selectedStudent.user_id,
          p_subject_id: sub.id,
          p_week_number: effWeek,
          p_status: nextStatus,
          p_session_token: token
        });
        if (!rpcErr) saved = true;
      } catch (_) {}

      if (!saved) {
        const { error: upsertErr } = await supabase.from('attendance').upsert({
          student_id: selectedStudent.user_id,
          subject_id: sub.id,
          week_number: effWeek,
          status: nextStatus
        }, { onConflict: 'student_id,subject_id,week_number' });
        if (!upsertErr) saved = true;
      }

      if (saved) {
        cacheManager.invalidate('att_' + (mode === 'lecture' ? 'lec_' : 'sec_') + sub.id + '_w' + weekNum);
        cacheManager.invalidate('student_data_' + selectedStudent.user_id);
        cacheManager.invalidate('rep_' + selectedStudent.user_id);
        const labelMap = { present: 'حاضر ✓', absent: 'غائب ✗', late: 'تأخير', excused: 'عذر', unrecorded: 'لم يرصد' };
        setQuickEditNotice(`✅ تم حفظ ${mode === 'lecture' ? 'محاضرة' : 'أسبوع'} ${weekNum} (${labelMap[nextStatus]}) في ${sub.name}`);
        setTimeout(() => setQuickEditNotice(''), 3000);
      } else {
        setStudentAttendance(prevAttendance);
        setQuickEditNotice('❌ تعذر حفظ تعديل الغياب — يرجى المحاولة مرة أخرى');
        setTimeout(() => setQuickEditNotice(''), 4000);
      }
    } catch (err) {
      console.error('Quick attendance edit error:', err);
      setStudentAttendance(prevAttendance);
      setQuickEditNotice('❌ حدث خطأ أثناء حفظ تعديل الغياب');
      setTimeout(() => setQuickEditNotice(''), 4000);
    } finally {
      setSavingAttKey(null);
    }
  };

  const handleQuickGradeInputChange = (sub, field, val) => {
    const existing = studentGrades.find(grd => grd.subject_id === sub.id) || {};
    const existingCustom = (existing.custom_grades && typeof existing.custom_grades === 'object') ? existing.custom_grades : {};
    setGradeDrafts(prev => ({
      ...prev,
      [sub.id]: {
        quiz_1: existing.quiz_1 ?? '',
        quiz_2: existing.quiz_2 ?? '',
        project: existing.project ?? '',
        attendance_score: existing.attendance_score ?? '',
        ...existingCustom,
        ...(prev[sub.id] || {}),
        [field]: val
      }
    }));
    setDirtyGradeSubs(prev => ({ ...prev, [sub.id]: true }));
  };

  const handleSaveQuickGrades = async (sub) => {
    if (!selectedStudent || !canEditSubject(sub)) return;
    const draft = gradeDrafts[sub.id];
    if (!draft) return;

    setSavingSubId(sub.id);
    try {
      const existing = studentGrades.find(grd => grd.subject_id === sub.id) || {};
      const existingCustom = (existing.custom_grades && typeof existing.custom_grades === 'object') ? existing.custom_grades : {};
      const customCols = getSubCustomCols(sub.id);

      const q1 = parseFloat(draft.quiz_1) || 0;
      const q2 = parseFloat(draft.quiz_2) || 0;
      const prj = parseFloat(draft.project) || 0;
      const att = parseFloat(draft.attendance_score) || 0;

      const updatedCustom = { ...existingCustom };
      let customSum = 0;
      customCols.forEach(col => {
        const val = parseFloat(draft[col.id]) || 0;
        updatedCustom[col.id] = val;
        customSum += val;
      });

      const finalTotal = q1 + q2 + prj + att + customSum;
      const payloadRow = {
        student_id: String(selectedStudent.user_id).trim(),
        subject_id: sub.id,
        quiz_1: q1,
        quiz_2: q2,
        project: prj,
        attendance_score: att,
        final_grade: finalTotal,
        custom_grades: updatedCustom
      };

      const token = getSessionToken();
      let saved = false;
      let lastErr = null;
      try {
        const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
          p_grades: [payloadRow],
          p_session_token: token
        });
        if (!rpcErr) saved = true;
        else lastErr = rpcErr;
      } catch (ex) {
        lastErr = ex;
      }

      if (!saved) {
        const { error: upsertErr } = await supabase
          .from('grades')
          .upsert([payloadRow], { onConflict: 'student_id,subject_id' });
        if (!upsertErr) saved = true;
        else throw new Error(lastErr?.message || upsertErr?.message || 'تعذر حفظ الدرجات');
      }

      // Update local studentGrades state
      setStudentGrades(prev => {
        const idx = prev.findIndex(g => g.subject_id === sub.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], ...payloadRow };
          return copy;
        }
        return [...prev, payloadRow];
      });

      setDirtyGradeSubs(prev => {
        const copy = { ...prev };
        delete copy[sub.id];
        return copy;
      });

      cacheManager.invalidate('grades_' + sub.id);
      cacheManager.invalidate('student_data_' + selectedStudent.user_id);
      cacheManager.invalidate('rep_' + selectedStudent.user_id);

      setQuickEditNotice(`✅ تم حفظ تعديلات درجات (${selectedStudent.name}) في مادة ${sub.name} بنجاح!`);
      setTimeout(() => setQuickEditNotice(''), 4000);
    } catch (err) {
      console.error('Quick save grades error:', err);
      setQuickEditNotice(`❌ تعذر حفظ الدرجات: ${err.message || 'يرجى المحاولة مرة أخرى'}`);
      setTimeout(() => setQuickEditNotice(''), 5000);
    } finally {
      setSavingSubId(null);
    }
  };

  if (loading) {
    return <div style={{padding:'3rem',textAlign:'center',color:'var(--text-muted)'}}>جاري تحميل تقارير الطلاب...</div>;
  }

  return (
    <div className="fade-in">
      {/* Top Header */}
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.5rem',flexWrap:'wrap',gap:'1rem'}}>
        <div>
          <h2 style={{margin:0,fontSize:'clamp(1.25rem, 4vw, 1.6rem)',fontWeight:800}}>التقرير الشامل للطالب</h2>
          <p className="text-muted" style={{margin:'5px 0 0 0',fontSize:'0.9rem'}}>استعراض وتصدير السجل الأكاديمي والغياب لكل طالب</p>
        </div>
        <div style={{display:'flex',gap:'10px',alignItems:'center',flexWrap:'wrap',width:'100%',maxWidth:'max-content'}}>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setQuickEditMode(prev => !prev)}
            style={{
              color: quickEditMode ? '#fff' : '#c4b5fd',
              borderColor: quickEditMode ? 'var(--success)' : 'rgba(139, 92, 246, 0.5)',
              background: quickEditMode ? 'var(--success)' : 'rgba(139, 92, 246, 0.12)',
              padding: '8px 16px',
              fontSize: '0.88rem',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: '7px'
            }}
            title="تفعيل التعديل السريع للدرجات وأسابيع الغياب مباشرة من هذه الصفحة"
          >
            <Edit3 size={16} /> {quickEditMode ? 'إنهاء التعديل السريع ✓' : 'تفعيل التعديل السريع'}
          </button>
          <button 
            className="btn-secondary" 
            onClick={() => fetchInitialData(true)}
            disabled={refreshing}
            style={{padding:'8px 14px',fontSize:'0.85rem',display:'flex',alignItems:'center',gap:'6px'}}
            title="تحديث فوري لبيانات الدرجات والغياب"
          >
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} /> {refreshing ? 'جاري التحديث...' : 'تحديث البيانات'}
          </button>
          {selectedStudent && (
            <button 
              className="btn-secondary" 
              onClick={handleOpenPdfModal} 
              style={{
                color:'var(--success)',
                borderColor:'rgba(16, 185, 129, 0.4)',
                background:'rgba(16, 185, 129, 0.08)',
                padding:'8px 18px',
                fontSize:'0.92rem',
                fontWeight:700,
                display:'flex',
                alignItems:'center',
                gap:'8px'
              }}
            >
              <Printer size={18} /> تصدير تقرير الطالب PDF
            </button>
          )}
        </div>
      </div>

      {/* Quick-Edit Active Banner & Instant Feedback Toast */}
      {quickEditMode && (
        <div
          className="fade-in"
          style={{
            background: 'rgba(139, 92, 246, 0.12)',
            border: '1.5px solid rgba(139, 92, 246, 0.45)',
            borderRadius: '12px',
            padding: '11px 16px',
            marginBottom: '1.2rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '0.86rem'
          }}
        >
          <div style={{color:'var(--text-main)',fontWeight:700}}>
            ✏️ <span style={{color:'#c4b5fd'}}>وضع التعديل السريع مُفعّل:</span> اضغط مباشرة على أي <strong>أسبوع</strong> لتغيير حالته وحفظها فوراً، وعدّل أي <strong>درجة</strong> ثم اضغط «حفظ درجات المادة».
          </div>
          {quickEditNotice && (
            <span style={{
              fontWeight: 800,
              fontSize: '0.84rem',
              color: quickEditNotice.startsWith('✅') ? 'var(--success)' : 'var(--danger)',
              background: 'rgba(15, 23, 42, 0.45)',
              padding: '4px 10px',
              borderRadius: '6px'
            }}>
              {quickEditNotice}
            </span>
          )}
        </div>
      )}

      {!quickEditMode && quickEditNotice && (
        <div
          className="fade-in"
          style={{
            background: quickEditNotice.startsWith('✅') ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            border: '1px solid ' + (quickEditNotice.startsWith('✅') ? 'var(--success)' : 'var(--danger)'),
            color: quickEditNotice.startsWith('✅') ? 'var(--success)' : 'var(--danger)',
            borderRadius: '10px',
            padding: '10px 14px',
            marginBottom: '1.2rem',
            fontWeight: 700,
            fontSize: '0.88rem'
          }}
        >
          {quickEditNotice}
        </div>
      )}

      {/* MOBILE COMPACT STUDENT SWITCHER & SEARCH ACCORDION (Visible on screens <= 960px) */}
      <div className="panel student-report-mobile-selector" style={{padding:'12px 14px',marginBottom:'1.2rem',borderRadius:'12px',border:'1px solid rgba(79, 70, 229, 0.3)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
          <div style={{display:'flex',alignItems:'center',gap:'8px',flex:1,minWidth:'180px'}}>
            <div style={{background:'rgba(79, 70, 229, 0.15)',color:'var(--primary-hover)',borderRadius:'8px',padding:'6px 10px',display:'flex',alignItems:'center',justifyContent:'center'}}>
              <Users size={18} />
            </div>
            <div>
              <div style={{fontSize:'0.72rem',color:'var(--text-muted)'}}>الطالب المحدد حالياً:</div>
              <div style={{fontWeight:800,fontSize:'0.95rem',color:'var(--text-main)',lineHeight:'1.3'}}>
                {selectedStudent ? selectedStudent.name : 'لم يتم اختيار طالب'}
              </div>
            </div>
          </div>

          <div style={{display:'flex',gap:'6px',alignItems:'center'}}>
            <button 
              type="button" 
              onClick={handlePrevStudent} 
              disabled={currentStudentIndex <= 0}
              style={{
                background:'var(--bg)',
                border:'1px solid var(--border)',
                color:'var(--text-main)',
                borderRadius:'8px',
                padding:'6px 9px',
                cursor: currentStudentIndex <= 0 ? 'not-allowed' : 'pointer',
                opacity: currentStudentIndex <= 0 ? 0.35 : 1,
                display:'flex',
                alignItems:'center'
              }}
              title="الطالب السابق"
            >
              <ChevronRight size={16} />
            </button>
            <button 
              type="button" 
              onClick={handleNextStudent} 
              disabled={currentStudentIndex < 0 || currentStudentIndex >= filteredStudents.length - 1}
              style={{
                background:'var(--bg)',
                border:'1px solid var(--border)',
                color:'var(--text-main)',
                borderRadius:'8px',
                padding:'6px 9px',
                cursor: (currentStudentIndex < 0 || currentStudentIndex >= filteredStudents.length - 1) ? 'not-allowed' : 'pointer',
                opacity: (currentStudentIndex < 0 || currentStudentIndex >= filteredStudents.length - 1) ? 0.35 : 1,
                display:'flex',
                alignItems:'center'
              }}
              title="الطالب التالي"
            >
              <ChevronLeft size={16} />
            </button>
            <button 
              type="button"
              className="btn-primary"
              onClick={() => setMobilePickerOpen(!mobilePickerOpen)}
              style={{padding:'6px 12px',fontSize:'0.85rem',minHeight:'34px',display:'flex',alignItems:'center',gap:'4px'}}
            >
              {mobilePickerOpen ? <ChevronUp size={15} /> : <Search size={14} />}
              <span>{mobilePickerOpen ? 'إغلاق القائمة' : 'تغيير الطالب'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible search and student list for mobile */}
        {mobilePickerOpen && (
          <div className="fade-in" style={{marginTop:'12px',paddingTop:'12px',borderTop:'1px solid var(--border)'}}>
            {/* Search Input */}
            <div style={{position:'relative',marginBottom:'8px'}}>
              <Search size={16} style={{position:'absolute',right:'10px',top:'50%',transform:'translateY(-50%)',color:'var(--text-muted)'}} />
              <input 
                type="text" 
                className="input-field" 
                placeholder="بحث بالاسم أو الرقم الأكاديمي..." 
                value={searchTerm} 
                onChange={e=>setSearchTerm(e.target.value)} 
                style={{paddingRight:'34px',fontSize:'0.85rem',minHeight:'38px'}} 
              />
            </div>

            {/* Filters */}
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'6px',marginBottom:'10px'}}>
              <select className="input-field" value={selectedYearFilter} onChange={e=>setSelectedYearFilter(e.target.value)} style={{padding:'6px 8px',fontSize:'0.82rem',minHeight:'38px'}}>
                <option value="all">كل الفرق</option>
                <option value="1">الفرقة 1</option>
                <option value="2">الفرقة 2</option>
                <option value="3">الفرقة 3</option>
                <option value="4">الفرقة 4</option>
              </select>
              <select className="input-field" value={selectedSectionFilter} onChange={e=>setSelectedSectionFilter(e.target.value)} style={{padding:'6px 8px',fontSize:'0.82rem',minHeight:'38px'}}>
                <option value="all">كل السكاشن</option>
                <option value="S1">S1</option>
                <option value="S2">S2</option>
                <option value="S3">S3</option>
                <option value="S4">S4</option>
                <option value="S5">S5</option>
                <option value="S6">S6</option>
              </select>
            </div>

            {/* Compact Student Cards List */}
            <div style={{maxHeight:'280px',overflowY:'auto',display:'flex',flexDirection:'column',gap:'6px',paddingLeft:'2px'}}>
              {filteredStudents.map(s => {
                const isSelected = selectedStudent?.user_id === s.user_id;
                return (
                  <div 
                    key={s.id || s.user_id} 
                    onClick={() => {
                      handleSelectStudent(s, true);
                      setMobilePickerOpen(false);
                    }} 
                    style={{
                      padding:'8px 10px',
                      borderRadius:'8px',
                      cursor:'pointer',
                      transition:'all 0.15s ease',
                      background: isSelected ? 'rgba(79, 70, 229, 0.2)' : 'var(--bg)',
                      border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                      display:'flex',
                      justifyContent:'space-between',
                      alignItems:'center'
                    }}
                  >
                    <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                      <span className="badge" style={{fontSize:'0.75rem',padding:'2px 6px'}}>
                        {normalizeSection(s.section || 'S1')}
                      </span>
                      <div style={{fontWeight:700,fontSize:'0.88rem',color: isSelected ? 'var(--primary-hover)' : 'var(--text-main)',lineHeight:'1.3'}}>
                        {s.name}
                      </div>
                    </div>
                    <div style={{fontSize:'0.78rem',color:'var(--text-muted)',fontFamily:'monospace'}}>
                      {s.user_id}
                    </div>
                  </div>
                );
              })}
              {filteredStudents.length === 0 && (
                <div style={{textAlign:'center',padding:'1.5rem',color:'var(--text-muted)',fontSize:'0.85rem'}}>
                  لا يوجد طلاب يطابقون البحث
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Two-Column Layout (Responsive CSS Grid) */}
      <div className="student-report-grid">
        
        {/* LEFT COLUMN: Student Details & Subject Cards */}
        <div style={{minWidth: 0, width: '100%'}}>
          {selectedStudent ? (
            <div className="fade-in">
              {/* Student Header Card with Badges */}
              <div className="panel" style={{marginBottom:'1.2rem',padding:'clamp(12px, 2.5vw, 20px)',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'0.8rem'}}>
                <div>
                  <h3 style={{margin:'0 0 4px 0',fontSize:'clamp(1.2rem, 3.5vw, 1.45rem)',fontWeight:800,color:'var(--text-main)'}}>
                    {selectedStudent.name}
                  </h3>
                </div>
                <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
                  <span className="badge" style={{background:'var(--bg)',border:'1px solid var(--border)',padding:'5px 10px',fontSize:'0.85rem',fontWeight:700}}>
                    {selectedStudent.user_id}
                  </span>
                  <span className="badge" style={{background:'rgba(79, 70, 229, 0.12)',color:'var(--primary-hover)',border:'1px solid rgba(79, 70, 229, 0.25)',padding:'5px 10px',fontSize:'0.85rem',fontWeight:700}}>
                    فرقة الطالب: {inferStudentYear(selectedStudent.user_id, selectedStudent.year_level)}
                  </span>
                  <span className="badge" style={{background:'rgba(16, 185, 129, 0.12)',color:'var(--success)',border:'1px solid rgba(16, 185, 129, 0.25)',padding:'5px 10px',fontSize:'0.85rem',fontWeight:700}}>
                    السكشن الأساسي: {normalizeSection(selectedStudent.section || 'S1')}
                  </span>
                </div>
              </div>

              {/* Enrolled Subjects Cards */}
              <div style={{display:'flex',flexDirection:'column',gap:'1.2rem'}}>
                {enrolledSubjects.map(sub => {
                  const rawG = studentGrades.find(grd => grd.subject_id === sub.id) || {};
                  const rawCustom = (rawG.custom_grades && typeof rawG.custom_grades === 'object') ? rawG.custom_grades : {};
                  const subDraft = gradeDrafts[sub.id];
                  const g = subDraft ? { ...rawG, ...rawCustom, ...subDraft } : { ...rawG, ...rawCustom };
                  const customCols = getSubCustomCols(sub.id);
                  const canEditThisSub = quickEditMode && canEditSubject(sub);
                  const isDirty = !!dirtyGradeSubs[sub.id];
                  const isSavingThisSub = savingSubId === sub.id;

                  const activeAttMode = subjectAttMode[sub.id] || 'section';
                  const subAtt = studentAttendance.filter(a => a.subject_id === sub.id);
                  const modeAtt = subAtt.filter(a => activeAttMode === 'lecture' ? Number(a.week_number) > 100 : Number(a.week_number) <= 50);
                  const totalAttended = modeAtt.filter(a => a.status === 'present' || a.status === 'late' || a.status === 'excused').length;
                  const totalAbsent = modeAtt.filter(a => a.status === 'absent').length;
                  const totalWeeks = sub.total_weeks || 12;

                  let subTotal = (parseFloat(g.quiz_1) || 0) + (parseFloat(g.quiz_2) || 0) + (parseFloat(g.project) || 0) + (parseFloat(g.attendance_score) || 0);
                  customCols.forEach(c => { subTotal += (parseFloat(g[c.id]) || 0); });

                  return (
                    <div
                      key={sub.id}
                      className="panel"
                      style={{
                        padding:'clamp(14px, 3vw, 22px)',
                        position:'relative',
                        border: canEditThisSub ? '1.5px solid rgba(139, 92, 246, 0.4)' : undefined
                      }}
                    >
                      
                      {/* Subject Top Row: Responsive Title & Badges */}
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',flexWrap:'wrap',gap:'0.8rem'}}>
                        <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                          <h4 style={{margin:0,fontSize:'clamp(1.15rem, 3vw, 1.35rem)',fontWeight:800,color:'var(--primary-hover)'}}>
                            {sub.name}
                          </h4>
                          <span className="badge" style={{background:'rgba(16, 185, 129, 0.15)',color:'var(--success)',border:'1px solid rgba(16, 185, 129, 0.3)',fontSize:'0.85rem',fontWeight:800}}>
                            السكشن: {getStudentSubSection(selectedStudent, sub.id)}
                          </span>
                          <span className="badge" style={{background:'rgba(79, 70, 229, 0.1)',color:'var(--primary-hover)',border:'1px solid rgba(79, 70, 229, 0.25)',fontSize:'0.8rem'}}>
                            فرقة المقرر: {normalizeYear(sub.year_level)}
                          </span>
                          {isStudentGradeWithheld(sub, selectedStudent?.user_id) && (
                            <span className="badge" style={{background:'rgba(239, 68, 68, 0.14)',color:'#fca5a5',border:'1px solid rgba(239, 68, 68, 0.4)',fontSize:'0.78rem',fontWeight:800}}>
                              🔒 النتيجة محجوبة عن الطالب
                            </span>
                          )}
                          {quickEditMode && !canEditThisSub && (
                            <span className="badge" style={{background:'rgba(148, 163, 184, 0.12)',color:'var(--text-muted)',border:'1px solid var(--border)',fontSize:'0.75rem',display:'inline-flex',alignItems:'center',gap:'4px'}}>
                              <Lock size={11} /> للعرض فقط
                            </span>
                          )}
                        </div>
                        <div style={{display:'flex',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
                          <div style={{fontSize:'0.88rem',color:'var(--text-muted)'}}>
                            المعيد: <strong style={{color:'var(--text-main)'}}>{getSectionInstructorName(sub.id, getStudentSubSection(selectedStudent, sub.id))}</strong>
                          </div>
                          {canEditThisSub && isDirty && (
                            <button
                              type="button"
                              disabled={isSavingThisSub}
                              onClick={() => handleSaveQuickGrades(sub)}
                              style={{
                                background: 'var(--success)',
                                color: '#fff',
                                border: 'none',
                                borderRadius: '8px',
                                padding: '6px 14px',
                                fontWeight: 800,
                                fontSize: '0.84rem',
                                cursor: isSavingThisSub ? 'wait' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              <Save size={15} /> {isSavingThisSub ? 'جاري الحفظ...' : 'حفظ درجات المادة'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Metric Cards (View or Quick-Edit Inputs) */}
                      <div className="student-metrics-grid">
                        <div className="panel" style={{background:'rgba(79, 70, 229, 0.15)',border:'1px solid rgba(79, 70, 229, 0.35)',borderRadius:'10px',padding:'10px 6px',textAlign:'center'}}>
                          <div style={{fontSize:'clamp(0.75rem, 2.5vw, 0.85rem)',color:'var(--primary-hover)',fontWeight:700,marginBottom:'4px'}}>المجموع</div>
                          <div style={{fontWeight:800,fontSize:'clamp(1.2rem, 4vw, 1.45rem)',color:'var(--primary-hover)'}}>
                            {formatGradeNumber(subTotal)}
                          </div>
                        </div>

                        {[
                          { key: 'attendance_score', label: 'الحضور', color: 'var(--success)' },
                          { key: 'project', label: 'المشروع', color: 'var(--text-main)' },
                          { key: 'quiz_2', label: 'كويز 2', color: 'var(--text-main)' },
                          { key: 'quiz_1', label: 'كويز 1', color: 'var(--text-main)' },
                          ...customCols.map(c => ({ key: c.id, label: c.label, color: '#c4b5fd' }))
                        ].map(item => (
                          <div key={item.key} className="panel" style={{background:'var(--bg)',border: canEditThisSub ? '1px solid rgba(139, 92, 246, 0.35)' : '1px solid var(--border)',borderRadius:'10px',padding:'10px 6px',textAlign:'center'}}>
                            <div style={{fontSize:'clamp(0.75rem, 2.5vw, 0.85rem)',color:'var(--text-muted)',fontWeight:600,marginBottom:'4px'}}>{item.label}</div>
                            {canEditThisSub ? (
                              <input
                                type="number"
                                step="any"
                                value={g[item.key] ?? ''}
                                placeholder="0"
                                onChange={e => handleQuickGradeInputChange(sub, item.key, e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') handleSaveQuickGrades(sub); }}
                                style={{
                                  width: '72px',
                                  maxWidth: '100%',
                                  padding: '4px 6px',
                                  textAlign: 'center',
                                  fontWeight: 800,
                                  fontSize: '1.05rem',
                                  borderRadius: '6px',
                                  border: '1px solid var(--primary)',
                                  background: 'var(--surface)',
                                  color: item.color
                                }}
                              />
                            ) : (
                              <div style={{fontWeight:800,fontSize:'clamp(1.2rem, 4vw, 1.45rem)',color:item.color}}>
                                {g[item.key] !== null && g[item.key] !== undefined && g[item.key] !== '' ? formatGradeNumber(g[item.key]) : "لم ترصد"}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Always Visible Detailed Week-by-Week Attendance Pills (Clickable in Quick-Edit Mode!) */}
                      <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'10px',padding:'12px',marginBottom:'1rem'}}>
                        <div style={{fontSize:'0.85rem',fontWeight:700,color:'var(--text-muted)',marginBottom:'10px',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'8px'}}>
                          <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                            <span>📅 تفاصيل حضور الأسابيع:</span>
                            <div style={{display:'inline-flex',gap:'4px',background:'var(--surface)',padding:'2px',borderRadius:'6px',border:'1px solid var(--border)'}}>
                              <button
                                type="button"
                                onClick={() => setSubjectAttMode(prev => ({ ...prev, [sub.id]: 'section' }))}
                                style={{
                                  padding:'2px 8px',borderRadius:'4px',border:'none',cursor:'pointer',fontSize:'0.74rem',fontWeight:700,
                                  background: activeAttMode === 'section' ? 'var(--primary)' : 'transparent',
                                  color: activeAttMode === 'section' ? '#fff' : 'var(--text-muted)'
                                }}
                              >
                                🏢 السكاشن
                              </button>
                              <button
                                type="button"
                                onClick={() => setSubjectAttMode(prev => ({ ...prev, [sub.id]: 'lecture' }))}
                                style={{
                                  padding:'2px 8px',borderRadius:'4px',border:'none',cursor:'pointer',fontSize:'0.74rem',fontWeight:700,
                                  background: activeAttMode === 'lecture' ? '#0d9488' : 'transparent',
                                  color: activeAttMode === 'lecture' ? '#fff' : 'var(--text-muted)'
                                }}
                              >
                                🏛️ المحاضرات
                              </button>
                            </div>
                          </div>
                          <span style={{fontSize:'0.78rem',fontWeight: canEditThisSub ? 700 : 'normal', color: canEditThisSub ? '#c4b5fd' : 'var(--text-muted)'}}>
                            {canEditThisSub ? '👆 اضغط على أي أسبوع لتغيير حالته فوراً' : <>إجمالي الأسابيع: <strong>{totalWeeks}</strong></>}
                          </span>
                        </div>
                        <div className="student-weeks-grid">
                          {Array.from({ length: totalWeeks }, (_, i) => i + 1).map(w => {
                            const effWeek = activeAttMode === 'lecture' ? 100 + w : w;
                            const record = subAtt.find(a => Number(a.week_number) === effWeek);
                            let stLabel = 'لم يرصد';
                            let stColor = 'var(--text-muted)';
                            let stBg = 'var(--surface)';
                            let stBorder = 'var(--border)';

                            const isRecorded = record && record.status && record.status !== 'unrecorded';
                            const specialStatus = getSubjectWeekStatus(sub, w, activeAttMode);

                            if (isRecorded) {
                              if (record.status === 'present') { stLabel = 'حاضر ✓'; stColor = 'var(--success)'; stBg = 'rgba(16, 185, 129, 0.1)'; stBorder = 'rgba(16, 185, 129, 0.25)'; }
                              else if (record.status === 'absent') { stLabel = 'غائب ✗'; stColor = 'var(--danger)'; stBg = 'rgba(239, 68, 68, 0.1)'; stBorder = 'rgba(239, 68, 68, 0.25)'; }
                              else if (record.status === 'late') { stLabel = 'تأخير'; stColor = 'var(--warning)'; stBg = 'rgba(245, 158, 11, 0.1)'; stBorder = 'rgba(245, 158, 11, 0.25)'; }
                              else if (record.status === 'excused') { stLabel = 'عذر'; stColor = '#3b82f6'; stBg = 'rgba(59, 130, 246, 0.1)'; stBorder = 'rgba(59, 130, 246, 0.25)'; }
                            } else if (specialStatus) {
                              stLabel = `${specialStatus.icon} ${specialStatus.label}`;
                              stColor = specialStatus.color;
                              stBg = specialStatus.bg;
                              stBorder = specialStatus.border;
                            }

                            const stuSec = getStudentSubSection(selectedStudent, sub.id);
                            const wDate = getSubjectWeekDate(sub, w, stuSec, record);
                            const isSavingThisCell = savingAttKey === `${sub.id}_${effWeek}`;
                            return (
                              <div
                                key={w}
                                onClick={() => { if (canEditThisSub) handleQuickCycleAttendance(sub, w, activeAttMode); }}
                                title={canEditThisSub ? 'اضغط لتغيير حالة هذا الأسبوع (حاضر ← غائب ← تأخير ← عذر)' : undefined}
                                style={{
                                  background: stBg,
                                  border: (canEditThisSub ? '1.5px dashed ' : '1px solid ') + stBorder,
                                  borderRadius: '8px',
                                  padding: '6px 4px',
                                  textAlign: 'center',
                                  cursor: canEditThisSub ? 'pointer' : 'default',
                                  opacity: isSavingThisCell ? 0.6 : 1,
                                  transition: 'transform 0.1s ease, opacity 0.15s ease',
                                  userSelect: 'none'
                                }}
                              >
                                <div style={{fontSize: '0.72rem', color: 'var(--text-muted)'}}>
                                  {activeAttMode === 'lecture' ? `محاضرة ${w}` : `أسبوع ${w}`}
                                </div>
                                <div style={{fontWeight: 'bold', color: stColor, fontSize: '0.78rem', marginTop: '2px'}}>
                                  {isSavingThisCell ? '...' : stLabel}
                                </div>
                                {isRecorded && wDate && (
                                  <div style={{
                                    fontSize:'0.68rem',
                                    color:'#60a5fa',
                                    marginTop:'4px',
                                    background:'rgba(59, 130, 246, 0.12)',
                                    padding:'2px 4px',
                                    borderRadius:'4px',
                                    fontWeight:700,
                                    border:'1px solid rgba(59, 130, 246, 0.25)',
                                    display:'inline-block'
                                  }}>
                                    🗓️ {formatDisplayDate(wDate)}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Bottom Footer: Stats */}
                      <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:'20px',fontSize:'0.9rem',color:'var(--text-muted)',borderTop:'1px solid rgba(255,255,255,0.05)',paddingTop:'8px'}}>
                        <span>حضور: <strong style={{color:'var(--success)'}}>{totalAttended}</strong></span>
                        <span>غياب: <strong style={{color:'var(--danger)'}}>{totalAbsent}</strong></span>
                      </div>

                    </div>
                  );
                })}

                {enrolledSubjects.length === 0 && (
                  <div className="panel" style={{textAlign:'center',padding:'3rem',color:'var(--text-muted)'}}>
                    <BookOpen size={40} style={{marginBottom:'1rem',opacity:0.5}} />
                    <p style={{margin:0}}>لا توجد مواد مسجلة لهذا الطالب حالياً</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="panel" style={{textAlign:'center',padding:'4rem',color:'var(--text-muted)'}}>
              <BookOpen size={48} style={{marginBottom:'1rem',opacity:0.5}} />
              <h3>اختر طالباً من القائمة لعرض تقريره الأكاديمي الشامل</h3>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Desktop Search + Filters + Student Cards List (Visible on desktop > 960px) */}
        <div className="panel student-report-desktop-sidebar" style={{padding:'1rem'}}>
          
          {/* Search Input */}
          <div style={{position:'relative',marginBottom:'12px'}}>
            <Search size={18} style={{position:'absolute',right:'12px',top:'50%',transform:'translateY(-50%)',color:'var(--text-muted)'}} />
            <input 
              type="text" 
              className="input-field" 
              placeholder="بحث بالاسم أو الرقم..." 
              value={searchTerm} 
              onChange={e=>setSearchTerm(e.target.value)} 
              style={{paddingRight:'38px',fontSize:'0.9rem'}} 
            />
          </div>

          {/* Filters Bar: Year & Section */}
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px',marginBottom:'12px'}}>
            <select className="input-field" value={selectedYearFilter} onChange={e=>setSelectedYearFilter(e.target.value)} style={{padding:'6px 8px',fontSize:'0.85rem'}}>
              <option value="all">كل الفرق</option>
              <option value="1">الفرقة 1</option>
              <option value="2">الفرقة 2</option>
              <option value="3">الفرقة 3</option>
              <option value="4">الفرقة 4</option>
            </select>
            <select className="input-field" value={selectedSectionFilter} onChange={e=>setSelectedSectionFilter(e.target.value)} style={{padding:'6px 8px',fontSize:'0.85rem'}}>
              <option value="all">كل السكاشن</option>
              <option value="S1">S1</option>
              <option value="S2">S2</option>
              <option value="S3">S3</option>
              <option value="S4">S4</option>
              <option value="S5">S5</option>
              <option value="S6">S6</option>
            </select>
          </div>

          {/* Student Cards List */}
          <div style={{maxHeight:'650px',overflowY:'auto',display:'flex',flexDirection:'column',gap:'8px'}}>
            {filteredStudents.map(s => {
              const isSelected = selectedStudent?.user_id === s.user_id;
              return (
                <div 
                  key={s.id || s.user_id} 
                  onClick={()=>handleSelectStudent(s, true)} 
                  style={{
                    padding:'12px 14px',
                    borderRadius:'8px',
                    cursor:'pointer',
                    transition:'all 0.15s ease',
                    background: isSelected ? 'rgba(79, 70, 229, 0.15)' : 'var(--bg)',
                    border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                    display:'flex',
                    justifyContent:'space-between',
                    alignItems:'center'
                  }}
                >
                  <div style={{display:'flex',alignItems:'center',gap:'10px'}}>
                    <span className="badge" style={{background:'rgba(16, 185, 129, 0.1)',color:'var(--success)',border:'1px solid rgba(16, 185, 129, 0.2)',fontSize:'0.8rem',padding:'3px 6px',fontWeight:700}}>
                      {normalizeSection(s.section || 'S1')}
                    </span>
                    <div style={{textAlign:'right'}}>
                      <div style={{fontWeight:700,fontSize:'0.95rem',color: isSelected ? 'var(--primary-hover)' : 'var(--text-main)',lineHeight:'1.3'}}>
                        {s.name}
                      </div>
                    </div>
                  </div>
                  <div style={{fontSize:'0.8rem',color:'var(--text-muted)',fontFamily:'monospace'}}>
                    {s.user_id}
                  </div>
                </div>
              );
            })}
            {filteredStudents.length === 0 && (
              <div style={{textAlign:'center',padding:'2rem',color:'var(--text-muted)',fontSize:'0.9rem'}}>
                لا يوجد طلاب يطابقون البحث
              </div>
            )}
          </div>

        </div>

      </div>

      {/* PDF EXPORT OPTIONS MODAL */}
      {showPdfModal && selectedStudent && (
        <div 
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 'clamp(0.8rem, 3vw, 2rem)', boxSizing: 'border-box'
          }}
          onClick={e => { if (e.target === e.currentTarget) setShowPdfModal(false); }}
        >
          <div className="panel fade-in" style={{maxWidth: '520px', width: '100%', maxHeight: '90vh', overflowY: 'auto', border: '1px solid rgba(79, 70, 229, 0.35)', boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.85)', borderRadius: '16px', padding:'clamp(14px, 3vw, 24px)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.25rem',display:'flex',alignItems:'center',gap:'8px'}}>
                <Printer size={20} style={{color:'var(--primary-hover)'}} /> خيارات تصدير تقرير الطالب PDF
              </h3>
              <button onClick={() => setShowPdfModal(false)} style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px'}}>
                <X size={22} />
              </button>
            </div>

            <div style={{display:'flex',flexDirection:'column',gap:'1.2rem'}}>
              <div>
                <label style={{display:'block',marginBottom:'8px',fontWeight:700,fontSize:'0.95rem',color:'var(--primary-hover)'}}>
                  1. تحديد محتويات التقرير:
                </label>
                <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'8px',padding:'12px',display:'flex',flexDirection:'column',gap:'10px'}}>
                  
                  <label style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                    <input 
                      type="checkbox" 
                      checked={pdfOptions.includeAttendanceDetails} 
                      onChange={e => setPdfOptions(prev => ({ ...prev, includeAttendanceDetails: e.target.checked }))} 
                      style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                    />
                    <span>📅 سجل وتفاصيل الغياب الأسبوعي (لكل أسبوع)</span>
                  </label>

                  <label style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                    <input 
                      type="checkbox" 
                      checked={pdfOptions.includeQuizzes} 
                      onChange={e => setPdfOptions(prev => ({ ...prev, includeQuizzes: e.target.checked }))} 
                      style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                    />
                    <span>📝 درجات الكويزات (كويز 1 + كويز 2)</span>
                  </label>

                  <label style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                    <input 
                      type="checkbox" 
                      checked={pdfOptions.includeProject} 
                      onChange={e => setPdfOptions(prev => ({ ...prev, includeProject: e.target.checked }))} 
                      style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                    />
                    <span>💻 درجة المشروع العملي</span>
                  </label>

                  <label style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                    <input 
                      type="checkbox" 
                      checked={pdfOptions.includeAttendanceScore} 
                      onChange={e => setPdfOptions(prev => ({ ...prev, includeAttendanceScore: e.target.checked }))} 
                      style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                    />
                    <span>⭐ درجة الحضور والالتزام</span>
                  </label>

                  <label style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                    <input 
                      type="checkbox" 
                      checked={pdfOptions.includeTotal} 
                      onChange={e => setPdfOptions(prev => ({ ...prev, includeTotal: e.target.checked }))} 
                      style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                    />
                    <span>🏆 المجموع الكلي لأعمال الفصل</span>
                  </label>

                </div>
              </div>

              <div>
                <label style={{display:'block',marginBottom:'8px',fontWeight:700,fontSize:'0.95rem',color:'var(--primary-hover)'}}>
                  2. المواد المضمنة في التقرير:
                </label>
                <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'8px',padding:'12px',maxHeight:'140px',overflowY:'auto',display:'flex',flexDirection:'column',gap:'8px'}}>
                  {enrolledSubjects.map(sub => {
                    const isChecked = pdfOptions.selectedSubjectIds.includes(sub.id);
                    return (
                      <label key={sub.id} style={{display:'flex',alignItems:'center',gap:'10px',fontSize:'0.9rem',cursor:'pointer'}}>
                        <input 
                          type="checkbox" 
                          checked={isChecked} 
                          onChange={() => togglePdfSubject(sub.id)} 
                          style={{width:'18px',height:'18px',accentColor:'var(--primary)'}}
                        />
                        <span>{sub.name} (الفرقة {normalizeYear(sub.year_level)})</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div style={{display:'flex',gap:'10px',marginTop:'0.5rem',flexWrap:'wrap'}}>
                <button 
                  type="button" 
                  className="btn-primary" 
                  onClick={handleGeneratePdf} 
                  disabled={pdfOptions.selectedSubjectIds.length === 0}
                  style={{flex:1,minWidth:'180px',padding:'10px',fontSize:'0.95rem',display:'flex',alignItems:'center',justifyContent:'center',gap:'8px'}}
                >
                  <Printer size={18} /> بدء الطباعة وتوليد PDF
                </button>
                <button type="button" className="btn-secondary" onClick={() => setShowPdfModal(false)} style={{minWidth:'80px'}}>
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

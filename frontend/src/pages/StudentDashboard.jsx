import { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { cacheManager } from '../utils/dataCache';
import { printStudentReportPDF } from '../utils/pdfHelper';
import { 
  LogOut, BookOpen, Calendar, FileText, GraduationCap, UserCheck, 
  Award, TrendingUp, Star, CheckCircle2, AlertTriangle, Printer, 
  BarChart3, Sparkles, Trophy, Target, KeyRound, Lock, X, Bell, Check
} from 'lucide-react';
import { getSectionInstructorName as resolveSectionTA } from '../utils/sectionHelper';
import ActiveSessionsModal from '../components/ActiveSessionsModal';
import {
  parseGradeConfigs,
  getSubjectVisibility,
  getSubjectMaxScores,
  isStudentGradeWithheld,
  formatGradeNumber,
  DEFAULT_VISIBILITY,
  DEFAULT_MAX_SCORES
} from '../utils/gradeConfigHelper';
import { resolveStudentSubSection } from '../utils/excelHelper';
import { getSubjectWeekStatus, hasAnySpecialWeeks } from '../utils/weekStatusHelper';

const SUBJECT_COLORS = [
  { bg: 'rgba(79, 70, 229, 0.15)', border: 'var(--primary)', text: 'var(--primary-hover)', tag: '#6366f1' },
  { bg: 'rgba(16, 185, 129, 0.15)', border: '#10b981', text: '#34d399', tag: '#10b981' },
  { bg: 'rgba(245, 158, 11, 0.15)', border: '#f59e0b', text: '#fbbf24', tag: '#f59e0b' },
  { bg: 'rgba(59, 130, 246, 0.15)', border: '#3b82f6', text: '#60a5fa', tag: '#3b82f6' },
  { bg: 'rgba(236, 72, 153, 0.15)', border: '#ec4899', text: '#f472b6', tag: '#ec4899' },
  { bg: 'rgba(139, 92, 246, 0.15)', border: '#8b5cf6', text: '#a78bfa', tag: '#8b5cf6' },
  { bg: 'rgba(20, 184, 166, 0.15)', border: '#14b8a6', text: '#2dd4bf', tag: '#14b8a6' },
];

const LinkedInOfficialIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ display: 'inline-block', verticalAlign: 'middle', borderRadius: '3px' }}>
    <rect width="24" height="24" rx="4" fill="#0A66C2"/>
    <path d="M7.4 9.6H4.6V18.6H7.4V9.6ZM6 4.6C5.1 4.6 4.4 5.3 4.4 6.2C4.4 7.1 5.1 7.8 6 7.8C6.9 7.8 7.6 7.1 7.6 6.2C7.6 5.3 6.9 4.6 6 4.6ZM19.4 13.7C19.4 10.8 17.8 9.4 15.6 9.4C13.8 9.4 13 10.4 12.5 11.2V9.6H9.7C9.7 10.4 9.7 18.6 9.7 18.6H12.5V13.6C12.5 13.3 12.5 13.1 12.6 12.9C12.9 12.2 13.5 11.5 14.5 11.5C15.8 11.5 16.3 12.5 16.3 14V18.6H19.4V13.7Z" fill="white"/>
  </svg>
);

const renderGradeDisplay = (val, maxScore) => {
  if (val === null || val === undefined || val === '') {
    return <span style={{fontSize: '1rem', color: 'var(--text-muted)', fontWeight: 600}}>لم ترصد بعد</span>;
  }
  const numVal = parseFloat(val);
  const numMax = (maxScore !== undefined && maxScore !== null && maxScore !== '') ? parseFloat(maxScore) : null;
  const hasMax = numMax !== null && !isNaN(numMax) && numMax > 0;

  return (
    <span style={{display: 'inline-flex', alignItems: 'baseline', gap: '6px', direction: 'rtl'}}>
      <span style={{fontWeight: 900}}>{formatGradeNumber(numVal)}</span>
      {hasMax && <span style={{fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 600}}>من {formatGradeNumber(numMax)}</span>}
    </span>
  );
};

// Sleek Grade Card for Student Dashboard with Arabic RTL clarity & progress bar
function GradeScoreCard({ title, score, maxScore, accentColor = 'var(--primary-hover)' }) {
  const isRecorded = score !== null && score !== undefined && score !== '';
  const numScore = isRecorded ? parseFloat(score) : null;
  const numMax = (maxScore !== undefined && maxScore !== null && maxScore !== '') ? parseFloat(maxScore) : null;
  const hasMax = numMax !== null && !isNaN(numMax) && numMax > 0;
  const percentage = (isRecorded && hasMax) ? Math.min(100, Math.max(0, Math.round((numScore / numMax) * 100))) : null;

  return (
    <div style={{
      background: 'linear-gradient(145deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%)',
      border: '1px solid rgba(255,255,255,0.08)',
      borderRadius: '12px',
      padding: '1.1rem 1.2rem',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      position: 'relative',
      overflow: 'hidden',
      boxShadow: '0 4px 14px rgba(0,0,0,0.12)'
    }}>
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.7rem'}}>
        <span style={{fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-muted)'}}>
          {title}
        </span>
        {percentage !== null && (
          <span style={{
            fontSize: '0.72rem',
            fontWeight: 800,
            padding: '2px 7px',
            borderRadius: '6px',
            background: percentage >= 85 ? 'rgba(16, 185, 129, 0.12)' : percentage >= 50 ? 'rgba(79, 70, 229, 0.15)' : 'rgba(239, 68, 68, 0.12)',
            color: percentage >= 85 ? 'var(--success)' : percentage >= 50 ? 'var(--primary-hover)' : 'var(--danger)',
            border: '1px solid ' + (percentage >= 85 ? 'rgba(16, 185, 129, 0.25)' : percentage >= 50 ? 'rgba(79, 70, 229, 0.3)' : 'rgba(239, 68, 68, 0.25)')
          }}>
            {percentage}%
          </span>
        )}
      </div>

      {isRecorded ? (
        <div>
          <div style={{display: 'flex', alignItems: 'baseline', gap: '8px', margin: '4px 0', direction: 'rtl'}}>
            <span style={{fontSize: '1.9rem', fontWeight: 900, color: accentColor, lineHeight: 1}}>
              {formatGradeNumber(numScore)}
            </span>
            {hasMax && (
              <span style={{fontSize: '0.92rem', color: 'var(--text-muted)', fontWeight: 600}}>
                من {formatGradeNumber(numMax)}
              </span>
            )}
            {!hasMax && (
              <span style={{fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 500}}>
                درجة
              </span>
            )}
          </div>

          {hasMax && (
            <div style={{width: '100%', height: '5px', background: 'rgba(255,255,255,0.06)', borderRadius: '3px', overflow: 'hidden', marginTop: '8px'}}>
              <div style={{
                width: `${percentage}%`,
                height: '100%',
                background: percentage >= 85 ? 'var(--success)' : percentage >= 50 ? 'var(--primary)' : 'var(--danger)',
                borderRadius: '3px',
                transition: 'width 0.4s ease'
              }} />
            </div>
          )}
        </div>
      ) : (
        <div style={{padding: '8px 0', color: 'var(--text-muted)', fontSize: '0.9rem', fontWeight: 600}}>
          لم ترصد بعد
        </div>
      )}
    </div>
  );
};

export default function StudentDashboard({ user, onLogout }) {
  const [subjects, setSubjects] = useState([]);
  const [allAdmins, setAllAdmins] = useState([]);
  const [columnLabels, setColumnLabels] = useState({});
  const [customColumnsList, setCustomColumnsList] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [grades, setGrades] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [viewMode, setViewMode] = useState('attendance');
  const [attSubMode, setAttSubMode] = useState('section'); // 'section' or 'lecture' // 'attendance', 'grades', 'analytics'
  const [attError, setAttError] = useState(null);

  // Status normalization for attendance to handle legacy/Arabic aliases robustly
  const normalizeStatus = (status) => {
    if (!status) return 'unrecorded';
    const s = String(status).toLowerCase().trim();
    if (s === 'present' || s === 'حاضر' || s === 'حضور') return 'present';
    if (s === 'absent' || s === 'غائب' || s === 'غياب') return 'absent';
    if (s === 'late' || s === 'تأخير') return 'late';
    if (s === 'excused' || s === 'عذر') return 'excused';
    return s;
  };

  // Dynamic Visibility Settings controlled by Admin / Instructor
  const [visibility, setVisibility] = useState({ global: { ...DEFAULT_VISIBILITY } });
  const [maxScores, setMaxScores] = useState({ global: { ...DEFAULT_MAX_SCORES } });

  // Notifications State
  const [notifications, setNotifications] = useState([]);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`gradely_read_notifs_${user.user_id}`)) || [];
    } catch (e) {
      return [];
    }
  });

  // Password Change State
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showSessionsModal, setShowSessionsModal] = useState(false);
  const [refreshingData, setRefreshingData] = useState(false);
  const [isForcePasswordChange, setIsForcePasswordChange] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState({ type: '', text: '' });
  const [passwordUpdating, setPasswordUpdating] = useState(false);

  useEffect(() => {
    fetchData();
  }, [user.user_id]);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordMsg({ type: '', text: '' });

    if (!isForcePasswordChange && !currentPassword) {
      setPasswordMsg({ type: 'error', text: 'يرجى إدخال كلمة المرور الحالية أولاً' });
      return;
    }

    if (newPassword.length < 6) {
      setPasswordMsg({ type: 'error', text: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف أو أرقام على الأقل' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordMsg({ type: 'error', text: 'كلمتا المرور غير متطابقتين' });
      return;
    }

    try {
      setPasswordUpdating(true);
      const sessionToken = user?.session_token || localStorage.getItem('gradely_session_token') || '';

      // 1. Try secure student_change_password RPC
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('student_change_password', {
        p_session_token: sessionToken,
        p_current_password: currentPassword || '',
        p_new_password: newPassword
      });

      if (rpcErr) {
        // Fallback to Supabase Auth if GoTrue session exists
        const { error: authErr } = await supabase.auth.updateUser({ password: newPassword });
        if (authErr) throw new Error(rpcErr.message || authErr.message || 'حدث خطأ أثناء تحديث كلمة المرور');
      } else if (rpcRes && !rpcRes.success) {
        throw new Error(rpcRes.message || 'كلمة المرور الحالية غير صحيحة');
      }

      if (rpcRes?.session_token) {
        localStorage.setItem('gradely_session_token', rpcRes.session_token);
      }
      sessionStorage.removeItem('gradely_must_change_pwd_' + user.user_id);
      localStorage.setItem('gradely_pwd_updated_' + user.user_id, 'true');
      setPasswordMsg({ type: 'success', text: '✅ تم تغيير وتعيين كلمة المرور بنجاح وإلغاء كلمة المرور السابقة والجلسات الأخرى!' });
      setTimeout(() => {
        setShowPasswordModal(false);
        setIsForcePasswordChange(false);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setPasswordMsg({ type: '', text: '' });
      }, 1500);
    } catch (err) {
      console.error(err);
      setPasswordMsg({ type: 'error', text: err.message || 'حدث خطأ أثناء تحديث كلمة المرور' });
    } finally {
      setPasswordUpdating(false);
    }
  };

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
      const numMatch = s.match(/\d+/);
      if (numMatch) {
        const n = parseInt(numMatch[0], 10);
        if (n >= 1 && n <= 6) return String(n);
      }
      if (/أول|الأولى/i.test(s)) return '1';
      if (/ثاني|الثانية/i.test(s)) return '2';
      if (/ثالث|الثالثة/i.test(s)) return '3';
      if (/رابع|الرابعة/i.test(s)) return '4';
    }
    return '1';
  };

  const normalizeYear = (yr) => {
    if (!yr) return '';
    const s = yr.toString().trim();
    const numMatch = s.match(/\d+/);
    if (numMatch) {
      const n = parseInt(numMatch[0], 10);
      if (n >= 1 && n <= 6) return String(n);
    }
    if (/أول|الأولى/i.test(s)) return '1';
    if (/ثاني|الثانية/i.test(s)) return '2';
    if (/ثالث|الثالثة/i.test(s)) return '3';
    if (/رابع|الرابعة/i.test(s)) return '4';
    const lower = s.toLowerCase();
    if (lower.includes('first') || lower.includes('one')) return '1';
    if (lower.includes('second') || lower.includes('two')) return '2';
    if (lower.includes('third') || lower.includes('three')) return '3';
    if (lower.includes('fourth') || lower.includes('four')) return '4';
    return '';
  };

  const fetchNotifications = async (currentSubjectsList = subjects) => {
    try {
      const notifList = [];

      // 1. Fetch from public.notifications table
      try {
        const { data: dbNotifs } = await supabase
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(30);

        if (dbNotifs && Array.isArray(dbNotifs)) {
          const enrolledSubIds = currentSubjectsList.map(s => s.id);
          const stuYear = inferStudentYear(user.user_id, user.year_level);

          dbNotifs.forEach(n => {
            const hasSubject = Boolean(n.subject_id);
            const matchesSub = hasSubject && enrolledSubIds.includes(n.subject_id);
            const matchesYear = n.year_level && normalizeYear(n.year_level) === stuYear;

            // Strict Subject Scoping:
            // 1) If notification is for a specific subject, ONLY students enrolled in that subject may see it.
            //    Never leak subject notifications to non-enrolled students just because they share the same year_level.
            // 2) If notification has no subject_id, it is a general announcement: show if matching year_level or platform-wide.
            const shouldInclude = hasSubject ? matchesSub : (matchesYear || !n.year_level);

            if (shouldInclude) {
              notifList.push({
                id: n.id,
                subjectId: n.subject_id,
                subjectName: n.subject_name,
                title: n.title,
                message: n.message,
                sender: n.sender_name,
                createdAt: n.created_at
              });
            }
          });
        }
      } catch (err) {
        console.warn('Notifications table fetch notice:', err);
      }

      // 2. Fetch from dual-stored subject CONFIG_NOTIF tags
      currentSubjectsList.forEach(sub => {
        if (Array.isArray(sub.excluded_students)) {
          sub.excluded_students.forEach(tag => {
            if (typeof tag === 'string' && tag.startsWith('CONFIG_NOTIF:')) {
              try {
                const parsed = JSON.parse(tag.replace('CONFIG_NOTIF:', ''));
                if (!notifList.some(n => n.id === parsed.id)) {
                  notifList.push({
                    id: parsed.id || `${sub.id}_${parsed.createdAt}`,
                    subjectId: sub.id,
                    subjectName: sub.name,
                    title: parsed.title,
                    message: parsed.message,
                    sender: parsed.sender,
                    createdAt: parsed.createdAt
                  });
                }
              } catch (e) {}
            }
          });
        }
      });

      // Sort newest first
      notifList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setNotifications(notifList);

      // Web Notification Check (alert user if new unread notification)
      if (notifList.length > 0 && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const lastAlerted = localStorage.getItem(`gradely_last_alerted_notif_${user.user_id}`);
        const newest = notifList[0];
        if (newest && newest.id !== lastAlerted) {
          localStorage.setItem(`gradely_last_alerted_notif_${user.user_id}`, newest.id);
          try {
            new Notification(newest.title, {
              body: newest.message,
              icon: '/favicon.ico'
            });
          } catch(e) {}
        }
      }
    } catch (e) {
      console.warn('Notification processing notice:', e);
    }
  };

  const markNotificationAsRead = (id) => {
    setReadNotifIds(prev => {
      if (prev.includes(id)) return prev;
      const updated = [...prev, id];
      try { localStorage.setItem(`gradely_read_notifs_${user.user_id}`, JSON.stringify(updated)); } catch(e) {}
      return updated;
    });
  };

  const markAllNotificationsAsRead = () => {
    const allIds = notifications.map(n => n.id);
    setReadNotifIds(allIds);
    try { localStorage.setItem(`gradely_read_notifs_${user.user_id}`, JSON.stringify(allIds)); } catch(e) {}
  };

  const handleRequestPushPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          new Notification('Gradely — تم تفعيل الإشعارات بنجاح!', {
            body: 'ستصلك الآن تنبيهات فورية عند إعلان ورصد الدرجات والغياب.',
            icon: '/favicon.ico'
          });
        }
      } catch (e) {}
    }
  };

  const unreadCount = notifications.filter(n => !readNotifIds.includes(n.id)).length;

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

  const SEMESTER_START_DATE = '2026-10-03';

  const getWeekDefaultDate = (weekNum) => {
    const start = new Date(SEMESTER_START_DATE);
    const d = new Date(start.getTime() + (weekNum - 1) * 7 * 24 * 60 * 60 * 1000);
    return d.toISOString().split('T')[0];
  };

  const getSubjectWeekDate = (sub, weekNum, studentSec) => {
    if (!sub || !Array.isArray(sub.excluded_students)) return '';
    if (studentSec) {
      const secPrefix = 'WEEK_DATE_W' + weekNum + '_' + normalizeSection(studentSec) + ':';
      const secEntry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(secPrefix));
      if (secEntry) return secEntry.replace(secPrefix, '');
    }
    const prefix = 'WEEK_DATE_W' + weekNum + ':';
    const entry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(prefix));
    return entry ? entry.replace(prefix, '') : '';
  };

  const getSubjectLectureDate = (sub, weekNum) => {
    if (!sub || !Array.isArray(sub.excluded_students)) return '';
    const prefix = 'LEC_DATE_W' + weekNum + ':';
    const entry = sub.excluded_students.find(e => typeof e === 'string' && e.startsWith(prefix));
    return entry ? entry.replace(prefix, '') : '';
  };

  const getSectionInstructorName = (subId, sec) => {
    return resolveSectionTA(subId, sec, allAdmins, subjects, user);
  };

  const getColLabel = (subId, key, defaultLabel) => {
    if (columnLabels[subId] && columnLabels[subId][key]) return columnLabels[subId][key];
    if (columnLabels.global && columnLabels.global[key]) return columnLabels.global[key];
    if (columnLabels[key] && typeof columnLabels[key] === 'string') return columnLabels[key];
    return defaultLabel;
  };

  const getStudentPrimarySection = (student) => {
    const nativeYear = inferStudentYear(student?.user_id, student?.year_level);
    if (student && Array.isArray(student.assigned_subjects) && student.assigned_subjects.length > 0) {
      for (const entry of student.assigned_subjects) {
        if (typeof entry === 'string' && entry.includes(':')) {
          const [subId, sec] = entry.split(':');
          const matchedSub = subjects.find(s => s.id === subId);
          if (matchedSub && normalizeYear(matchedSub.year_level) === nativeYear) {
            return normalizeSection(sec);
          }
        }
      }
      for (const entry of student.assigned_subjects) {
        if (typeof entry === 'string' && entry.includes(':')) {
          const [, sec] = entry.split(':');
          return normalizeSection(sec);
        }
      }
    }
    return normalizeSection(student?.section || 'S1');
  };

  const getStudentSubSection = (student, subId) => {
    return resolveStudentSubSection(student, subId, subjects);
  };

  const normalizeSection = (sec) => {
    if (!sec) return 'S1';
    const s = sec.toString().trim().toUpperCase().replace(/\s+/g, '');
    const match = s.match(/(\d+)/);
    if (match) return 'S' + parseInt(match[1], 10);
    return 'S1';
  };

  const getSubVisibility = (subId) => {
    return getSubjectVisibility(visibility, subId);
  };

  const getSubMaxScores = (subId) => {
    return getSubjectMaxScores(maxScores, subId);
  };

  const fetchData = async () => {
    try {
      const sessionToken = user?.session_token || localStorage.getItem('gradely_session_token') || '';

      // Fetch subjects via secure student RPC first, with graceful fallback
      let subData = [];
      try {
        const { data: rpcSubs, error: rpcErr } = await supabase.rpc('get_my_subjects', { p_session_token: sessionToken });
        if (!rpcErr && Array.isArray(rpcSubs) && rpcSubs.length > 0) {
          subData = rpcSubs;
        }
      } catch (e) {
        console.warn('RPC subjects fallback notice:', e);
      }

      const [subRes, adminRes] = await Promise.all([
        subData.length > 0 && Array.isArray(subData[0]?.excluded_students) && subData[0].excluded_students.length > 0
          ? Promise.resolve({ data: subData }) 
          : supabase.from('subjects').select('id, name, year_level, total_weeks, instructor_name, excluded_students'),
        supabase.from('users').select('id, user_id, name, role, assigned_subjects').in('role', ['admin', 'super_admin'])
      ]);

      // Ensure student profile data (name, assigned_subjects) is loaded if missing
      if (user?.user_id && (!user.name || user.name === user.user_id || !user.assigned_subjects || user.assigned_subjects.length === 0)) {
        try {
          const { data: prof } = await supabase.from('users').select('name, assigned_subjects, year_level, section').eq('user_id', user.user_id).single();
          if (prof) {
            if (prof.name) user.name = prof.name;
            if (Array.isArray(prof.assigned_subjects) && prof.assigned_subjects.length > 0) {
              user.assigned_subjects = prof.assigned_subjects;
            }
            if (prof.year_level) user.year_level = prof.year_level;
            if (prof.section) user.section = prof.section;
            try {
              const cur = JSON.parse(localStorage.getItem('gradely_student_session') || '{}');
              Object.assign(cur, prof);
              localStorage.setItem('gradely_student_session', JSON.stringify(cur));
            } catch (e) {}
          }
        } catch (e) {}
      }
      if (subRes.data && subRes.data.length > 0) {
        // Merge excluded_students configuration into subData
        const configMap = new Map();
        subRes.data.forEach(s => configMap.set(s.id, s.excluded_students));
        if (subData.length > 0) {
          subData = subData.map(s => ({
            ...s,
            excluded_students: configMap.get(s.id) || s.excluded_students || []
          }));
        } else {
          subData = subRes.data;
        }
      }

      // Fetch attendance: try secure RPC first, with fallback to direct query
      let attData = [];
      let attFetchError = null;
      try {
        const { data: attRpc, error: attErr } = await supabase.rpc('get_my_attendance', { p_session_token: sessionToken });
        if (!attErr && Array.isArray(attRpc)) {
          attData = attRpc;
        } else if (attErr) {
          attFetchError = attErr.message || 'RPC attendance error';
        }
      } catch (e) {
        console.warn('RPC attendance fallback notice:', e);
        attFetchError = e.message;
      }
      if (!attData || attData.length === 0) {
        try {
          const { data: attDirect, error: directErr } = await supabase
            .from('attendance')
            .select('subject_id, week_number, status, created_at')
            .eq('student_id', user.user_id)
            .order('week_number', { ascending: true });
          if (!directErr && Array.isArray(attDirect) && attDirect.length > 0) {
            attData = attDirect;
            attFetchError = null;
          }
        } catch (err) {
          // direct query failed / blocked by RLS
        }
      }
      setAttError(attFetchError);

      // Fetch grades: try secure RPC first, with fallback to direct query
      let grdData = [];
      try {
        const { data: grdRpc, error: grdErr } = await supabase.rpc('get_my_grades', { p_session_token: sessionToken });
        if (!grdErr && Array.isArray(grdRpc)) {
          grdData = grdRpc;
        }
      } catch (e) {
        console.warn('RPC grades fallback notice:', e);
      }
      if (!grdData || grdData.length === 0) {
        const { data: grdDirect } = await supabase
          .from('grades')
          .select('subject_id, quiz_1, quiz_2, project, attendance_score, final_grade, custom_grades')
          .eq('student_id', user.user_id);
        if (Array.isArray(grdDirect) && grdDirect.length > 0) {
          grdData = grdDirect;
        }
      }

      const activeConfigs = parseGradeConfigs(subData);
      let currentVisibility = activeConfigs.visibility || { global: { ...DEFAULT_VISIBILITY } };
      let currentMaxScores = activeConfigs.maxScores || { global: { ...DEFAULT_MAX_SCORES } };

      if (activeConfigs.colLabels) {
        setColumnLabels(activeConfigs.colLabels);
      }
      if (activeConfigs.customColumns && activeConfigs.customColumns.length > 0) {
        setCustomColumnsList(activeConfigs.customColumns);
      }

      // Also try RPC if available
      try {
        const { data: visRpc } = await supabase.rpc('get_system_visibility');
        if (visRpc && typeof visRpc === 'object' && Object.keys(visRpc).length > 0) {
          if (visRpc.global) currentVisibility.global = visRpc.global;
          Object.assign(currentVisibility, visRpc);
        }
      } catch (_) {}

      setVisibility(currentVisibility);
      setMaxScores(currentMaxScores);
      setViewMode('attendance');

      const hasExplicitAssignments = Array.isArray(user.assigned_subjects) && user.assigned_subjects.length > 0;

      const studentSubjects = subData.filter(s => {
        const inEnrolled = Array.isArray(s.enrolled_students) && s.enrolled_students.includes(user.user_id);
        const inAssigned = Array.isArray(user.assigned_subjects) && user.assigned_subjects.some(e => {
          if (typeof e !== 'string') return false;
          return e === s.id || e.startsWith(s.id + ':');
        });
        
        if (hasExplicitAssignments) {
          return inAssigned || inEnrolled;
        }

        // Fallback for legacy students without assigned_subjects array
        const inYearLevel = user.year_level && normalizeYear(s.year_level) === normalizeYear(user.year_level);
        return inEnrolled || inAssigned || inYearLevel;
      });

      // Sort subjects deterministically by year_level and name so order is 100% fixed and stable
      studentSubjects.sort((a, b) => {
        const yrA = parseInt(a.year_level, 10) || 1;
        const yrB = parseInt(b.year_level, 10) || 1;
        if (yrA !== yrB) return yrA - yrB;
        return (a.name || '').localeCompare(b.name || '', 'ar');
      });

      setSubjects(studentSubjects);
      setAttendance(attData);
      setGrades(grdData);
      fetchNotifications(studentSubjects);

      if (studentSubjects.length > 0) {
        setSelectedSubjectId(studentSubjects[0].id);
      }

    } catch (e) {
      console.error('Error fetching student dashboard data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleExportMyReportPDF = () => {
    printStudentReportPDF({
      student: user,
      subjects: subjects,
      grades: grades,
      attendance: attendance,
      options: {
        includeAttendanceDetails: currentSubVis.showAttendanceTab,
        includeGrades: true,
        includeQuizzes: currentSubVis.showQuiz1 || currentSubVis.showQuiz2,
        includeProject: currentSubVis.showProject,
        includeAttendanceScore: currentSubVis.showAttendanceScore,
        includeTotal: currentSubVis.showTotal,
        selectedSubjectIds: subjects.map(s => s.id),
        respectWithheld: true,
        getSectionInstructorName: (subId, sec) => getSectionInstructorName(subId, sec)
      }
    });
  };

  if (loading) {
    return (
      <div style={{display: 'flex', minHeight: '100vh', width: '100%', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)'}}>
        <div style={{textAlign: 'center', color: 'var(--text-muted)'}}>
          <div style={{fontSize: '2rem', marginBottom: '1rem'}}>⏳</div>
          جاري تحميل بيانات المنصة...
        </div>
      </div>
    );
  }

  // Calculate Overall Analytics
  const totalRecordedSessions = attendance.length;
  const totalAttendedSessions = attendance.filter(a => {
    const s = normalizeStatus(a.status);
    return s === 'present' || s === 'late' || s === 'excused';
  }).length;
  const totalAbsences = attendance.filter(a => normalizeStatus(a.status) === 'absent').length;
  const attendanceRate = totalRecordedSessions > 0 ? Math.round((totalAttendedSessions / totalRecordedSessions) * 100) : 100;

  // Compute Subject Analytics Breakdown
  let bestAttendanceSub = null;
  let highestRate = -1;
  let bestGradesSub = null;
  let highestScore = -1;
  let totalCalculatedMarks = 0;
  let scoredSubjectsCount = 0;

  const subjectStats = subjects.map(sub => {
    const subAtt = attendance.filter(a => a.subject_id === sub.id);
    const attendedCount = subAtt.filter(a => {
      const s = normalizeStatus(a.status);
      return s === 'present' || s === 'late' || s === 'excused';
    }).length;
    const absSubCount = subAtt.filter(a => normalizeStatus(a.status) === 'absent').length;
    const subRate = subAtt.length > 0 ? Math.round((attendedCount / subAtt.length) * 100) : 100;

    const rawG = grades.find(grd => grd.subject_id === sub.id) || {};
    const g = { ...rawG, ...(rawG.custom_grades || {}) };
    const subVis = getSubVisibility(sub.id);
    const isSubWithheld = isStudentGradeWithheld(sub, user?.user_id);
    let subTotal = 0;
    if (!isSubWithheld) {
      if (subVis.showQuiz1) subTotal += (g.quiz_1 || 0);
      if (subVis.showQuiz2) subTotal += (g.quiz_2 || 0);
      if (subVis.showProject) subTotal += (g.project || 0);
      if (subVis.showAttendanceScore) subTotal += (g.attendance_score || 0);
      customColumnsList
        .filter(col => (col.scope === 'global' || col.scope === sub.id) && subVis[col.id] !== false)
        .forEach(col => {
          subTotal += (parseFloat(g[col.id]) || 0);
        });
    }

    if (subAtt.length > 0 && subRate > highestRate) {
      highestRate = subRate;
      bestAttendanceSub = { name: sub.name, rate: subRate };
    }

    if (subTotal > highestScore && subTotal > 0) {
      highestScore = subTotal;
      bestGradesSub = { name: sub.name, score: subTotal };
    }

    if (subTotal > 0) {
      totalCalculatedMarks += subTotal;
      scoredSubjectsCount++;
    }

    return {
      id: sub.id,
      name: sub.name,
      year: normalizeYear(sub.year_level),
      instructor: getSectionInstructorName(sub.id, getStudentSubSection(user, sub.id)) || sub.instructor_name || 'المدير الرئيسي',
      attendedCount,
      absSubCount,
      rate: subRate,
      score: subTotal,
      gradeDetails: g
    };
  });

  const currentSubject = subjects.find(s => s.id === selectedSubjectId);
  const rawCurrentGrades = grades.find(g => g.subject_id === selectedSubjectId) || {};
  const currentGrades = { ...rawCurrentGrades, ...(rawCurrentGrades.custom_grades || {}) };
  const currentAttendance = attendance.filter(a => a.subject_id === selectedSubjectId);
  const absCount = currentAttendance.filter(a => normalizeStatus(a.status) === 'absent').length;

  // Calculate dynamic visible total score & max total score for current subject
  const currentSubVis = getSubVisibility(selectedSubjectId);
  const currentSubMaxScores = getSubMaxScores(selectedSubjectId);

  // Per-subject section participation configuration
  const secPartTag = (currentSubject?.excluded_students || []).find(e => typeof e === 'string' && e.startsWith('CONFIG_SEC_PART:'));
  let isSecPartEnabled = false;
  let secPartMax = 5;
  if (secPartTag) {
    try {
      const parsed = JSON.parse(secPartTag.replace('CONFIG_SEC_PART:', ''));
      isSecPartEnabled = Boolean(parsed.enabled);
      if (parsed.max) secPartMax = parsed.max;
    } catch(e) {}
  }
  let visibleTotal = 0;
  let visibleMaxTotal = 0;
  let hasAnyGradeVisible = false;

  if (currentSubVis.showQuiz1) {
    visibleTotal += (currentGrades.quiz_1 || 0);
    visibleMaxTotal += (currentSubMaxScores.quiz_1 || 0);
    hasAnyGradeVisible = true;
  }
  if (currentSubVis.showQuiz2) {
    visibleTotal += (currentGrades.quiz_2 || 0);
    visibleMaxTotal += (currentSubMaxScores.quiz_2 || 0);
    hasAnyGradeVisible = true;
  }
  if (currentSubVis.showProject) {
    visibleTotal += (currentGrades.project || 0);
    visibleMaxTotal += (currentSubMaxScores.project || 0);
    hasAnyGradeVisible = true;
  }
  if (currentSubVis.showAttendanceScore) {
    visibleTotal += (currentGrades.attendance_score || 0);
    visibleMaxTotal += (currentSubMaxScores.attendance_score || 0);
    hasAnyGradeVisible = true;
  }
  customColumnsList
    .filter(col => (col.scope === 'global' || col.scope === selectedSubjectId) && currentSubVis[col.id] !== false)
    .forEach(col => {
      visibleTotal += (parseFloat(currentGrades[col.id]) || 0);
      visibleMaxTotal += (parseFloat(currentSubMaxScores[col.id] ?? 5) || 5);
      hasAnyGradeVisible = true;
    });

  // Effective Section Attendance and View Mode logic
  const isCurrentSubjectWithheld = isStudentGradeWithheld(currentSubject, user?.user_id);
  const canShowGradesTab = hasAnyGradeVisible || isCurrentSubjectWithheld;
  const showSectionAttendance = currentSubVis.showAttendanceTab !== false;
  const effectiveAttSubMode = !showSectionAttendance ? 'lecture' : attSubMode;
  const effectiveViewMode = (!canShowGradesTab && viewMode === 'grades') ? 'attendance' : viewMode;

  return (
    <div style={{minHeight: '100vh', width: '100%', flex: 1, background: 'var(--bg)', display: 'flex', flexDirection: 'column', overflowX: 'hidden'}}>
      
      {/* Student Topbar */}
      <header style={{
        background: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        padding: '0.8rem clamp(1rem, 3vw, 2rem)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        position: 'sticky',
        top: 0,
        zIndex: 40,
        flexWrap: 'wrap',
        gap: '0.8rem'
      }}>
        <div style={{display: 'flex', alignItems: 'center', gap: '0.8rem'}}>
          <div style={{background: 'rgba(79, 70, 229, 0.1)', color: 'var(--primary-hover)', padding: '6px', borderRadius: '8px', display: 'flex'}}>
            <GraduationCap size={22} />
          </div>
          <h2 style={{margin: 0, fontSize: 'clamp(1.1rem, 2.5vw, 1.3rem)'}}>Gradely — بوابة الطالب</h2>
        </div>
        <div style={{display:'flex',alignItems:'center',gap:'0.8rem',flexWrap:'wrap'}}>
          <span className="badge" style={{background:'rgba(16, 185, 129, 0.1)',color:'var(--success)',border:'1px solid rgba(16, 185, 129, 0.2)',padding:'5px 10px',fontWeight:700,fontSize:'0.8rem'}}>
            الفرقة {inferStudentYear(user.user_id, user.year_level)} | {getStudentPrimarySection(user)}
          </span>

          {/* Notifications Center Bell Button */}
          <button 
            type="button"
            onClick={() => setShowNotificationsModal(true)} 
            style={{
              background: unreadCount > 0 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(79, 70, 229, 0.1)',
              color: unreadCount > 0 ? 'var(--danger)' : 'var(--primary-hover)',
              border: '1px solid ' + (unreadCount > 0 ? 'rgba(239, 68, 68, 0.4)' : 'rgba(79, 70, 229, 0.3)'),
              padding: '6px 14px',
              borderRadius: '20px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: 700,
              position: 'relative',
              transition: 'all 0.2s'
            }}
            title="الإشعارات والتنبيهات المباشرة"
          >
            <Bell size={15} />
            <span>الإشعارات</span>
            {unreadCount > 0 && (
              <span style={{
                background: 'var(--danger)',
                color: '#fff',
                borderRadius: '50%',
                padding: '1px 6px',
                fontSize: '0.72rem',
                fontWeight: 800,
                lineHeight: 1.2
              }}>
                {unreadCount}
              </span>
            )}
          </button>

          <button 
            onClick={() => { setShowPasswordModal(true); setIsForcePasswordChange(false); setPasswordMsg({type:'',text:''}); }} 
            style={{
              background: 'rgba(79, 70, 229, 0.1)',
              color: 'var(--primary-hover)',
              border: '1px solid rgba(79, 70, 229, 0.3)',
              padding: '6px 12px',
              borderRadius: '20px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: 600,
              transition: 'all 0.2s'
            }}
          >
            <KeyRound size={14} /> تغيير كلمة المرور
          </button>

          <button 
            onClick={onLogout} 
            style={{
              background: 'transparent',
              color: 'var(--text-muted)',
              border: '1px solid var(--border)',
              padding: '6px 12px',
              borderRadius: '20px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
              fontSize: '0.85rem',
              transition: 'all 0.2s'
            }}
          >
            <LogOut size={14} /> خروج
          </button>
        </div>
      </header>

      <main style={{maxWidth: '1200px', width: '100%', margin: '0 auto', padding: 'clamp(1rem, 3vw, 2rem)', flex: 1, boxSizing: 'border-box'}}>
        
        {/* Welcome Section */}
        <div className="fade-in" style={{marginBottom: '2rem', textAlign: 'center'}}>
          <h1 style={{fontSize: 'clamp(1.5rem, 4vw, 2.2rem)', marginBottom: '0.4rem', fontWeight: 800}}>
            أهلاً بك، <span style={{color: 'var(--primary-hover)'}}>{user.name || user.user_id}</span> 👋
          </h1>
          <p className="text-muted" style={{fontSize: '0.95rem', margin: 0}}>
            الرقم الأكاديمي: <strong>{user.user_id}</strong> | فرقة الطالب: <strong>الفرقة {inferStudentYear(user.user_id, user.year_level)}</strong>
          </p>
        </div>

        {/* 🌟 MONTHLY & SEMESTER ANALYTICS OVERVIEW CARDS */}
        {subjects.length > 0 && (
          <div className="grid-cards fade-in" style={{marginBottom: '2rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem'}}>
            
            {/* Total Subjects */}
            <div className="panel" style={{display: 'flex', alignItems: 'center', gap: '1rem', borderTop: '4px solid var(--primary-hover)'}}>
              <div style={{background: 'rgba(79, 70, 229, 0.1)', padding: '0.9rem', borderRadius: '50%', color: 'var(--primary-hover)'}}>
                <BookOpen size={24} />
              </div>
              <div>
                <p className="text-muted" style={{margin: '0 0 3px 0', fontSize: '0.85rem'}}>المواد المسجلة</p>
                <h3 style={{margin: 0, fontSize: '1.5rem', fontWeight: 800}}>{subjects.length} مقررات</h3>
              </div>
            </div>

            {/* Attendance Rate */}
            {currentSubVis.showAttendanceTab && (
              <div className="panel" style={{display: 'flex', alignItems: 'center', gap: '1rem', borderTop: '4px solid #10b981'}}>
                <div style={{background: 'rgba(16, 185, 129, 0.1)', padding: '0.9rem', borderRadius: '50%', color: '#10b981'}}>
                  <UserCheck size={24} />
                </div>
                <div>
                  <p className="text-muted" style={{margin: '0 0 3px 0', fontSize: '0.85rem'}}>نسبة الالتزام والنشاط</p>
                  <h3 style={{margin: 0, fontSize: '1.5rem', fontWeight: 800, color: attendanceRate >= 80 ? 'var(--success)' : '#f59e0b'}}>
                    {attendanceRate}%
                  </h3>
                </div>
              </div>
            )}

            {/* Best Attendance Subject */}
            {currentSubVis.showAttendanceTab && bestAttendanceSub && (
              <div className="panel" style={{display: 'flex', alignItems: 'center', gap: '1rem', borderTop: '4px solid #f59e0b'}}>
                <div style={{background: 'rgba(245, 158, 11, 0.1)', padding: '0.9rem', borderRadius: '50%', color: '#f59e0b', flexShrink: 0}}>
                  <Trophy size={24} />
                </div>
                <div style={{flex: 1, minWidth: 0}}>
                  <p className="text-muted" style={{margin: '0 0 3px 0', fontSize: '0.85rem'}}>الأعلى التزاماً وحضوراً</p>
                  <h3 style={{
                    margin: '0 0 4px 0',
                    fontSize: '1.02rem',
                    fontWeight: 800,
                    color: '#f59e0b',
                    wordBreak: 'break-word',
                    lineHeight: '1.35'
                  }} title={bestAttendanceSub.name}>
                    {bestAttendanceSub.name}
                  </h3>
                  <span style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>نسبة حضور: {bestAttendanceSub.rate}%</span>
                </div>
              </div>
            )}

            {/* Highest Grade Subject */}
            {currentSubVis.showTotal && bestGradesSub && (
              <div className="panel" style={{display: 'flex', alignItems: 'center', gap: '1rem', borderTop: '4px solid #3b82f6'}}>
                <div style={{background: 'rgba(59, 130, 246, 0.1)', padding: '0.9rem', borderRadius: '50%', color: '#3b82f6', flexShrink: 0}}>
                  <Star size={24} />
                </div>
                <div style={{flex: 1, minWidth: 0}}>
                  <p className="text-muted" style={{margin: '0 0 3px 0', fontSize: '0.85rem'}}>المادة الأكثر تميزاً</p>
                  <h3 style={{
                    margin: '0 0 4px 0',
                    fontSize: '1.02rem',
                    fontWeight: 800,
                    color: '#3b82f6',
                    wordBreak: 'break-word',
                    lineHeight: '1.35'
                  }} title={bestGradesSub.name}>
                    {bestGradesSub.name}
                  </h3>
                  <span style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>الدرجة: {bestGradesSub.score} درجة</span>
                </div>
              </div>
            )}

          </div>
        )}

        {/* COLORFUL SUBJECT CARDS SELECTOR */}
        {subjects.length > 0 && (
          <div style={{marginBottom: '2rem'}}>
            <h3 style={{marginBottom: '0.8rem', fontSize: '1.05rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '8px'}}>
              <BookOpen size={18} /> المقررات الدراسية:
            </h3>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.8rem'}}>
              {subjects.map((sub, index) => {
                const color = SUBJECT_COLORS[index % SUBJECT_COLORS.length];
                const isSelected = sub.id === selectedSubjectId;
                return (
                  <div
                    key={sub.id}
                    onClick={() => setSelectedSubjectId(sub.id)}
                    style={{
                      background: isSelected ? color.bg : 'var(--surface)',
                      border: isSelected ? ('2px solid ' + color.border) : '1px solid var(--border)',
                      borderRadius: '10px',
                      padding: '1rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: isSelected ? '0 6px 20px rgba(0,0,0,0.3)' : 'none'
                    }}
                  >
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'6px'}}>
                      <h4 style={{margin:0,fontSize:'1.1rem',fontWeight:800,color: isSelected ? color.text : 'var(--text-main)'}}>
                        {sub.name}
                      </h4>
                      <span className="badge" style={{background: color.bg, color: color.text, border: '1px solid ' + color.border, fontSize:'0.75rem'}}>
                        مستوى المقرر: فرقة {normalizeYear(sub.year_level)}
                      </span>
                    </div>
                    <div style={{fontSize:'0.8rem',color:'var(--text-muted)',display:'flex',flexDirection:'column',gap:'2px'}}>
                      <div>المعيد: <strong style={{color:'var(--text-main)'}}>{getSectionInstructorName(sub.id, getStudentSubSection(user, sub.id))}</strong></div>
                      <div>السكشن: <strong style={{color:'var(--success)'}}>{getStudentSubSection(user, sub.id)}</strong></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Subject Details */}
        {currentSubject ? (
          <div className="panel fade-in" style={{padding: 'clamp(1rem, 2.5vw, 1.8rem)'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '1.2rem'}}>
              <div>
                <h2 style={{margin: '0 0 4px 0', fontSize: 'clamp(1.3rem, 3vw, 1.6rem)', color: 'var(--primary-hover)', fontWeight: 800}}>
                  {currentSubject.name}
                </h2>
                <p className="text-muted" style={{margin: 0, fontSize: '0.85rem'}}>
                  المعيد: <strong style={{color:'var(--text-main)'}}>{getSectionInstructorName(currentSubject.id, getStudentSubSection(user, currentSubject.id))}</strong> | السكشن: <strong style={{color:'var(--success)'}}>{getStudentSubSection(user, currentSubject.id)}</strong>
                </p>
              </div>

              {/* View Toggle (Shown when grades exist or withheld so student can switch between grades and attendance) */}
              {canShowGradesTab && (
                <div style={{display: 'flex', gap: '6px', background: 'var(--bg)', padding: '4px', borderRadius: '8px', border: '1px solid var(--border)'}}>
                  <button 
                    onClick={() => setViewMode('attendance')}
                    style={{
                      background: effectiveViewMode === 'attendance' ? 'var(--primary)' : 'transparent',
                      color: effectiveViewMode === 'attendance' ? 'white' : 'var(--text-muted)',
                      border: 'none',
                      padding: '8px 16px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: '6px', fontSize:'0.9rem', transition: 'all 0.15s'
                    }}
                  >
                    <Calendar size={16} /> سجل الغياب
                  </button>
                  <button 
                    onClick={() => setViewMode('grades')}
                    style={{
                      background: effectiveViewMode === 'grades' ? 'var(--primary)' : 'transparent',
                      color: effectiveViewMode === 'grades' ? 'white' : 'var(--text-muted)',
                      border: 'none',
                      padding: '8px 16px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: '6px', fontSize:'0.9rem', transition: 'all 0.15s'
                    }}
                  >
                    <FileText size={16} /> الدرجات
                  </button>
                </div>
              )}
            </div>

            {/* Attendance View (Sections & Lectures) */}
            {effectiveViewMode === 'attendance' && (
              <div className="fade-in">
                {/* Sub-tabs: Section Attendance vs Lecture Attendance */}
                <div style={{
                  display: 'flex',
                  gap: '10px',
                  marginBottom: '1.4rem',
                  background: 'rgba(255, 255, 255, 0.04)',
                  padding: '6px',
                  borderRadius: '12px',
                  border: '1px solid var(--border)',
                  width: 'fit-content',
                  flexWrap: 'wrap'
                }}>
                  {showSectionAttendance && (
                    <button 
                      type="button"
                      onClick={() => setAttSubMode('section')}
                      style={{
                        background: effectiveAttSubMode === 'section' ? 'var(--primary)' : 'transparent',
                        color: effectiveAttSubMode === 'section' ? 'white' : 'var(--text-muted)',
                        border: 'none',
                        padding: '8px 18px',
                        borderRadius: '9px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '0.9rem',
                        boxShadow: effectiveAttSubMode === 'section' ? '0 2px 8px rgba(79, 70, 229, 0.35)' : 'none',
                        transition: 'all 0.2s'
                      }}
                    >
                      <span style={{fontSize:'1.1rem'}}>🏢</span>
                      <span>غياب السكاشن</span>
                      <span style={{
                        background: effectiveAttSubMode === 'section' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
                        padding: '2px 8px',
                        borderRadius: '12px',
                        fontSize: '0.78rem'
                      }}>
                        {currentAttendance.filter(a => a.week_number <= 50 && normalizeStatus(a.status) === 'absent').length} غياب
                      </span>
                    </button>
                  )}
                  <button 
                    type="button"
                    onClick={() => setAttSubMode('lecture')}
                    style={{
                      background: effectiveAttSubMode === 'lecture' ? '#0d9488' : 'transparent',
                      color: effectiveAttSubMode === 'lecture' ? 'white' : 'var(--text-muted)',
                      border: 'none',
                      padding: '8px 18px',
                      borderRadius: '9px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '0.9rem',
                      boxShadow: effectiveAttSubMode === 'lecture' ? '0 2px 8px rgba(13, 148, 136, 0.35)' : 'none',
                      transition: 'all 0.2s'
                    }}
                  >
                    <span style={{fontSize:'1.1rem'}}>🏛️</span>
                    <span>غياب المحاضرات</span>
                    <span style={{
                      background: effectiveAttSubMode === 'lecture' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
                      padding: '2px 8px',
                      borderRadius: '12px',
                      fontSize: '0.78rem'
                    }}>
                      {currentAttendance.filter(a => a.week_number > 100 && normalizeStatus(a.status) === 'absent').length} غياب
                    </span>
                  </button>
                </div>

                {/* Cross-tab absence discovery alert */}
                {showSectionAttendance && effectiveAttSubMode === 'section' && currentAttendance.some(a => a.week_number > 100 && normalizeStatus(a.status) === 'absent') && (
                  <div 
                    onClick={() => setAttSubMode('lecture')}
                    style={{
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#f87171',
                      borderRadius: '10px',
                      padding: '10px 14px',
                      marginBottom: '1rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.88rem',
                      fontWeight: 700
                    }}
                  >
                    <span>
                      ⚠️ تنبيه: لديك {currentAttendance.filter(a => a.week_number > 100 && normalizeStatus(a.status) === 'absent').length} غياب مسجل في <strong>المحاضرات</strong> لهذا المقرر.
                    </span>
                    <span style={{ textDecoration: 'underline', color: '#60a5fa' }}>عرض غياب المحاضرات ←</span>
                  </div>
                )}

                {showSectionAttendance && effectiveAttSubMode === 'lecture' && currentAttendance.some(a => a.week_number <= 50 && normalizeStatus(a.status) === 'absent') && (
                  <div 
                    onClick={() => setAttSubMode('section')}
                    style={{
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#f87171',
                      borderRadius: '10px',
                      padding: '10px 14px',
                      marginBottom: '1rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.88rem',
                      fontWeight: 700
                    }}
                  >
                    <span>
                      ⚠️ تنبيه: لديك {currentAttendance.filter(a => a.week_number <= 50 && normalizeStatus(a.status) === 'absent').length} غياب مسجل في <strong>السكاشن</strong> لهذا المقرر.
                    </span>
                    <span style={{ textDecoration: 'underline', color: '#60a5fa' }}>عرض غياب السكاشن ←</span>
                  </div>
                )}

                {attError && (
                  <div style={{
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    color: '#fbbf24',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    marginBottom: '1rem',
                    fontSize: '0.88rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <span>⚠️ تعذر تحديث بيانات الحضور بشكل كامل: قد تكون الجلسة منتهية أو هناك انقطاع مؤقت في الاتصال.</span>
                    <button 
                      type="button"
                      onClick={() => fetchData()}
                      style={{
                        background: 'transparent',
                        border: '1px solid #fbbf24',
                        color: '#fbbf24',
                        borderRadius: '6px',
                        padding: '4px 10px',
                        cursor: 'pointer',
                        fontWeight: 700
                      }}
                    >
                      إعادة المحاولة 🔄
                    </button>
                  </div>
                )}

                {attendance.length === 0 && !attError && (
                  <div style={{
                    background: 'rgba(59, 130, 246, 0.08)',
                    border: '1px solid rgba(59, 130, 246, 0.25)',
                    color: '#93c5fd',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    marginBottom: '1rem',
                    fontSize: '0.88rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px'
                  }}>
                    <span>ℹ️ لم يتم رصد حضور مسجل لك حتى الآن في النظام. في حال أخبرك المعيد برصد غيابك/حضورك ولم يظهر، يرجى تسجيل الخروج وإعادة الدخول لتحديث الجلسة.</span>
                    <button 
                      type="button"
                      onClick={onLogout}
                      style={{
                        background: 'transparent',
                        border: '1px solid #93c5fd',
                        color: '#93c5fd',
                        borderRadius: '6px',
                        padding: '4px 10px',
                        cursor: 'pointer',
                        fontWeight: 700,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      تسجيل الخروج والعودة 🔄
                    </button>
                  </div>
                )}

                {/* Sub-header with counters */}
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',flexWrap:'wrap',gap:'0.8rem'}}>
                  <h4 style={{margin: 0, color: 'var(--text-muted)', fontSize:'0.95rem'}}>
                    {effectiveAttSubMode === 'lecture' ? '🏛️ سجل حضور وغياب المحاضرات' : '🏢 سجل حضور وغياب السكاشن'} — إجمالي الغياب: <span style={{color: (effectiveAttSubMode === 'lecture' ? currentAttendance.filter(a => a.week_number > 100 && normalizeStatus(a.status) === 'absent').length : currentAttendance.filter(a => a.week_number <= 50 && normalizeStatus(a.status) === 'absent').length) > 3 ? 'var(--danger)' : 'var(--success)', fontWeight:'bold'}}>
                      {effectiveAttSubMode === 'lecture' ? currentAttendance.filter(a => a.week_number > 100 && normalizeStatus(a.status) === 'absent').length : currentAttendance.filter(a => a.week_number <= 50 && normalizeStatus(a.status) === 'absent').length} مرات
                    </span>
                  </h4>
                  <div style={{display:'flex',gap:'10px',fontSize:'0.8rem',flexWrap:'wrap'}}>
                    <span style={{color:'var(--success)',fontWeight:'bold'}}>● حاضر</span>
                    <span style={{color:'var(--danger)',fontWeight:'bold'}}>● غائب</span>
                    <span style={{color:'var(--warning)',fontWeight:'bold'}}>● تأخير</span>
                    <span style={{color:'#3b82f6',fontWeight:'bold'}}>● عذر</span>
                    {hasAnySpecialWeeks(currentSubject, effectiveAttSubMode) && (
                      <span style={{color:'#c4b5fd',fontWeight:'bold'}}>● ميدتيرم / إجازة</span>
                    )}
                  </div>
                </div>

                <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(105px, 1fr))', gap: '8px'}}>
                  {Array.from({ length: currentSubject.total_weeks || 12 }, (_, i) => i + 1).map(w => {
                    const targetWeekNum = effectiveAttSubMode === 'lecture' ? 100 + w : w;
                    const record = currentAttendance.find(a => a.week_number === targetWeekNum);
                    let statusLabel = 'لم يرصد';
                    let statusColor = 'var(--text-muted)';
                    let bg = 'var(--bg)';
                    let border = 'var(--border)';

                    const normStatus = record ? normalizeStatus(record.status) : 'unrecorded';
                    const hasRecordedAttendance = record && normStatus !== 'unrecorded';
                    const specialStatus = getSubjectWeekStatus(currentSubject, w, effectiveAttSubMode);

                    if (hasRecordedAttendance) {
                      if (normStatus === 'present') {
                        statusLabel = 'حاضر ✓';
                        statusColor = 'var(--success)';
                        bg = 'rgba(16, 185, 129, 0.1)';
                        border = 'var(--success)';
                      } else if (normStatus === 'absent') {
                        statusLabel = 'غائب ✗';
                        statusColor = 'var(--danger)';
                        bg = 'rgba(239, 68, 68, 0.1)';
                        border = 'var(--danger)';
                      } else if (normStatus === 'late') {
                        statusLabel = 'تأخير';
                        statusColor = 'var(--warning)';
                        bg = 'rgba(245, 158, 11, 0.1)';
                        border = 'var(--warning)';
                      } else if (normStatus === 'excused') {
                        statusLabel = 'عذر';
                        statusColor = '#3b82f6';
                        bg = 'rgba(59, 130, 246, 0.1)';
                        border = '#3b82f6';
                      }
                    } else if (specialStatus) {
                      statusLabel = `${specialStatus.icon} ${specialStatus.label}`;
                      statusColor = specialStatus.color;
                      bg = specialStatus.bg;
                      border = specialStatus.border;
                    }

                    const userPrimarySection = getStudentSubSection(user, currentSubject.id);
                    const explicitDate = effectiveAttSubMode === 'lecture'
                      ? getSubjectLectureDate(currentSubject, w)
                      : getSubjectWeekDate(currentSubject, w, userPrimarySection);
                    const recordDate = record && record.created_at ? record.created_at.split('T')[0] : '';
                    const wDate = explicitDate || recordDate;

                    return (
                      <div key={w} style={{background: bg, border: '1px solid ' + border, borderRadius: '8px', padding: '10px 6px', textAlign: 'center'}}>
                        <div style={{fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '2px'}}>
                          {effectiveAttSubMode === 'lecture' ? `محاضرة ${w}` : `أسبوع ${w}`}
                        </div>
                        <div style={{fontWeight: 'bold', color: statusColor, fontSize: specialStatus && !hasRecordedAttendance ? '0.8rem' : '0.85rem'}}>{statusLabel}</div>
                        {!hasRecordedAttendance && specialStatus && (
                          <div style={{
                            fontSize: '0.68rem',
                            color: specialStatus.color,
                            marginTop: '4px',
                            background: 'rgba(15, 23, 42, 0.35)',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            display: 'inline-block',
                            fontWeight: 600,
                            opacity: 0.9
                          }}>
                            بدون رصد
                          </div>
                        )}
                        {effectiveAttSubMode === 'section' && isSecPartEnabled && currentGrades?.custom_grades && currentGrades.custom_grades['sec_score_w' + w] != null && (
                          <div style={{
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            color: 'var(--primary-hover)',
                            background: 'rgba(79, 70, 229, 0.12)',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            marginTop: '4px',
                            border: '1px solid rgba(79, 70, 229, 0.25)',
                            display: 'inline-block'
                          }}>
                            ⭐ درجة: {currentGrades.custom_grades['sec_score_w' + w]} / {secPartMax}
                          </div>
                        )}
                        {hasRecordedAttendance && wDate ? (
                          <div style={{
                            fontSize: '0.73rem',
                            color: effectiveAttSubMode === 'lecture' ? '#2dd4bf' : '#60a5fa',
                            marginTop: '5px',
                            background: effectiveAttSubMode === 'lecture' ? 'rgba(45, 212, 191, 0.12)' : 'rgba(59, 130, 246, 0.12)',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            display: 'inline-block',
                            fontWeight: 700
                          }}>
                            🗓️ {formatDisplayDate(wDate)}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Grades View (Dynamically respecting visibility toggles & per-student withhold) */}
            {effectiveViewMode === 'grades' && (
              <div className="fade-in">
                
                {isCurrentSubjectWithheld ? (
                  <div style={{
                    background: 'linear-gradient(145deg, rgba(239, 68, 68, 0.1) 0%, rgba(15, 23, 42, 0.6) 100%)',
                    border: '1.5px solid rgba(239, 68, 68, 0.45)',
                    borderRadius: '14px',
                    padding: '2.4rem 1.5rem',
                    textAlign: 'center',
                    boxShadow: '0 8px 24px rgba(239, 68, 68, 0.1)'
                  }}>
                    <div style={{
                      width: '58px',
                      height: '58px',
                      borderRadius: '50%',
                      background: 'rgba(239, 68, 68, 0.16)',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      color: '#f87171',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '1rem'
                    }}>
                      <Lock size={28} />
                    </div>
                    <h3 style={{margin: '0 0 8px 0', fontSize: '1.35rem', fontWeight: 800, color: '#fca5a5'}}>
                      تم حجب النتيجة
                    </h3>
                    <p style={{margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '460px', marginInline: 'auto', lineHeight: 1.6}}>
                      تم حجب درجاتك في هذه المادة مؤقتاً من قِبل المعيد أو المشرف. يرجى مراجعة المعيد للاستفسار.
                    </p>
                  </div>
                ) : hasAnyGradeVisible ? (
                  <>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1.5rem'}}>
                      {currentSubVis.showQuiz1 && (
                        <GradeScoreCard 
                          title={getColLabel(currentSubject.id, 'showQuiz1', 'كويز 1')} 
                          score={currentGrades.quiz_1} 
                          maxScore={currentSubMaxScores.quiz_1}
                          accentColor="var(--primary-hover)"
                        />
                      )}

                      {currentSubVis.showQuiz2 && (
                        <GradeScoreCard 
                          title={getColLabel(currentSubject.id, 'showQuiz2', 'كويز 2')} 
                          score={currentGrades.quiz_2} 
                          maxScore={currentSubMaxScores.quiz_2}
                          accentColor="var(--primary-hover)"
                        />
                      )}

                      {currentSubVis.showProject && (
                        <GradeScoreCard 
                          title={getColLabel(currentSubject.id, 'showProject', 'المشروع')} 
                          score={currentGrades.project} 
                          maxScore={currentSubMaxScores.project}
                          accentColor="var(--primary-hover)"
                        />
                      )}

                      {currentSubVis.showAttendanceScore && (
                        <GradeScoreCard 
                          title={getColLabel(currentSubject.id, 'showAttendanceScore', 'الحضور')} 
                          score={currentGrades.attendance_score} 
                          maxScore={currentSubMaxScores.attendance_score}
                          accentColor="var(--success)"
                        />
                      )}

                      {/* Custom Grade Columns (e.g. تاسك, كويز 3) */}
                      {(() => {
                        const allColsMap = new Map();
                        customColumnsList
                          .filter(col => (col.scope === 'global' || col.scope === currentSubject.id) && currentSubVis[col.id] !== false)
                          .forEach(col => allColsMap.set(col.id, col));

                        // Auto-detect any custom_ keys active in currentSubVis
                        Object.keys(currentSubVis).forEach(key => {
                          if (key.startsWith('custom_') && currentSubVis[key] !== false && !allColsMap.has(key)) {
                            allColsMap.set(key, {
                              id: key,
                              label: key === 'custom_1793099623441' ? 'u' : 'خانة إضافية',
                              scope: currentSubject.id
                            });
                          }
                        });

                        return Array.from(allColsMap.values()).map(col => (
                          <GradeScoreCard 
                            key={col.id}
                            title={getColLabel(currentSubject.id, col.id, col.label)} 
                            score={currentGrades[col.id]} 
                            maxScore={currentSubMaxScores[col.id] ?? 5}
                            accentColor="var(--primary-hover)"
                          />
                        ));
                      })()}
                    </div>

                    {currentSubVis.showTotal && (
                      <div style={{
                        background: 'linear-gradient(135deg, rgba(79, 70, 229, 0.15), rgba(99, 102, 241, 0.05))',
                        border: '1px solid var(--primary)',
                        borderRadius: '12px',
                        padding: '1.2rem 1.4rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '1rem',
                        boxShadow: '0 4px 16px rgba(79, 70, 229, 0.12)'
                      }}>
                        <div>
                          <h3 style={{margin: '0 0 4px 0', fontSize: '1.15rem', color: 'var(--text-main)', fontWeight: 800}}>المجموع الكلي</h3>
                          <p className="text-muted" style={{margin: 0, fontSize: '0.82rem'}}>مجموع كافة الدرجات المرصودة والمعلنة حالياً في المادة</p>
                        </div>
                        <div style={{display: 'flex', alignItems: 'baseline', gap: '8px', direction: 'rtl'}}>
                          <span style={{fontSize: '2rem', fontWeight: 900, color: 'var(--primary-hover)', lineHeight: 1}}>
                            {formatGradeNumber(visibleTotal)}
                          </span>
                          {visibleMaxTotal > 0 && (
                            <span style={{fontSize: '1.1rem', color: 'var(--text-muted)', fontWeight: 700}}>
                              من {formatGradeNumber(visibleMaxTotal)}
                            </span>
                          )}
                          <span style={{fontSize: '0.95rem', color: 'var(--text-muted)', fontWeight: 600}}>
                            درجة
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="panel" style={{textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)'}}>
                    <Award size={36} style={{marginBottom: '0.8rem', opacity: 0.5}} />
                    <h4 style={{margin: 0}}>لم يتم إعلان الدرجات لهذه المادة بعد</h4>
                  </div>
                )}

              </div>
            )}
          </div>
        ) : (
          <div className="panel" style={{textAlign: 'center', padding: '3rem', color: 'var(--text-muted)'}}>
            <BookOpen size={48} style={{marginBottom: '1rem', opacity: 0.5}} />
            <h3>لا توجد مواد مسجلة لهذا الحساب حالياً</h3>
          </div>
        )}

      
        {/* Developer Branding Footer */}
        <div style={{
          textAlign: 'center',
          marginTop: '3.5rem',
          borderTop: '1px solid var(--border)',
          paddingTop: '1.5rem',
          paddingBottom: '1.5rem',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
          direction: 'ltr',
          width: '100%'
        }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.92rem', color: 'var(--text-muted)' }}>
            <span>Developed by</span>
            <a 
              href="https://www.linkedin.com/in/abdelrahman-mahmoud-6912801a0/" 
              target="_blank" 
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                color: 'var(--primary-hover)',
                fontWeight: 700,
                textDecoration: 'none',
                transition: 'all 0.2s',
              }}
              onMouseOver={e => e.currentTarget.style.color = '#818cf8'}
              onMouseOut={e => e.currentTarget.style.color = 'var(--primary-hover)'}
            >
              <span>Abdelrahman Mahmoud</span>
              <LinkedInOfficialIcon />
            </a>
          </div>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', letterSpacing: '1.8px', fontWeight: 600, opacity: 0.85, textTransform: 'uppercase' }}>
            SOFTWARE ENGINEER
          </span>
        </div>
      </main>

      {/* Password Change Modal (Enforced on first login or opened manually) */}
      {showSessionsModal && <ActiveSessionsModal user={user} onLogout={onLogout} onClose={() => setShowSessionsModal(false)} />}

      {showPasswordModal && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '1rem',
            boxSizing: 'border-box'
          }}
          onClick={e => {
            if (!isForcePasswordChange && e.target === e.currentTarget) {
              setShowPasswordModal(false);
            }
          }}
        >
          <div 
            className="panel fade-in" 
            style={{
              maxWidth: '440px',
              width: '100%',
              background: 'var(--surface, #1e293b)',
              border: isForcePasswordChange ? '2px solid var(--primary-hover, #6366f1)' : '1px solid var(--border, #334155)',
              borderRadius: '16px',
              padding: '1.8rem',
              boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
              position: 'relative'
            }}
          >
            {!isForcePasswordChange && (
              <button 
                onClick={() => setShowPasswordModal(false)}
                style={{
                  position: 'absolute',
                  top: '14px',
                  left: '14px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '4px'
                }}
              >
                <X size={20} />
              </button>
            )}

            <div style={{ textAlign: 'center', marginBottom: '1.2rem' }}>
              <div style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--primary-hover, #6366f1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 12px auto'
              }}>
                <Lock size={28} />
              </div>
              <h3 style={{ margin: '0 0 6px 0', fontSize: '1.3rem', color: 'var(--text-main, #f8fafc)' }}>
                {isForcePasswordChange ? '🔒 تعيين كلمة مرور جديدة لحسابك' : '🔑 تغيير كلمة المرور'}
              </h3>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted, #94a3b8)', lineHeight: 1.5 }}>
                {isForcePasswordChange 
                  ? 'لحماية حسابك وبياناتك الأكاديمية، يُرجى تعيين كلمة مرور شخصية خاصة بك بدلاً من كلمة المرور الافتراضية.'
                  : 'أدخل كلمة المرور الجديدة لحسابك (6 أحرف أو أرقام على الأقل).'}
              </p>
            </div>

            {passwordMsg.text && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '8px',
                marginBottom: '1rem',
                fontSize: '0.85rem',
                fontWeight: 600,
                textAlign: 'center',
                background: passwordMsg.type === 'error' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                color: passwordMsg.type === 'error' ? 'var(--danger, #ef4444)' : 'var(--success, #10b981)',
                border: passwordMsg.type === 'error' ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(16, 185, 129, 0.3)'
              }}>
                {passwordMsg.text}
              </div>
            )}

            <form onSubmit={handleChangePassword}>
              {!isForcePasswordChange && (
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>
                    كلمة المرور الحالية:
                  </label>
                  <input 
                    type="password"
                    required
                    placeholder="أدخل كلمة المرور الحالية"
                    className="input-field"
                    value={currentPassword}
                    onChange={e => setCurrentPassword(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
              )}

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>
                  كلمة المرور الجديدة:
                </label>
                <input 
                  type="password"
                  required
                  minLength={6}
                  placeholder="6 أحرف أو أرقام على الأقل"
                  className="input-field"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ marginBottom: '1.4rem' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>
                  تأكيد كلمة المرور الجديدة:
                </label>
                <input 
                  type="password"
                  required
                  minLength={6}
                  placeholder="أعد كتابة كلمة المرور"
                  className="input-field"
                  value={confirmNewPassword}
                  onChange={e => setConfirmNewPassword(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button 
                  type="submit"
                  disabled={passwordUpdating}
                  className="btn-primary"
                  style={{ flex: 1, padding: '10px', fontSize: '0.95rem', fontWeight: 700 }}
                >
                  {passwordUpdating ? 'جاري الحفظ...' : '💾 حفظ وتعيين كلمة المرور'}
                </button>
                {!isForcePasswordChange && (
                  <button 
                    type="button"
                    onClick={() => setShowPasswordModal(false)}
                    className="btn-secondary"
                    style={{ padding: '10px 16px', fontSize: '0.9rem' }}
                  >
                    إلغاء
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NOTIFICATIONS CENTER MODAL */}
      {showNotificationsModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div className="panel fade-in" style={{
            maxWidth: '560px',
            width: '100%',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            border: '2px solid var(--primary)',
            borderRadius: '12px',
            padding: '1.5rem',
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)'
          }}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                <div style={{background:'rgba(79, 70, 229, 0.15)',padding:'6px',borderRadius:'8px',color:'var(--primary-hover)',display:'flex'}}>
                  <Bell size={18} />
                </div>
                <h3 style={{margin:0,fontSize:'1.15rem',fontWeight:800}}>مركز الإشعارات والتنبيهات</h3>
                {unreadCount > 0 && (
                  <span className="badge" style={{background:'rgba(239, 68, 68, 0.15)',color:'var(--danger)',border:'1px solid rgba(239, 68, 68, 0.3)',fontSize:'0.75rem'}}>
                    {unreadCount} غير مقروء
                  </span>
                )}
              </div>
              <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsAsRead}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--primary-hover)',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: '4px 8px'
                    }}
                  >
                    تحديد الكل كمقروء ✓
                  </button>
                )}
                <button 
                  type="button" 
                  onClick={() => setShowNotificationsModal(false)}
                  style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Native Browser Notification Enable Prompt */}
            {typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted' && (
              <div style={{
                background: 'rgba(79, 70, 229, 0.08)',
                border: '1px solid rgba(79, 70, 229, 0.25)',
                borderRadius: '8px',
                padding: '8px 12px',
                marginBottom: '1rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span style={{fontSize:'0.8rem',color:'var(--text-main)',fontWeight:600}}>
                  🔔 تلقي إشعارات فورية على جهازك أو هاتفك عند إعلان أي درجات جديدة
                </span>
                <button
                  type="button"
                  onClick={handleRequestPushPermission}
                  style={{
                    background: 'var(--primary)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  تفعيل التنبيهات
                </button>
              </div>
            )}

            {/* Notifications List */}
            <div style={{flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '4px'}}>
              {notifications.length === 0 ? (
                <div style={{textAlign:'center',padding:'3rem 1rem',color:'var(--text-muted)'}}>
                  <div style={{fontSize:'2rem',marginBottom:'8px'}}>📭</div>
                  <div style={{fontWeight:700}}>لا توجد أي إشعارات جديدة حالياً</div>
                  <div style={{fontSize:'0.82rem',marginTop:'4px'}}>ستظهر هنا إعلانات المعيدين ورصد الدرجات فور نشرها.</div>
                </div>
              ) : (
                notifications.map(n => {
                  const isRead = readNotifIds.includes(n.id);
                  return (
                    <div 
                      key={n.id}
                      onClick={() => markNotificationAsRead(n.id)}
                      style={{
                        background: isRead ? 'rgba(255, 255, 255, 0.02)' : 'rgba(79, 70, 229, 0.08)',
                        border: '1px solid ' + (isRead ? 'var(--border)' : 'rgba(79, 70, 229, 0.35)'),
                        borderRadius: '10px',
                        padding: '12px 14px',
                        transition: 'all 0.15s ease',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'6px',gap:'8px'}}>
                        <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                          <span style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: isRead ? 'transparent' : 'var(--danger)',
                            display: 'inline-block'
                          }} />
                          <span className="badge" style={{background:'rgba(79, 70, 229, 0.15)',color:'var(--primary-hover)',fontWeight:800,fontSize:'0.75rem'}}>
                            {n.subjectName || 'إعلان عام'}
                          </span>
                        </div>
                        <span style={{fontSize:'0.72rem',color:'var(--text-muted)'}}>
                          {n.createdAt ? new Date(n.createdAt).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>

                      <div style={{fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-main)', marginBottom: '4px'}}>
                        {n.title}
                      </div>

                      <p style={{margin: '0 0 8px 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: '1.45', whiteSpace: 'pre-wrap'}}>
                        {n.message}
                      </p>

                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:'6px',paddingTop:'6px',borderTop:'1px dashed rgba(255,255,255,0.06)'}}>
                        <span style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>
                          بواسطة: <strong style={{color:'var(--text-main)'}}>{n.sender || 'أستاذ المادة'}</strong>
                        </span>
                        {n.subjectId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markNotificationAsRead(n.id);
                              setSelectedSubjectId(n.subjectId);
                              setViewMode('grades');
                              setShowNotificationsModal(false);
                            }}
                            style={{
                              background: 'rgba(79, 70, 229, 0.15)',
                              color: 'var(--primary-hover)',
                              border: '1px solid rgba(79, 70, 229, 0.3)',
                              borderRadius: '6px',
                              padding: '3px 10px',
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              cursor: 'pointer'
                            }}
                          >
                            📊 عرض درجات المادة ←
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

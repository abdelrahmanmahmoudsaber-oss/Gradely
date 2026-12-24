import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { exportExcelFile, parseExcelFile, resolveStudentSubSection, sortStudentsStandard, normalizeSubjectNameForMatch } from '../../utils/excelHelper';
import { cacheManager, isSuperUser } from '../../utils/dataCache';
import { Download, Upload, Save, Users, Filter, BookOpen, AlertCircle, Plus, X, Check, Eye, EyeOff, Bell, Send, Search, RotateCcw, AlertTriangle, FileSpreadsheet, Lock, Unlock, Calculator } from 'lucide-react';
import { getSectionInstructorName as resolveSectionTA } from '../../utils/sectionHelper';
import { getAdminBaseData, getBackupAttendanceAndGrades } from '../../utils/adminDataHelper';
import { getSubjectWeekStatus } from '../../utils/weekStatusHelper';
import { 
  parseGradeConfigs, 
  getSubjectVisibility, 
  getSubjectMaxScores, 
  saveSubjectGradeConfig, 
  isStudentGradeWithheld,
  getWithheldStudentsSet,
  toggleStudentGradeWithhold,
  formatGradeNumber,
  DEFAULT_VISIBILITY, 
  DEFAULT_MAX_SCORES 
} from '../../utils/gradeConfigHelper';

export default function GradesTab({ user }) {
  const isSuper = isSuperUser(user);
  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState([]);
  const [allStudents, setAllStudents] = useState([]);
  const [allAdmins, setAllAdmins] = useState([]);
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedYear, setSelectedYear] = useState('all');
  const [selectedSection, setSelectedSection] = useState('all');
  const [grades, setGrades] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState('');
  const [saveTimeout, setSaveTimeout] = useState(null);

  // Student Search filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [withholdingStudentId, setWithholdingStudentId] = useState(null);

  // Reset / Zero-out Column modal state
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetTargetCol, setResetTargetCol] = useState('quiz_1');
  const [resettingCol, setResettingCol] = useState(false);

  // Excel Grade Import Preview & Validation modal state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importPreviewData, setImportPreviewData] = useState(null);
  const [selectedImportCols, setSelectedImportCols] = useState({});
  const [importMaxScores, setImportMaxScores] = useState({});
  const [confirmingImport, setConfirmingImport] = useState(false);

  // Pre-Publish Max Score Confirmation Modal (when turning a column visible for students)
  const [publishConfirm, setPublishConfirm] = useState(null); // { colKey, scoreKey, label, highestRecorded, draftMax }
  const [publishingColumn, setPublishingColumn] = useState(false);

  // Automatic Attendance-to-Grade Calculator Modal State
  const [showAttCalcModal, setShowAttCalcModal] = useState(false);
  const [attCalcLoading, setAttCalcLoading] = useState(false);
  const [attCalcApplying, setAttCalcApplying] = useState(false);
  const [attCalcRawRows, setAttCalcRawRows] = useState([]);
  const [attCalcSource, setAttCalcSource] = useState('section'); // 'section' | 'lecture' | 'both'
  const [attCalcMaxScore, setAttCalcMaxScore] = useState(5);
  const [attCalcTotalWeeks, setAttCalcTotalWeeks] = useState(10);
  const [attCalcRounding, setAttCalcRounding] = useState('0.5'); // '0.5' | '0.25' | '1' | 'exact'
  const [attCalcScope, setAttCalcScope] = useState('displayed'); // 'displayed' | 'all'

  // Grade visibility and max scores configuration state
  const [gradeConfigs, setGradeConfigs] = useState({
    visibility: {},
    maxScores: {},
    colLabels: {},
    customColumns: []
  });

  // Custom grade columns state & modal
  const [showAddColModal, setShowAddColModal] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [addingCol, setAddingCol] = useState(false);

  // Notify Students Announcement Modal State
  const [showNotifyModal, setShowNotifyModal] = useState(false);
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyMsg, setNotifyMsg] = useState('');
  const [notifyAutoMakeVisible, setNotifyAutoMakeVisible] = useState(false);
  const [sendingNotification, setSendingNotification] = useState(false);

  // Helper to reliably retrieve current session token from all possible storage locations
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

  const handleToggleWithhold = async (stu) => {
    if (!selectedSubject || !stu?.user_id || withholdingStudentId) return;
    const targetSub = subjects.find(s => s.id === selectedSubject);
    if (!targetSub) return;

    const currentlyWithheld = isStudentGradeWithheld(targetSub, stu.user_id);
    const shouldWithhold = !currentlyWithheld;
    setWithholdingStudentId(stu.user_id);

    try {
      const updatedExcluded = await toggleStudentGradeWithhold({
        supabase,
        subjectId: selectedSubject,
        studentUserId: stu.user_id,
        shouldWithhold,
        sessionToken: getSessionToken()
      });

      setSubjects(prev => prev.map(s => s.id === selectedSubject ? { ...s, excluded_students: updatedExcluded } : s));
      cacheManager.invalidate('admin_subjects_base');

      if (shouldWithhold) {
        setMessage(`✅ 🔒 تم حجب النتيجة عن الطالب (${stu.name}) — الدرجات محفوظة لديك ويمكنك تعديلها أو فك الحجب في أي وقت.`);
      } else {
        setMessage(`✅ 🔓 تم فك الحجب عن الطالب (${stu.name}) — ستظهر له درجاته المرصودة بشكل طبيعي الآن.`);
      }
      setTimeout(() => setMessage(''), 5000);
    } catch (err) {
      console.error('Toggle withhold error:', err);
      setMessage(`❌ تعذر تحديث حالة حجب النتيجة: ${err?.message || 'حدث خطأ غير متوقع'}`);
      setTimeout(() => setMessage(''), 5000);
    } finally {
      setWithholdingStudentId(null);
    }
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

  const getStudentSubSection = (student, subId) => {
    return resolveStudentSubSection(student, subId || selectedSubject, subjects);
  };

  const normalizeSection = (sec) => {
    if (!sec) return 'S1';
    const s = sec.toString().trim().toUpperCase().replace(/\s+/g, '');
    const match = s.match(/(\d+)/);
    if (match) return 'S' + parseInt(match[1], 10);
    return 'S1';
  };

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const isSuper = isSuperUser(user);

      const { allUsersList, allSubList } = await getAdminBaseData(user);

      const freshCurrentUser = allUsersList.find(u => u.user_id === user.user_id) || user;
      const rawAssigned = Array.isArray(freshCurrentUser?.assigned_subjects) ? freshCurrentUser.assigned_subjects : [];
      const assignedSubIds = rawAssigned.map(entry => entry.split(':')[0]);

      let accessibleSubjects = [];
      if (isSuper) {
        accessibleSubjects = allSubList;
      } else {
        accessibleSubjects = allSubList.filter(s => 
          s.instructor_id === user.user_id || 
          s.instructor_name === user.name || 
          (user.name && s.instructor_name && s.instructor_name.trim().toLowerCase() === user.name.trim().toLowerCase()) ||
          assignedSubIds.includes(s.id)
        );
      }

      setAllAdmins(allUsersList.filter(u => u.role === 'admin' || u.role === 'super_admin' || isSuperUser(u)));
      setAllStudents(allUsersList.filter(u => u.role === 'student'));
      setSubjects(accessibleSubjects);

      const parsedConfigs = parseGradeConfigs(accessibleSubjects);
      setGradeConfigs(parsedConfigs);

      if (accessibleSubjects.length > 0) {
        const firstSub = accessibleSubjects[0];
        setSelectedSubject(firstSub.id);

        let defaultSec = 'all';
        rawAssigned.forEach(entry => {
          if (entry.startsWith(firstSub.id + ':')) {
            const sec = entry.split(':')[1];
            if (sec && defaultSec === 'all') defaultSec = normalizeSection(sec);
          }
        });
        setSelectedSection(defaultSec);
      }
    } catch (err) {
      console.error('Fetch grades initial data error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedSubject) fetchGrades();
  }, [selectedSubject]);

  // Extract active custom columns for current subject
  const getActiveCustomColumns = () => {
    if (!selectedSubject) return [];
    const colsMap = new Map();
    subjects.forEach(sub => {
      if (Array.isArray(sub.excluded_students)) {
        sub.excluded_students.forEach(item => {
          if (typeof item === 'string' && item.startsWith('CONFIG_CUSTOM_COLS:')) {
            try {
              const parsed = JSON.parse(item.replace('CONFIG_CUSTOM_COLS:', ''));
              if (Array.isArray(parsed)) {
                parsed.forEach(c => {
                  if (c && c.id && (c.scope === 'global' || c.scope === selectedSubject)) {
                    colsMap.set(c.id, c);
                  }
                });
              }
            } catch (e) {}
          }
        });
      }
    });
    return Array.from(colsMap.values());
  };

  // Extract friendly label for standard and custom columns
  const getColumnLabel = (key, fallback) => {
    let label = fallback;
    subjects.forEach(sub => {
      if (Array.isArray(sub.excluded_students)) {
        sub.excluded_students.forEach(item => {
          if (typeof item === 'string' && item.startsWith('CONFIG_COL_LABELS:')) {
            try {
              const parsed = JSON.parse(item.replace('CONFIG_COL_LABELS:', ''));
              if (parsed[selectedSubject] && parsed[selectedSubject][key]) {
                label = parsed[selectedSubject][key];
              } else if (parsed.global && parsed.global[key]) {
                label = parsed.global[key];
              } else if (parsed[key] && typeof parsed[key] === 'string') {
                label = parsed[key];
              }
            } catch (e) {}
          }
        });
      }
    });
    return label;
  };

  const activeCustomCols = getActiveCustomColumns();
  const currentSubVis = getSubjectVisibility(gradeConfigs.visibility, selectedSubject);
  const currentSubMaxScores = getSubjectMaxScores(gradeConfigs.maxScores, selectedSubject);

  const VIS_TO_SCORE_KEY = {
    showQuiz1: 'quiz_1',
    showQuiz2: 'quiz_2',
    showProject: 'project',
    showAttendanceScore: 'attendance_score'
  };

  const suggestLogicalMaxScore = (maxFound, fallbackMax = 5) => {
    const val = parseFloat(maxFound) || 0;
    if (val <= 0) return fallbackMax;
    if (val <= fallbackMax) return fallbackMax;
    const niceSteps = [5, 10, 15, 20, 25, 30, 40, 50, 100];
    const match = niceSteps.find(s => s >= val);
    return match || Math.ceil(val);
  };

  const getHighestRecordedForScoreKey = (scoreKey) => {
    let maxVal = 0;
    Object.values(grades || {}).forEach(g => {
      const v = parseFloat(g?.[scoreKey]);
      if (!isNaN(v) && v > maxVal) maxVal = v;
    });
    return maxVal;
  };

  const getScoreKeyLabel = (colKey, scoreKey) => {
    if (colKey === 'showQuiz1') return getColumnLabel('showQuiz1', 'كويز 1');
    if (colKey === 'showQuiz2') return getColumnLabel('showQuiz2', 'كويز 2');
    if (colKey === 'showProject') return getColumnLabel('showProject', 'المشروع');
    if (colKey === 'showAttendanceScore') return getColumnLabel('showAttendanceScore', 'درجة الحضور');
    const customCol = (gradeConfigs.customColumns || []).find(c => c.id === colKey || c.id === scoreKey);
    return customCol ? customCol.label : colKey;
  };

  const handleToggleColumnVisibility = async (colKey) => {
    if (!selectedSubject) return;
    const willBecomeVisible = !currentSubVis[colKey];

    // If turning ON visibility for a grade column (not hiding, and not Total),
    // prompt to confirm/adjust Max Score first so TAs never accidentally show e.g. "8 من 5"
    if (willBecomeVisible && colKey !== 'showTotal') {
      const scoreKey = VIS_TO_SCORE_KEY[colKey] || colKey;
      const currentMax = currentSubMaxScores[scoreKey] ?? (scoreKey === 'project' ? 10 : 5);
      const highestRecorded = getHighestRecordedForScoreKey(scoreKey);
      const suggestedMax = highestRecorded > currentMax
        ? suggestLogicalMaxScore(highestRecorded, currentMax)
        : currentMax;

      setPublishConfirm({
        colKey,
        scoreKey,
        label: getScoreKeyLabel(colKey, scoreKey),
        currentMax,
        highestRecorded,
        draftMax: suggestedMax
      });
      return;
    }

    const updatedVis = {
      ...currentSubVis,
      [colKey]: willBecomeVisible
    };
    const newVisibility = {
      ...gradeConfigs.visibility,
      [selectedSubject]: updatedVis
    };
    setGradeConfigs(prev => ({ ...prev, visibility: newVisibility }));

    try {
      const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
        visibility: updatedVis
      });
      const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
      setSubjects(updatedSubs);
      cacheManager.set('admin_subjects_base', updatedSubs);
      setMessage(`✅ تم تحديث ظهور الخانة (${updatedVis[colKey] ? 'ظاهرة للطالب' : 'مخفية عن الطالب'})`);
      setTimeout(() => setMessage(''), 3000);
    } catch (err) {
      console.error('Save visibility error:', err);
      setMessage('❌ فشل حفظ إعدادات الظهور');
    }
  };

  const handleConfirmPublishColumn = async () => {
    if (!publishConfirm || !selectedSubject) return;
    const { colKey, scoreKey, draftMax, label } = publishConfirm;
    const finalMax = Math.max(1, parseFloat(draftMax) || 1);

    setPublishingColumn(true);
    try {
      const updatedVis = {
        ...currentSubVis,
        [colKey]: true
      };
      const updatedMax = {
        ...currentSubMaxScores,
        [scoreKey]: finalMax
      };

      setGradeConfigs(prev => ({
        ...prev,
        visibility: { ...prev.visibility, [selectedSubject]: updatedVis },
        maxScores: { ...prev.maxScores, [selectedSubject]: updatedMax }
      }));

      const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
        visibility: updatedVis,
        maxScores: updatedMax
      });
      const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
      setSubjects(updatedSubs);
      cacheManager.set('admin_subjects_base', updatedSubs);

      setPublishConfirm(null);
      setMessage(`✅ تم تأكيد الدرجة العظمى (${finalMax}) وإظهار «${label}» للطلاب بنجاح!`);
      setTimeout(() => setMessage(''), 4000);
    } catch (err) {
      console.error('Confirm publish column error:', err);
      setMessage('❌ فشل حفظ إعدادات الظهور والدرجة العظمى');
    } finally {
      setPublishingColumn(false);
    }
  };

  const handleMaxScoreChange = async (scoreKey, newVal) => {
    if (!selectedSubject) return;
    const num = Math.max(1, parseFloat(newVal) || 1);
    const updatedMax = {
      ...currentSubMaxScores,
      [scoreKey]: num
    };
    const newMaxScores = {
      ...gradeConfigs.maxScores,
      [selectedSubject]: updatedMax
    };
    setGradeConfigs(prev => ({ ...prev, maxScores: newMaxScores }));

    try {
      const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
        maxScores: updatedMax
      });
      const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
      setSubjects(updatedSubs);
      cacheManager.set('admin_subjects_base', updatedSubs);
      setAutoSaveStatus('✅ تم حفظ الدرجة العظمى');
      setTimeout(() => setAutoSaveStatus(''), 2500);
    } catch (err) {
      console.error('Save max score error:', err);
    }
  };

  const handleAddCustomColumn = async (e) => {
    if (e) e.preventDefault();
    const trimName = newColName.trim();
    if (!trimName || !selectedSubject) return;

    setAddingCol(true);
    try {
      const colKey = 'custom_' + Date.now();
      const newColObj = {
        id: colKey,
        label: trimName,
        scope: selectedSubject
      };

      const existingCols = getActiveCustomColumns();
      const updatedCols = [...existingCols, newColObj];
      const updatedVis = {
        ...currentSubVis,
        [colKey]: true
      };
      const updatedMax = {
        ...currentSubMaxScores,
        [colKey]: 5
      };

      const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
        customColumns: updatedCols,
        visibility: updatedVis,
        maxScores: updatedMax
      });

      setGradeConfigs(prev => ({
        ...prev,
        visibility: { ...prev.visibility, [selectedSubject]: updatedVis },
        maxScores: { ...prev.maxScores, [selectedSubject]: updatedMax },
        customColumns: [...(prev.customColumns || []).filter(c => c.id !== colKey), newColObj]
      }));

      const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
      setSubjects(updatedSubs);
      cacheManager.set('admin_subjects_base', updatedSubs);

      setNewColName('');
      setShowAddColModal(false);
      setMessage('✅ تمت إضافة خانة "' + trimName + '" للمادة بنجاح!');
      setTimeout(() => setMessage(''), 3500);
    } catch (err) {
      console.error('Add custom column error:', err);
      setMessage('❌ حدث خطأ أثناء إضافة الخانة');
    } finally {
      setAddingCol(false);
    }
  };

  const handleDeleteCustomColumn = async (colId) => {
    if (!window.confirm('هل تريد حذف هذه الخانة المخصصة نهائياً من درجات المادة؟')) return;
    try {
      const activeCustomCols = getActiveCustomColumns();
      const updatedCols = activeCustomCols.filter(c => c.id !== colId);
      
      const updatedVis = { ...currentSubVis };
      delete updatedVis[colId];

      const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
        customColumns: updatedCols,
        visibility: updatedVis
      });

      const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
      setSubjects(updatedSubs);
      cacheManager.set('admin_subjects_base', updatedSubs);

      setMessage('✅ تم حذف الخانة بنجاح وحفظ التغييرات نهائياً!');
      setTimeout(() => setMessage(''), 3500);
    } catch (err) {
      console.error('Delete custom column error:', err);
      setMessage('❌ حدث خطأ أثناء حذف الخانة');
    }
  };

  const fetchGrades = async () => {
    if (!selectedSubject) return;
    const cacheKey = 'grades_' + selectedSubject;
    const cached = cacheManager.get(cacheKey);
    if (cached) {
      setGrades(cached);
      return;
    }

    const sessionToken = getSessionToken();
    let records = null;

    // 1. Try secure RPC get_subject_grades first (bypasses RLS issues for legacy TAs like Ashraf)
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_subject_grades', {
        p_subject_id: selectedSubject,
        p_session_token: sessionToken
      });
      if (!rpcErr && Array.isArray(rpcData)) {
        records = rpcData;
      }
    } catch (_) {}

    // 2. Direct query fallback
    if (!records) {
      try {
        const { data, error } = await supabase
          .from('grades')
          .select('student_id, quiz_1, quiz_2, project, attendance_score, final_grade, custom_grades')
          .eq('subject_id', selectedSubject);
        if (!error && Array.isArray(data)) {
          records = data;
        }
      } catch (_) {}
    }

    // 3. Backup data fallback
    if (!records) {
      try {
        const { grades: backupGrades } = await getBackupAttendanceAndGrades();
        if (Array.isArray(backupGrades)) {
          records = backupGrades.filter(g => g.subject_id === selectedSubject);
        }
      } catch (_) {}
    }

    const grds = {};
    if (records) {
      records.forEach(g => {
        grds[g.student_id] = {
          quiz_1: g.quiz_1 || 0,
          quiz_2: g.quiz_2 || 0,
          project: g.project || 0,
          attendance_score: g.attendance_score || 0,
          ...(g.custom_grades || {})
        };
      });
    }
    setGrades(grds);
    cacheManager.set(cacheKey, grds);
  };

  const displayedSubjects = subjects.filter(s => selectedYear === 'all' || normalizeYear(s.year_level) === selectedYear);

  const handleYearFilterChange = (yr) => {
    setSelectedYear(yr);
    const valid = subjects.filter(s => yr === 'all' || normalizeYear(s.year_level) === yr);
    if (valid.length > 0) setSelectedSubject(valid[0].id);
    else setSelectedSubject('');
  };

  const currentSub = subjects.find(s => s.id === selectedSubject);

  const getEnrolledStudents = () => {
    if (!currentSub) return [];
    const enrolledIds = new Set(Array.isArray(currentSub.enrolled_students) ? currentSub.enrolled_students.map(id => String(id).trim()) : []);
    const subIdStr = String(currentSub.id || '').toLowerCase().trim();
    const subNameStr = (currentSub.name || '').toLowerCase().trim();
    const normSubName = currentSub.name ? normalizeSubjectNameForMatch(currentSub.name) : '';
    const subYear = normalizeYear(currentSub.year_level);

    return allStudents.filter(stu => {
      const stuUid = String(stu.user_id || '').trim();
      // 1. Explicitly in enrolled_students
      if (enrolledIds.has(stuUid)) return true;

      // 2. Cross-year / carryover check: check if student has explicit assignment for this subject in assigned_subjects
      if (Array.isArray(stu.assigned_subjects) && stu.assigned_subjects.length > 0) {
        const hasAssignment = stu.assigned_subjects.some(entry => {
          if (typeof entry !== 'string' || entry.startsWith('GROUP:') || entry.includes(':GROUP:')) return false;
          const parts = entry.split(':');
          const entrySub = parts[0].trim().toLowerCase();
          if (subIdStr && entrySub === subIdStr) return true;
          if (subNameStr && entrySub === subNameStr) return true;
          if (normSubName && normalizeSubjectNameForMatch(parts[0]) === normSubName) return true;
          return false;
        });
        if (hasAssignment) return true;
      }

      // 3. Fallback: if no explicit enrolled_students list is configured on the subject, include all students of this academic year
      if (enrolledIds.size === 0) {
        return normalizeYear(stu.year_level) === subYear;
      }

      return false;
    });
  };

  const enrolledStudents = getEnrolledStudents();

  const rawDisplayedStudents = enrolledStudents.filter(stu => {
    if (selectedSection === 'all') return true;
    return getStudentSubSection(stu, selectedSubject) === normalizeSection(selectedSection);
  });

  // Strictly sort according to canonical standard (Section -> Academic ID numerically -> Name)
  const displayedEnrolledStudents = sortStudentsStandard(rawDisplayedStudents, selectedSubject, subjects);

  // Filter students based on quick search query (by student name or academic ID)
  const filteredStudents = useMemo(() => {
    if (!searchQuery.trim()) return displayedEnrolledStudents;
    const q = searchQuery.trim().toLowerCase();
    return displayedEnrolledStudents.filter(stu => {
      const nameMatch = stu.name && stu.name.toLowerCase().includes(q);
      const idMatch = stu.user_id && stu.user_id.toLowerCase().includes(q);
      return nameMatch || idMatch;
    });
  }, [displayedEnrolledStudents, searchQuery]);

  const getSectionInstructorName = (subId, sec) => {
    return resolveSectionTA(subId, sec, allAdmins, subjects);
  };

  // Dynamically calculate actual existing sections for the selected subject
  const getSubjectAvailableSections = () => {
    if (!selectedSubject) return ['S1'];
    const secSet = new Set();
    
    // 1. From enrolled students of this subject
    enrolledStudents.forEach(stu => {
      const s = getStudentSubSection(stu, selectedSubject);
      if (s) secSet.add(s);
    });

    // 2. From TA assignments for this subject
    allAdmins.forEach(adm => {
      if (Array.isArray(adm.assigned_subjects)) {
        adm.assigned_subjects.forEach(entry => {
          if (typeof entry === 'string' && entry.startsWith(selectedSubject + ':')) {
            const sec = normalizeSection(entry.split(':')[1]);
            if (sec) secSet.add(sec);
          }
        });
      }
    });

    let list = Array.from(secSet);
    if (list.length === 0) list = ['S1'];
    
    list.sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    return list;
  };

  const availableSections = getSubjectAvailableSections();

  const handleGradeChange = (studentId, field, val) => {
    const num = Math.max(0, parseFloat(val) || 0);
    const currentStudentGrades = grades[studentId] || { quiz_1: 0, quiz_2: 0, project: 0, attendance_score: 0 };
    const updatedStudentGrades = { ...currentStudentGrades, [field]: num };
    const updated = {
      ...grades,
      [studentId]: updatedStudentGrades
    };
    setGrades(updated);
    cacheManager.set('grades_' + selectedSubject, updated);
    cacheManager.invalidate('rep_' + studentId);
    cacheManager.invalidate('student_data_' + studentId);

    // Dynamic total & custom grades extraction
    const currentActiveCols = getActiveCustomColumns();
    let totalScore = (updatedStudentGrades.quiz_1 || 0) + (updatedStudentGrades.quiz_2 || 0) + (updatedStudentGrades.project || 0) + (updatedStudentGrades.attendance_score || 0);
    const customObj = {};
    currentActiveCols.forEach(col => {
      const v = updatedStudentGrades[col.id] || 0;
      customObj[col.id] = v;
      totalScore += v;
    });

    // Debounced Auto-Save with atomic RPC save_bulk_grades for legacy TAs & Admins
    if (saveTimeout) clearTimeout(saveTimeout);
    setAutoSaveStatus('⏳ جاري الحفظ...');
    const t = setTimeout(async () => {
      const sessionToken = getSessionToken();
      const recordToSave = {
        student_id: String(studentId).trim(),
        subject_id: selectedSubject,
        quiz_1: parseFloat(updatedStudentGrades.quiz_1) || 0,
        quiz_2: parseFloat(updatedStudentGrades.quiz_2) || 0,
        project: parseFloat(updatedStudentGrades.project) || 0,
        attendance_score: parseFloat(updatedStudentGrades.attendance_score) || 0,
        custom_grades: customObj,
        final_grade: totalScore
      };

      let saveSuccess = false;
      try {
        const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
          p_records: [recordToSave],
          p_session_token: sessionToken
        });
        if (!rpcErr) saveSuccess = true;
        else console.warn('Auto-save RPC notice:', rpcErr);
      } catch (_) {}

      // Direct upsert fallback
      if (!saveSuccess) {
        const { error } = await supabase.from('grades').upsert(recordToSave, { onConflict: 'student_id,subject_id' });
        if (!error) saveSuccess = true;
      }

      if (saveSuccess) {
        cacheManager.set('grades_' + selectedSubject, {
          ...grades,
          [studentId]: updatedStudentGrades
        });
        cacheManager.invalidate('rep_' + studentId);
        cacheManager.invalidate('student_data_' + studentId);
        setAutoSaveStatus('✅ تم الحفظ تلقائياً');
        setTimeout(() => setAutoSaveStatus(''), 2500);
      } else {
        setAutoSaveStatus('❌ تعذر الحفظ التلقائي');
        setTimeout(() => setAutoSaveStatus(''), 3000);
      }
    }, 600);
    setSaveTimeout(t);
  };

  const saveGrades = async () => {
    if (!selectedSubject) return;
    setSaving(true);
    setMessage('');

    try {
      const sessionToken = getSessionToken();
      const currentActiveCols = getActiveCustomColumns();
      const targetStudents = enrolledStudents.length > 0 ? enrolledStudents : displayedEnrolledStudents;
      
      const rowsToUpsert = targetStudents.map(stu => {
        const studentId = String(stu.user_id).trim();
        const g = grades[studentId] || {};
        const q1 = parseFloat(g.quiz_1) || 0;
        const q2 = parseFloat(g.quiz_2) || 0;
        const prj = parseFloat(g.project) || 0;
        const att = parseFloat(g.attendance_score) || 0;
        let totalScore = q1 + q2 + prj + att;
        const customObj = {};
        currentActiveCols.forEach(col => {
          const v = parseFloat(g[col.id]) || 0;
          customObj[col.id] = v;
          totalScore += v;
        });

        return {
          student_id: studentId,
          subject_id: selectedSubject,
          quiz_1: q1,
          quiz_2: q2,
          project: prj,
          attendance_score: att,
          custom_grades: customObj,
          final_grade: totalScore
        };
      }).filter(r => r.student_id && r.subject_id);

      if (rowsToUpsert.length > 0) {
        let saved = false;
        let rpcError = null;
        try {
          const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
            p_records: rowsToUpsert,
            p_session_token: sessionToken
          });
          if (!rpcErr) {
            saved = true;
          } else {
            rpcError = rpcErr;
            console.warn('save_bulk_grades RPC notice in saveGrades:', rpcErr);
          }
        } catch (rpcEx) {
          rpcError = rpcEx;
          console.warn('save_bulk_grades RPC exception in saveGrades:', rpcEx);
        }

        if (!saved) {
          const { error: upsertErr } = await supabase
            .from('grades')
            .upsert(rowsToUpsert, { onConflict: 'student_id,subject_id' });

          if (!upsertErr) {
            saved = true;
          } else {
            console.error('Direct upsert fallback error in saveGrades:', upsertErr);
            const finalErrMsg = rpcError?.message || upsertErr?.message || 'يرجى المحاولة مجدداً';
            throw new Error(finalErrMsg);
          }
        }
      }

      cacheManager.set('grades_' + selectedSubject, grades);
      targetStudents.forEach(stu => {
        cacheManager.invalidate('rep_' + stu.user_id);
        cacheManager.invalidate('student_data_' + stu.user_id);
      });
      setMessage('✅ تم حفظ وتأكيد كافة الدرجات بنجاح!');
      setTimeout(() => setMessage(''), 3500);
    } catch (err) {
      console.error('Save grades error:', err);
      setMessage(`❌ حدث خطأ أثناء حفظ الدرجات: ${err.message || 'يرجى المحاولة مجدداً'}`);
    } finally {
      setSaving(false);
    }
  };

  // Download pre-filled grades template for the current subject and section (including custom columns)
  const handleDownloadGradesTemplate = () => {
    if (!currentSub) return;
    const currentActiveCols = getActiveCustomColumns();

    const templateData = displayedEnrolledStudents.map(stu => {
      const g = grades[stu.user_id] || { quiz_1: 0, quiz_2: 0, project: 0, attendance_score: 0 };
      let total = (g.quiz_1 || 0) + (g.quiz_2 || 0) + (g.project || 0) + (g.attendance_score || 0);

      const row = {
        'ID': stu.user_id,
        'Name': stu.name,
        'Section': getStudentSubSection(stu, selectedSubject),
        [getColumnLabel('showQuiz1', 'كويز 1')]: g.quiz_1 || 0,
        [getColumnLabel('showQuiz2', 'كويز 2')]: g.quiz_2 || 0,
        [getColumnLabel('showProject', 'المشروع')]: g.project || 0,
        [getColumnLabel('showAttendanceScore', 'درجة الحضور')]: g.attendance_score || 0
      };

      currentActiveCols.forEach(col => {
        const val = g[col.id] || 0;
        total += val;
        row[col.label] = val;
      });

      row['المجموع الكلي'] = total;
      return row;
    });

    if (templateData.length === 0) {
      const sampleRow = {
        'ID': '2200101',
        'Name': 'اسم الطالب التجريبي',
        'Section': 'S1',
        [getColumnLabel('showQuiz1', 'كويز 1')]: 10,
        [getColumnLabel('showQuiz2', 'كويز 2')]: 10,
        [getColumnLabel('showProject', 'المشروع')]: 20,
        [getColumnLabel('showAttendanceScore', 'درجة الحضور')]: 10
      };
      let sampleTotal = 50;
      currentActiveCols.forEach(col => {
        sampleRow[col.label] = 10;
        sampleTotal += 10;
      });
      sampleRow['المجموع الكلي'] = sampleTotal;
      templateData.push(sampleRow);
    }

    const secLabel = selectedSection !== 'all' ? ('_' + selectedSection) : '_All';
    exportExcelFile(templateData, 'نموذج_رصد_درجات_' + currentSub.name.replace(/[^a-zA-Z0-9؀-ۿ]/g, '_') + secLabel + '.xlsx');
  };

  const handleExport = async () => {
    if (!currentSub) return;
    const currentActiveCols = getActiveCustomColumns();

    const exportData = displayedEnrolledStudents.map(stu => {
      const g = grades[stu.user_id] || { quiz_1: 0, quiz_2: 0, project: 0, attendance_score: 0 };
      let total = (g.quiz_1 || 0) + (g.quiz_2 || 0) + (g.project || 0) + (g.attendance_score || 0);

      const row = {
        'ID': stu.user_id,
        'Name': stu.name,
        'Section': getStudentSubSection(stu, selectedSubject),
        [getColumnLabel('showQuiz1', 'كويز 1')]: g.quiz_1 || 0,
        [getColumnLabel('showQuiz2', 'كويز 2')]: g.quiz_2 || 0,
        [getColumnLabel('showProject', 'المشروع')]: g.project || 0,
        [getColumnLabel('showAttendanceScore', 'درجة الحضور')]: g.attendance_score || 0
      };

      currentActiveCols.forEach(col => {
        const val = g[col.id] || 0;
        total += val;
        row[col.label] = val;
      });

      row['المجموع الكلي'] = total;
      return row;
    });

    await exportExcelFile(exportData, 'Grades_' + currentSub.name + (selectedSection !== 'all' ? '_' + selectedSection : '') + '.xlsx');
  };

  // Reset / Zero-out specific grade column for all students in the selected subject
  const handleResetColumn = async () => {
    if (!selectedSubject || !resetTargetCol || !currentSub) return;
    try {
      setResettingCol(true);
      const newGrades = { ...grades };
      const currentActiveCols = getActiveCustomColumns();
      const sessionToken = getSessionToken();

      // Update all enrolled students for this subject to 0 in target column
      enrolledStudents.forEach(stu => {
        const id = stu.user_id;
        const currentStudent = newGrades[id] || {};
        newGrades[id] = {
          ...currentStudent,
          [resetTargetCol]: 0
        };
      });

      // Prepare upsert rows
      const rowsToUpsert = enrolledStudents.map(stu => {
        const id = stu.user_id;
        const g = newGrades[id] || {};
        let totalScore = (g.quiz_1 || 0) + (g.quiz_2 || 0) + (g.project || 0) + (g.attendance_score || 0);
        const customObj = {};
        currentActiveCols.forEach(col => {
          const v = g[col.id] || 0;
          customObj[col.id] = v;
          totalScore += v;
        });

        return {
          student_id: id,
          subject_id: selectedSubject,
          quiz_1: g.quiz_1 || 0,
          quiz_2: g.quiz_2 || 0,
          project: g.project || 0,
          attendance_score: g.attendance_score || 0,
          custom_grades: customObj,
          final_grade: totalScore
        };
      });

      // Save via RPC with fallback
      let saved = false;
      let rpcError = null;
      try {
        const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
          p_records: rowsToUpsert,
          p_session_token: sessionToken
        });
        if (!rpcErr) {
          saved = true;
        } else {
          rpcError = rpcErr;
          console.warn('save_bulk_grades RPC notice in handleResetColumn:', rpcErr);
        }
      } catch (rpcEx) {
        rpcError = rpcEx;
        console.warn('save_bulk_grades RPC exception in handleResetColumn:', rpcEx);
      }

      if (!saved) {
        const { error: upsertErr } = await supabase.from('grades').upsert(rowsToUpsert, { onConflict: 'student_id,subject_id' });
        if (!upsertErr) {
          saved = true;
        } else {
          const finalErrMsg = rpcError?.message || upsertErr?.message || 'يرجى المحاولة مجدداً';
          throw new Error(finalErrMsg);
        }
      }

      setGrades(newGrades);
      cacheManager.set('grades_' + selectedSubject, newGrades);
      enrolledStudents.forEach(stu => {
        cacheManager.invalidate('rep_' + stu.user_id);
        cacheManager.invalidate('student_data_' + stu.user_id);
      });

      const targetLabel = resetTargetCol === 'quiz_1' ? getColumnLabel('showQuiz1', 'كويز 1') :
                          resetTargetCol === 'quiz_2' ? getColumnLabel('showQuiz2', 'كويز 2') :
                          resetTargetCol === 'project' ? getColumnLabel('showProject', 'المشروع') :
                          resetTargetCol === 'attendance_score' ? getColumnLabel('showAttendanceScore', 'درجة الحضور') :
                          (currentActiveCols.find(c => c.id === resetTargetCol)?.label || resetTargetCol);

      setShowResetModal(false);
      setMessage(`✅ تم تصفير درجات (${targetLabel}) لجميع طلاب مادة (${currentSub.name}) بنجاح!`);
      setTimeout(() => setMessage(''), 4500);
    } catch (err) {
      console.error('Reset column error:', err);
      setMessage('❌ حدث خطأ أثناء تصفير درجات الخانة');
    } finally {
      setResettingCol(false);
    }
  };

  // Step 1: When user selects an Excel file, parse and analyze it without applying immediately
  const handleSelectExcelFile = async (e) => {
    const file = e.target.files[0];
    if (!file || !selectedSubject || !currentSub) return;

    setImporting(true);
    setMessage('');
    try {
      const rows = await parseExcelFile(file);
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('الملف فارغ أو لا يحتوي على صفوف بيانات صالحة.');
      }

      const enrolledMap = new Map();
      enrolledStudents.forEach(s => {
        if (s.user_id) enrolledMap.set(String(s.user_id).trim(), s);
      });

      const currentActiveCols = getActiveCustomColumns();

      // Detect grade columns present in the Excel file
      const firstRow = rows[0] || {};
      const detectedCols = [];

      const checkColInRow = (row, ...keys) => keys.some(k => k && row[k] !== undefined);

      if (rows.some(r => checkColInRow(r, 'كويز 1', 'Quiz 1', 'quiz 1', getColumnLabel('showQuiz1', 'كويز 1')))) {
        detectedCols.push({ id: 'quiz_1', label: getColumnLabel('showQuiz1', 'كويز 1') });
      }
      if (rows.some(r => checkColInRow(r, 'كويز 2', 'Quiz 2', 'quiz 2', getColumnLabel('showQuiz2', 'كويز 2')))) {
        detectedCols.push({ id: 'quiz_2', label: getColumnLabel('showQuiz2', 'كويز 2') });
      }
      if (rows.some(r => checkColInRow(r, 'المشروع', 'Project', 'project', getColumnLabel('showProject', 'المشروع')))) {
        detectedCols.push({ id: 'project', label: getColumnLabel('showProject', 'المشروع') });
      }
      if (rows.some(r => checkColInRow(r, 'درجة الحضور', 'الحضور', 'Attendance', 'attendance', getColumnLabel('showAttendanceScore', 'درجة الحضور')))) {
        detectedCols.push({ id: 'attendance_score', label: getColumnLabel('showAttendanceScore', 'درجة الحضور') });
      }

      currentActiveCols.forEach(col => {
        if (rows.some(r => checkColInRow(r, col.label, col.id))) {
          detectedCols.push({ id: col.id, label: col.label });
        }
      });

      const matchedRows = [];
      const unmatchedRows = [];

      rows.forEach(r => {
        const id = (r['ID'] || r['الرقم الأكاديمي'] || r['الكود'])?.toString().trim();
        if (id) {
          if (enrolledMap.has(id)) {
            matchedRows.push({ ...r, _id: id, _student: enrolledMap.get(id) });
          } else {
            unmatchedRows.push({
              id,
              name: (r['Name'] || r['الاسم'] || r['اسم الطالب'] || '').toString().trim()
            });
          }
        }
      });

      const extractRowColNumericValue = (r, col) => {
        if (col.id === 'quiz_1') return parseFloat(r['كويز 1'] ?? r['Quiz 1'] ?? r['quiz 1'] ?? r[getColumnLabel('showQuiz1', 'كويز 1')]);
        if (col.id === 'quiz_2') return parseFloat(r['كويز 2'] ?? r['Quiz 2'] ?? r['quiz 2'] ?? r[getColumnLabel('showQuiz2', 'كويز 2')]);
        if (col.id === 'project') return parseFloat(r['المشروع'] ?? r['Project'] ?? r['project'] ?? r[getColumnLabel('showProject', 'المشروع')]);
        if (col.id === 'attendance_score') return parseFloat(r['درجة الحضور'] ?? r['الحضور'] ?? r['Attendance'] ?? r['attendance'] ?? r[getColumnLabel('showAttendanceScore', 'درجة الحضور')]);
        return parseFloat(r[col.label] ?? r[col.id]);
      };

      const initialSelected = {};
      const initialMaxScores = {};
      const colMaxFoundMap = {};

      detectedCols.forEach(col => {
        initialSelected[col.id] = true;
        let maxFound = 0;
        matchedRows.forEach(r => {
          const num = extractRowColNumericValue(r, col);
          if (!isNaN(num) && num > maxFound) maxFound = num;
        });
        colMaxFoundMap[col.id] = maxFound;
        const currentMax = currentSubMaxScores[col.id] ?? (col.id === 'project' ? 10 : 5);
        initialMaxScores[col.id] = maxFound > currentMax
          ? suggestLogicalMaxScore(maxFound, currentMax)
          : currentMax;
      });
      setSelectedImportCols(initialSelected);
      setImportMaxScores(initialMaxScores);

      setImportPreviewData({
        fileName: file.name,
        subject: currentSub,
        totalRows: rows.length,
        matchedCount: matchedRows.length,
        matchedRows,
        unmatchedRows,
        detectedCols,
        colMaxFoundMap,
        samplePreview: matchedRows.slice(0, 5)
      });
      setShowImportModal(true);
    } catch (err) {
      console.error('Parse Excel import error:', err);
      setMessage(`❌ ${err.message || 'فشل في قراءة ملف الإكسيل'}`);
      setTimeout(() => setMessage(''), 5000);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  // Step 2: Confirm import and strictly apply ONLY to selectedSubject & save immediately
  const confirmImportGrades = async () => {
    if (!importPreviewData || !selectedSubject || !currentSub) return;

    try {
      setConfirmingImport(true);
      const newGrades = { ...grades };
      const currentActiveCols = getActiveCustomColumns();
      const sessionToken = getSessionToken();

      const isQuiz1Selected = !!selectedImportCols['quiz_1'];
      const isQuiz2Selected = !!selectedImportCols['quiz_2'];
      const isProjectSelected = !!selectedImportCols['project'];
      const isAttendanceSelected = !!selectedImportCols['attendance_score'];

      const importedStudentIds = new Set();

      importPreviewData.matchedRows.forEach(r => {
        const id = r._id;
        importedStudentIds.add(String(id).trim());
        const currentStudent = newGrades[id] || {};
        const q1 = r['كويز 1'] ?? r['Quiz 1'] ?? r['quiz 1'] ?? r[getColumnLabel('showQuiz1', 'كويز 1')];
        const q2 = r['كويز 2'] ?? r['Quiz 2'] ?? r['quiz 2'] ?? r[getColumnLabel('showQuiz2', 'كويز 2')];
        const prj = r['المشروع'] ?? r['Project'] ?? r['project'] ?? r[getColumnLabel('showProject', 'المشروع')];
        const att = r['درجة الحضور'] ?? r['الحضور'] ?? r['Attendance'] ?? r['attendance'] ?? r[getColumnLabel('showAttendanceScore', 'درجة الحضور')];

        const updatedStudent = {
          ...currentStudent,
          quiz_1: (isQuiz1Selected && q1 !== undefined && q1 !== '') ? (parseFloat(q1) || 0) : (currentStudent.quiz_1 || 0),
          quiz_2: (isQuiz2Selected && q2 !== undefined && q2 !== '') ? (parseFloat(q2) || 0) : (currentStudent.quiz_2 || 0),
          project: (isProjectSelected && prj !== undefined && prj !== '') ? (parseFloat(prj) || 0) : (currentStudent.project || 0),
          attendance_score: (isAttendanceSelected && att !== undefined && att !== '') ? (parseFloat(att) || 0) : (currentStudent.attendance_score || 0)
        };

        // Custom columns values
        currentActiveCols.forEach(col => {
          if (selectedImportCols[col.id]) {
            const cVal = r[col.label] ?? r[col.id];
            if (cVal !== undefined && cVal !== null && cVal !== '') {
              updatedStudent[col.id] = parseFloat(cVal) || 0;
            }
          }
        });

        newGrades[id] = updatedStudent;
      });

      // Prepare upsert rows for matched/imported students (ultra-fast set-based payload)
      const targetList = enrolledStudents.filter(stu => importedStudentIds.has(String(stu.user_id).trim()));
      const fallbackList = targetList.length > 0 ? targetList : enrolledStudents;

      const rowsToUpsert = fallbackList.map(stu => {
        const id = String(stu.user_id).trim();
        const g = newGrades[id] || {};
        const q1 = parseFloat(g.quiz_1) || 0;
        const q2 = parseFloat(g.quiz_2) || 0;
        const prj = parseFloat(g.project) || 0;
        const att = parseFloat(g.attendance_score) || 0;
        let totalScore = q1 + q2 + prj + att;
        const customObj = {};
        currentActiveCols.forEach(col => {
          const v = parseFloat(g[col.id]) || 0;
          customObj[col.id] = v;
          totalScore += v;
        });

        return {
          student_id: id,
          subject_id: selectedSubject,
          quiz_1: q1,
          quiz_2: q2,
          project: prj,
          attendance_score: att,
          custom_grades: customObj,
          final_grade: totalScore
        };
      }).filter(r => r.student_id && r.subject_id);

      // Instant DB Persist via save_bulk_grades RPC (Set-Based)
      let saved = false;
      let rpcError = null;
      try {
        const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
          p_records: rowsToUpsert,
          p_session_token: sessionToken
        });
        if (!rpcErr) {
          saved = true;
        } else {
          rpcError = rpcErr;
          console.warn('save_bulk_grades RPC notice in confirmImportGrades:', rpcErr);
        }
      } catch (rpcEx) {
        rpcError = rpcEx;
        console.warn('save_bulk_grades RPC exception in confirmImportGrades:', rpcEx);
      }

      if (!saved) {
        const { error: upsertErr } = await supabase.from('grades').upsert(rowsToUpsert, { onConflict: 'student_id,subject_id' });
        if (!upsertErr) {
          saved = true;
        } else {
          console.error('Direct upsert fallback error in confirmImportGrades:', upsertErr);
          const finalErrMsg = rpcError?.message || upsertErr?.message || 'يرجى المحاولة مجدداً';
          throw new Error(finalErrMsg);
        }
      }

      // Also persist any max scores confirmed/adjusted inside the Import Preview Modal
      const updatedMaxScores = { ...currentSubMaxScores };
      let maxScoresChanged = false;
      (importPreviewData.detectedCols || []).forEach(col => {
        if (selectedImportCols[col.id] && importMaxScores[col.id] !== undefined) {
          const parsedMax = Math.max(1, parseFloat(importMaxScores[col.id]) || 1);
          if (updatedMaxScores[col.id] !== parsedMax) {
            updatedMaxScores[col.id] = parsedMax;
            maxScoresChanged = true;
          }
        }
      });

      if (maxScoresChanged) {
        try {
          setGradeConfigs(prev => ({
            ...prev,
            maxScores: { ...prev.maxScores, [selectedSubject]: updatedMaxScores }
          }));
          const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
            maxScores: updatedMaxScores
          }, sessionToken);
          const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
          setSubjects(updatedSubs);
          cacheManager.set('admin_subjects_base', updatedSubs);
        } catch (maxErr) {
          console.warn('Notice saving imported max scores:', maxErr);
        }
      }

      setGrades(newGrades);
      cacheManager.set('grades_' + selectedSubject, newGrades);
      fallbackList.forEach(stu => {
        cacheManager.invalidate('rep_' + stu.user_id);
        cacheManager.invalidate('student_data_' + stu.user_id);
      });

      const importedColsCount = Object.values(selectedImportCols).filter(Boolean).length;
      setShowImportModal(false);
      setMessage(`✅ تم استيراد وتأكيد درجات (${importPreviewData.matchedCount}) طالب لـ (${importedColsCount}) خانات محددة وضبط الدرجة العظمى بنجاح!`);
      setTimeout(() => setMessage(''), 5000);
    } catch (err) {
      console.error('Confirm import error:', err);
      setMessage(`❌ حدث خطأ أثناء تثبيت الدرجات المستوردة: ${err.message || 'يرجى المحاولة مجدداً'}`);
    } finally {
      setConfirmingImport(false);
    }
  };

  const handleOpenNotifyModal = () => {
    const sub = subjects.find(s => s.id === selectedSubject);
    const subName = sub ? sub.name : '';
    setNotifyTitle(`📢 إعلان ورصد درجات مادة ${subName}`);
    setNotifyMsg(`تم رصد وإعلان درجات مادة ${subName} الآن! يمكنك الدخول على حسابك والاطلاع على تفاصيل درجاتك.`);
    setShowNotifyModal(true);
  };

  const handleSendNotification = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const sub = subjects.find(s => s.id === selectedSubject);
    if (!sub) return;

    try {
      setSendingNotification(true);

      // 1. Only if instructor explicitly checked auto-make visible, cleanly update THIS subject's visibility
      //    without ever corrupting maxScores or double-nesting the config object.
      if (notifyAutoMakeVisible) {
        const curVis = getSubjectVisibility(gradeConfigs.visibility, selectedSubject);
        const singleSubVis = {
          ...curVis,
          showQuiz1: true,
          showQuiz2: true,
          showProject: true,
          showTotal: true
        };
        setGradeConfigs(prev => ({
          ...prev,
          visibility: { ...prev.visibility, [selectedSubject]: singleSubVis }
        }));
        const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
          visibility: singleSubVis
        }, getSessionToken());
        const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
        setSubjects(updatedSubs);
        cacheManager.set('admin_subjects_base', updatedSubs);
      }

      // 2. Insert notification record
      const sessionToken = user?.session_token || localStorage.getItem('gradely_session_token') || '';
      const senderName = user?.name || 'أستاذ المادة';
      const finalTitle = notifyTitle.trim() || `📢 إعلان ورصد درجات مادة ${sub.name}`;
      const finalMsg = notifyMsg.trim() || `تم رصد وإعلان درجات مادة ${sub.name} الآن.`;

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('send_grade_notification', {
        p_subject_id: selectedSubject,
        p_subject_name: sub.name,
        p_year_level: normalizeYear(sub.year_level),
        p_sender_name: senderName,
        p_title: finalTitle,
        p_message: finalMsg,
        p_session_token: sessionToken
      });

      if (rpcErr) {
        console.warn('RPC notification notice, falling back to dual storage:', rpcErr);
        // Direct table insert fallback
        await supabase.from('notifications').insert({
          subject_id: selectedSubject,
          subject_name: sub.name,
          year_level: normalizeYear(sub.year_level),
          sender_name: senderName,
          title: finalTitle,
          message: finalMsg
        });

        // Dual-store tag in excluded_students
        const tag = 'CONFIG_NOTIF:' + JSON.stringify({
          id: Date.now().toString(),
          title: finalTitle,
          message: finalMsg,
          sender: senderName,
          createdAt: new Date().toISOString()
        });
        const currentEx = Array.isArray(sub.excluded_students) ? sub.excluded_students : [];
        const filtered = currentEx.filter(e => typeof e !== 'string' || !e.startsWith('CONFIG_NOTIF:'));
        filtered.push(tag);
        await supabase.from('subjects').update({ excluded_students: filtered }).eq('id', selectedSubject);
        sub.excluded_students = filtered;
      }

      setMessage(`✅ تم إرسال إشعار إعلان الدرجات بنجاح لجميع طلبة مادة (${sub.name})!`);
      setShowNotifyModal(false);
      setTimeout(() => setMessage(''), 6000);
    } catch (err) {
      console.error('Send notification error:', err);
      setMessage('❌ حدث خطأ أثناء إرسال الإشعار للطلبة.');
    } finally {
      setSendingNotification(false);
    }
  };

  // ─── Automatic Attendance-to-Grade Calculator ─────────────────────────────────
  const normalizeAttStatusForCalc = (st) => {
    if (!st) return 'unrecorded';
    const s = String(st).toLowerCase().trim();
    if (s === 'present' || s === 'حاضر' || s === 'حضور') return 'present';
    if (s === 'late' || s === 'تأخير') return 'late';
    if (s === 'excused' || s === 'عذر') return 'excused';
    if (s === 'absent' || s === 'غائب' || s === 'غياب') return 'absent';
    return 'unrecorded';
  };

  const applyAttendanceRounding = (rawVal, mode) => {
    if (!Number.isFinite(rawVal) || rawVal <= 0) return 0;
    if (mode === '0.5') return Math.round(rawVal * 2) / 2;
    if (mode === '0.25') return Math.round(rawVal * 4) / 4;
    if (mode === '1') return Math.round(rawVal);
    return Math.round(rawVal * 100) / 100;
  };

  const handleOpenAttCalcModal = async () => {
    if (!selectedSubject || !currentSub) return;
    setShowAttCalcModal(true);
    setAttCalcLoading(true);
    setAttCalcSource('section');
    setAttCalcScope(selectedSection !== 'all' ? 'displayed' : 'all');
    setAttCalcMaxScore(currentSubMaxScores.attendance_score ?? 5);

    try {
      // Strictly fetch attendance rows ONLY for selectedSubject
      let rows = [];
      const { data: liveAtt, error: attErr } = await supabase
        .from('attendance')
        .select('student_id, subject_id, week_number, status')
        .eq('subject_id', selectedSubject);

      if (!attErr && Array.isArray(liveAtt) && liveAtt.length > 0) {
        rows = liveAtt;
      } else {
        try {
          const { attendance: backupAtt } = await getBackupAttendanceAndGrades();
          rows = (backupAtt || []).filter(r => r.subject_id === selectedSubject);
        } catch (_) {}
      }

      // Filter strictly to selectedSubject for absolute isolation
      const subjectRows = rows.filter(r => String(r.subject_id) === String(selectedSubject));
      setAttCalcRawRows(subjectRows);

      // Auto-detect distinct recorded section weeks (scoped to displayed section if filtered)
      const initialScope = selectedSection !== 'all' ? 'displayed' : 'all';
      const initialTargetIds = new Set(
        (initialScope === 'displayed' ? displayedEnrolledStudents : enrolledStudents).map(s => String(s.user_id).trim())
      );
      const recordedSecWeeks = new Set();
      subjectRows.forEach(r => {
        const w = Number(r.week_number);
        const st = normalizeAttStatusForCalc(r.status);
        const stuId = String(r.student_id || '').trim();
        if (w >= 1 && w <= 50 && st !== 'unrecorded' && initialTargetIds.has(stuId)) {
          recordedSecWeeks.add(w);
        }
      });

      if (recordedSecWeeks.size > 0) {
        setAttCalcTotalWeeks(recordedSecWeeks.size);
      } else {
        const totalW = currentSub.total_weeks || 12;
        let specialCount = 0;
        for (let w = 1; w <= totalW; w++) {
          if (getSubjectWeekStatus(currentSub, w, 'section')) specialCount++;
        }
        setAttCalcTotalWeeks(Math.max(1, totalW - specialCount));
      }
    } catch (err) {
      console.error('Load attendance for calculator error:', err);
      setAttCalcRawRows([]);
    } finally {
      setAttCalcLoading(false);
    }
  };

  const attCalcPreview = useMemo(() => {
    if (!showAttCalcModal) return { rows: [], detectedWeeksCount: 0, perSessionValue: 0 };

    const targetStudents = attCalcScope === 'displayed' ? displayedEnrolledStudents : enrolledStudents;
    const targetIdsSet = new Set(targetStudents.map(s => String(s.user_id).trim()));

    // Deduplicate by (student_id, week_number) so no week is ever double-counted
    const perStudentWeekMap = new Map();
    const distinctRecordedWeeks = new Set();

    attCalcRawRows.forEach(r => {
      if (String(r.subject_id) !== String(selectedSubject)) return;
      const stuId = String(r.student_id || '').trim();
      const wNum = Number(r.week_number);
      const norm = normalizeAttStatusForCalc(r.status);
      if (norm === 'unrecorded') return;

      const isSectionRow = wNum >= 1 && wNum <= 50;
      const isLectureRow = wNum > 100;
      if (attCalcSource === 'section' && !isSectionRow) return;
      if (attCalcSource === 'lecture' && !isLectureRow) return;
      if (attCalcSource === 'both' && !isSectionRow && !isLectureRow) return;

      if (targetIdsSet.has(stuId)) {
        distinctRecordedWeeks.add(wNum);
      }
      if (!perStudentWeekMap.has(stuId)) {
        perStudentWeekMap.set(stuId, new Map());
      }
      perStudentWeekMap.get(stuId).set(wNum, norm);
    });

    const maxScore = Math.max(0.5, parseFloat(attCalcMaxScore) || 5);
    const totalWeeks = Math.max(1, parseFloat(attCalcTotalWeeks) || 1);
    const perSessionValue = maxScore / totalWeeks;

    const calculatedRows = targetStudents.map(stu => {
      const stuId = String(stu.user_id).trim();
      const weekMap = perStudentWeekMap.get(stuId) || new Map();

      let presentCount = 0;
      let lateCount = 0;
      let excusedCount = 0;
      let absentCount = 0;

      weekMap.forEach((status) => {
        if (status === 'present') presentCount++;
        else if (status === 'late') lateCount++;
        else if (status === 'excused') excusedCount++;
        else if (status === 'absent') absentCount++;
      });

      // Exact scoring rule: Present = 1, Late = 1, Excused = 1, Absent = 0
      const creditedSessions = presentCount + lateCount + excusedCount;
      const rawScore = (creditedSessions / totalWeeks) * maxScore;
      const roundedScore = applyAttendanceRounding(rawScore, attCalcRounding);
      const finalScore = Math.min(maxScore, Math.max(0, roundedScore));

      return {
        student: stu,
        stuId,
        presentCount,
        lateCount,
        excusedCount,
        absentCount,
        creditedSessions,
        finalScore
      };
    });

    return {
      rows: calculatedRows,
      detectedWeeksCount: distinctRecordedWeeks.size,
      perSessionValue
    };
  }, [
    showAttCalcModal,
    attCalcRawRows,
    attCalcSource,
    attCalcMaxScore,
    attCalcTotalWeeks,
    attCalcRounding,
    attCalcScope,
    displayedEnrolledStudents,
    enrolledStudents,
    selectedSubject
  ]);

  const handleApplyCalculatedAttendanceScores = async () => {
    if (!selectedSubject || !currentSub || attCalcPreview.rows.length === 0) return;

    setAttCalcApplying(true);
    try {
      const maxScore = Math.max(0.5, parseFloat(attCalcMaxScore) || 5);
      const currentActiveCols = getActiveCustomColumns();
      const sessionToken = getSessionToken();

      const newGrades = { ...grades };
      const rowsToUpsert = [];

      attCalcPreview.rows.forEach(({ stuId, finalScore }) => {
        const prev = newGrades[stuId] || {};
        const updated = {
          ...prev,
          attendance_score: finalScore
        };
        newGrades[stuId] = updated;

        const q1 = parseFloat(updated.quiz_1) || 0;
        const q2 = parseFloat(updated.quiz_2) || 0;
        const prj = parseFloat(updated.project) || 0;
        const att = parseFloat(finalScore) || 0;
        let totalScore = q1 + q2 + prj + att;
        const customObj = {};
        currentActiveCols.forEach(col => {
          const val = parseFloat(updated[col.id]) || 0;
          customObj[col.id] = val;
          totalScore += val;
        });

        rowsToUpsert.push({
          student_id: stuId,
          subject_id: selectedSubject,
          quiz_1: q1,
          quiz_2: q2,
          project: prj,
          attendance_score: att,
          final_grade: totalScore,
          custom_grades: customObj
        });
      });

      // 1. Save grades via high-speed save_bulk_grades RPC (with direct upsert fallback)
      let saved = false;
      let lastErr = null;
      if (rowsToUpsert.length > 0) {
        try {
          const { error: rpcErr } = await supabase.rpc('save_bulk_grades', {
            p_grades: rowsToUpsert,
            p_session_token: sessionToken
          });
          if (!rpcErr) saved = true;
          else lastErr = rpcErr;
        } catch (ex) {
          lastErr = ex;
        }

        if (!saved) {
          const { error: upsertErr } = await supabase
            .from('grades')
            .upsert(rowsToUpsert, { onConflict: 'student_id,subject_id' });
          if (!upsertErr) saved = true;
          else throw new Error(lastErr?.message || upsertErr?.message || 'تعذر حفظ درجات الحضور');
        }
      }

      // 2. Sync maxScore for attendance_score so header & student cards match immediately
      const updatedMax = {
        ...currentSubMaxScores,
        attendance_score: maxScore
      };
      setGradeConfigs(prev => ({
        ...prev,
        maxScores: { ...prev.maxScores, [selectedSubject]: updatedMax }
      }));
      try {
        const cleanExcluded = await saveSubjectGradeConfig(supabase, selectedSubject, {
          maxScores: updatedMax
        }, sessionToken);
        const updatedSubs = subjects.map(s => s.id === selectedSubject ? { ...s, excluded_students: cleanExcluded } : s);
        setSubjects(updatedSubs);
        cacheManager.set('admin_subjects_base', updatedSubs);
      } catch (cfgErr) {
        console.warn('Notice saving attendance max score:', cfgErr);
      }

      // 3. Update local state and invalidate caches
      setGrades(newGrades);
      cacheManager.set('grades_' + selectedSubject, newGrades);
      attCalcPreview.rows.forEach(({ stuId }) => {
        cacheManager.invalidate('rep_' + stuId);
        cacheManager.invalidate('student_data_' + stuId);
      });

      setShowAttCalcModal(false);
      setMessage(`✅ تم حساب ورصد درجة الحضور تلقائياً لـ (${attCalcPreview.rows.length}) طالب من سجل الغياب (من ${maxScore} على ${attCalcTotalWeeks} أسابيع) — يمكنك تعديل أي طالب يدوياً في أي وقت!`);
      setTimeout(() => setMessage(''), 6000);
    } catch (err) {
      console.error('Apply calculated attendance scores error:', err);
      setMessage(`❌ حدث خطأ أثناء حفظ درجات الحضور المحسوبة: ${err.message || 'يرجى المحاولة مجدداً'}`);
      setTimeout(() => setMessage(''), 5000);
    } finally {
      setAttCalcApplying(false);
    }
  };

  if (loading) {
    return <div style={{padding:'3rem',textAlign:'center',color:'var(--text-muted)'}}>جاري تحميل الدرجات التفصيلية...</div>;
  }

  return (
    <div className="fade-in">
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.5rem',flexWrap:'wrap',gap:'1rem',borderBottom:'1px solid var(--border)',paddingBottom:'1.2rem'}}>
        <div>
          <h2 style={{margin:0,fontSize:'1.6rem',fontWeight:800}}>الدرجات التفصيلية</h2>
          <p className="text-muted" style={{margin:'5px 0 0 0',fontSize:'0.9rem'}}>
            الطلاب المعروضون: <strong style={{color:'var(--text-main)'}}>{filteredStudents.length} طالب</strong> {searchQuery ? `(من أصل ${displayedEnrolledStudents.length} بعد البحث)` : (selectedSection !== 'all' ? '(سكشن ' + selectedSection + ')' : '(جميع السكاشن)')}
          </p>
        </div>
        
        <div style={{display:'flex',gap:'10px',flexWrap:'wrap',alignItems:'center'}}>
          <button 
            className="btn-secondary" 
            onClick={() => { setNewColName(''); setShowAddColModal(true); }}
            disabled={!selectedSubject}
            style={{color:'var(--primary-hover)',borderColor:'rgba(79, 70, 229, 0.4)',display:'inline-flex',alignItems:'center',gap:'8px',padding:'8px 14px',fontSize:'0.9rem',fontWeight:700}}
            title="إضافة خانة درجات مخصصة جديدة لهذه المادة (تظهر فوراً في الجدول ونموذج الإكسيل)"
          >
            <Plus size={17} /> إضافة خانة درجات جديدة
          </button>

          <button 
            className="btn-secondary" 
            onClick={handleDownloadGradesTemplate} 
            disabled={!selectedSubject || displayedEnrolledStudents.length === 0}
            style={{color:'var(--primary-hover)',borderColor:'rgba(79, 70, 229, 0.4)',display:'inline-flex',alignItems:'center',gap:'8px',padding:'8px 14px',fontSize:'0.9rem',fontWeight:700}}
            title="تحميل كشف رصد إكسيل جاهز يحتوي على أسماء وأكواد طلاب هذه المادة وكافة خاناتها لرصد درجاتهم وإعادة رفعه"
          >
            <Download size={17} /> 📥 تحميل نموذج رصد درجات المادة (.xlsx)
          </button>

          <label className="btn-secondary" style={{cursor:'pointer',display:'inline-flex',alignItems:'center',gap:'8px',padding:'8px 14px',fontSize:'0.9rem',color:'#f59e0b',borderColor:'rgba(245, 158, 11, 0.4)'}}>
            <Upload size={17} /> {importing ? 'جاري الفحص...' : 'استيراد درجات من Excel'}
            <input type="file" accept=".xlsx, .xls" onChange={handleSelectExcelFile} style={{display:'none'}} disabled={importing || !selectedSubject} />
          </label>

          <button 
            type="button"
            className="btn-secondary" 
            onClick={() => setShowResetModal(true)}
            disabled={!selectedSubject || displayedEnrolledStudents.length === 0}
            style={{color:'#ef4444',borderColor:'rgba(239, 68, 68, 0.4)',display:'inline-flex',alignItems:'center',gap:'8px',padding:'8px 14px',fontSize:'0.9rem',fontWeight:700}}
            title="تصفير درجات خانة معينة (كويز أو مشروع أو غيرها) لجميع طلاب المادة دفعة واحدة"
          >
            <RotateCcw size={17} /> تصفير خانة درجات
          </button>

          <button 
            className="btn-secondary" 
            onClick={handleExport} 
            disabled={!selectedSubject || displayedEnrolledStudents.length === 0} 
            style={{color:'var(--success)',borderColor:'rgba(16, 185, 129, 0.4)',display:'inline-flex',alignItems:'center',gap:'8px',padding:'8px 14px',fontSize:'0.9rem'}}
          >
            <Download size={17} /> تصدير إكسيل
          </button>

          <button 
            type="button"
            className="btn-secondary" 
            onClick={handleOpenNotifyModal}
            disabled={!selectedSubject}
            style={{
              background: 'linear-gradient(135deg, rgba(79, 70, 229, 0.15), rgba(99, 102, 241, 0.25))',
              color: 'var(--primary-hover)',
              borderColor: 'var(--primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 16px',
              fontSize: '0.92rem',
              fontWeight: 800,
              cursor: 'pointer'
            }}
            title="إرسال إشعار فوري وتنبيه لجميع طلبة المادة بإعلان الدرجات"
          >
            <Bell size={17} /> 📢 إبلاغ الطلبة بالدرجات
          </button>

          <button 
            className="btn-primary" 
            onClick={saveGrades} 
            disabled={saving || !selectedSubject} 
            style={{padding:'9px 20px',fontSize:'0.95rem',fontWeight:800,display:'inline-flex',alignItems:'center',gap:'8px',background:'var(--primary)'}}
          >
            <Save size={18} /> {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
          </button>
        </div>
      </div>

      {autoSaveStatus && (
        <div style={{color:'var(--primary-hover)',fontSize:'0.85rem',fontWeight:700,marginBottom:'0.8rem',textAlign:'left'}}>
          {autoSaveStatus}
        </div>
      )}

      {message && (
        <div style={{
          background: message.startsWith('✅') ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.15)',
          border: message.startsWith('✅') ? '1px solid var(--success)' : '1px solid var(--danger)',
          color: message.startsWith('✅') ? 'var(--success)' : 'var(--danger)',
          padding: '12px 16px', borderRadius: '8px', marginBottom: '1.5rem', fontWeight: 'bold'
        }}>
          {message}
        </div>
      )}

      {/* FILTER BAR WITH SECTION AND TA LABEL */}
      <div className="panel" style={{display:'flex',gap:'1.2rem',marginBottom:'2rem',flexWrap:'wrap'}}>
        <div style={{flex:1,minWidth:'140px'}}>
          <label style={{display:'block',marginBottom:'8px',fontSize:'0.9rem',color:'var(--primary-hover)',fontWeight:'bold'}}>1. الفرقة:</label>
          <select className="input-field" value={selectedYear} onChange={e => handleYearFilterChange(e.target.value)}>
            <option value="all">جميع الفرق</option>
            <option value="1">الفرقة 1</option>
            <option value="2">الفرقة 2</option>
            <option value="3">الفرقة 3</option>
            <option value="4">الفرقة 4</option>
          </select>
        </div>

        <div style={{flex:1.5,minWidth:'200px'}}>
          <label style={{display:'block',marginBottom:'8px',fontSize:'0.9rem',fontWeight:'bold'}}>2. المادة الدراسية:</label>
          <select className="input-field" value={selectedSubject} onChange={e => setSelectedSubject(e.target.value)}>
            {displayedSubjects.length === 0 ? <option value="">-- لا توجد مواد متاحة --</option> : displayedSubjects.map(s => <option key={s.id} value={s.id}>{s.name} (فرقة {normalizeYear(s.year_level)})</option>)}
          </select>
        </div>

        <div style={{flex:1.5,minWidth:'190px'}}>
          <label style={{display:'block',marginBottom:'8px',fontSize:'0.9rem',color:'var(--success)',fontWeight:'bold'}}>3. تصفية السكشن والمعيد:</label>
          <select className="input-field" value={selectedSection} onChange={e => setSelectedSection(e.target.value)}>
            <option value="all">جميع سكاشن المادة ({enrolledStudents.length} طالب)</option>
            {availableSections.map(sec => {
              const taName = selectedSubject ? getSectionInstructorName(selectedSubject, sec) : '';
              return (
                <option key={sec} value={sec}>
                  سكشن {sec} {taName ? '(' + taName + ')' : ''}
                </option>
              );
            })}
          </select>
        </div>

        <div style={{flex:1.5,minWidth:'210px'}}>
          <label style={{display:'block',marginBottom:'8px',fontSize:'0.9rem',color:'var(--primary-hover)',fontWeight:'bold'}}>4. بحث سريع عن طالب:</label>
          <div style={{position:'relative'}}>
            <input 
              type="text" 
              className="input-field" 
              placeholder="ابحث بالاسم أو الـ ID..." 
              value={searchQuery} 
              onChange={e => setSearchQuery(e.target.value)} 
              style={{width:'100%',paddingRight:'10px',paddingLeft: searchQuery ? '32px' : '10px'}} 
            />
            {searchQuery && (
              <button 
                type="button" 
                onClick={() => setSearchQuery('')} 
                style={{position:'absolute',left:'8px',top:'50%',transform:'translateY(-50%)',background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'2px'}}
                title="مسح البحث"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      {selectedSubject && (
        <>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'0.8rem',marginBottom:'1rem',padding:'0.75rem 1.2rem',background:'rgba(79, 70, 229, 0.06)',border:'1px solid rgba(79, 70, 229, 0.2)',borderRadius:'10px',fontSize:'0.85rem'}}>
            <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
              <span style={{fontSize:'1.1rem'}}>💡</span>
              <span style={{color:'var(--text-muted)'}}>
                <strong style={{color:'var(--primary-hover)'}}>نظام درجات المادة:</strong> يمكنك ضبط الدرجة العظمى لكل كويز (مثلاً من 5 أو 10) والتحكم في إظهار أو إخفاء أي خانة للطلاب مباشرة عبر أيقونة العين 👁️ / 🙈.
              </span>
            </div>
            {autoSaveStatus && <span style={{color:'var(--success)',fontWeight:700}}>{autoSaveStatus}</span>}
          </div>

          <div className="panel" style={{padding:0,overflowX:'auto'}}>
            <table className="table" style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr style={{background:'rgba(255,255,255,0.02)',borderBottom:'1px solid var(--border)',textAlign:'right'}}>
                  <th style={{padding:'14px 16px'}}>الرقم الأكاديمي</th>
                  <th style={{padding:'14px 16px'}}>اسم الطالب</th>
                  <th style={{padding:'14px 16px'}}>السكشن</th>

                  {/* Quiz 1 */}
                  <th style={{padding:'12px 14px',textAlign:'center'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <span>{getColumnLabel('showQuiz1', 'كويز 1')}</span>
                        <button 
                          type="button" 
                          onClick={() => handleToggleColumnVisibility('showQuiz1')}
                          title={currentSubVis.showQuiz1 ? 'الدرجة ظاهرة للطلاب (اضغط للإخفاء)' : 'الدرجة مخفية عن الطلاب (اضغط للإظهار)'}
                          style={{
                            background: currentSubVis.showQuiz1 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid ' + (currentSubVis.showQuiz1 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                            borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                            color: currentSubVis.showQuiz1 ? 'var(--success)' : 'var(--danger)'
                          }}
                        >
                          {currentSubVis.showQuiz1 ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:'3px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                        <span>من:</span>
                        <input 
                          type="number" 
                          min="1"
                          max="100"
                          value={currentSubMaxScores.quiz_1 ?? 5} 
                          onChange={e => handleMaxScoreChange('quiz_1', e.target.value)}
                          style={{
                            width: '42px', padding: '2px 4px', textAlign: 'center', fontSize: '0.78rem',
                            borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-main)', fontWeight: 700
                          }}
                          title="تحديد الدرجة العظمى لكويز 1 في هذه المادة"
                        />
                      </div>
                    </div>
                  </th>

                  {/* Quiz 2 */}
                  <th style={{padding:'12px 14px',textAlign:'center'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <span>{getColumnLabel('showQuiz2', 'كويز 2')}</span>
                        <button 
                          type="button" 
                          onClick={() => handleToggleColumnVisibility('showQuiz2')}
                          title={currentSubVis.showQuiz2 ? 'الدرجة ظاهرة للطلاب (اضغط للإخفاء)' : 'الدرجة مخفية عن الطلاب (اضغط للإظهار)'}
                          style={{
                            background: currentSubVis.showQuiz2 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid ' + (currentSubVis.showQuiz2 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                            borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                            color: currentSubVis.showQuiz2 ? 'var(--success)' : 'var(--danger)'
                          }}
                        >
                          {currentSubVis.showQuiz2 ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:'3px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                        <span>من:</span>
                        <input 
                          type="number" 
                          min="1"
                          max="100"
                          value={currentSubMaxScores.quiz_2 ?? 5} 
                          onChange={e => handleMaxScoreChange('quiz_2', e.target.value)}
                          style={{
                            width: '42px', padding: '2px 4px', textAlign: 'center', fontSize: '0.78rem',
                            borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-main)', fontWeight: 700
                          }}
                          title="تحديد الدرجة العظمى لكويز 2 في هذه المادة"
                        />
                      </div>
                    </div>
                  </th>

                  {/* Project */}
                  <th style={{padding:'12px 14px',textAlign:'center'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <span>{getColumnLabel('showProject', 'المشروع')}</span>
                        <button 
                          type="button" 
                          onClick={() => handleToggleColumnVisibility('showProject')}
                          title={currentSubVis.showProject ? 'الدرجة ظاهرة للطلاب (اضغط للإخفاء)' : 'الدرجة مخفية عن الطلاب (اضغط للإظهار)'}
                          style={{
                            background: currentSubVis.showProject ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid ' + (currentSubVis.showProject ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                            borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                            color: currentSubVis.showProject ? 'var(--success)' : 'var(--danger)'
                          }}
                        >
                          {currentSubVis.showProject ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:'3px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                        <span>من:</span>
                        <input 
                          type="number" 
                          min="1"
                          max="100"
                          value={currentSubMaxScores.project ?? 10} 
                          onChange={e => handleMaxScoreChange('project', e.target.value)}
                          style={{
                            width: '42px', padding: '2px 4px', textAlign: 'center', fontSize: '0.78rem',
                            borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-main)', fontWeight: 700
                          }}
                          title="تحديد الدرجة العظمى للمشروع في هذه المادة"
                        />
                      </div>
                    </div>
                  </th>

                  {/* Attendance Score */}
                  <th style={{padding:'12px 14px',textAlign:'center'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <span>{getColumnLabel('showAttendanceScore', 'درجة الحضور')}</span>
                        <button 
                          type="button" 
                          onClick={() => handleToggleColumnVisibility('showAttendanceScore')}
                          title={currentSubVis.showAttendanceScore ? 'درجة الحضور ظاهرة للطلاب (اضغط للإخفاء)' : 'درجة الحضور مخفية عن الطلاب (اضغط للإظهار)'}
                          style={{
                            background: currentSubVis.showAttendanceScore ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid ' + (currentSubVis.showAttendanceScore ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                            borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                            color: currentSubVis.showAttendanceScore ? 'var(--success)' : 'var(--danger)'
                          }}
                        >
                          {currentSubVis.showAttendanceScore ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:'3px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                        <span>من:</span>
                        <input 
                          type="number" 
                          min="1"
                          max="100"
                          value={currentSubMaxScores.attendance_score ?? 5} 
                          onChange={e => handleMaxScoreChange('attendance_score', e.target.value)}
                          style={{
                            width: '42px', padding: '2px 4px', textAlign: 'center', fontSize: '0.78rem',
                            borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-main)', fontWeight: 700
                          }}
                          title="تحديد درجة الحضور في هذه المادة"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenAttCalcModal}
                        style={{
                          marginTop: '3px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          border: '1px solid rgba(16, 185, 129, 0.45)',
                          background: 'rgba(16, 185, 129, 0.12)',
                          color: 'var(--success)',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          whiteSpace: 'nowrap'
                        }}
                        title="حساب ورصد درجة الحضور تلقائياً من سجل الغياب الفعلي لكل طالب في هذه المادة"
                      >
                        <Calculator size={12} /> حساب من الغياب
                      </button>
                    </div>
                  </th>

                  {/* Custom Columns */}
                  {activeCustomCols.map(col => {
                    const isColVisible = currentSubVis[col.id] !== false;
                    return (
                      <th key={col.id} style={{padding:'12px 14px',textAlign:'center',color:'var(--primary-hover)'}}>
                        <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                          <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                            <span>{col.label}</span>
                            <button 
                              type="button" 
                              onClick={() => handleToggleColumnVisibility(col.id)}
                              title={isColVisible ? 'الخانة ظاهرة للطلاب (اضغط للإخفاء)' : 'الخانة مخفية عن الطلاب (اضغط للإظهار)'}
                              style={{
                                background: isColVisible ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                border: '1px solid ' + (isColVisible ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                                borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                                color: isColVisible ? 'var(--success)' : 'var(--danger)'
                              }}
                            >
                              {isColVisible ? <Eye size={14} /> : <EyeOff size={14} />}
                            </button>
                            <button 
                              type="button" 
                              onClick={() => handleDeleteCustomColumn(col.id)}
                              title={'حذف خانة ' + col.label + ' نهائياً'}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                padding: '2px 4px',
                                color: 'var(--text-muted)',
                                fontSize: '0.85rem'
                              }}
                            >
                              ✕
                            </button>
                          </div>
                          <div style={{display:'flex',alignItems:'center',gap:'3px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                            <span>من:</span>
                            <input 
                              type="number" 
                              min="1"
                              max="100"
                              value={currentSubMaxScores[col.id] ?? 5} 
                              onChange={e => handleMaxScoreChange(col.id, e.target.value)}
                              style={{
                                width: '42px', padding: '2px 4px', textAlign: 'center', fontSize: '0.78rem',
                                borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-main)', fontWeight: 700
                              }}
                              title={'تحديد الدرجة العظمى لـ ' + col.label}
                            />
                          </div>
                        </div>
                      </th>
                    );
                  })}

                  {/* Total */}
                  <th style={{padding:'12px 14px',textAlign:'center'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <span>المجموع</span>
                        <button 
                          type="button" 
                          onClick={() => handleToggleColumnVisibility('showTotal')}
                          title={currentSubVis.showTotal ? 'المجموع الكلي ظاهر للطلاب (اضغط للإخفاء)' : 'المجموع الكلي مخفي عن الطلاب (اضغط للإظهار)'}
                          style={{
                            background: currentSubVis.showTotal ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid ' + (currentSubVis.showTotal ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'),
                            borderRadius: '4px', cursor: 'pointer', padding: '3px 5px', display: 'flex', alignItems: 'center',
                            color: currentSubVis.showTotal ? 'var(--success)' : 'var(--danger)'
                          }}
                        >
                          {currentSubVis.showTotal ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                      </div>
                      <span style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>
                        {currentSubVis.showTotal ? 'ظاهر للطلاب' : 'مخفي للطلاب'}
                      </span>
                    </div>
                  </th>

                  {/* Per-Student Result Withhold Status */}
                  <th style={{padding:'12px 14px',textAlign:'center',whiteSpace:'nowrap'}}>
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'4px'}}>
                      <span>حالة النتيجة</span>
                      {(() => {
                        const wCount = getWithheldStudentsSet(currentSub).size;
                        return wCount > 0 ? (
                          <span style={{fontSize:'0.72rem',color:'#f87171',fontWeight:800}}>
                            🔒 {wCount} محجوب
                          </span>
                        ) : (
                          <span style={{fontSize:'0.72rem',color:'var(--text-muted)'}}>
                            حجب / إظهار
                          </span>
                        );
                      })()}
                    </div>
                  </th>
                </tr>
              </thead>
            <tbody>
              {filteredStudents.map(stu => {
                const g = grades[stu.user_id] || { quiz_1: 0, quiz_2: 0, project: 0, attendance_score: 0 };
                let total = (g.quiz_1 || 0) + (g.quiz_2 || 0) + (g.project || 0) + (g.attendance_score || 0);
                activeCustomCols.forEach(col => { total += (g[col.id] || 0); });
                const isWithheld = isStudentGradeWithheld(currentSub, stu.user_id);
                const isTogglingThis = withholdingStudentId === stu.user_id;

                return (
                  <tr
                    key={stu.id}
                    style={{
                      borderBottom:'1px solid var(--border)',
                      background: isWithheld ? 'rgba(239, 68, 68, 0.06)' : 'transparent'
                    }}
                  >
                    <td style={{padding:'14px 16px',fontWeight:'bold'}}>{stu.user_id}</td>
                    <td style={{padding:'14px 16px'}}>
                      <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                        <span>{stu.name}</span>
                        {isWithheld && (
                          <span style={{
                            fontSize:'0.72rem',
                            fontWeight:800,
                            padding:'2px 7px',
                            borderRadius:'6px',
                            background:'rgba(239, 68, 68, 0.14)',
                            color:'#f87171',
                            border:'1px solid rgba(239, 68, 68, 0.35)',
                            display:'inline-flex',
                            alignItems:'center',
                            gap:'4px'
                          }}>
                            <Lock size={11} /> محجوبة عن الطالب
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{padding:'14px 16px'}}>
                      <span className="badge" style={{background:'rgba(16, 185, 129, 0.1)',color:'var(--success)',border:'1px solid rgba(16, 185, 129, 0.2)'}}>
                        {getStudentSubSection(stu, selectedSubject)}
                      </span>
                    </td>
                    <td style={{padding:'10px 14px',textAlign:'center'}}>
                      <input type="number" className="input-field" style={{width:'80px',textAlign:'center',padding:'6px'}} value={g.quiz_1} onChange={e=>handleGradeChange(stu.user_id,'quiz_1',e.target.value)} />
                    </td>
                    <td style={{padding:'10px 14px',textAlign:'center'}}>
                      <input type="number" className="input-field" style={{width:'80px',textAlign:'center',padding:'6px'}} value={g.quiz_2} onChange={e=>handleGradeChange(stu.user_id,'quiz_2',e.target.value)} />
                    </td>
                    <td style={{padding:'10px 14px',textAlign:'center'}}>
                      <input type="number" className="input-field" style={{width:'80px',textAlign:'center',padding:'6px'}} value={g.project} onChange={e=>handleGradeChange(stu.user_id,'project',e.target.value)} />
                    </td>
                    <td style={{padding:'10px 14px',textAlign:'center'}}>
                      <input type="number" className="input-field" style={{width:'80px',textAlign:'center',padding:'6px'}} value={g.attendance_score} onChange={e=>handleGradeChange(stu.user_id,'attendance_score',e.target.value)} />
                    </td>
                    {activeCustomCols.map(col => (
                      <td key={col.id} style={{padding:'10px 14px',textAlign:'center'}}>
                        <input 
                          type="number" 
                          className="input-field" 
                          style={{width:'80px',textAlign:'center',padding:'6px',borderColor:'rgba(79, 70, 229, 0.4)'}} 
                          value={g[col.id] || 0} 
                          onChange={e=>handleGradeChange(stu.user_id, col.id, e.target.value)} 
                        />
                      </td>
                    ))}
                    <td style={{padding:'14px 16px',textAlign:'center',fontWeight:'bold',color:'var(--primary-hover)',fontSize:'1.1rem'}}>
                      {formatGradeNumber(total)}
                    </td>
                    <td style={{padding:'10px 12px',textAlign:'center'}}>
                      <button
                        type="button"
                        disabled={Boolean(withholdingStudentId)}
                        onClick={() => handleToggleWithhold(stu)}
                        title={isWithheld ? 'النتيجة محجوبة عن الطالب — اضغط لفك الحجب وإظهار الدرجات' : 'اضغط لحجب النتيجة عن هذا الطالب (ستبقى الدرجات محفوظة لديك)'}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '8px',
                          cursor: withholdingStudentId ? 'wait' : 'pointer',
                          fontFamily: 'Cairo, sans-serif',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease',
                          background: isWithheld ? 'rgba(239, 68, 68, 0.16)' : 'rgba(255, 255, 255, 0.04)',
                          border: isWithheld ? '1px solid rgba(239, 68, 68, 0.5)' : '1px solid var(--border)',
                          color: isWithheld ? '#fca5a5' : 'var(--text-muted)'
                        }}
                      >
                        {isTogglingThis ? (
                          <span>جاري...</span>
                        ) : isWithheld ? (
                          <>
                            <Unlock size={13} />
                            <span>فك الحجب</span>
                          </>
                        ) : (
                          <>
                            <Lock size={13} />
                            <span>حجب النتيجة</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {displayedEnrolledStudents.length === 0 ? (
                <tr>
                  <td colSpan={9 + activeCustomCols.length} style={{textAlign:'center',padding:'3rem',color:'var(--text-muted)'}}>
                    لا يوجد طلاب مسجلون في هذه المادة أو هذا السكشن
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={9 + activeCustomCols.length} style={{textAlign:'center',padding:'3rem',color:'var(--text-muted)'}}>
                    🔍 لا توجد نتائج تطابق بحثك عن &quot;{searchQuery}&quot;
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Modal: Add Custom Column */}
      {showAddColModal && (
        <div 
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem'
          }}
          onClick={e => { if (e.target === e.currentTarget) setShowAddColModal(false); }}
        >
          <div className="panel fade-in" style={{maxWidth: '450px', width: '100%', border: '1px solid rgba(79, 70, 229, 0.4)', borderRadius: '16px'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.15rem',display:'flex',alignItems:'center',gap:'8px',color:'var(--primary-hover)'}}>
                <Plus size={19} /> إضافة خانة درجات جديدة للمادة
              </h3>
              <button onClick={() => setShowAddColModal(false)} style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleAddCustomColumn}>
              <div style={{marginBottom:'1.2rem'}}>
                <label style={{display:'block',marginBottom:'6px',fontSize:'0.88rem',fontWeight:700}}>
                  المادة المحددة:
                </label>
                <div style={{padding:'8px 12px',background:'var(--bg)',borderRadius:'8px',fontSize:'0.9rem',fontWeight:700,color:'var(--primary-hover)'}}>
                  {currentSub ? currentSub.name : 'يرجى اختيار مادة أولاً'}
                </div>
              </div>

              <div style={{marginBottom:'1.5rem'}}>
                <label style={{display:'block',marginBottom:'6px',fontSize:'0.88rem',fontWeight:700}}>
                  اسم الخانة الجديدة (مثال: ميدتيرم، تاسك 1، شيت عملي):
                </label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="مثال: ميدتيرم" 
                  value={newColName} 
                  onChange={e => setNewColName(e.target.value)} 
                  required 
                  autoFocus
                  style={{width:'100%',padding:'10px'}} 
                />
              </div>

              <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
                <button type="button" className="btn-secondary" onClick={() => setShowAddColModal(false)} disabled={addingCol}>
                  إلغاء
                </button>
                <button type="submit" className="btn-primary" disabled={addingCol || !newColName.trim()} style={{background:'var(--primary)'}}>
                  {addingCol ? 'جاري الإضافة...' : 'إضافة وتثبيت الخانة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NOTIFY STUDENTS MODAL */}
      {showNotifyModal && (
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
            maxWidth: '520px',
            width: '100%',
            background: 'var(--surface)',
            border: '2px solid var(--primary)',
            borderRadius: '12px',
            padding: '1.5rem',
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)'
          }}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.15rem',fontWeight:800,color:'var(--primary-hover)',display:'flex',alignItems:'center',gap:'8px'}}>
                <Bell size={20} /> إرسال إشعار فوري للطلبة بإعلان الدرجات
              </h3>
              <button 
                type="button" 
                onClick={() => setShowNotifyModal(false)}
                style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSendNotification}>
              <div style={{marginBottom:'1rem'}}>
                <label style={{display:'block',marginBottom:'6px',fontSize:'0.85rem',fontWeight:700}}>
                  المادة المحددة:
                </label>
                <div style={{padding:'8px 12px',background:'var(--bg)',borderRadius:'8px',fontSize:'0.92rem',fontWeight:800,color:'var(--primary-hover)'}}>
                  {currentSub ? `${currentSub.name} (الفرقة ${normalizeYear(currentSub.year_level)})` : 'يرجى اختيار مادة'}
                </div>
              </div>

              <div style={{marginBottom:'1rem'}}>
                <label style={{display:'block',marginBottom:'6px',fontSize:'0.85rem',fontWeight:700}}>
                  عنوان الإشعار (يظهر في التنبيهات):
                </label>
                <input 
                  type="text" 
                  className="input-field" 
                  value={notifyTitle} 
                  onChange={e => setNotifyTitle(e.target.value)} 
                  required 
                  style={{width:'100%',padding:'8px 10px'}} 
                />
              </div>

              <div style={{marginBottom:'1.2rem'}}>
                <label style={{display:'block',marginBottom:'6px',fontSize:'0.85rem',fontWeight:700}}>
                  نص وتفاصيل الإشعار للطلبة:
                </label>
                <textarea 
                  className="input-field" 
                  rows={3}
                  value={notifyMsg} 
                  onChange={e => setNotifyMsg(e.target.value)} 
                  required 
                  style={{width:'100%',padding:'10px',resize:'vertical'}} 
                />
              </div>

              <div style={{
                background: 'rgba(79, 70, 229, 0.08)',
                border: '1px solid rgba(79, 70, 229, 0.2)',
                borderRadius: '8px',
                padding: '10px 14px',
                marginBottom: '1.5rem',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <input 
                  type="checkbox" 
                  id="chk-auto-vis" 
                  checked={notifyAutoMakeVisible} 
                  onChange={e => setNotifyAutoMakeVisible(e.target.checked)}
                  style={{cursor:'pointer',width:'16px',height:'16px'}}
                />
                <label htmlFor="chk-auto-vis" style={{fontSize:'0.85rem',fontWeight:700,cursor:'pointer',color:'var(--text-main)',margin:0}}>
                  تفعيل إظهار خانات الدرجات للطلبة تلقائياً (في حال كانت مخفية)
                </label>
              </div>

              <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
                <button 
                  type="button" 
                  className="btn-secondary" 
                  onClick={() => setShowNotifyModal(false)} 
                  disabled={sendingNotification}
                >
                  إلغاء
                </button>
                <button 
                  type="submit" 
                  className="btn-primary" 
                  disabled={sendingNotification || !notifyTitle.trim()} 
                  style={{
                    background:'var(--primary)',
                    display:'inline-flex',
                    alignItems:'center',
                    gap:'8px',
                    fontWeight:800,
                    padding:'8px 18px'
                  }}
                >
                  <Send size={16} /> {sendingNotification ? 'جاري الإرسال للطلبة...' : '📢 إرسال الإشعار لجميع الطلبة الآن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESET / ZERO-OUT COLUMN */}
      {showResetModal && (
        <div 
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem'
          }}
          onClick={e => { if (e.target === e.currentTarget && !resettingCol) setShowResetModal(false); }}
        >
          <div className="panel fade-in" style={{maxWidth: '480px', width: '100%', border: '1px solid rgba(239, 68, 68, 0.5)', borderRadius: '16px'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.15rem',display:'flex',alignItems:'center',gap:'8px',color:'#ef4444'}}>
                <RotateCcw size={19} /> تصفير درجات خانة معينة
              </h3>
              <button onClick={() => !resettingCol && setShowResetModal(false)} style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}>
                <X size={18} />
              </button>
            </div>

            <div style={{marginBottom:'1rem'}}>
              <label style={{display:'block',marginBottom:'6px',fontSize:'0.85rem',fontWeight:700}}>
                المادة المحددة:
              </label>
              <div style={{padding:'8px 12px',background:'var(--bg)',borderRadius:'8px',fontSize:'0.92rem',fontWeight:800,color:'var(--primary-hover)'}}>
                {currentSub ? `${currentSub.name} (الفرقة ${normalizeYear(currentSub.year_level)})` : 'يرجى اختيار مادة'}
              </div>
            </div>

            <div style={{marginBottom:'1.2rem'}}>
              <label style={{display:'block',marginBottom:'6px',fontSize:'0.85rem',fontWeight:700}}>
                اختر الخانة المراد تصفير درجاتها (وضع 0 لجميع الطلاب):
              </label>
              <select 
                className="input-field" 
                value={resetTargetCol} 
                onChange={e => setResetTargetCol(e.target.value)}
                style={{width:'100%',padding:'9px 12px',fontWeight:700}}
              >
                <option value="quiz_1">{getColumnLabel('showQuiz1', 'كويز 1')}</option>
                <option value="quiz_2">{getColumnLabel('showQuiz2', 'كويز 2')}</option>
                <option value="project">{getColumnLabel('showProject', 'المشروع')}</option>
                <option value="attendance_score">{getColumnLabel('showAttendanceScore', 'درجة الحضور')}</option>
                {activeCustomCols.map(col => (
                  <option key={col.id} value={col.id}>{col.label}</option>
                ))}
              </select>
            </div>

            <div style={{
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: '8px',
              padding: '12px',
              marginBottom: '1.5rem',
              display: 'flex',
              gap: '10px',
              alignItems: 'flex-start'
            }}>
              <AlertTriangle size={20} color="#ef4444" style={{flexShrink:0,marginTop:'2px'}} />
              <div style={{fontSize:'0.83rem',color:'var(--text-main)',lineHeight:1.6}}>
                <strong>تنبيه هام:</strong> سيتم مسح الدرجة الحالية وتعيين <strong>(0)</strong> للخانة المحددة لجميع طلاب المادة البالغ عددهم <strong>({enrolledStudents.length} طالب)</strong>. هذه العملية مفيدة عند رصد كويز بالخطأ.
              </div>
            </div>

            <div style={{display:'flex',justifyContent:'flex-end',gap:'10px'}}>
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={() => setShowResetModal(false)}
                disabled={resettingCol}
              >
                إلغاء
              </button>
              <button 
                type="button" 
                onClick={handleResetColumn}
                disabled={resettingCol}
                style={{
                  background: '#dc2626',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '9px 18px',
                  fontWeight: 800,
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <RotateCcw size={16} /> {resettingCol ? 'جاري التصفير...' : 'تأكيد تصفير الخانة الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EXCEL IMPORT PREVIEW & VALIDATION */}
      {showImportModal && importPreviewData && (
        <div 
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem'
          }}
          onClick={e => { if (e.target === e.currentTarget && !confirmingImport) setShowImportModal(false); }}
        >
          <div className="panel fade-in" style={{maxWidth: '620px', width: '100%', maxHeight: '90vh', overflowY: 'auto', border: '2px solid var(--primary)', borderRadius: '16px', padding: '1.5rem'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.2rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.2rem',display:'flex',alignItems:'center',gap:'8px',color:'var(--primary-hover)',fontWeight:800}}>
                <FileSpreadsheet size={22} /> معاينة وتأكيد استيراد درجات الإكسيل
              </h3>
              <button onClick={() => !confirmingImport && setShowImportModal(false)} style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}>
                <X size={20} />
              </button>
            </div>

            {/* Target Subject Notice Banner */}
            <div style={{background:'rgba(79, 70, 229, 0.1)',border:'1px solid rgba(79, 70, 229, 0.3)',borderRadius:'10px',padding:'12px 16px',marginBottom:'1.2rem'}}>
              <div style={{fontSize:'0.8rem',color:'var(--text-muted)',fontWeight:700,marginBottom:'4px'}}>
                المادة المستهدفة بالرصد (حصرية لهذه المادة فقط):
              </div>
              <div style={{fontSize:'1.1rem',fontWeight:900,color:'var(--primary-hover)'}}>
                📚 {importPreviewData.subject.name} (الفرقة {normalizeYear(importPreviewData.subject.year_level)})
              </div>
              <div style={{fontSize:'0.8rem',color:'var(--text-muted)',marginTop:'4px'}}>
                🔒 تأكيد أمني: سيتم تطبيق الدرجات حصراً على هذه المادة ولن تتأثر أو تختلط بأي مادة أخرى إطلاقاً.
              </div>
            </div>

            {/* Stats Summary Grid */}
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(160px, 1fr))',gap:'10px',marginBottom:'1.2rem'}}>
              <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'8px',padding:'10px 14px',textAlign:'center'}}>
                <div style={{fontSize:'0.78rem',color:'var(--text-muted)'}}>إجمالي الصفوف بالملف</div>
                <div style={{fontSize:'1.3rem',fontWeight:800,color:'var(--text-main)',marginTop:'2px'}}>{importPreviewData.totalRows} صف</div>
              </div>
              <div style={{background:'rgba(16, 185, 129, 0.08)',border:'1px solid rgba(16, 185, 129, 0.25)',borderRadius:'8px',padding:'10px 14px',textAlign:'center'}}>
                <div style={{fontSize:'0.78rem',color:'var(--success)'}}>طلاب مطابقون للمادة</div>
                <div style={{fontSize:'1.3rem',fontWeight:800,color:'var(--success)',marginTop:'2px'}}>{importPreviewData.matchedCount} طالب</div>
              </div>
              <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'8px',padding:'10px 14px',textAlign:'center'}}>
                <div style={{fontSize:'0.78rem',color:'var(--text-muted)'}}>الأعمدة المكتشفة</div>
                <div style={{fontSize:'1.1rem',fontWeight:800,color:'var(--primary-hover)',marginTop:'2px'}}>
                  {importPreviewData.detectedCols.length > 0 ? importPreviewData.detectedCols.length + ' خانات' : 'لم تكتشف'}
                </div>
              </div>
            </div>

            {/* Detected Columns Selectable Checkbox Cards */}
            <div style={{marginBottom:'1.2rem'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'8px',flexWrap:'wrap',gap:'6px'}}>
                <div style={{fontSize:'0.85rem',fontWeight:800,color:'var(--text-main)'}}>
                  حدد الخانات التي ترغب في رصدها من الملف:
                </div>
                <div style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>
                  (يمكنك إلغاء تحديد أي خانة لا ترغب برصدها الآن)
                </div>
              </div>
              <div style={{display:'flex',gap:'8px',flexWrap:'wrap'}}>
                {importPreviewData.detectedCols.length > 0 ? (
                  importPreviewData.detectedCols.map(col => {
                    const isChecked = !!selectedImportCols[col.id];
                    return (
                      <label 
                        key={col.id} 
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '7px 14px',
                          borderRadius: '8px',
                          background: isChecked ? 'rgba(79, 70, 229, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                          border: '1.5px solid ' + (isChecked ? 'var(--primary)' : 'var(--border)'),
                          cursor: 'pointer',
                          color: isChecked ? 'var(--primary-hover)' : 'var(--text-muted)',
                          fontWeight: 700,
                          fontSize: '0.85rem',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <input 
                          type="checkbox"
                          checked={isChecked}
                          onChange={e => {
                            setSelectedImportCols(prev => ({
                              ...prev,
                              [col.id]: e.target.checked
                            }));
                          }}
                          style={{cursor: 'pointer', width: '15px', height: '15px'}}
                        />
                        <span>{col.label}</span>
                      </label>
                    );
                  })
                ) : (
                  <span style={{color:'var(--danger)',fontSize:'0.85rem'}}>لم يتم العثور على أعمدة درجات مطابقة</span>
                )}
              </div>
            </div>

            {/* Smart Max-Score Panel for Selected Imported Columns */}
            {importPreviewData.detectedCols.some(c => selectedImportCols[c.id]) && (
              <div style={{
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1.5px solid rgba(245, 158, 11, 0.35)',
                borderRadius: '12px',
                padding: '12px 14px',
                marginBottom: '1.2rem'
              }}>
                <div style={{fontSize:'0.88rem',fontWeight:800,color:'#fbbf24',marginBottom:'8px',display:'flex',alignItems:'center',gap:'6px'}}>
                  <span>🎯</span>
                  <span>تحديد الدرجة العظمى (من كام) للخانات المحددة:</span>
                </div>
                <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
                  {importPreviewData.detectedCols
                    .filter(c => selectedImportCols[c.id])
                    .map(col => {
                      const maxFound = importPreviewData.colMaxFoundMap?.[col.id] || 0;
                      const chosenMax = parseFloat(importMaxScores[col.id]) || 0;
                      const currentSavedMax = currentSubMaxScores[col.id] ?? (col.id === 'project' ? 10 : 5);
                      const isUnderMax = maxFound > 0 && chosenMax < maxFound;
                      const wasAutoAdjusted = maxFound > currentSavedMax && chosenMax >= maxFound;

                      return (
                        <div
                          key={col.id}
                          style={{
                            background: 'var(--bg)',
                            border: isUnderMax ? '1.5px solid var(--danger)' : '1px solid var(--border)',
                            borderRadius: '8px',
                            padding: '10px 12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px'
                          }}
                        >
                          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'8px'}}>
                            <div>
                              <span style={{fontWeight:800,fontSize:'0.9rem',color:'var(--text-main)'}}>{col.label}</span>
                              {maxFound > 0 && (
                                <span style={{fontSize:'0.76rem',color:'var(--text-muted)',marginRight:'8px'}}>
                                  (أعلى درجة في الشيت: <strong style={{color:'var(--primary-hover)'}}>{maxFound}</strong>)
                                </span>
                              )}
                            </div>
                            <div style={{display:'flex',alignItems:'center',gap:'6px',flexWrap:'wrap'}}>
                              <span style={{fontSize:'0.8rem',color:'var(--text-muted)',fontWeight:700}}>الدرجة من:</span>
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={importMaxScores[col.id] ?? 5}
                                onChange={e => setImportMaxScores(prev => ({ ...prev, [col.id]: e.target.value }))}
                                style={{
                                  width: '66px',
                                  padding: '5px 8px',
                                  textAlign: 'center',
                                  fontWeight: 800,
                                  fontSize: '0.92rem',
                                  borderRadius: '6px',
                                  border: isUnderMax ? '1.5px solid var(--danger)' : '1.5px solid var(--primary)',
                                  background: 'var(--surface)',
                                  color: 'var(--text-main)'
                                }}
                              />
                              <div style={{display:'flex',gap:'4px'}}>
                                {[5, 10, 15, 20, 30].map(preset => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setImportMaxScores(prev => ({ ...prev, [col.id]: preset }))}
                                    style={{
                                      padding: '3px 7px',
                                      borderRadius: '5px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      border: Number(importMaxScores[col.id]) === preset ? '1px solid var(--primary)' : '1px solid var(--border)',
                                      background: Number(importMaxScores[col.id]) === preset ? 'rgba(79, 70, 229, 0.2)' : 'transparent',
                                      color: Number(importMaxScores[col.id]) === preset ? 'var(--primary-hover)' : 'var(--text-muted)'
                                    }}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                          {isUnderMax && (
                            <div style={{fontSize:'0.76rem',color:'#f87171',fontWeight:700}}>
                              ⚠️ تنبيه: أعلى درجة في الشيت ({maxFound}) أكبر من الحد الأقصى المحدد ({chosenMax}) — ستظهر للطلاب بشكل خاطئ مثل «{maxFound} من {chosenMax}»!
                            </div>
                          )}
                          {wasAutoAdjusted && (
                            <div style={{fontSize:'0.75rem',color:'var(--success)',fontWeight:700}}>
                              ✨ تم اقتراح رفع الدرجة العظمى تلقائياً من ({currentSavedMax}) إلى ({chosenMax}) لتناسب أعلى درجة في الشيت ({maxFound}).
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Unmatched Students Warning (if any) */}
            {importPreviewData.unmatchedRows.length > 0 && (
              <div style={{background:'rgba(245, 158, 11, 0.1)',border:'1px solid rgba(245, 158, 11, 0.3)',borderRadius:'8px',padding:'12px',marginBottom:'1.2rem'}}>
                <div style={{display:'flex',alignItems:'center',gap:'6px',color:'#f59e0b',fontWeight:800,fontSize:'0.88rem',marginBottom:'4px'}}>
                  <AlertTriangle size={18} />
                  <span>تنبيه: {importPreviewData.unmatchedRows.length} طالب في الملف غير مسجلين في هذه المادة</span>
                </div>
                <div style={{fontSize:'0.8rem',color:'var(--text-muted)',lineHeight:1.5}}>
                  تم العثور على أرقام أكاديمية في الشيت لا تتبع مادة ({importPreviewData.subject.name}). سيتم <strong>تجاهلهم تلقائياً</strong> حرصاً على عدم المساس ببيانات المواد والفرق الأخرى.
                  <div style={{marginTop:'4px',fontSize:'0.75rem',color:'var(--text-muted)'}}>
                    منهم: {importPreviewData.unmatchedRows.slice(0, 4).map(u => u.id + (u.name ? ` (${u.name})` : '')).join('، ')} {importPreviewData.unmatchedRows.length > 4 ? '...' : ''}
                  </div>
                </div>
              </div>
            )}

            {/* Sample Preview Table */}
            {importPreviewData.samplePreview.length > 0 && (
              <div style={{marginBottom:'1.5rem'}}>
                <div style={{fontSize:'0.82rem',fontWeight:700,color:'var(--text-muted)',marginBottom:'6px'}}>
                  عينة من الطلاب والدرجات التي تم التعرف عليها للخانات المحددة:
                </div>
                <div style={{background:'var(--bg)',borderRadius:'8px',border:'1px solid var(--border)',overflowX:'auto'}}>
                  <table style={{width:'100%',borderCollapse:'collapse',fontSize:'0.82rem',textAlign:'right'}}>
                    <thead>
                      <tr style={{borderBottom:'1px solid var(--border)',background:'rgba(255,255,255,0.02)'}}>
                        <th style={{padding:'8px 10px'}}>الرقم</th>
                        <th style={{padding:'8px 10px'}}>اسم الطالب</th>
                        {importPreviewData.detectedCols.filter(c => selectedImportCols[c.id]).map(c => (
                          <th key={c.id} style={{padding:'8px 10px',textAlign:'center'}}>{c.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {importPreviewData.samplePreview.map(r => (
                        <tr key={r._id} style={{borderBottom:'1px solid rgba(255,255,255,0.04)'}}>
                          <td style={{padding:'8px 10px',fontWeight:700}}>{r._id}</td>
                          <td style={{padding:'8px 10px'}}>{r._student?.name || r['Name'] || r['الاسم']}</td>
                          {importPreviewData.detectedCols.filter(c => selectedImportCols[c.id]).map(c => {
                            const val = r[c.label] ?? r[c.id] ?? r['كويز 1'] ?? r['Quiz 1'] ?? '-';
                            return <td key={c.id} style={{padding:'8px 10px',textAlign:'center',fontWeight:700,color:'var(--primary-hover)'}}>{val}</td>;
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Modal Action Buttons */}
            <div style={{display:'flex',justifyContent:'flex-end',gap:'10px',borderTop:'1px solid var(--border)',paddingTop:'1rem'}}>
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={() => setShowImportModal(false)}
                disabled={confirmingImport}
              >
                إلغاء
              </button>
              <button 
                type="button" 
                onClick={confirmImportGrades}
                disabled={confirmingImport || importPreviewData.matchedCount === 0 || !Object.values(selectedImportCols).some(Boolean)}
                style={{
                  background: !Object.values(selectedImportCols).some(Boolean) ? 'var(--text-muted)' : 'var(--primary)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '9px 20px',
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  cursor: !Object.values(selectedImportCols).some(Boolean) ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Check size={18} /> {confirmingImport ? 'جاري الرصد والحفظ السحابي...' : !Object.values(selectedImportCols).some(Boolean) ? 'يرجى تحديد خانة واحدة على الأقل' : `تأكيد واستيراد (${importPreviewData.matchedCount} طالب) للخانة المحددة`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM MAX SCORE BEFORE PUBLISHING / SHOWING A COLUMN TO STUDENTS */}
      {publishConfirm && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
          }}
          onClick={e => { if (e.target === e.currentTarget && !publishingColumn) setPublishConfirm(null); }}
        >
          <div className="panel fade-in" style={{maxWidth: '460px', width: '100%', border: '1.5px solid rgba(16, 185, 129, 0.45)', borderRadius: '16px', padding: '1.4rem'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <h3 style={{margin:0,fontSize:'1.12rem',fontWeight:800,color:'var(--success)',display:'flex',alignItems:'center',gap:'8px'}}>
                <Eye size={20} /> تأكيد الدرجة العظمى قبل الإظهار
              </h3>
              <button
                type="button"
                disabled={publishingColumn}
                onClick={() => setPublishConfirm(null)}
                style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer'}}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{marginBottom:'1rem',fontSize:'0.92rem',color:'var(--text-main)',lineHeight:1.6}}>
              أنت على وشك إظهار خانة <strong style={{color:'var(--primary-hover)'}}>«{publishConfirm.label}»</strong> للطلاب. يرجى التأكد من الدرجة العظمى (من كام) قبل الظهور:
            </div>

            {publishConfirm.highestRecorded > 0 && (
              <div style={{
                background: (parseFloat(publishConfirm.draftMax) || 0) < publishConfirm.highestRecorded
                  ? 'rgba(239, 68, 68, 0.12)'
                  : publishConfirm.highestRecorded > publishConfirm.currentMax
                    ? 'rgba(245, 158, 11, 0.12)'
                    : 'var(--bg)',
                border: (parseFloat(publishConfirm.draftMax) || 0) < publishConfirm.highestRecorded
                  ? '1px solid rgba(239, 68, 68, 0.45)'
                  : publishConfirm.highestRecorded > publishConfirm.currentMax
                    ? '1px solid rgba(245, 158, 11, 0.4)'
                    : '1px solid var(--border)',
                borderRadius: '10px',
                padding: '10px 12px',
                marginBottom: '1rem',
                fontSize: '0.84rem'
              }}>
                <div style={{fontWeight:700,color:'var(--text-main)'}}>
                  📊 أعلى درجة مرصودة حالياً في هذه الخانة: <strong style={{color:'var(--primary-hover)',fontSize:'0.95rem'}}>{publishConfirm.highestRecorded}</strong>
                </div>
                {(parseFloat(publishConfirm.draftMax) || 0) < publishConfirm.highestRecorded ? (
                  <div style={{color:'#f87171',fontWeight:700,marginTop:'4px'}}>
                    ⚠️ تنبيه: الدرجة العظمى ({publishConfirm.draftMax}) أصغر من أعلى درجة مرصودة ({publishConfirm.highestRecorded})! ستظهر للطالب بشكل خاطئ «{publishConfirm.highestRecorded} من {publishConfirm.draftMax}».
                  </div>
                ) : publishConfirm.highestRecorded > publishConfirm.currentMax ? (
                  <div style={{color:'#fbbf24',fontWeight:700,marginTop:'4px'}}>
                    ✨ تم تعديل الاقتراح تلقائياً من ({publishConfirm.currentMax}) إلى ({publishConfirm.draftMax}) لتفادي ظهور «{publishConfirm.highestRecorded} من {publishConfirm.currentMax}».
                  </div>
                ) : null}
              </div>
            )}

            <div style={{marginBottom:'1.2rem'}}>
              <label style={{display:'block',fontSize:'0.85rem',fontWeight:800,color:'var(--text-muted)',marginBottom:'8px'}}>
                الدرجة العظمى لـ «{publishConfirm.label}» (من كام):
              </label>
              <div style={{display:'flex',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
                <input
                  type="number"
                  min="1"
                  step="any"
                  autoFocus
                  className="input-field"
                  value={publishConfirm.draftMax}
                  onChange={e => setPublishConfirm(prev => ({ ...prev, draftMax: e.target.value }))}
                  style={{width:'95px',textAlign:'center',fontWeight:900,fontSize:'1.15rem',padding:'8px'}}
                />
                <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                  {[5, 10, 15, 20, 25, 30].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPublishConfirm(prev => ({ ...prev, draftMax: preset }))}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        fontSize: '0.84rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        border: Number(publishConfirm.draftMax) === preset ? '1.5px solid var(--success)' : '1px solid var(--border)',
                        background: Number(publishConfirm.draftMax) === preset ? 'rgba(16, 185, 129, 0.18)' : 'var(--bg)',
                        color: Number(publishConfirm.draftMax) === preset ? 'var(--success)' : 'var(--text-muted)'
                      }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div style={{display:'flex',gap:'10px',justifyContent:'flex-end',borderTop:'1px solid var(--border)',paddingTop:'1rem'}}>
              <button
                type="button"
                className="btn-secondary"
                disabled={publishingColumn}
                onClick={() => setPublishConfirm(null)}
              >
                إلغاء
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={publishingColumn}
                onClick={handleConfirmPublishColumn}
                style={{background:'var(--success)',fontWeight:800,display:'inline-flex',alignItems:'center',gap:'8px'}}
              >
                <Eye size={17} /> {publishingColumn ? 'جاري الحفظ...' : `تأكيد (من ${publishConfirm.draftMax || 1}) وإظهارها للطلاب`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: AUTOMATIC ATTENDANCE-TO-GRADE CALCULATOR */}
      {showAttCalcModal && currentSub && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 'clamp(0.8rem, 3vw, 1.5rem)'
          }}
          onClick={e => { if (e.target === e.currentTarget && !attCalcApplying) setShowAttCalcModal(false); }}
        >
          <div
            className="panel fade-in"
            style={{
              maxWidth: '640px',
              width: '100%',
              maxHeight: '92vh',
              overflowY: 'auto',
              border: '1.5px solid rgba(16, 185, 129, 0.45)',
              borderRadius: '16px',
              padding: 'clamp(16px, 3vw, 24px)'
            }}
          >
            {/* Header */}
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1rem',borderBottom:'1px solid var(--border)',paddingBottom:'0.8rem'}}>
              <div style={{display:'flex',alignItems:'center',gap:'10px'}}>
                <div style={{background:'rgba(16, 185, 129, 0.15)',color:'var(--success)',padding:'8px',borderRadius:'10px',display:'flex'}}>
                  <Calculator size={20} />
                </div>
                <div>
                  <h3 style={{margin:0,fontSize:'1.15rem',fontWeight:800,color:'var(--text-main)'}}>
                    حساب درجة الحضور تلقائياً من سجل الغياب
                  </h3>
                  <div style={{fontSize:'0.8rem',color:'var(--text-muted)',marginTop:'2px'}}>
                    مادة: <strong style={{color:'var(--primary-hover)'}}>{currentSub.name}</strong> (حساب حصري ودقيق لهذه المادة فقط)
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={attCalcApplying}
                onClick={() => setShowAttCalcModal(false)}
                style={{background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px'}}
              >
                <X size={20} />
              </button>
            </div>

            {attCalcLoading ? (
              <div style={{padding:'2.5rem',textAlign:'center',color:'var(--text-muted)',fontWeight:700}}>
                ⏳ جاري جلب ومراجعة سجل الغياب الفعلي للمادة...
              </div>
            ) : (
              <div style={{display:'flex',flexDirection:'column',gap:'1rem'}}>
                {/* Scoring Policy Notice */}
                <div style={{
                  background:'rgba(16, 185, 129, 0.08)',
                  border:'1px solid rgba(16, 185, 129, 0.3)',
                  borderRadius:'10px',
                  padding:'10px 12px',
                  fontSize:'0.82rem',
                  color:'var(--text-main)',
                  lineHeight:1.6
                }}>
                  ✅ <strong>قاعدة الاحتساب المعتمدة:</strong> الحضور = <strong>1</strong> · التأخير = <strong>1</strong> · العذر = <strong>1</strong> · الغياب = <strong>0</strong>.
                  <div style={{color:'var(--text-muted)',fontSize:'0.78rem',marginTop:'2px'}}>
                    بعد التطبيق يمكنك تعديل درجة أي طالب يدوياً بحرية تامة.
                  </div>
                </div>

                {/* Inputs Grid: Max Score + Total Weeks */}
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))',gap:'12px'}}>
                  <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'10px',padding:'12px'}}>
                    <label style={{display:'block',fontSize:'0.84rem',fontWeight:800,color:'var(--primary-hover)',marginBottom:'6px'}}>
                      1. الدرجة العظمى للحضور (من كام):
                    </label>
                    <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        step="0.5"
                        className="input-field"
                        value={attCalcMaxScore}
                        onChange={e => setAttCalcMaxScore(e.target.value)}
                        style={{width:'80px',textAlign:'center',fontWeight:900,fontSize:'1.1rem',padding:'6px'}}
                      />
                      <div style={{display:'flex',gap:'4px'}}>
                        {[5, 10, 15, 20].map(v => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setAttCalcMaxScore(v)}
                            style={{
                              padding:'5px 9px',borderRadius:'6px',fontSize:'0.78rem',fontWeight:800,cursor:'pointer',
                              border: Number(attCalcMaxScore) === v ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                              background: Number(attCalcMaxScore) === v ? 'rgba(79, 70, 229, 0.2)' : 'transparent',
                              color: Number(attCalcMaxScore) === v ? 'var(--primary-hover)' : 'var(--text-muted)'
                            }}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'10px',padding:'12px'}}>
                    <label style={{display:'block',fontSize:'0.84rem',fontWeight:800,color:'var(--success)',marginBottom:'6px'}}>
                      2. عدد الأسابيع التي يُحسب على أساسها:
                    </label>
                    <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        step="1"
                        className="input-field"
                        value={attCalcTotalWeeks}
                        onChange={e => setAttCalcTotalWeeks(e.target.value)}
                        style={{width:'80px',textAlign:'center',fontWeight:900,fontSize:'1.1rem',padding:'6px'}}
                      />
                      <div style={{fontSize:'0.76rem',color:'var(--text-muted)',lineHeight:1.4}}>
                        الأسابيع المرصودة فعلياً: <strong style={{color:'var(--success)'}}>{attCalcPreview.detectedWeeksCount}</strong>
                        {attCalcPreview.detectedWeeksCount > 0 && Number(attCalcTotalWeeks) !== attCalcPreview.detectedWeeksCount && (
                          <button
                            type="button"
                            onClick={() => setAttCalcTotalWeeks(attCalcPreview.detectedWeeksCount)}
                            style={{marginRight:'6px',background:'none',border:'none',color:'var(--primary-hover)',cursor:'pointer',textDecoration:'underline',fontWeight:700,fontSize:'0.74rem',padding:0}}
                          >
                            (استخدم {attCalcPreview.detectedWeeksCount})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Formula Summary Pill */}
                <div style={{
                  background:'rgba(79, 70, 229, 0.1)',
                  border:'1px solid rgba(79, 70, 229, 0.3)',
                  borderRadius:'10px',
                  padding:'10px 14px',
                  display:'flex',
                  justifyContent:'space-between',
                  alignItems:'center',
                  flexWrap:'wrap',
                  gap:'8px',
                  fontSize:'0.86rem'
                }}>
                  <span>
                    📐 <strong>قيمة السكشن / المحاضرة الواحدة:</strong>{' '}
                    <strong style={{color:'var(--primary-hover)',fontSize:'1rem'}}>
                      {Number(attCalcPreview.perSessionValue.toFixed(2))} درجة
                    </strong>
                  </span>
                  <span style={{color:'var(--text-muted)',fontSize:'0.8rem'}}>
                    (الحد الأقصى للدرجة: <strong>{attCalcMaxScore}</strong> من {attCalcTotalWeeks} أسابيع)
                  </span>
                </div>

                {/* Source, Scope, and Rounding Options */}
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(175px, 1fr))',gap:'10px'}}>
                  <div>
                    <label style={{display:'block',fontSize:'0.78rem',fontWeight:700,color:'var(--text-muted)',marginBottom:'5px'}}>مصدر الغياب:</label>
                    <select className="input-field" value={attCalcSource} onChange={e => setAttCalcSource(e.target.value)} style={{padding:'7px 10px',fontSize:'0.84rem',minHeight:'38px'}}>
                      <option value="section">🏢 السكاشن فقط</option>
                      <option value="lecture">🏛️ المحاضرات فقط</option>
                      <option value="both">🏢+🏛️ السكاشن والمحاضرات معاً</option>
                    </select>
                  </div>

                  <div>
                    <label style={{display:'block',fontSize:'0.78rem',fontWeight:700,color:'var(--text-muted)',marginBottom:'5px'}}>نطاق التطبيق:</label>
                    <select className="input-field" value={attCalcScope} onChange={e => setAttCalcScope(e.target.value)} style={{padding:'7px 10px',fontSize:'0.84rem',minHeight:'38px'}}>
                      <option value="displayed">الطلاب المعروضون حالياً ({displayedEnrolledStudents.length} طالب)</option>
                      <option value="all">جميع طلاب المادة ({enrolledStudents.length} طالب)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{display:'block',fontSize:'0.78rem',fontWeight:700,color:'var(--text-muted)',marginBottom:'5px'}}>تقريب الدرجة:</label>
                    <select className="input-field" value={attCalcRounding} onChange={e => setAttCalcRounding(e.target.value)} style={{padding:'7px 10px',fontSize:'0.84rem',minHeight:'38px'}}>
                      <option value="0.5">لأقرب نصف درجة (0.5)</option>
                      <option value="0.25">لأقرب ربع درجة (0.25)</option>
                      <option value="1">لأقرب رقم صحيح (1)</option>
                      <option value="exact">بدون تقريب (دقيق)</option>
                    </select>
                  </div>
                </div>

                {/* Live Preview Table */}
                <div>
                  <div style={{fontSize:'0.82rem',fontWeight:800,color:'var(--text-muted)',marginBottom:'6px'}}>
                    معاينة فورية للدرجات المحسوبة ({attCalcPreview.rows.length} طالب):
                  </div>
                  <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:'8px',maxHeight:'220px',overflowY:'auto'}}>
                    <table style={{width:'100%',borderCollapse:'collapse',fontSize:'0.8rem',textAlign:'right'}}>
                      <thead>
                        <tr style={{borderBottom:'1px solid var(--border)',background:'rgba(255,255,255,0.03)',position:'sticky',top:0}}>
                          <th style={{padding:'8px 10px'}}>الرقم</th>
                          <th style={{padding:'8px 10px'}}>اسم الطالب</th>
                          <th style={{padding:'8px 8px',textAlign:'center'}}>الحضور</th>
                          <th style={{padding:'8px 8px',textAlign:'center'}}>الغياب</th>
                          <th style={{padding:'8px 10px',textAlign:'center',color:'var(--success)'}}>الدرجة المحسوبة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attCalcPreview.rows.slice(0, 30).map(row => (
                          <tr key={row.stuId} style={{borderBottom:'1px solid rgba(255,255,255,0.04)'}}>
                            <td style={{padding:'7px 10px',fontWeight:700,fontFamily:'monospace'}}>{row.stuId}</td>
                            <td style={{padding:'7px 10px'}}>{row.student.name}</td>
                            <td style={{padding:'7px 8px',textAlign:'center',color:'var(--success)',fontWeight:700}}>
                              {row.creditedSessions}
                              {(row.lateCount > 0 || row.excusedCount > 0) && (
                                <span style={{fontSize:'0.68rem',color:'var(--text-muted)',display:'block',fontWeight:600}}>
                                  (منهم {row.lateCount > 0 ? `${row.lateCount} تأخير` : ''}{row.lateCount > 0 && row.excusedCount > 0 ? '، ' : ''}{row.excusedCount > 0 ? `${row.excusedCount} عذر` : ''})
                                </span>
                              )}
                            </td>
                            <td style={{padding:'7px 8px',textAlign:'center',color: row.absentCount > 0 ? 'var(--danger)' : 'var(--text-muted)',fontWeight:700}}>
                              {row.absentCount}
                            </td>
                            <td style={{padding:'7px 10px',textAlign:'center',fontWeight:900,color:'var(--primary-hover)',fontSize:'0.88rem'}}>
                              {row.finalScore} <span style={{fontSize:'0.72rem',color:'var(--text-muted)',fontWeight:600}}>/ {attCalcMaxScore}</span>
                            </td>
                          </tr>
                        ))}
                        {attCalcPreview.rows.length > 30 && (
                          <tr>
                            <td colSpan={5} style={{padding:'8px',textAlign:'center',color:'var(--text-muted)',fontSize:'0.76rem'}}>
                              ... و {attCalcPreview.rows.length - 30} طالب آخرين سيتم حسابهم ورصدهم بنفس الدقة
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Actions */}
                <div style={{display:'flex',justifyContent:'flex-end',gap:'10px',borderTop:'1px solid var(--border)',paddingTop:'1rem'}}>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={attCalcApplying}
                    onClick={() => setShowAttCalcModal(false)}
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={attCalcApplying || attCalcPreview.rows.length === 0}
                    onClick={handleApplyCalculatedAttendanceScores}
                    style={{background:'var(--success)',fontWeight:800,display:'inline-flex',alignItems:'center',gap:'8px'}}
                  >
                    <Check size={18} /> {attCalcApplying ? 'جاري الحساب والحفظ...' : `تطبيق وحفظ درجات الحضور (${attCalcPreview.rows.length} طالب)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

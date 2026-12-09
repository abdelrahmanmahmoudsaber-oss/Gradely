/**
 * weekStatusHelper.js
 * Shared utility for managing special / non-attendance academic weeks
 * (e.g., Midterm Exams, Final Exams, Official Holidays, Cancelled Sessions).
 *
 * Stored cleanly inside public.subjects.excluded_students as:
 *   - Section week:  WEEK_STATUS_W<weekNum>:{"type":"midterm","label":"فترة ميدتيرم"}
 *   - Lecture week:  LEC_STATUS_W<weekNum>:{"type":"midterm","label":"فترة ميدتيرم"}
 *
 * This guarantees:
 *   1. Zero interference with attendance records or absence counts.
 *   2. Instant visibility in AttendanceTab, StudentDashboard, StudentReportTab, and PDF reports.
 *   3. Can be applied globally to ALL subjects & students or to a single subject.
 */

export const WEEK_STATUS_PRESETS = [
  {
    type: 'midterm',
    label: 'فترة ميدتيرم',
    icon: '📝',
    color: '#c4b5fd',
    textColor: '#a78bfa',
    bg: 'rgba(139, 92, 246, 0.14)',
    border: 'rgba(139, 92, 246, 0.45)',
    pdfBg: '#f3e8ff',
    pdfBorder: '#a855f7',
    pdfColor: '#6b21a8'
  },
  {
    type: 'exam',
    label: 'فترة امتحانات',
    icon: '📄',
    color: '#f9a8d4',
    textColor: '#ec4899',
    bg: 'rgba(236, 72, 153, 0.12)',
    border: 'rgba(236, 72, 153, 0.42)',
    pdfBg: '#fce7f3',
    pdfBorder: '#ec4899',
    pdfColor: '#9d174d'
  },
  {
    type: 'holiday',
    label: 'إجازة رسمية',
    icon: '🏖️',
    color: '#fcd34d',
    textColor: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.42)',
    pdfBg: '#fef3c7',
    pdfBorder: '#f59e0b',
    pdfColor: '#92400e'
  },
  {
    type: 'cancelled',
    label: 'لا يوجد رصد',
    icon: '🚫',
    color: '#94a3b8',
    textColor: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.12)',
    border: 'rgba(148, 163, 184, 0.35)',
    pdfBg: '#f1f5f9',
    pdfBorder: '#94a3b8',
    pdfColor: '#475569'
  }
];

export const getPresetStyle = (type = 'midterm') => {
  return WEEK_STATUS_PRESETS.find(p => p.type === type) || WEEK_STATUS_PRESETS[0];
};

/**
 * Extracts the special status (e.g. Midterm, Holiday) for a specific week of a subject.
 * @param {object} subject - Subject object with excluded_students array
 * @param {number} weekNum - 1-based week number (1..15)
 * @param {'section'|'lecture'} mode - Attendance mode
 * @returns {{ type: string, label: string, icon: string, color: string, textColor: string, bg: string, border: string, pdfBg: string, pdfBorder: string, pdfColor: string } | null}
 */
export function getSubjectWeekStatus(subject, weekNum, mode = 'section') {
  if (!subject || !Array.isArray(subject.excluded_students)) return null;
  const prefix = mode === 'lecture' ? `LEC_STATUS_W${weekNum}:` : `WEEK_STATUS_W${weekNum}:`;
  const tag = subject.excluded_students.find(e => typeof e === 'string' && e.startsWith(prefix));
  if (!tag) return null;

  const rawVal = tag.slice(prefix.length).trim();
  if (!rawVal) return null;

  try {
    const parsed = JSON.parse(rawVal);
    const preset = getPresetStyle(parsed.type || 'midterm');
    return {
      ...preset,
      type: parsed.type || preset.type,
      label: (parsed.label && String(parsed.label).trim()) || preset.label
    };
  } catch {
    // Fallback if plain string stored
    const preset = getPresetStyle('midterm');
    return {
      ...preset,
      label: rawVal
    };
  }
}

/**
 * Checks if a subject has ANY special weeks configured in the given mode.
 */
export function hasAnySpecialWeeks(subject, mode = 'section') {
  if (!subject || !Array.isArray(subject.excluded_students)) return false;
  const prefix = mode === 'lecture' ? 'LEC_STATUS_W' : 'WEEK_STATUS_W';
  return subject.excluded_students.some(e => typeof e === 'string' && e.startsWith(prefix));
}

/**
 * Returns a new excluded_students array with the specified weeks either set to a status
 * or cleared (when statusObj is null).
 *
 * @param {Array} currentExcluded - existing excluded_students array
 * @param {number[]} weekNums - array of week numbers e.g. [7, 8]
 * @param {{ type: string, label: string } | null} statusObj - null to remove/clear
 * @param {'both'|'section'|'lecture'} targetMode
 * @returns {Array} updated excluded_students array
 */
export function buildUpdatedExcludedWithWeekStatus(currentExcluded, weekNums, statusObj, targetMode = 'both') {
  const base = Array.isArray(currentExcluded) ? [...currentExcluded] : [];
  const prefixesToRemove = new Set();

  weekNums.forEach(w => {
    const num = Number(w);
    if (!num || isNaN(num)) return;
    if (targetMode === 'both' || targetMode === 'section') {
      prefixesToRemove.add(`WEEK_STATUS_W${num}:`);
    }
    if (targetMode === 'both' || targetMode === 'lecture') {
      prefixesToRemove.add(`LEC_STATUS_W${num}:`);
    }
  });

  const filtered = base.filter(entry => {
    if (typeof entry !== 'string') return true;
    for (const p of prefixesToRemove) {
      if (entry.startsWith(p)) return false;
    }
    return true;
  });

  if (statusObj && statusObj.label) {
    const payload = JSON.stringify({
      type: statusObj.type || 'midterm',
      label: String(statusObj.label).trim()
    });
    weekNums.forEach(w => {
      const num = Number(w);
      if (!num || isNaN(num)) return;
      if (targetMode === 'both' || targetMode === 'section') {
        filtered.push(`WEEK_STATUS_W${num}:${payload}`);
      }
      if (targetMode === 'both' || targetMode === 'lecture') {
        filtered.push(`LEC_STATUS_W${num}:${payload}`);
      }
    });
  }

  return filtered;
}

/**
 * Persists an updated excluded_students array for a single subject
 * using save_subject_grade_config RPC (SECURITY DEFINER) with direct update fallback.
 */
export async function persistSubjectExcludedList(supabaseClient, subjectId, updatedExcluded, sessionToken = null) {
  const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('gradely_session_token') : null) || '';
  try {
    const { error: rpcErr } = await supabaseClient.rpc('save_subject_grade_config', {
      p_subject_id: subjectId,
      p_excluded_students: updatedExcluded,
      p_session_token: token
    });
    if (!rpcErr) return { success: true };
  } catch (_) {}

  const { error: updateErr } = await supabaseClient
    .from('subjects')
    .update({ excluded_students: updatedExcluded })
    .eq('id', subjectId);

  if (updateErr) {
    return { success: false, error: updateErr.message || 'فشل التحديث' };
  }
  return { success: true };
}

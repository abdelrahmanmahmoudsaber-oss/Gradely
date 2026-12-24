/**
 * Unified Grade Configuration & Visibility Helper
 * Manages subject-level visibility toggles and configurable quiz max scores.
 * All configurations are cleanly persisted inside public.subjects.excluded_students.
 */

export const DEFAULT_VISIBILITY = {
  showQuiz1: true,
  showQuiz2: true,
  showProject: true,
  showAttendanceScore: true,
  showTotal: true,
  showAttendanceTab: true
};

export const DEFAULT_MAX_SCORES = {
  quiz_1: 5,
  quiz_2: 5,
  project: 10,
  attendance_score: 5
};

/**
 * Parses visibility settings and max scores from a list of subjects.
 * Strictly isolates each subject's own configuration without cross-subject contamination.
 */
export function parseGradeConfigs(subList) {
  const visibility = { global: { ...DEFAULT_VISIBILITY } };
  const maxScores = { global: { ...DEFAULT_MAX_SCORES } };
  const colLabels = {};
  const customColsMap = new Map();

  if (!Array.isArray(subList)) {
    return { visibility, maxScores, colLabels, customColumns: [] };
  }

  for (const sub of subList) {
    if (!sub || !sub.id || !Array.isArray(sub.excluded_students)) continue;

    const subId = sub.id;
    let subVis = null;
    let subMax = null;

    for (const item of sub.excluded_students) {
      if (typeof item !== 'string') continue;

      // 1. Isolated Subject Visibility Tag (Highest Priority)
      if (item.startsWith('CONFIG_VIS_SUB:')) {
        try {
          const parsed = JSON.parse(item.replace('CONFIG_VIS_SUB:', ''));
          if (parsed && typeof parsed === 'object') {
            let extracted = parsed[subId] || parsed;
            // Self-heal any double-nested objects caused by legacy notify bug
            while (extracted && typeof extracted === 'object' && extracted[subId] && typeof extracted[subId] === 'object') {
              extracted = extracted[subId];
            }
            subVis = { ...(subVis || DEFAULT_VISIBILITY), ...extracted };
          }
        } catch (_) {}
      }

      // 2. Configurable Max Scores Tag (per-subject quiz / project max marks)
      else if (item.startsWith('CONFIG_MAX_SCORES:')) {
        try {
          const parsed = JSON.parse(item.replace('CONFIG_MAX_SCORES:', ''));
          if (parsed && typeof parsed === 'object') {
            let extracted = parsed[subId] || parsed;
            // Self-heal any double-nested objects caused by legacy notify bug
            while (extracted && typeof extracted === 'object' && extracted[subId] && typeof extracted[subId] === 'object') {
              extracted = extracted[subId];
            }
            subMax = { ...(subMax || DEFAULT_MAX_SCORES), ...extracted };
          }
        } catch (_) {}
      }

      // 3. Custom Grade Columns
      else if (item.startsWith('CONFIG_CUSTOM_COLS:')) {
        try {
          const cols = JSON.parse(item.replace('CONFIG_CUSTOM_COLS:', ''));
          if (Array.isArray(cols)) {
            cols.forEach(c => {
              if (c && c.id) customColsMap.set(c.id, c);
            });
          }
        } catch (_) {}
      }

      // 4. Custom Column Labels
      else if (item.startsWith('CONFIG_COL_LABELS:')) {
        try {
          const lbls = JSON.parse(item.replace('CONFIG_COL_LABELS:', ''));
          if (lbls && typeof lbls === 'object') {
            Object.assign(colLabels, lbls);
          }
        } catch (_) {}
      }

      // 5. Global Config (Legacy fallback)
      else if (item.startsWith('CONFIG:')) {
        try {
          const glob = JSON.parse(item.replace('CONFIG:', ''));
          if (glob && typeof glob === 'object') {
            visibility.global = { ...visibility.global, ...glob };
          }
        } catch (_) {}
      }

      // 6. Legacy CONFIG_SUB fallback (only apply if subVis not yet set)
      else if (item.startsWith('CONFIG_SUB:')) {
        try {
          const parsed = JSON.parse(item.replace('CONFIG_SUB:', ''));
          if (parsed && typeof parsed === 'object') {
            if (parsed[subId] && !subVis) {
              subVis = { ...DEFAULT_VISIBILITY, ...parsed[subId] };
            }
            if (parsed.global && !visibility.global) {
              visibility.global = { ...DEFAULT_VISIBILITY, ...parsed.global };
            }
          }
        } catch (_) {}
      }
    }

    if (subVis) {
      visibility[subId] = subVis;
      // Auto-recover any custom columns present in subject visibility toggles
      for (const [key, isVis] of Object.entries(subVis)) {
        if (key.startsWith('custom_') && !customColsMap.has(key)) {
          const colLabel = (colLabels[subId] && colLabels[subId][key]) || colLabels[key] || (key === 'custom_1793099623441' ? 'u' : 'خانة إضافية');
          customColsMap.set(key, {
            id: key,
            label: colLabel,
            scope: subId
          });
        }
      }
    }
    if (subMax) {
      maxScores[subId] = subMax;
    }
  }

  return {
    visibility,
    maxScores,
    colLabels,
    customColumns: Array.from(customColsMap.values())
  };
}

/**
 * Gets effective visibility for a specific subject
 */
export function getSubjectVisibility(visibilityState, subId) {
  if (!visibilityState) return { ...DEFAULT_VISIBILITY };
  const globalVis = visibilityState.global || {};
  const subVis = subId ? (visibilityState[subId] || {}) : {};
  return {
    ...DEFAULT_VISIBILITY,
    ...globalVis,
    ...subVis
  };
}

/**
 * Gets effective max scores for a specific subject
 */
export function getSubjectMaxScores(maxScoresState, subId) {
  if (!maxScoresState) return { ...DEFAULT_MAX_SCORES };
  const globalMax = maxScoresState.global || {};
  const subMax = subId ? (maxScoresState[subId] || {}) : {};
  return {
    ...DEFAULT_MAX_SCORES,
    ...globalMax,
    ...subMax
  };
}

/**
 * Safely updates subject configuration (visibility, maxScores, customColumns)
 * without deleting other tags (like dates, section TAs, etc.)
 */
export async function saveSubjectGradeConfig(supabase, subjectId, options = {}) {
  const {
    visibility = null,
    maxScores = null,
    customColumns = null,
    colLabels = null,
    sessionToken = null
  } = options;

  if (!subjectId || subjectId === 'global') {
    throw new Error('Specific subject ID required for isolated grade configuration');
  }

  // 1. Fetch current subject record
  const { data: targetSub, error: fetchErr } = await supabase
    .from('subjects')
    .select('id, excluded_students')
    .eq('id', subjectId)
    .single();

  if (fetchErr || !targetSub) {
    throw new Error(fetchErr?.message || 'Subject not found');
  }

  const existing = Array.isArray(targetSub.excluded_students) ? targetSub.excluded_students : [];

  // 2. Remove old occurrences of configs being updated
  const cleanList = existing.filter(x => {
    if (typeof x !== 'string') return true;
    if (visibility !== null && (x.startsWith('CONFIG_VIS_SUB:') || x.startsWith('CONFIG_SUB:'))) return false;
    if (maxScores !== null && x.startsWith('CONFIG_MAX_SCORES:')) return false;
    if (customColumns !== null && x.startsWith('CONFIG_CUSTOM_COLS:')) return false;
    if (colLabels !== null && x.startsWith('CONFIG_COL_LABELS:')) return false;
    return true;
  });

  // 3. Append updated config strings
  if (visibility !== null) {
    cleanList.push('CONFIG_VIS_SUB:' + JSON.stringify({ [subjectId]: visibility }));
  }
  if (maxScores !== null) {
    cleanList.push('CONFIG_MAX_SCORES:' + JSON.stringify({ [subjectId]: maxScores }));
  }
  if (customColumns !== null) {
    cleanList.push('CONFIG_CUSTOM_COLS:' + JSON.stringify(customColumns));
  }
  if (colLabels !== null) {
    cleanList.push('CONFIG_COL_LABELS:' + JSON.stringify(colLabels));
  }

  // 4. Update database - try RPC first (bypasses RLS under SECDEF), fallback to direct update
  const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('gradely_session_token') : null);
  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('save_subject_grade_config', {
      p_subject_id: subjectId,
      p_excluded_students: cleanList,
      p_session_token: token
    });
    if (!rpcErr) {
      return cleanList;
    }
  } catch (_) {}

  const { error: updateErr } = await supabase
    .from('subjects')
    .update({ excluded_students: cleanList })
    .eq('id', subjectId);

  if (updateErr) {
    throw updateErr;
  }

  return cleanList;
}

export const WITHHOLD_GRADE_PREFIX = 'WITHHOLD_GRADE:';

/**
 * Formats a grade or total score cleanly:
 * - Removes IEEE-754 floating-point artifacts (e.g. 0.5 + 3.6 -> 4.1)
 * - Truncates (WITHOUT rounding) to at most 2 decimal places (e.g. 4.1111111 -> 4.11, 4.119 -> 4.11)
 * - Strips unnecessary trailing zeros (e.g. 5.00 -> 5, 4.50 -> 4.5)
 */
export function formatGradeNumber(val) {
  if (val === null || val === undefined || val === '') return '';
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (!Number.isFinite(num)) return '';
  const clean = Number(num.toPrecision(12));
  const str = String(clean);
  if (!str.includes('.')) return str;
  const [intPart, decPart] = str.split('.');
  const truncatedDec = decPart.slice(0, 2).replace(/0+$/, '');
  return truncatedDec ? `${intPart}.${truncatedDec}` : intPart;
}

/**
 * Returns a Set of normalized (lowercase, trimmed) student user_ids whose grades
 * are currently withheld ("تم حجب النتيجة") in the given subject.
 */
export function getWithheldStudentsSet(subject) {
  const set = new Set();
  if (!subject || !Array.isArray(subject.excluded_students)) return set;
  for (const item of subject.excluded_students) {
    if (typeof item === 'string' && item.startsWith(WITHHOLD_GRADE_PREFIX)) {
      const uid = item.slice(WITHHOLD_GRADE_PREFIX.length).trim().toLowerCase();
      if (uid) set.add(uid);
    }
  }
  return set;
}

/**
 * Checks whether a specific student's grades are withheld in a given subject.
 */
export function isStudentGradeWithheld(subject, studentUserId) {
  if (!subject || !studentUserId) return false;
  const normId = String(studentUserId).trim().toLowerCase();
  return getWithheldStudentsSet(subject).has(normId);
}

/**
 * Toggles the "تم حجب النتيجة" (withhold result) flag for a specific student in a subject.
 * Preserves all existing grades, Excel imports, visibility configs, and week metadata.
 */
export async function toggleStudentGradeWithhold({
  supabase,
  subjectId,
  studentUserId,
  shouldWithhold,
  sessionToken = null
}) {
  if (!subjectId || !studentUserId) {
    throw new Error('Missing subjectId or studentUserId');
  }

  const normId = String(studentUserId).trim().toLowerCase();
  const tag = `${WITHHOLD_GRADE_PREFIX}${normId}`;

  const { data: targetSub, error: fetchErr } = await supabase
    .from('subjects')
    .select('id, excluded_students')
    .eq('id', subjectId)
    .single();

  if (fetchErr || !targetSub) {
    throw new Error(fetchErr?.message || 'Subject not found');
  }

  const existing = Array.isArray(targetSub.excluded_students) ? targetSub.excluded_students : [];
  const cleanList = existing.filter(item => {
    if (typeof item !== 'string') return true;
    if (item.startsWith(WITHHOLD_GRADE_PREFIX)) {
      const uid = item.slice(WITHHOLD_GRADE_PREFIX.length).trim().toLowerCase();
      return uid !== normId;
    }
    return true;
  });

  if (shouldWithhold) {
    cleanList.push(tag);
  }

  const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('gradely_session_token') : null);
  try {
    const { error: rpcErr } = await supabase.rpc('save_subject_grade_config', {
      p_subject_id: subjectId,
      p_excluded_students: cleanList,
      p_session_token: token
    });
    if (!rpcErr) {
      return cleanList;
    }
  } catch (_) {}

  const { error: updateErr } = await supabase
    .from('subjects')
    .update({ excluded_students: cleanList })
    .eq('id', subjectId);

  if (updateErr) {
    throw updateErr;
  }

  return cleanList;
}

import ExcelJS from 'exceljs';

// Excel Security Limits
export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ROWS = 10000;

// Formula Injection Protection: Neutralize dangerous leading characters (=, +, -, @, |)
export const sanitizeCell = (val) => {
  if (typeof val === 'string' && /^[=+\-@|]/.test(val.trim())) {
    return "'" + val;
  }
  return val;
};

// Helper: extract raw or rich text from any ExcelJS cell
const extractCellValue = (cell) => {
  if (cell === null || cell === undefined) return '';
  let val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val.result !== undefined && val.result !== null) return String(val.result).trim();
    if (val.text !== undefined && val.text !== null) return String(val.text).trim();
    if (Array.isArray(val.richText)) {
      return val.richText.map(t => t.text || '').join('').trim();
    }
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    return String(val).trim();
  }
  return String(val).trim();
};

/**
 * Parses an uploaded .xlsx or .xls file into an array of row objects using ExcelJS.
 * Features smart multi-sheet scanning and automated header row auto-detection.
 */
export async function parseExcelFile(file) {
  if (!file) throw new Error('No file provided');

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('حجم الملف كبير جداً (الحد الأقصى 5 ميجابايت).');
  }

  const arrayBuffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);

  const activeWorksheets = (workbook.worksheets || []).filter(ws => ws && ws.rowCount > 0);
  if (activeWorksheets.length === 0) {
    return [];
  }

  const allData = [];
  const headerKeywords = [
    'id', 'name', 'اسم', 'كود', 'رقم', 'مادة', 'subject', 'course', 'مقرر', 
    'فرقة', 'year', 'level', 'سكشن', 'sec', 'group', 'مجموعة', 'ta', 'معيد', 'مشرف', 'جلوس'
  ];

  for (const worksheet of activeWorksheets) {
    let headerRowIdx = 1;
    let maxHeaderScore = 0;
    let detectedHeaders = {};

    // Scan first 12 rows to find true header row
    const scanLimit = Math.min(12, worksheet.rowCount);
    for (let r = 1; r <= scanLimit; r++) {
      const row = worksheet.getRow(r);
      let score = 0;
      let cellCount = 0;
      const rowHeaders = {};

      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const strVal = extractCellValue(cell);
        if (strVal) {
          cellCount++;
          rowHeaders[colNumber] = strVal;
          const lowerVal = strVal.toLowerCase();
          if (headerKeywords.some(k => lowerVal.includes(k))) {
            score += 3;
          } else {
            score += 1;
          }
        }
      });

      if (cellCount >= 2 && score > maxHeaderScore) {
        maxHeaderScore = score;
        headerRowIdx = r;
        detectedHeaders = rowHeaders;
      }
    }

    // Fallback: if no scored header row found, use row 1
    if (Object.keys(detectedHeaders).length === 0) {
      const row1 = worksheet.getRow(1);
      row1.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const strVal = extractCellValue(cell);
        if (strVal) detectedHeaders[colNumber] = strVal;
      });
      headerRowIdx = 1;
    }

    // Parse data rows starting after headerRowIdx
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowIdx) return;

      let hasValue = false;
      const rowObj = {};

      Object.entries(detectedHeaders).forEach(([colNumberStr, headerName]) => {
        const colNumber = parseInt(colNumberStr, 10);
        const cell = row.getCell(colNumber);
        const val = extractCellValue(cell);

        if (val !== '') {
          hasValue = true;
          rowObj[headerName] = val;
        } else {
          rowObj[headerName] = '';
        }
      });

      if (hasValue) {
        allData.push(rowObj);
      }
    });
  }

  return allData;
}

/**
 * Exports an array of row objects to a single-sheet .xlsx file.
 */
/**
 * Formats a value for ExcelJS so numeric values (IDs, grades, serial numbers, totals)
 * are stored as real Excel Numbers instead of Text (no green triangle warning),
 * while preserving leading-zero strings (e.g. phone numbers) and sanitizing formulas.
 */
function formatExcelCellValue(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    return isNaN(val) ? '' : val;
  }
  const str = String(val).trim();
  if (str === '') return '';
  // Convert pure numeric strings (without leading zeros like "010...") to real Excel numbers
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num) && Math.abs(num) <= Number.MAX_SAFE_INTEGER) {
      return num;
    }
  }
  return sanitizeCell(String(val));
}

export function getExcelColLetter(colNum) {
  let letter = '';
  let n = colNum;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

/**
 * Populates an ExcelJS worksheet with professional RTL styling:
 * - Frozen dark-navy header row with bold white text
 * - Alternating zebra row colors (#FFFFFF / #F1F5F9) for zero row confusion
 * - Crisp slate borders around every cell
 * - Smart auto-fitted column widths so no Arabic/English text is cut off
 * - Support for live Excel formulas ({ formula, result, numFmt }) and real Numbers
 */
function populateStyledWorksheet(worksheet, data) {
  if (!data || data.length === 0) return;

  worksheet.views = [{ rightToLeft: false, state: 'frozen', ySplit: 1 }];

  const colKeys = Object.keys(data[0]);
  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
    bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
    left: { style: 'thin', color: { argb: 'FF94A3B8' } },
    right: { style: 'thin', color: { argb: 'FF94A3B8' } }
  };
  const headerBorder = {
    top: { style: 'thin', color: { argb: 'FF0F172A' } },
    bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
    left: { style: 'thin', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF334155' } }
  };

  // Compute smart auto-fit width per column
  worksheet.columns = colKeys.map(key => {
    let maxLen = String(key).length;
    for (let i = 0; i < data.length; i++) {
      const raw = data[i][key];
      const displayVal = (raw && typeof raw === 'object' && 'result' in raw) ? raw.result : raw;
      const len = displayVal === null || displayVal === undefined ? 0 : String(displayVal).length;
      if (len > maxLen) maxLen = len;
    }
    const isNameCol = /name|الاسم|اسم الطالب/i.test(key);
    const width = Math.min(Math.max(maxLen + (isNameCol ? 6 : 4), isNameCol ? 26 : 11), 40);
    return { header: key, key, width };
  });

  // Style Header Row (Row 1)
  const headerRow = worksheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = headerBorder;
  });

  // Populate & Style Data Rows with Zebra Striping + Crisp Borders
  data.forEach((item, idx) => {
    const rowValues = {};
    const numFmtByKey = {};
    colKeys.forEach(key => {
      const raw = item[key];
      if (raw && typeof raw === 'object' && typeof raw.formula === 'string') {
        rowValues[key] = { formula: raw.formula, result: raw.result };
        if (raw.numFmt) numFmtByKey[key] = raw.numFmt;
      } else {
        rowValues[key] = formatExcelCellValue(raw);
      }
    });

    const addedRow = worksheet.addRow(rowValues);
    addedRow.height = 22;

    const isZebra = idx % 2 === 1;
    const rowBgArgb = isZebra ? 'FFDBEAFE' : 'FFFFFFFF';

    colKeys.forEach((key, cIdx) => {
      const cell = addedRow.getCell(cIdx + 1);
      if (!cell) return;
      const isNameCol = /name|الاسم|اسم الطالب/i.test(key);
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBgArgb } };
      cell.alignment = {
        horizontal: isNameCol ? 'left' : 'center',
        vertical: 'middle'
      };
      cell.border = thinBorder;
      if (numFmtByKey[key]) {
        cell.numFmt = numFmtByKey[key];
      }
    });
  });
}

export async function exportExcelFile(data, fileName) {
  if (!data || data.length === 0) return;

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sheet1');
  populateStyledWorksheet(worksheet, data);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const safeFileName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
}

/**
 * Exports multiple datasets into separate tabs/sheets in a single comprehensive .xlsx workbook.
 */
export async function exportMultiSheetExcelFile(sheets, fileName) {
  if (!sheets || sheets.length === 0) return;

  const workbook = new ExcelJS.Workbook();

  sheets.forEach(({ name, data }) => {
    const sheetName = name.slice(0, 31).replace(/[*?:/\\[\]]/g, '_');
    const worksheet = workbook.addWorksheet(sheetName);
    if (data && data.length > 0) {
      populateStyledWorksheet(worksheet, data);
    } else {
      worksheet.addRow(['لا توجد بيانات مسجلة']);
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const safeFileName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
}

/**
 * Generates Base64 encoded string of a multi-sheet .xlsx workbook for emailing and webhooks.
 */
export async function generateMultiSheetExcelBase64(sheets) {
  if (!sheets || sheets.length === 0) return '';

  const workbook = new ExcelJS.Workbook();

  sheets.forEach(({ name, data }) => {
    const sheetName = name.slice(0, 31).replace(/[*?:/\\[\]]/g, '_');
    const worksheet = workbook.addWorksheet(sheetName);

    if (data && data.length > 0) {
      const colKeys = Object.keys(data[0]);
      worksheet.columns = colKeys.map(key => ({
        header: key,
        key: key,
        width: Math.max(key.length + 5, 15)
      }));

      worksheet.getRow(1).font = { bold: true };

      data.forEach(item => {
        const rowValues = {};
        colKeys.forEach(key => {
          const val = item[key];
          const strVal = val === null || val === undefined ? '' : String(val);
          rowValues[key] = sanitizeCell(strVal);
        });
        worksheet.addRow(rowValues);
      });
    } else {
      worksheet.addRow(['لا توجد بيانات مسجلة']);
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}


/**
 * Normalizes a section identifier to standard form: 'S1', 'S2', 'S3', etc.
 */
const normalizeSection = (sec) => {
  if (!sec) return 'S1';
  const s = sec.toString().trim().toUpperCase().replace(/\s+/g, '');
  const match = s.match(/(\d+)/);
  if (match) return 'S' + parseInt(match[1], 10);
  return 'S1';
};

/**
 * Resolves a student's actual section for a specific subject with deep resiliency:
 * 1. Checks explicit subject tags in subject.excluded_students (e.g. STU_SEC_<id>:<sec>)
 * 2. Checks student's assigned_subjects (matches subject ID, full name, or normalized name)
 * 3. Falls back to student's base section
 */
export const resolveStudentSubSection = (student, subOrId, allSubjects = []) => {
  if (!student) return 'S1';

  let targetId = typeof subOrId === 'object' && subOrId !== null ? subOrId.id : (subOrId ? String(subOrId).trim() : '');
  let targetName = typeof subOrId === 'object' && subOrId !== null ? subOrId.name : '';

  // If subOrId was just an ID or name, find the subject in allSubjects if available
  if (Array.isArray(allSubjects) && allSubjects.length > 0) {
    const found = allSubjects.find(s => s && (s.id === targetId || s.name === targetId || s.id === subOrId || s.name === subOrId));
    if (found) {
      targetId = found.id;
      targetName = found.name;
    }
  }

  // 1. Check subject.excluded_students for explicit student-specific section tag
  // e.g. STU_SEC_<userId>:<sec>
  const targetSubObj = typeof subOrId === 'object' && subOrId !== null ? subOrId : (Array.isArray(allSubjects) ? allSubjects.find(s => s && s.id === targetId) : null);
  if (targetSubObj && Array.isArray(targetSubObj.excluded_students)) {
    const stuTag = targetSubObj.excluded_students.find(t => typeof t === 'string' && t.startsWith(`STU_SEC_${student.user_id}:`));
    if (stuTag) {
      return normalizeSection(stuTag.split(':')[1]);
    }
  }

  // 2. Check student.assigned_subjects
  if (Array.isArray(student.assigned_subjects) && (targetId || targetName)) {
    const normTargetName = targetName ? normalizeSubjectNameForMatch(targetName) : '';
    const normTargetId = targetId ? targetId.toLowerCase().trim() : '';

    for (const entry of student.assigned_subjects) {
      if (typeof entry !== 'string' || entry.startsWith('GROUP:') || entry.includes(':GROUP:')) continue;
      const parts = entry.split(':');
      if (parts.length >= 2) {
        const entrySub = parts[0].trim();
        const entrySec = parts[1].trim();

        // Exact ID match
        if (normTargetId && entrySub.toLowerCase() === normTargetId) {
          return normalizeSection(entrySec);
        }
        // Exact Name match
        if (targetName && entrySub.toLowerCase() === targetName.toLowerCase()) {
          return normalizeSection(entrySec);
        }
        // Normalized Name match
        if (normTargetName && normalizeSubjectNameForMatch(entrySub) === normTargetName) {
          return normalizeSection(entrySec);
        }
      }
    }
  }

  // 3. Fallback to student base section
  return normalizeSection(student.section || 'S1');
};

/**
 * Resolves a student's lecture group (Group A, Group B) based strictly on section in the given subject.
 * Rule:
 * Section 1 and Section 2 => Group A
 * Section 3 and Section 4 => Group B
 */
export const getStudentLectureGroup = (student, subOrId = null, allSubjects = []) => {
  if (!student) return 'A';

  let targetId = typeof subOrId === 'object' && subOrId !== null ? subOrId.id : (subOrId ? String(subOrId).trim() : '');
  let targetName = typeof subOrId === 'object' && subOrId !== null ? subOrId.name : '';

  if (Array.isArray(allSubjects) && allSubjects.length > 0) {
    const found = allSubjects.find(s => s && (s.id === targetId || s.name === targetId || s.id === subOrId || s.name === subOrId));
    if (found) {
      targetId = found.id;
      targetName = found.name;
    }
  }

  // 1. Explicit group override in subject metadata: STU_GRP_<userId>:<A|B>
  const targetSubObj = typeof subOrId === 'object' && subOrId !== null ? subOrId : (Array.isArray(allSubjects) ? allSubjects.find(s => s && s.id === targetId) : null);
  if (targetSubObj && Array.isArray(targetSubObj.excluded_students)) {
    const grpTag = targetSubObj.excluded_students.find(t => typeof t === 'string' && t.startsWith(`STU_GRP_${student.user_id}:`));
    if (grpTag) {
      const g = grpTag.split(':')[1]?.trim()?.toUpperCase();
      if (g === 'A' || g === 'B') return g;
    }
  }

  // 2. Explicit group override for this subject in student.assigned_subjects:
  // e.g., '<subId>:GROUP:A', '<subName>:GROUP:B'
  if (Array.isArray(student.assigned_subjects) && (targetId || targetName)) {
    const normTargetName = targetName ? normalizeSubjectNameForMatch(targetName) : '';
    for (const entry of student.assigned_subjects) {
      if (typeof entry !== 'string' || !entry.includes(':GROUP:')) continue;
      const parts = entry.split(':GROUP:');
      if (parts.length === 2) {
        const entrySub = parts[0].trim();
        const g = parts[1].trim().toUpperCase();
        if (g === 'A' || g === 'B') {
          if (targetId && entrySub.toLowerCase() === targetId.toLowerCase()) return g;
          if (targetName && entrySub.toLowerCase() === targetName.toLowerCase()) return g;
          if (normTargetName && normalizeSubjectNameForMatch(entrySub) === normTargetName) return g;
        }
      }
    }
  }

  // 3. Resolve section for this specific subject first
  const sec = resolveStudentSubSection(student, subOrId, allSubjects);

  // 4. Strict Academic Mapping based on resolved section:
  // S1 & S2 -> ALWAYS Group A
  // S3 & S4 -> ALWAYS Group B
  if (sec) {
    const cleanSec = sec.toString().trim().toUpperCase().replace(/\s+/g, '');
    const match = cleanSec.match(/(\d+)/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num === 1 || num === 2) return 'A';
      if (num === 3 || num === 4) return 'B';
      return (num % 2 === 1) ? 'A' : 'B';
    }
  }

  // 5. Fallback only if no section exists or no digits
  if (student.group && (student.group === 'A' || student.group === 'B')) {
    return student.group;
  }

  return 'A';
};

/**
 * Canonical unified student sorting standard across all of Gradely.
 * Guarantees 100% identical order between Attendance, Detailed Grades, Excel and PDF exports.
 * 
 * Order of priority:
 * 1. If groupByLecture=true: Group A first, then Group B
 * 2. Section in ascending order (S1, S2, S3, S4...)
 * 3. Academic ID in natural numerical ascending order (e.g. 2301120 < 2400070)
 * 4. Name alphabetically (Arabic locale)
 */
export const sortStudentsStandard = (students, subOrId = null, allSubjects = [], { groupByLecture = false } = {}) => {
  if (!Array.isArray(students)) return [];
  return [...students].sort((a, b) => {
    // 1. Group comparison for lectures
    if (groupByLecture) {
      const grpA = getStudentLectureGroup(a, subOrId, allSubjects);
      const grpB = getStudentLectureGroup(b, subOrId, allSubjects);
      const grpCmp = grpA.localeCompare(grpB, undefined, { numeric: true });
      if (grpCmp !== 0) return grpCmp;
    }

    // 2. Section comparison
    const secA = resolveStudentSubSection(a, subOrId, allSubjects);
    const secB = resolveStudentSubSection(b, subOrId, allSubjects);
    const secCmp = secA.localeCompare(secB, undefined, { numeric: true });
    if (secCmp !== 0) return secCmp;

    // 3. Academic ID numerical comparison
    const idA = String(a.user_id || '').trim();
    const idB = String(b.user_id || '').trim();
    const idCmp = idA.localeCompare(idB, undefined, { numeric: true });
    if (idCmp !== 0) return idCmp;

    // 4. Name comparison (Arabic collation)
    return String(a.name || '').localeCompare(String(b.name || ''), 'ar');
  });
};

/**
 * Generates an Excel template (.xlsx) for attendance recording (Section or Lecture).
 */
export async function exportAttendanceTemplateExcel(students, subjectName, totalWeeks = 12, attendanceType = 'section', selectedGroup = 'all') {
  const workbook = new ExcelJS.Workbook();
  const isLecture = attendanceType === 'lecture';
  const sheetName = isLecture ? 'غياب المحاضرات' : 'غياب السكاشن';
  const worksheet = workbook.addWorksheet(sheetName);

  // Title Row
  worksheet.mergeCells('A1', 'G1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = isLecture 
    ? `نموذج رصد غياب محاضرات مادة: ${subjectName} ${selectedGroup !== 'all' ? `(مجموعة ${selectedGroup})` : '(كافة المجموعات)'}`
    : `نموذج رصد غياب سكاشن مادة: ${subjectName}`;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isLecture ? 'FF0D9488' : 'FF4F46E5' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // Subtitle / Instruction Row
  worksheet.mergeCells('A2', 'G2');
  const instCell = worksheet.getCell('A2');
  instCell.value = 'اكتب (1) حاضر، (0) غايب، (2) تأخير، (E) عذر في خانات الأسابيع';
  instCell.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  instCell.alignment = { horizontal: 'center' };

  // Header Row (Row 3)
  const headers = ['No.', 'Section', 'Group', 'ID', 'Name'];
  for (let w = 1; w <= totalWeeks; w++) {
    headers.push(isLecture ? `Lecture ${w}` : `Section ${w}`);
  }

  const headerRow = worksheet.getRow(3);
  headerRow.values = headers;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isLecture ? 'FF115E59' : 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // Populate Student Rows (strictly sorted by canonical standard)
  const sortedStudents = sortStudentsStandard(students, subjectName, [], { groupByLecture: isLecture });
  sortedStudents.forEach((stu, idx) => {
    const grp = getStudentLectureGroup(stu, subjectName);
    const sec = resolveStudentSubSection(stu, subjectName);
    const rowValues = [
      idx + 1, 
      sanitizeCell(sec || 'S1'), 
      sanitizeCell(`Group ${grp}`), 
      sanitizeCell(stu.user_id), 
      sanitizeCell(stu.name)
    ];
    for (let w = 1; w <= totalWeeks; w++) {
      rowValues.push('');
    }
    const row = worksheet.addRow(rowValues);
    row.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  worksheet.columns.forEach((col, colIdx) => {
    if (colIdx === 3 || colIdx === 4) col.width = 18;
    else if (colIdx === 0) col.width = 8;
    else col.width = 13;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const prefix = isLecture ? 'محاضرات' : 'سكاشن';
  a.download = `${prefix}_${subjectName.replace(/\s+/g, '_')}_نموذج.xlsx`;
  a.click();
  window.URL.revokeObjectURL(url);
}

/**
 * Normalizes subject names for fuzzy comparison and auto-matching.
 */
export const normalizeSubjectNameForMatch = (name) => {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[-_–—/\\(),.:;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Smart matcher: matches an Excel sheet name to a platform Subject object.
 * Supports exact names, course codes, standard abbreviations (OOP, CG, CNT, DS, DB...),
 * and localized variations (e.g. 'Math 0' <-> 'Mathematics - 0', 'Graphics' <-> 'Computer Graphics').
 */
export const matchSheetToSubject = (sheetName, subjects = []) => {
  if (!sheetName || !Array.isArray(subjects) || subjects.length === 0) return null;
  const rawSheet = String(sheetName).trim();
  const cleanSheet = normalizeSubjectNameForMatch(rawSheet);
  const compactSheet = cleanSheet.replace(/\s+/g, '');

  // 1. Direct exact match (name or code)
  for (const sub of subjects) {
    if (!sub) continue;
    const subName = String(sub.name || '').trim();
    const subCode = String(sub.code || '').trim();
    if (subName.toLowerCase() === rawSheet.toLowerCase()) return sub;
    if (subCode && subCode.toLowerCase() === rawSheet.toLowerCase()) return sub;
  }

  // 2. Normalized match (without symbols/accents)
  for (const sub of subjects) {
    if (!sub) continue;
    const cleanSub = normalizeSubjectNameForMatch(sub.name);
    const compactSub = cleanSub.replace(/\s+/g, '');
    if (cleanSub === cleanSheet || compactSub === compactSheet) return sub;
  }

  // 3. Known subject aliases & abbreviations
  const aliases = [
    { keys: ['math 0', 'math0', 'mathematics 0', 'رياضة 0'], subMatches: ['mathematics - 0', 'mathematics 0', 'math 0'] },
    { keys: ['math 3', 'math3', 'mathematics 3', 'رياضة 3'], subMatches: ['mathematics 3', 'math 3'] },
    { keys: ['math 1', 'math1', 'mathematics 1', 'رياضة 1'], subMatches: ['mathematics 1', 'math 1'] },
    { keys: ['math 2', 'math2', 'mathematics 2', 'رياضة 2'], subMatches: ['mathematics 2', 'math 2'] },
    { keys: ['cg', 'computer graphics', 'graphics', 'رسم بالحاسب', 'جرافيكس'], subMatches: ['computer graphics', 'graphics'] },
    { keys: ['oop', 'object oriented', 'برمجة كائنية'], subMatches: ['object oriented programming', 'oop'] },
    { keys: ['cnt', 'computer networks', 'networks', 'شبكات'], subMatches: ['computer networks', 'networks', 'cnt'] },
    { keys: ['db', 'database', 'قواعد بيانات'], subMatches: ['database systems', 'database', 'db'] },
    { keys: ['ds', 'data structures', 'هياكل بيانات'], subMatches: ['data structures', 'ds'] },
    { keys: ['os', 'operating systems', 'نظم تشغيل'], subMatches: ['operating systems', 'os'] },
    { keys: ['ai', 'artificial intelligence', 'ذكاء اصطناعي'], subMatches: ['artificial intelligence', 'ai'] },
    { keys: ['logic', 'digital logic', 'لوجيك', 'منطق رقمي'], subMatches: ['digital logic design', 'logic'] },
  ];

  for (const alias of aliases) {
    const sheetMatchesAlias = alias.keys.some(k => cleanSheet.includes(k) || compactSheet.includes(k.replace(/\s+/g, '')));
    if (sheetMatchesAlias) {
      const foundSub = subjects.find(s => {
        const cleanS = normalizeSubjectNameForMatch(s.name);
        return alias.subMatches.some(m => cleanS.includes(m));
      });
      if (foundSub) return foundSub;
    }
  }

  // 4. Substring & digit-aligned inclusion match
  for (const sub of subjects) {
    if (!sub) continue;
    const cleanSub = normalizeSubjectNameForMatch(sub.name);
    const sheetDigits = rawSheet.match(/\d+/g);
    const subDigits = (sub.name || '').match(/\d+/g);
    const digitsMatch = (!sheetDigits && !subDigits) || 
      (sheetDigits && subDigits && sheetDigits.join('') === subDigits.join(''));

    if (digitsMatch) {
      if (cleanSub.includes(cleanSheet) || cleanSheet.includes(cleanSub)) return sub;
    }
  }

  return null;
};

/**
 * Parses attendance records from an uploaded Excel file.
 * Supports multi-sheet workbooks (e.g. one sheet per subject: Math 0, OOP, Computer Graphics...).
 * Employs deep auto-detection for ID columns, names, and week status columns.
 */
export async function parseAttendanceExcelFile(file) {
  if (!file) throw new Error('No file provided');
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('حجم الملف كبير جداً (الحد الأقصى 5 ميجابايت).');
  }

  const arrayBuffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);

  const activeWorksheets = (workbook.worksheets || []).filter(ws => ws && ws.rowCount > 0);
  if (activeWorksheets.length === 0) {
    const emptyRes = [];
    emptyRes.sheets = [];
    return emptyRes;
  }

  const cleanVal = (val) => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') {
      if (val.result !== undefined && val.result !== null) return String(val.result).trim().replace(/\.0+$/, '');
      if (val.text !== undefined && val.text !== null) return String(val.text).trim().replace(/\.0+$/, '');
      if (Array.isArray(val.richText)) {
        return val.richText.map(t => t.text || '').join('').trim().replace(/\.0+$/, '');
      }
      if (val instanceof Date) return val.toISOString().slice(0, 10);
      return String(val).trim().replace(/\.0+$/, '');
    }
    return String(val).trim().replace(/\.0+$/, '');
  };

  const parsedSheets = [];

  for (let sIdx = 0; sIdx < activeWorksheets.length; sIdx++) {
    const worksheet = activeWorksheets[sIdx];
    const sheetName = worksheet.name || `Sheet${sIdx + 1}`;

    // Scan first 15 rows to find the best header row
    let headerRowIdx = 1;
    let bestHeaderScore = -1;
    let detectedColMap = {};

    const scanLimit = Math.min(15, worksheet.rowCount);
    for (let r = 1; r <= scanLimit; r++) {
      const row = worksheet.getRow(r);
      let score = 0;
      let tempColMap = {};
      let hasIdKeyword = false;
      let hasWeekKeyword = false;
      let hasNameKeyword = false;

      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const strVal = cleanVal(cell.value).toLowerCase();
        if (!strVal) return;
        tempColMap[colNumber] = cleanVal(cell.value);

        if (strVal === 'id' || strVal === 'no.' || strVal === 'كود' || strVal === 'رقم' || 
            strVal.includes('الرقم الأكاديمي') || strVal.includes('كود الطالب') || 
            strVal.includes('رقم الطالب') || strVal.includes('رقم الجلوس') || 
            strVal.includes('student id') || strVal.includes('academic id')) {
          score += 15;
          hasIdKeyword = true;
        } else if (strVal.includes('name') || strVal.includes('الاسم') || strVal.includes('اسم الطالب')) {
          score += 8;
          hasNameKeyword = true;
        } else if (strVal.includes('section') || strVal.includes('السكشن') || strVal.includes('sec')) {
          score += 5;
        } else if (strVal.includes('group') || strVal.includes('المجموعة') || strVal.includes('الجروب')) {
          score += 4;
        }

        const match = strVal.match(/(\d+)/);
        if (match && (
          strVal.includes('sec') || strVal.includes('week') || strVal.includes('lec') || 
          strVal.includes('محاضرة') || strVal.includes('أسبوع') || strVal.includes('سكشن') || 
          strVal.includes('w') || strVal.includes('s') || strVal.includes('l') || /^\d+$/.test(strVal)
        )) {
          score += 3;
          hasWeekKeyword = true;
        }
      });

      if (hasIdKeyword && (hasWeekKeyword || hasNameKeyword)) {
        score += 20;
      }

      if (score > bestHeaderScore && score >= 8) {
        bestHeaderScore = score;
        headerRowIdx = r;
        detectedColMap = tempColMap;
      }
    }

    // Fallback if no scored header found
    if (Object.keys(detectedColMap).length === 0) {
      headerRowIdx = 1;
      const row1 = worksheet.getRow(1);
      row1.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const val = cleanVal(cell.value);
        if (val) detectedColMap[colNumber] = val;
      });
    }

    let idColIdx = null;
    let nameColIdx = null;
    let sectionColIdx = null;
    let yearColIdx = null;
    let groupColIdx = null;
    let singleWeekColIdx = null;
    let singleStatusColIdx = null;
    const weekColMap = {};

    Object.keys(detectedColMap).forEach(colIdxStr => {
      const colNumber = parseInt(colIdxStr, 10);
      const header = detectedColMap[colNumber];
      const lower = header.toLowerCase();

      if (lower === 'id' || lower.includes('الرقم الأكاديمي') || lower.includes('رقم الجلوس') || 
          lower.includes('الكود') || lower.includes('كود الطالب') || lower.includes('رقم الطالب') ||
          lower.includes('student id') || lower.includes('academic id') || lower === 'no.') {
        idColIdx = colNumber;
      } else if (lower.includes('name') || lower.includes('الاسم') || lower.includes('اسم الطالب')) {
        nameColIdx = colNumber;
      } else if (lower === 'section' || lower === 'السكشن' || lower === 'sec' || lower.includes('سكشن')) {
        sectionColIdx = colNumber;
      } else if (lower === 'year' || lower === 'level' || lower === 'الفرقة' || lower === 'فرقة' || lower.includes('الفرقة')) {
        yearColIdx = colNumber;
      } else if (lower === 'group' || lower.includes('الجروب') || lower.includes('المجموعة') || lower.includes('مجموعة')) {
        groupColIdx = colNumber;
      } else if (lower === 'الأسبوع' || lower === 'اسبوع' || lower === 'أسبوع' || lower === 'week') {
        singleWeekColIdx = colNumber;
      } else if (lower === 'الحالة' || lower === 'الحاله' || lower === 'حالة الحضور' || lower === 'status' || lower === 'attendance') {
        singleStatusColIdx = colNumber;
      } else {
        const match = header.match(/(\d+)/);
        if (match && (
          lower.includes('sec') || lower.includes('week') || lower.includes('lec') || 
          lower.includes('محاضرة') || lower.includes('أسبوع') || lower.includes('سكشن') || 
          lower.includes('w') || lower.includes('s') || lower.includes('l') || /^\d+$/.test(header.trim())
        )) {
          const weekNum = parseInt(match[1], 10);
          if (weekNum >= 1 && weekNum <= 30) {
            weekColMap[colNumber] = weekNum;
          }
        }
      }
    });

    // Deep column fallback for ID: scan sample rows to detect student number column (>=4 digits)
    if (!idColIdx) {
      const colDigitCounts = {};
      const sampleLimit = Math.min(headerRowIdx + 12, worksheet.rowCount);
      for (let r = headerRowIdx + 1; r <= sampleLimit; r++) {
        const row = worksheet.getRow(r);
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const str = cleanVal(cell.value);
          if (/^\d{4,10}$/.test(str)) {
            colDigitCounts[colNumber] = (colDigitCounts[colNumber] || 0) + 1;
          }
        });
      }
      let maxDigitsCol = null;
      let maxCount = 0;
      Object.entries(colDigitCounts).forEach(([col, count]) => {
        if (count > maxCount) {
          maxCount = count;
          maxDigitsCol = parseInt(col, 10);
        }
      });
      if (maxDigitsCol) {
        idColIdx = maxDigitsCol;
      } else {
        idColIdx = 2; // Default to Column B
      }
    }

    if (!nameColIdx) {
      nameColIdx = idColIdx === 2 ? 3 : (idColIdx === 1 ? 2 : 1);
    }

    const parseAttendanceStatusToken = (rawCellVal) => {
      const strVal = cleanVal(rawCellVal).toLowerCase();
      if (!strVal) return null;
      if (strVal === '1' || strVal === '1.0' || strVal === 'حاضر' || strVal.includes('حاضر') || strVal === 'present' || strVal === 'p' || strVal === 'ح' || strVal === 'true' || strVal === 'yes' || strVal === '✓' || strVal === '✔') {
        return 'present';
      }
      if (strVal === '0' || strVal === '0.0' || strVal === 'غائب' || strVal.includes('غائب') || strVal === 'absent' || strVal === 'a' || strVal === 'غ' || strVal === 'false' || strVal === 'no' || strVal === '✗' || strVal === '❌') {
        return 'absent';
      }
      if (strVal === '2' || strVal === '2.0' || strVal === 'تأخير' || strVal.includes('تأخير') || strVal === 'late' || strVal === 'l' || strVal === 'ت') {
        return 'late';
      }
      if (strVal === 'e' || strVal === 'عذر' || strVal.includes('عذر') || strVal === 'excused' || strVal === 'ع' || strVal === 'ex') {
        return 'excused';
      }
      return null;
    };

    const fileNameWeekMatch = (file?.name || '').match(/week\s*(\d+)|w(\d+)/i);
    const fallbackFileWeek = fileNameWeekMatch ? parseInt(fileNameWeekMatch[1] || fileNameWeekMatch[2], 10) : null;
    const detectedWeeksSet = new Set(Object.values(weekColMap));

    const sheetRecords = [];

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowIdx) return;

      const studentId = cleanVal(idColIdx ? row.getCell(idColIdx).value : null);
      const studentName = cleanVal(nameColIdx ? row.getCell(nameColIdx).value : null);
      const section = cleanVal(sectionColIdx ? row.getCell(sectionColIdx).value : null);
      let group = cleanVal(groupColIdx ? row.getCell(groupColIdx).value : null);
      if (group) {
        group = group.toUpperCase().replace('GROUP', '').replace('مجموعة', '').replace('جروب', '').trim();
      }

      // Ignore summary, total or completely empty rows
      if (!studentId && !studentName) return;
      if (studentId.toLowerCase().includes('total') || studentId.toLowerCase().includes('اجمالي') || studentName.includes('المجموع')) return;

      const weekStatuses = {};

      Object.keys(weekColMap).forEach(colIdxStr => {
        const colNumber = parseInt(colIdxStr, 10);
        const weekNum = weekColMap[colNumber];
        const parsedSt = parseAttendanceStatusToken(row.getCell(colNumber).value);
        if (parsedSt) {
          weekStatuses[weekNum] = parsedSt;
        }
      });

      // Support single-week exported Gradely format ("الأسبوع" + "الحالة" columns)
      if (Object.keys(weekColMap).length === 0 && singleStatusColIdx) {
        const parsedSt = parseAttendanceStatusToken(row.getCell(singleStatusColIdx).value);
        let rowWeekNum = fallbackFileWeek || 1;
        if (singleWeekColIdx) {
          const wText = cleanVal(row.getCell(singleWeekColIdx).value);
          const m = wText.match(/(\d+)/);
          if (m) rowWeekNum = parseInt(m[1], 10);
        }
        if (rowWeekNum >= 1 && rowWeekNum <= 30) {
          detectedWeeksSet.add(rowWeekNum);
          if (parsedSt) {
            weekStatuses[rowWeekNum] = parsedSt;
          }
        }
      }

      sheetRecords.push({
        studentId,
        studentName,
        section,
        group,
        weekStatuses,
        sheetName
      });
    });

    if (sheetRecords.length > 0) {
      parsedSheets.push({
        sheetIndex: sIdx,
        sheetName,
        headerRow: headerRowIdx,
        idCol: idColIdx,
        nameCol: nameColIdx,
        weeksDetected: Array.from(detectedWeeksSet).sort((a, b) => a - b),
        records: sheetRecords
      });
    }
  }

  // Create flat records array with .sheets attached for full backwards compatibility
  const flatRecords = parsedSheets.flatMap(s => s.records);
  flatRecords.sheets = parsedSheets;
  return flatRecords;
}

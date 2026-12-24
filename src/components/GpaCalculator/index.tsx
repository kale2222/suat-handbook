import React, {useMemo, useRef, useState} from 'react';
import styles from './styles.module.css';

type GradeOption = {
  value: string;
  label: string;
  point: number | null;
};

const GRADE_OPTIONS: readonly GradeOption[] = [
  {value: 'A+', label: 'A+ (4.3)', point: 4.3},
  {value: 'A', label: 'A (4.0)', point: 4.0},
  {value: 'A-', label: 'A- (3.7)', point: 3.7},
  {value: 'B+', label: 'B+ (3.4)', point: 3.4},
  {value: 'B', label: 'B (3.0)', point: 3.0},
  {value: 'B-', label: 'B- (2.7)', point: 2.7},
  {value: 'C+', label: 'C+ (2.4)', point: 2.4},
  {value: 'C', label: 'C (2.0)', point: 2.0},
  {value: 'D+', label: 'D+ (1.7)', point: 1.7},
  {value: 'D', label: 'D (1.0)', point: 1.0},
  {value: 'F', label: 'F (0.0)', point: 0.0},
  {value: 'PF_P', label: 'P (二级制，不计入 GPA)', point: null},
  {value: 'PF_F', label: 'F (二级制，不计入 GPA)', point: null},
];

const GRADE_POINT_MAP = new Map<string, number | null>(
  GRADE_OPTIONS.map((option) => [option.value, option.point]),
);

type CourseRow = {
  id: number;
  name: string;
  credits: string;
  grade: string;
};

function createInitialRows(): CourseRow[] {
  return [
    {id: 1, name: '', credits: '3', grade: 'A'},
    {id: 2, name: '', credits: '4', grade: 'A-'},
    {id: 3, name: '', credits: '2', grade: 'B+'},
  ];
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

export default function GpaCalculator(): React.ReactElement {
  const nextIdRef = useRef<number>(4);
  const [rows, setRows] = useState<CourseRow[]>(createInitialRows);

  const summary = useMemo(() => {
    let gpaCredits = 0;
    let totalQualityPoints = 0;
    let pfCredits = 0;

    for (const row of rows) {
      const parsedCredits = Number.parseFloat(row.credits);
      if (!Number.isFinite(parsedCredits) || parsedCredits <= 0) {
        continue;
      }

      const point = GRADE_POINT_MAP.get(row.grade);
      if (point === null || point === undefined) {
        pfCredits += parsedCredits;
      } else {
        gpaCredits += parsedCredits;
        totalQualityPoints += parsedCredits * point;
      }
    }

    const gpa = gpaCredits > 0 ? totalQualityPoints / gpaCredits : 0;

    return {
      gpa,
      gpaCredits,
      totalQualityPoints,
      pfCredits,
    };
  }, [rows]);

  const handleFieldChange = (
    id: number,
    field: keyof Omit<CourseRow, 'id'>,
    value: string,
  ) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? {...row, [field]: value} : row)),
    );
  };

  const handleAddRow = () => {
    const id = nextIdRef.current++;
    setRows((prev) => [...prev, {id, name: '', credits: '2', grade: 'A'}]);
  };

  const handleRemoveRow = (id: number) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [{id: prev[0]?.id ?? 1, name: '', credits: '', grade: 'A'}];
      }
      return prev.filter((row) => row.id !== id);
    });
  };

  const handleReset = () => {
    nextIdRef.current = 4;
    setRows(createInitialRows());
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.summaryBar} aria-live="polite">
        <div className={`${styles.statItem} ${styles.statPrimary}`}>
          <span className={styles.statLabel}>加权 GPA（4.3 制）</span>
          <span className={styles.statValueGpa}>{summary.gpa.toFixed(2)}</span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>计入 GPA 学分</span>
          <span className={styles.statValue}>{formatNumber(summary.gpaCredits)}</span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statLabel}>总学分绩点</span>
          <span className={styles.statValue}>{summary.totalQualityPoints.toFixed(2)}</span>
        </div>
        {summary.pfCredits > 0 && (
          <div className={styles.statItem}>
            <span className={styles.statLabel}>P/F 学分（不计入 GPA）</span>
            <span className={styles.statValue}>{formatNumber(summary.pfCredits)}</span>
          </div>
        )}
      </div>

      <div className={styles.tableHeader} aria-hidden="true">
        <span>课程名称（选填）</span>
        <span>学分</span>
        <span>成绩</span>
        <span />
      </div>

      <div className={styles.rows}>
        {rows.map((row, index) => (
          <div key={row.id} className={styles.row}>
            <div className={styles.field}>
              <label className={styles.mobileLabel} htmlFor={`gpa-course-${row.id}`}>
                课程名称（选填）
              </label>
              <input
                id={`gpa-course-${row.id}`}
                type="text"
                className={styles.input}
                placeholder={`课程 ${index + 1}（如：高等数学）`}
                value={row.name}
                onChange={(e) => handleFieldChange(row.id, 'name', e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.mobileLabel} htmlFor={`gpa-credit-${row.id}`}>
                学分
              </label>
              <input
                id={`gpa-credit-${row.id}`}
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                className={styles.input}
                placeholder="学分"
                value={row.credits}
                onChange={(e) => handleFieldChange(row.id, 'credits', e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.mobileLabel} htmlFor={`gpa-grade-${row.id}`}>
                成绩
              </label>
              <select
                id={`gpa-grade-${row.id}`}
                className={styles.select}
                value={row.grade}
                onChange={(e) => handleFieldChange(row.id, 'grade', e.target.value)}
              >
                {GRADE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.removeCell}>
              <button
                type="button"
                className={styles.removeButton}
                onClick={() => handleRemoveRow(row.id)}
                aria-label={`删除第 ${index + 1} 行课程`}
                title="删除此课程"
              >
                ×
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.addButton} onClick={handleAddRow}>
          + 添加课程
        </button>
        <button type="button" className={styles.resetButton} onClick={handleReset}>
          重置
        </button>
      </div>

      <p className={styles.disclaimer}>
        仅在浏览器本地计算，不上传成绩数据；最终绩点以教务系统为准。
      </p>
    </div>
  );
}

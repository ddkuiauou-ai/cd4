const countFields = {
  total_count: "employee_count",
  permanent_count: "employee_permanent_count",
  permanent_part_time_count: "employee_permanent_part_time_count",
  fixed_term_count: "employee_fixed_term_count",
  fixed_term_part_time_count: "employee_fixed_term_part_time_count",
  legacy_regular_count: "employee_legacy_regular_count",
  legacy_contract_count: "employee_legacy_contract_count",
  legacy_other_count: "employee_legacy_other_count",
};
const consolidatedLabels = new Set(["전사", "전체", "총계", "총합계", "합계", "계", "회사전체",
  "전부문", "전직원", "전체직원", "성별합계", "남녀합계"]);
const compact = value => value.normalize("NFKC").replace(/[\s()]/g, "");
const sumKnown = (rows, value) => rows.length && rows.every(row => Number.isSafeInteger(row[value]))
  ? rows.reduce((sum, row) => sum + row[value], 0) : null;
const validCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647;

export function explicitEmployeeCoverage(notes) {
  const matches = new Set(Array.from(notes.matchAll(
    /(?:미등기|비등기)\s*임원(?:\s*(?:수|인원))?\s*(?:을|를|이|은|는)?\s*(?:직원\s*(?:수|인원)?\s*(?:에|에서)\s*)?(포함|제외)([^,.;\n]*)/g,
  )).filter(([, , tail]) => !/^\s*(?:(?:되지|하지|시키지)\s*(?:않|못)|(?:이|가)?\s*(?:아니|아님)|없|안\s)/.test(tail))
    .map(([, action]) => action));
  if (matches.size > 1) return "mixed";
  if (matches.has("포함")) return "unregistered_included";
  if (matches.has("제외")) return "unregistered_excluded";
  return "unspecified";
}

function uniqueRows(rows) {
  return [...new Map(rows.map(row => [JSON.stringify(row), row])).values()];
}

function segmentRows(rows) {
  let segment = "";
  return rows.map(row => {
    const raw = compact(row.segment);
    if (!/^["〃″”]+$/.test(raw)) segment = raw;
    const sex = compact(row.sex);
    return {
      ...row, segment,
      sex: /^(?:남|남성)$/.test(sex) ? "male" : /^(?:여|여성)$/.test(sex) ? "female"
        : /^(?:|[-–—]|계|합계|전체|남녀)$/.test(sex) ? "aggregate" : sex,
    };
  });
}

function pickSegment(rows) {
  const unique = uniqueRows(rows);
  const totals = unique.filter(row => row.sex === "aggregate" && validCount(row.total_count));
  if (totals.length === 1) return totals;
  if (totals.length > 1) return null;
  const partitions = unique.filter(row => row.sex !== "aggregate");
  return partitions.length && partitions.every(row => ["male","female"].includes(row.sex) && validCount(row.total_count))
    && new Set(partitions.map(row => row.sex)).size === partitions.length ? partitions : null;
}

function chooseEmployeeRows(rows) {
  const normalized = segmentRows(rows);
  if (!normalized.some(row => validCount(row.total_count))) return { method: "source_blank", picked: [] };
  const grouped = Object.values(Object.groupBy(normalized, row => row.segment));
  const totals = grouped.filter(group => consolidatedLabels.has(group[0].segment) && group.some(row => validCount(row.total_count)));
  if (totals.length) {
    // Repeated company-wide totals must agree. Use one total to avoid counting its segments twice.
    const choices = totals.map(pickSegment);
    if (choices.includes(null) || new Set(choices.map(group => sumKnown(group, "total_count"))).size !== 1) {
      return { method: "ambiguous_breakdown", picked: [] };
    }
    const picked = choices.find(choice => choice[0].sex === "aggregate") ?? choices[0];
    return { method: picked[0].sex === "aggregate" ? "reported_total" : "reported_breakdown_sum", picked, partitions: choices };
  }
  const leaf = grouped.filter(group => !/소계|부분합|합산/.test(group[0].segment));
  const unknownPartition = leaf.length > 1 && leaf.some(group => /^(?:|[-–—])$/.test(group[0].segment));
  const choices = leaf.map(pickSegment);
  if (!choices.length || choices.includes(null) || unknownPartition) return { method: "ambiguous_breakdown", picked: [] };
  return { method: "reported_breakdown_sum", picked: choices.flat() };
}

function employeeReport(rows) {
  const { method, picked, partitions } = chooseEmployeeRows(rows);
  const quantitative = Object.fromEntries(Object.entries(countFields)
    .map(([source, target]) => [target, sumKnown(picked, source)]));
  // A separate gender breakdown is usable only when it reconciles with the chosen company total.
  const originalGender = picked.some(row => row.sex === "aggregate")
    ? partitions?.find(choice => choice.every(row => row.sex !== "aggregate")
      && sumKnown(choice, "total_count") === quantitative.employee_count) ?? []
    : picked;
  const knownCoverage = new Set(rows.map(row => row.workforce_coverage).filter(value => value !== "unspecified"));
  const coverage = knownCoverage.size === 0 ? "unspecified" : knownCoverage.size > 1 ? "mixed" : [...knownCoverage][0];
  return {
    count_method: method, source_row_count: rows.length, ...quantitative,
    employee_male_count: originalGender.every(row => row.sex !== "aggregate")
      ? sumKnown(originalGender.filter(row => row.sex === "male"), "total_count") : null,
    employee_female_count: originalGender.every(row => row.sex !== "aggregate")
      ? sumKnown(originalGender.filter(row => row.sex === "female"), "total_count") : null,
    employee_unregistered_executive_coverage: coverage,
  };
}

function compensationReport(rows) {
  const provided = uniqueRows(rows).filter(row => validCount(row.total_count));
  const totals = provided.filter(row => /^(?:미등기임원|비등기임원|미등기임원합계|계|총계|합계|전체)$/.test(compact(row.label)));
  const candidates = totals.length ? totals : provided;
  const value = candidates.length && new Set(candidates.map(row => row.total_count)).size === 1
    ? candidates[0].total_count : null;
  return {
    count_method: value !== null ? "reported_count" : provided.length ? "ambiguous_breakdown" : "source_blank",
    source_row_count: rows.length, unregistered_executive_compensation_count: value,
  };
}

function rosterReport(summary) {
  return {
    count_method: summary.executive_count != null ? "distinct_disclosed_officers"
      : summary.named_roster_rows > 0 ? "incomplete_roster" : "source_blank",
    source_row_count: summary.roster_source_rows, executive_count: summary.executive_count,
    executive_named_roster_rows: summary.named_roster_rows,
    executive_registered_count: summary.registered_executive_count,
    executive_unregistered_roster_count: summary.roster_unregistered_executive_count,
    executive_full_time_count: summary.full_time_executive_count,
    executive_non_full_time_count: summary.non_full_time_executive_count,
  };
}

export function workforceCounts(kind, report) {
  if (kind === "employee_status") return employeeReport(report.rows);
  if (kind === "unregistered_compensation") return compensationReport(report.rows);
  if (kind === "executive_roster") return rosterReport(report.executive);
  throw new Error("Unknown workforce source section.");
}

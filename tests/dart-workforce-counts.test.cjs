const { test } = require("node:test");
const assert = require("node:assert/strict");

function employee(segment, sex, total, counts = {}) {
  return { segment, sex, total_count: total, workforce_coverage: "unspecified", ...counts };
}

test("explicit company-wide gender subtotals replace overlapping business detail", async () => {
  const { workforceCounts } = await import("../scripts/dart-workforce-counts.mjs");
  const result = workforceCounts("employee_status", { rows: [
    employee("제조", "남", 20), employee("제조", "여", 5),
    employee("영업", "남", 30), employee("영업", "여", 15),
    employee("성별합계", "남", 50), employee("성별합계", "여", 20),
  ] });
  assert.equal(result.employee_count, 70);
  assert.equal(result.employee_male_count, 50);
  assert.equal(result.employee_female_count, 20);
  assert.equal(result.count_method, "reported_breakdown_sum");
});

test("a stated grand total is preserved rather than adding detailed partitions", async () => {
  const { workforceCounts } = await import("../scripts/dart-workforce-counts.mjs");
  const result = workforceCounts("employee_status", { rows: [
    employee("영업", "남", null), employee("합계", "", 0, { permanent_count: 0 }),
  ] });
  assert.equal(result.employee_count, 0);
  assert.equal(result.employee_permanent_count, 0);
  assert.equal(result.employee_fixed_term_count, null);
  assert.equal(result.count_method, "reported_total");
});

test("business group ditto marks are resolved and unresolved partitions remain null", async () => {
  const { workforceCounts } = await import("../scripts/dart-workforce-counts.mjs");
  const rows = [
    employee("연구", "남", 4), employee('"', "여", 3), employee("영업", "남", 7),
    employee("연구 소계", "남", 4),
  ];
  assert.equal(workforceCounts("employee_status", { rows }).employee_count, 14);
  assert.equal(workforceCounts("employee_status", { rows: [...rows, employee("영업", "남", 8)] }).employee_count, null);
  assert.equal(workforceCounts("employee_status", { rows: [employee("-", "", null)] }).count_method, "source_blank");
});

test("employee notes distinguish the subject before applying inclusion wording", async () => {
  const { explicitEmployeeCoverage } = await import("../scripts/dart-workforce-counts.mjs");
  assert.equal(explicitEmployeeCoverage("미등기임원 포함, 등기임원 제외"), "unregistered_included");
  assert.equal(explicitEmployeeCoverage("미등기임원을 직원수에서 제외합니다."), "unregistered_excluded");
  assert.equal(explicitEmployeeCoverage("상근 인원 포함"), "unspecified");
  assert.equal(explicitEmployeeCoverage("미등기임원 포함; 미등기임원 제외"), "mixed");
  assert.equal(explicitEmployeeCoverage("미등기임원을 포함하지 않습니다."), "unspecified");
  assert.equal(explicitEmployeeCoverage("비등기 임원은 직원수에 포함되지 않음"), "unspecified");
  assert.equal(explicitEmployeeCoverage("미등기임원 제외하지 않음"), "unspecified");
});

test("executive roster and unregistered compensation remain separate headcount fields", async () => {
  const { workforceCounts } = await import("../scripts/dart-workforce-counts.mjs");
  const roster = workforceCounts("executive_roster", { executive: {
    executive_count: 8, roster_source_rows: 10, named_roster_rows: 10,
    registered_executive_count: 8, roster_unregistered_executive_count: 0,
  } });
  const compensation = workforceCounts("unregistered_compensation", { rows: [{ label: "미등기임원", total_count: 178 }] });
  assert.equal(roster.executive_count, 8);
  assert.equal(roster.executive_unregistered_roster_count, 0);
  assert.equal(compensation.unregistered_executive_compensation_count, 178);
  assert.equal(roster.employee_count, undefined);
  assert.equal(compensation.executive_count, undefined);
});

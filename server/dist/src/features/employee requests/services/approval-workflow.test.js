import assert from "node:assert/strict";
import test from "node:test";
import { canActAtStage, nextRequestStatus } from "./approval-workflow.service.js";
const employee = { userId: 10, roleName: "employee", isHrMember: false, managesRequestDepartment: false };
const request = { managerUserId: 20, hasOtherHrApprovers: true };
test("manager stage: assigned manager or same-department manager may act", () => {
    assert.equal(canActAtStage("manager", { ...employee, userId: 20 }, request), true);
    assert.equal(canActAtStage("manager", {
        ...employee, roleName: "manager", managesRequestDepartment: true,
    }, { ...request, managerUserId: 99 }), true);
    assert.equal(canActAtStage("manager", employee, request), false);
});
test("executive stage: executive or admin only", () => {
    assert.equal(canActAtStage("executive", { ...employee, roleName: "executive" }, request), true);
    assert.equal(canActAtStage("executive", { ...employee, roleName: "admin" }, request), true);
    assert.equal(canActAtStage("executive", employee, request), false);
});
test("hr stage: HR member always; admin/executive only when no other HR approver", () => {
    assert.equal(canActAtStage("hr", { ...employee, isHrMember: true }, request), true);
    assert.equal(canActAtStage("hr", { ...employee, isHrMember: true }, { ...request, hasOtherHrApprovers: false }), true);
    assert.equal(canActAtStage("hr", { ...employee, roleName: "admin" }, request), false);
    assert.equal(canActAtStage("hr", { ...employee, roleName: "admin" }, { ...request, hasOtherHrApprovers: false }), true);
    assert.equal(canActAtStage("hr", { ...employee, roleName: "executive" }, { ...request, hasOtherHrApprovers: false }), true);
    assert.equal(canActAtStage("hr", { ...employee, roleName: "manager" }, { ...request, hasOtherHrApprovers: false }), false);
});
test("stage progression stays unchanged", () => {
    const base = { action: "approve", recordAtCurrentStage: false, requiresHr: true, requiresExecutive: true };
    assert.equal(nextRequestStatus({ ...base, action: "reject", currentStatus: "pending_mgr" }), "rejected");
    assert.equal(nextRequestStatus({ ...base, currentStatus: "pending_mgr" }), "pending_exec");
    assert.equal(nextRequestStatus({ ...base, currentStatus: "pending_exec" }), "pending_hr");
    assert.equal(nextRequestStatus({ ...base, currentStatus: "pending_hr" }), "approved");
    assert.equal(nextRequestStatus({
        ...base, currentStatus: "pending_mgr", recordAtCurrentStage: true,
    }), "approved");
});
//# sourceMappingURL=approval-workflow.test.js.map
type PermissionModuleGroupLabelKey =
  | "moduleGroupGeneral"
  | "moduleGroupSaleActivity"
  | "moduleGroupProjects"
  | "moduleGroupCarBooking"
  | "moduleGroupDocuments"
  | "moduleGroupSettings";

export const permissionModuleGroupDefinitions: Array<{
  labelKey: PermissionModuleGroupLabelKey;
  keys: readonly string[];
}> = [
  {
    labelKey: "moduleGroupGeneral",
    keys: ["dashboard"],
  },
  {
    labelKey: "moduleGroupSaleActivity",
    keys: ["sale_activity_create", "sale_activity_pending", "sale_activity_report"],
  },
  { labelKey: "moduleGroupProjects", keys: ["projects", "projects_cm", "survey"] },
  {
    labelKey: "moduleGroupCarBooking",
    keys: ["car_booking_calendar", "car_booking_projects", "car_booking_hr_check", "car_booking_report", "car_booking_vehicles"],
  },
  {
    labelKey: "moduleGroupDocuments",
    keys: [
      "documents",
      "documents_pending",
      "documents_ledger",
      "documents_calendar",
      "report",
      "documents_employees",
      "documents_policy",
      "documents_flow_rules",
      "documents_notifications",
      "documents_payslips",
      "announcements",
    ],
  },
  {
    labelKey: "moduleGroupSettings",
    keys: ["users", "roles", "departments", "permissions", "modules", "companies", "activity_logs"],
  },
];

export const moduleLabels: Record<string, string> = {
  dashboard: "แดชบอร์ด",
  projects: "PM",
  projects_cm: "CM",
  survey: "Survey",
  sale_activity_create: "สร้างรายการ SALE",
  sale_activity_pending: "รออนุมัติ SALE",
  sale_activity_report: "รายงาน SALE",
  car_booking_calendar: "ปฏิทินรถ",
  car_booking_projects: "โครงการจองรถ",
  car_booking_hr_check: "รอ HR ตรวจ",
  car_booking_report: "รายงานการใช้รถ",
  car_booking_vehicles: "ข้อมูลรถ",
  // ชื่อเดิมคงไว้เป็น fallback สำหรับข้อมูลเก่าที่ยังไม่ผ่าน migration
  sale_activity: "บันทึกการทำงาน SALE",
  documents: "รายการใบลา",
  documents_pending: "รออนุมัติ",
  documents_ledger: "สมุดบันทึกการลา",
  documents_calendar: "ปฏิทิน",
  report: "รายงานออกนอกสถานที่",
  documents_employees: "พนักงาน",
  documents_policy: "นโยบายการลา",
  documents_flow_rules: "กำหนดสิทธิ์ในการยื่นเอกสาร",
  documents_notifications: "แจ้งเตือน",
  documents_payslips: "สลิปเงินเดือน",
  users: "ผู้ใช้งาน",
  roles: "บทบาทและสิทธิ์",
  departments: "จัดการแผนก",
  permissions: "สิทธิ์",
  modules: "โมดูล",
  companies: "บริษัท",
  activity_logs: "บันทึกกิจกรรม",
};

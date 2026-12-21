import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  FaBuilding,
  FaCarSide,
  FaChartColumn,
  FaFileLines,
  FaGear,
  FaKey,
  FaLayerGroup,
  FaShieldHalved,
  FaSignal,
  FaTableCellsLarge,
  FaUser,
  FaWaveSquare,
} from "react-icons/fa6";
import type { IconType } from "react-icons";
import { useAuth } from "../features/auth/hooks/use-auth";
import { canViewAllDocumentPages, canViewModule } from "../features/auth/permissions";
import { getBadges } from "../features/doc/services/employee-requests.service";
import type { Translations } from "../locales";
import type { PageKey } from '../services/routes/pageTypes'
import {FaFolderOpen,} from "react-icons/fa6";
import { defaultModuleIconNames, getModuleIcon } from "../features/settings/access/modules/module-icons";
import { permissionModuleGroupDefinitions } from "../features/settings/access/modules/module-groups";
import { listPermissionModuleIcons, permissionModulesChangedEvent } from "../features/settings/access/modules/services/modules.service";
import { getUnreadAnnouncementCount } from "../features/doc/announcements/services/announcements.service";
import { carBookingChangedEvent, fetchBadges } from "../features/car_booking/services/car-booking.service";

const icons = {
  dashboard: FaTableCellsLarge,
  projects: FaFileLines,
  documents: FaFolderOpen,
  report: FaChartColumn,
  settings: FaGear,
  user: FaUser,
  activity: FaWaveSquare,
  sessions: FaSignal,
};

function Icon({ name }: { name: keyof typeof icons }) {
  const IconComponent = icons[name];
  return <IconComponent className="nav-icon" size={17} aria-hidden="true" />;
}

type SidebarItem =
  | "dashboard"
  | "projects"
  | "projects-cm"
  | "sele-activity"
  | "sele-activity-create"
  | "sele-activity-pending"
  | "car-booking-calendar"
  | "car-booking-projects"
  | "car-booking-hr-check"
  | "car-booking-report"
  | "car-booking-vehicles"
  | "documents"
  | "documents-all"
  | "documents-pending"
  | "documents-ledger"
  | "documents-employees"
  | "documents-policy"
  | "documents-flow-rules"
  | "documents-notifications"
  | "documents-payslips"
  | "announcements"
  | "report"
  | "settings-user"
  | "settings-user-access"
  | "settings-roles"
  | "settings-departments"
  | "settings-permissions"
  | "settings-modules"
  | "settings-companies"
  | "settings-activity"
  | "settings-sessions";

type ConfiguredModuleIcons = Record<string, { iconName: string | null; sortOrder: number; isActive?: boolean | number }>;

const sidebarModuleKeys = new Set<SidebarItem>([
  "settings-roles",
  "settings-departments",
  "settings-permissions",
  "settings-modules",
  "settings-companies",
]);

function SidebarModuleIcon({ moduleName, configuredIcons }: { moduleName: string; configuredIcons: ConfiguredModuleIcons }) {
  const iconName = configuredIcons[moduleName]?.iconName ?? defaultModuleIconNames[moduleName];
  const IconComponent = getModuleIcon(iconName);
  return <IconComponent className="nav-icon" size={14} aria-hidden="true" />;
}

// true เฉพาะเมื่อโมดูลนั้นมีอยู่จริงในหน้าจัดการโมดูล (module-groups) และถูกปิดใช้งานไว้
// โมดูลที่ไม่มีข้อมูล (ไม่ใช่โมดูลจริง) ถือว่าปกติ — กันแสดงป้ายผิดบนเมนูที่ควบคุมไม่ได้
const managedModuleNames = new Set(permissionModuleGroupDefinitions.flatMap((group) => group.keys));
function isModuleDisabled(configuredIcons: ConfiguredModuleIcons, moduleName: string) {
  // MySQL ส่ง isActive กลับมาเป็น 0/1 (number) — ใช้ falsy check ให้จับทั้ง false และ 0
  return managedModuleNames.has(moduleName) && configuredIcons[moduleName]?.isActive !== undefined && !configuredIcons[moduleName].isActive;
}


export default function Sidebar({
  translations,
  collapsed = false,
  mobileOpen = false,
  onClose,
  onToggle,
  activeItem = "projects",
  onNavigate,
}: {
  translations: Translations;
  collapsed?: boolean;
  mobileOpen?: boolean;
  onClose?: () => void;
  onToggle?: () => void;
  activeItem?: PageKey;
  onNavigate?: (item: PageKey) => void;
}) {
  const { user } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [accessOpen, setAccessOpen] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const sidebarTranslations = translations.sidebar;
  const documentNavTranslations = sidebarTranslations.items.documentViews;
  const companyName = user?.company?.name || "Boswell";
  const [documentsOpen, setDocumentsOpen] = useState(true);
  const [seleOpen, setSeleOpen] = useState(true);
  const [carBookingOpen, setCarBookingOpen] = useState(true);
  const [collapsedFlyout, setCollapsedFlyout] = useState<"projects" | "documents" | "settings" | null>(null);
  const [flyoutTop, setFlyoutTop] = useState(8);
  const projectsToggleRef = useRef<HTMLButtonElement>(null);
  const documentsToggleRef = useRef<HTMLButtonElement>(null);
  const settingsToggleRef = useRef<HTMLButtonElement>(null);
  const previousActiveItem = useRef(activeItem);

  // badge: เอกสารรอตนเซ็นอนุมัติ + แจ้งเตือนยังไม่อ่าน
  const canOpenDocuments = Boolean(user && canViewModule(user, "documents"));
  const canOpenAnnouncements = Boolean(user && canViewModule(user, "announcements"));
  const [pendingBadge, setPendingBadge] = useState(0);
  const [notificationsBadge, setNotificationsBadge] = useState(0);
  const [announcementsBadge, setAnnouncementsBadge] = useState(0);
  const [configuredModuleIcons, setConfiguredModuleIcons] = useState<ConfiguredModuleIcons>({});
  useEffect(() => {
    let cancelled = false;
    const loadModuleIcons = () => {
      void listPermissionModuleIcons()
        .then(({ data }) => {
          if (cancelled) return;
          setConfiguredModuleIcons(Object.fromEntries(data.map(({ name, iconName, sortOrder, isActive }) => [name, { iconName, sortOrder, isActive }])));
        })
        .catch((error: unknown) => {
          if (!cancelled) console.error("Unable to load module icons", error);
        });
    };
    loadModuleIcons();
    window.addEventListener(permissionModulesChangedEvent, loadModuleIcons);
    return () => {
      cancelled = true;
      window.removeEventListener(permissionModulesChangedEvent, loadModuleIcons);
    };
  }, []);
  useEffect(() => {
    if (!canOpenDocuments) return;
    let cancelled = false;
    const load = () => {
      getBadges()
        .then((badges) => {
          if (!cancelled) { setPendingBadge(badges.pendingApproval); setNotificationsBadge(badges.unreadNotifications) }
        })
        .catch(() => {});
    };
    load();
    // รีเฟรช badge เมื่อมีการกระทำในโมดูลเอกสาร (ยื่น/อนุมัติ/อ่านแจ้งเตือน ฯลฯ) แทนการ poll ทุก 30 วิ
    const refresh = () => { load() }
    window.addEventListener('dms:doc-data-changed', refresh)
    return () => { cancelled = true; window.removeEventListener('dms:doc-data-changed', refresh) }
  }, [canOpenDocuments, activeItem]);
  useEffect(() => {
    if (!canOpenAnnouncements) {
      setAnnouncementsBadge(0);
      return;
    }
    let cancelled = false;
    const load = () => {
      getUnreadAnnouncementCount()
        .then(({ data }) => { if (!cancelled) setAnnouncementsBadge(data) })
        .catch((error: unknown) => {
          if (!cancelled) console.error("Unable to load announcement badge", error);
        });
    };
    load();
    window.addEventListener('dms:announcement-data-changed', load);
    return () => {
      cancelled = true;
      window.removeEventListener('dms:announcement-data-changed', load);
    };
  }, [canOpenAnnouncements, activeItem]);
  const docBadge = pendingBadge + notificationsBadge;

  const [carBadges, setCarBadges] = useState({ pendingHr: 0, myTodo: 0 });
  const canOpenCarBooking = Boolean(user && (
    canViewModule(user, "car_booking_calendar")
    || canViewModule(user, "car_booking_projects")
    || canViewModule(user, "car_booking_hr_check")
    || canViewModule(user, "car_booking_report")
    || canViewModule(user, "car_booking_vehicles")
  ));
  useEffect(() => {
    if (!canOpenCarBooking) {
      setCarBadges({ pendingHr: 0, myTodo: 0 });
      return;
    }
    let cancelled = false;
    const load = () => {
      fetchBadges()
        .then((badges) => { if (!cancelled) setCarBadges(badges) })
        .catch(() => {});
    };
    load();
    window.addEventListener(carBookingChangedEvent, load);
    return () => {
      cancelled = true;
      window.removeEventListener(carBookingChangedEvent, load);
    };
  }, [canOpenCarBooking, activeItem]);

  const toggleSidebarGroup = (
    group: "projects" | "documents" | "settings",
    isOpen: boolean,
    setOpen: (value: boolean | ((current: boolean) => boolean)) => void,
    event: MouseEvent<HTMLButtonElement>,
  ) => {
    if (!collapsed) {
      setOpen((open) => !open);
      return;
    }
    if (collapsedFlyout === group && isOpen) {
      setOpen(false);
      setCollapsedFlyout(null);
      return;
    }
    const anchorTop = event.currentTarget.getBoundingClientRect().top;
    setFlyoutTop(Math.max(8, Math.min(anchorTop, window.innerHeight - 300)));
    setCollapsedFlyout(group);
    setOpen(true);
  };

  const flyoutStyle = { "--sidebar-flyout-top": `${flyoutTop}px` } as CSSProperties;

  useEffect(() => {
    if (previousActiveItem.current === activeItem) return;
    previousActiveItem.current = activeItem;
    const group = ["projects", "projects-cm", "survey"].includes(activeItem)
      ? "projects"
      : activeItem.startsWith("documents") || activeItem === "report" || activeItem === "announcements"
        ? "documents"
        : activeItem.startsWith("settings-")
          ? "settings"
          : null;
    setProjectsOpen(group === "projects");
    setDocumentsOpen(group === "documents");
    setSettingsOpen(group === "settings" || activeItem === "announcements");
    if (activeItem.startsWith("sele-")) setSeleOpen(true);
    if (activeItem.startsWith("car-booking-")) setCarBookingOpen(true);
    setCollapsedFlyout(group);
    if (group && collapsed) {
      const anchor = group === "projects" ? projectsToggleRef.current : group === "documents" ? documentsToggleRef.current : settingsToggleRef.current;
      if (anchor) setFlyoutTop(Math.max(8, Math.min(anchor.getBoundingClientRect().top, window.innerHeight - 300)));
    }
  }, [activeItem, collapsed]);

  const moduleItems: Array<{ key: SidebarItem; label: string; icon?: IconType; moduleName: string }> = [];
  if (user && canViewModule(user, "dashboard")) moduleItems.push({ key: "dashboard", label: sidebarTranslations.items.dashboard, icon: FaTableCellsLarge, moduleName: "dashboard" });
  if (user && (user.isSystemAdmin || canViewModule(user, "projects"))) moduleItems.push({ key: "projects", label: sidebarTranslations.items.projects, icon: FaFileLines, moduleName: "projects" });
  if (user && canViewModule(user, "documents")) moduleItems.push({ key: "documents", label: sidebarTranslations.items.documents, icon: FaFolderOpen, moduleName: "documents" });
  const settingsModules: Array<[string, SidebarItem, IconType]> = [
    ["users", "settings-user", FaUser], ["roles", "settings-roles", FaShieldHalved],
    ["departments", "settings-departments", FaBuilding], ["permissions", "settings-permissions", FaKey],
    ["modules", "settings-modules", FaLayerGroup], ["companies", "settings-companies", FaBuilding],
    ["activity_logs", "settings-activity", FaWaveSquare],
  ];
  for (const [module, key, icon] of settingsModules) {
    if (!user || !canViewModule(user, module)) continue;
    const localizedLabel = sidebarTranslations.items?.[module as keyof typeof sidebarTranslations.items] ?? sidebarTranslations[module as keyof typeof sidebarTranslations];
    moduleItems.push({ key, label: typeof localizedLabel === "string" ? localizedLabel : module, icon, moduleName: module });
  }

  const mainItems = moduleItems.filter((item) =>
    ["dashboard", "projects", "documents"].includes(item.key),
  );
  const accessItems = moduleItems
    .filter((item) => sidebarModuleKeys.has(item.key))
    .map((item, index) => ({ item, index }))
    .sort((left, right) => (
      (configuredModuleIcons[left.item.moduleName]?.sortOrder ?? left.index) -
      (configuredModuleIcons[right.item.moduleName]?.sortOrder ?? right.index)
    ) || left.index - right.index)
    .map(({ item }) => item);
  const isHrDepartment = user?.department?.trim().toLowerCase() === "hr div.";
  function isAdminUser(user: NonNullable<Parameters<typeof canViewModule>[0]>): boolean {
    return Boolean(user.isSystemAdmin);
  }
  const canViewUsers = Boolean(
    user &&
    canViewModule(user, "users") &&
    !isHrDepartment
  );
  const canViewUserAccess = Boolean(
    user &&
    isAdminUser(user)
  );
  const canViewActivity = Boolean(user && canViewModule(user, "activity_logs"));
  const hasSettingsItems = canViewUsers || canViewUserAccess || accessItems.length > 0 || canViewActivity;
  const hasActiveSettingsItem = activeItem.startsWith("settings-");
  const hasActiveAccessItem = accessItems.some((item) => item.key === activeItem);

  return (
    <>
      <button
        className={`sidebar-backdrop ${mobileOpen ? "is-visible" : ""}`}
        onClick={onClose}
        aria-label={sidebarTranslations.closeNav}
      />
      <aside
        className={`sidebar ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}
      >
        <div className="brand-row">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => onNavigate?.("dashboard")}
            title={collapsed ? companyName : undefined}
            aria-label={`${companyName} - Dashboard`}
          >
            {user?.company?.logoUrl ? <img className="brand-company-logo" src={user.company.logoUrl} alt="" /> : <span className="brand-mark boswell-logo-mark"><span /></span>}
            <span className="brand-copy">
              <strong>{companyName}</strong>
              <small>{sidebarTranslations.brand}</small>
            </span>
          </button>
          <button
            className="sidebar-toggle"
            onClick={onToggle}
            aria-label={collapsed ? sidebarTranslations.expand : sidebarTranslations.collapse}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={collapsed ? "m9 18 6-6-6-6" : "m15 18-6-6 6-6"} />
            </svg>
          </button>
          <button
            className="mobile-close"
            onClick={onClose}
            aria-label={sidebarTranslations.close}
          >
            ×
          </button>
        </div>
        <nav className="sidebar-nav" aria-label={sidebarTranslations.navigation}>
          {mainItems.map((item) => {
            if (item.key === 'projects') {
              return (
                <div className="nav-group" key={item.key}>
                  {(() => {
                    const admin = Boolean(user?.isSystemAdmin);
                    const projectItems: Array<{ key: PageKey; label: string; moduleName: string; visible: boolean }> = [
                      {
                        key: "projects",
                        label: "PM",
                        moduleName: "projects",
                        visible: Boolean(user && (admin || (canViewModule(user, "projects") && user.departmentModules.includes("projects")))),
                      },
                      {
                        key: "projects-cm",
                        label: "CM",
                        moduleName: "projects_cm",
                        visible: Boolean(user && (admin || user.departmentModules.includes("projects_cm"))),
                      },
                      {
                        key: "survey",
                        label: "Survey",
                        moduleName: "survey",
                        visible: Boolean(user && (admin || user.departmentModules.includes("survey"))),
                      },
                    ];
                    const visibleProjectItems = projectItems
                      .filter((projectItem) => projectItem.visible)
                      .map((projectItem, index) => ({ projectItem, index }))
                      .sort((left, right) => (
                        (configuredModuleIcons[left.projectItem.moduleName]?.sortOrder ?? left.index) -
                        (configuredModuleIcons[right.projectItem.moduleName]?.sortOrder ?? right.index)
                      ) || left.index - right.index)
                      .map(({ projectItem }) => projectItem);
                    return <>
                  <button
                    ref={projectsToggleRef}
                    className={`nav-item nav-button projects-toggle ${['projects', 'projects-cm', 'survey'].includes(activeItem) ? 'has-active-child' : ''}`}
                    onClick={(event) => toggleSidebarGroup("projects", projectsOpen, setProjectsOpen, event)}
                    title={collapsed ? item.label : undefined}
                    aria-expanded={projectsOpen}
                  >
                    {item.icon && <item.icon className="nav-icon" size={17} aria-hidden="true" />}
                    <span>{item.label}</span>
                    <i className={projectsOpen ? 'is-rotated' : ''}>⌄</i>
                  </button>
                  {projectsOpen && (!collapsed || collapsedFlyout === "projects") && (
                    <div className="subnav" style={flyoutStyle}>
                      <strong className="subnav-title">{item.label}</strong>
                      {visibleProjectItems.map(({ key, label, moduleName }) => {
                        const deactivated = isModuleDisabled(configuredModuleIcons, moduleName);
                        const blocked = deactivated && !user?.isSystemAdmin;
                        return <button
                          key={key}
                          className={`nav-item nav-button ${activeItem === key ? 'is-active' : ''} ${deactivated ? 'is-module-disabled' : ''}`}
                          onClick={() => { if (!blocked) onNavigate?.(key); }}
                          title={deactivated ? sidebarTranslations.moduleDisabledHint : undefined}
                          aria-disabled={blocked}
                        >
                          <SidebarModuleIcon moduleName={moduleName} configuredIcons={configuredModuleIcons} />
                          <span>{label}</span>
                          {deactivated && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}
                        </button>;
                      })}
                    </div>
                  )}
                    </>;
                  })()}
                </div>
              );
            }

if (item.key === "documents") {
  const documentItems: Array<{
    key: PageKey;
    label: string;
    moduleName: string;
  }> = [
    { key: "documents-all", label: documentNavTranslations.all, moduleName: "documents" },
    { key: "documents-pending", label: documentNavTranslations.pending, moduleName: "documents_pending" },
    { key: "documents-ledger", label: documentNavTranslations.ledger, moduleName: "documents_ledger" },
    { key: "documents-calendar", label: documentNavTranslations.calendar, moduleName: "documents_calendar" },
    { key: "report", label: documentNavTranslations.report, moduleName: "report" },
    { key: "documents-employees", label: documentNavTranslations.employees, moduleName: "documents_employees" },
    { key: "documents-policy", label: documentNavTranslations.policy, moduleName: "documents_policy" },
    { key: "documents-flow-rules", label: documentNavTranslations.flowRules, moduleName: "documents_flow_rules" },
    { key: "documents-notifications", label: documentNavTranslations.notifications, moduleName: "documents_notifications" },
    { key: "documents-payslips", label: documentNavTranslations.payslips, moduleName: "documents_payslips" },
    { key: "announcements", label: sidebarTranslations.items.announcements, moduleName: "announcements" },
  ];
  const documentModuleByPage: Partial<Record<PageKey, string>> = {
    "documents-all": "documents", "documents-pending": "documents_pending", "documents-ledger": "documents_ledger",
    "documents-calendar": "documents_calendar",
    report: "report", "documents-employees": "documents_employees", "documents-policy": "documents_policy", "documents-flow-rules": "documents_flow_rules",
    "documents-notifications": "documents_notifications",
    "documents-payslips": "documents_payslips",
    announcements: "announcements",
  };
  const visibleDocumentItems = documentItems
    .filter((documentItem) => user && (
      user.isSystemAdmin || user.departmentModules.includes(documentModuleByPage[documentItem.key] ?? "")
    ))
    .map((documentItem, index) => ({ documentItem, index }))
    .sort((left, right) => (
      (configuredModuleIcons[left.documentItem.moduleName]?.sortOrder ?? left.index) -
      (configuredModuleIcons[right.documentItem.moduleName]?.sortOrder ?? right.index)
    ) || left.index - right.index)
    .map(({ documentItem }) => documentItem);

  return (
    <div
      className="nav-group"
      key={item.key}
    >
      <button
        type="button"
        ref={documentsToggleRef}
        className={`nav-item nav-button documents-toggle ${
          activeItem.startsWith("documents") || activeItem === "report" || activeItem === "announcements"
            ? "has-active-child"
            : ""
        }`}
        onClick={(event) => toggleSidebarGroup("documents", documentsOpen, setDocumentsOpen, event)}
        title={collapsed ? item.label : undefined}
        aria-expanded={documentsOpen}
      >
        {item.icon && (
          <item.icon
            className="nav-icon"
            size={17}
            aria-hidden="true"
          />
        )}
        <span>{sidebarTranslations.items.documents}</span>
        {docBadge > 0 && <b className="item-count documents-badge">{docBadge}</b>}
        <i className={documentsOpen ? "is-rotated" : ""}>⌄</i>
      </button>

      {documentsOpen && (!collapsed || collapsedFlyout === "documents") && (
        <div className="subnav" style={flyoutStyle}>
          {visibleDocumentItems.map(({ key, label, moduleName }) => (
            <button
              type="button"
              key={key}
              className={`nav-item nav-button ${
                activeItem === key ? "is-active" : ""
              } ${isModuleDisabled(configuredModuleIcons, moduleName) ? "is-module-disabled" : ""}`}
              onClick={() => onNavigate?.(key)}
              title={isModuleDisabled(configuredModuleIcons, moduleName) ? sidebarTranslations.moduleDisabledHint : undefined}
            >
              <SidebarModuleIcon moduleName={moduleName} configuredIcons={configuredModuleIcons} />
              <span>{label}</span>
              {isModuleDisabled(configuredModuleIcons, moduleName) && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}
              {key === "documents-pending" && pendingBadge > 0 && <b className="item-count">{pendingBadge}</b>}
              {key === "documents-notifications" && notificationsBadge > 0 && <b className="item-count">{notificationsBadge}</b>}
              {key === "announcements" && announcementsBadge > 0 && <b className="item-count">{announcementsBadge}</b>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
            return (
              <button
                className={`nav-item nav-button ${activeItem === item.key ? "is-active" : ""}`}
                key={item.key}
                title={collapsed ? item.label : undefined}
                onClick={() => onNavigate?.(item.key)}
              >
                {item.icon && (
                  <item.icon className="nav-icon" size={17} aria-hidden="true" />
                )}
                <span>{item.label}</span>
                {item.key === ("projects" as SidebarItem) && <b className="item-count">11</b>}
              </button>
            );
          })}
          {user && (canViewModule(user, "sale_activity_create") || canViewModule(user, "sale_activity_pending") || canViewModule(user, "sale_activity_report")) && <div className="nav-group">
            {(() => {
              const role = user.role.name.trim().toLowerCase();
              const canReviewSele = canViewModule(user, "sale_activity_pending") && (role === 'admin'
                || (role === 'manager' && user.department === 'Sales Div.')
                || user.department === 'Deputy Managing Director');
              const canCreateSele = canViewModule(user, "sale_activity_create");
              const canReportSele = canViewModule(user, "sale_activity_report");
              const saleCreateDisabled = isModuleDisabled(configuredModuleIcons, "sale_activity_create");
              const salePendingDisabled = isModuleDisabled(configuredModuleIcons, "sale_activity_pending");
              const saleReportDisabled = isModuleDisabled(configuredModuleIcons, "sale_activity_report");
              return <>
            <button className={`nav-item nav-button ${['sele-activity', 'sele-activity-create', 'sele-activity-pending'].includes(activeItem) ? 'has-active-child' : ''}`} onClick={() => setSeleOpen(open => !open)} aria-expanded={seleOpen}>
              <FaWaveSquare className="nav-icon" size={17} aria-hidden="true" /><span>{sidebarTranslations.items.seleActivity}</span><i className={seleOpen ? 'is-rotated' : ''}>⌄</i>
            </button>
            {seleOpen && <div className="subnav">
              {canCreateSele && <button className={`nav-item nav-button ${activeItem === 'sele-activity-create' ? 'is-active' : ''} ${saleCreateDisabled ? 'is-module-disabled' : ''}`} title={saleCreateDisabled ? sidebarTranslations.moduleDisabledHint : undefined} onClick={() => onNavigate?.('sele-activity-create')}><span>{sidebarTranslations.items.seleCreate}</span>{saleCreateDisabled && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}</button>}
              {canReviewSele && <button className={`nav-item nav-button ${activeItem === 'sele-activity-pending' ? 'is-active' : ''} ${salePendingDisabled ? 'is-module-disabled' : ''}`} title={salePendingDisabled ? sidebarTranslations.moduleDisabledHint : undefined} onClick={() => onNavigate?.('sele-activity-pending')}><span>{sidebarTranslations.items.selePending}</span>{salePendingDisabled && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}</button>}
              {canReportSele && <button className={`nav-item nav-button ${activeItem === 'sele-activity' ? 'is-active' : ''} ${saleReportDisabled ? 'is-module-disabled' : ''}`} title={saleReportDisabled ? sidebarTranslations.moduleDisabledHint : undefined} onClick={() => onNavigate?.('sele-activity')}><span>{sidebarTranslations.items.seleReport}</span>{saleReportDisabled && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}</button>}
            </div>}
              </>;
            })()}
          </div>}
          {canOpenCarBooking && <div className="nav-group">
            {(() => {
              const carItems: Array<{ key: PageKey; label: string; moduleName: string; badge: number }> = [
                { key: "car-booking-calendar", label: sidebarTranslations.items.carBookingCalendar, moduleName: "car_booking_calendar", badge: 0 },
                { key: "car-booking-projects", label: sidebarTranslations.items.carBookingProjects, moduleName: "car_booking_projects", badge: carBadges.myTodo },
                { key: "car-booking-hr-check", label: sidebarTranslations.items.carBookingHrCheck, moduleName: "car_booking_hr_check", badge: carBadges.pendingHr },
                { key: "car-booking-report", label: sidebarTranslations.items.carBookingReport, moduleName: "car_booking_report", badge: 0 },
                { key: "car-booking-vehicles", label: sidebarTranslations.items.carBookingVehicles, moduleName: "car_booking_vehicles", badge: 0 },
              ];
              const visibleCarItems = carItems
                .filter((carItem) => user && canViewModule(user, carItem.moduleName))
                .map((carItem, index) => ({ carItem, index }))
                .sort((left, right) => (
                  (configuredModuleIcons[left.carItem.moduleName]?.sortOrder ?? left.index) -
                  (configuredModuleIcons[right.carItem.moduleName]?.sortOrder ?? right.index)
                ) || left.index - right.index)
                .map(({ carItem }) => carItem);
              return <>
                <button
                  type="button"
                  className={`nav-item nav-button ${activeItem.startsWith("car-booking-") ? "has-active-child" : ""}`}
                  onClick={() => setCarBookingOpen((open) => !open)}
                  aria-expanded={carBookingOpen}
                >
                  <FaCarSide className="nav-icon" size={17} aria-hidden="true" />
                  <span>{sidebarTranslations.items.carBooking}</span>
                  {(carBadges.pendingHr + carBadges.myTodo) > 0 && <b className="item-count">{carBadges.pendingHr + carBadges.myTodo}</b>}
                  <i className={carBookingOpen ? "is-rotated" : ""}>⌄</i>
                </button>
                {carBookingOpen && <div className="subnav">
                  {visibleCarItems.map(({ key, label, moduleName, badge }) => {
                    const deactivated = isModuleDisabled(configuredModuleIcons, moduleName);
                    const blocked = deactivated && !user?.isSystemAdmin;
                    return (
                      <button
                        type="button"
                        key={key}
                        className={`nav-item nav-button ${activeItem === key ? "is-active" : ""} ${deactivated ? "is-module-disabled" : ""}`}
                        title={deactivated ? sidebarTranslations.moduleDisabledHint : undefined}
                        aria-disabled={blocked}
                        onClick={() => { if (!blocked) onNavigate?.(key); }}
                      >
                        <SidebarModuleIcon moduleName={moduleName} configuredIcons={configuredModuleIcons} />
                        <span>{label}</span>
                        {deactivated && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}
                        {badge > 0 && <b className="item-count">{badge}</b>}
                      </button>
                    );
                  })}
                </div>}
              </>;
            })()}
          </div>}
          {hasSettingsItems && <div className="nav-divider" />}
          {hasSettingsItems && <div className="settings-group">
            <button
              ref={settingsToggleRef}
              className={`nav-item nav-button settings-toggle ${hasActiveSettingsItem ? "has-active-child" : ""}`}
              onClick={(event) => toggleSidebarGroup("settings", settingsOpen, setSettingsOpen, event)}
              title={collapsed ? sidebarTranslations.settingsHint : undefined}
              aria-expanded={settingsOpen}
            >
              <Icon name="settings" />
              <span>{sidebarTranslations.settings}</span>
              <i className={settingsOpen ? "is-rotated" : ""}>⌄</i>
            </button>
            {settingsOpen && (!collapsed || collapsedFlyout === "settings") && (
              <div className="subnav" style={flyoutStyle}>
                <strong className="subnav-title">{sidebarTranslations.settings}</strong>
                {canViewUsers && <button
                  className={`nav-item nav-button ${activeItem === "settings-user" ? "is-active" : ""}`}
                  onClick={() => onNavigate?.("settings-user")}
                >
                  <Icon name="user" />
                  <span>{sidebarTranslations.user}</span>
                </button>}
                {canViewUserAccess && <button
                  className={`nav-item nav-button ${activeItem === "settings-user-access" ? "is-active" : ""}`}
                  onClick={() => onNavigate?.("settings-user-access")}
                >
                  <Icon name="user" />
                  <span>{sidebarTranslations.userAccess}</span>
                </button>}
                {accessItems.length > 0 && <button
                  className={`nav-item nav-button access-toggle ${hasActiveAccessItem ? "has-active-child" : ""}`}
                  type="button"
                  aria-expanded={accessOpen}
                  onClick={() => setAccessOpen((open) => !open)}
                >
                  <Icon name="settings" />
                  <span>{sidebarTranslations.access}</span>
                  <i className={accessOpen ? "is-rotated" : ""}>⌄</i>
                </button>}
                {accessItems.length > 0 && accessOpen && (
                  <div className="access-subnav">
                    {accessItems.map(({ key, label, icon: IconComponent, moduleName }) => (
                      <button
                        key={key}
                        className={"nav-item nav-button " + (activeItem === key ? "is-active" : "") + (isModuleDisabled(configuredModuleIcons, moduleName) ? " is-module-disabled" : "")}
                        onClick={() => onNavigate?.(key)}
                        title={isModuleDisabled(configuredModuleIcons, moduleName) ? sidebarTranslations.moduleDisabledHint : undefined}
                      >
                        {IconComponent && (
                          <IconComponent className="nav-icon" size={17} aria-hidden="true" />
                        )}
                        <span>{label}</span>
                        {isModuleDisabled(configuredModuleIcons, moduleName) && <em className="module-disabled-tag">{sidebarTranslations.disabledShort}</em>}
                      </button>
                    ))}
                  </div>
                )}
                {canViewActivity && <button
                  className={`nav-item nav-button ${activeItem === "settings-activity" ? "is-active" : ""}`}
                  onClick={() => onNavigate?.("settings-activity")}
                >
                  <Icon name="activity" />
                  <span>{sidebarTranslations.activity}</span>
                </button>}
                {canViewActivity && <button
                  className={`nav-item nav-button ${activeItem === "settings-sessions" ? "is-active" : ""}`}
                  onClick={() => onNavigate?.("settings-sessions")}
                >
                  <Icon name="sessions" />
                  <span>{sidebarTranslations.sessions}</span>
                </button>}
              </div>
            )}
          </div>}
        </nav>
      </aside>
    </>
  );
}

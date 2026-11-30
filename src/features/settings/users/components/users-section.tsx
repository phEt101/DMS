import { type SyntheticEvent, useCallback, useEffect, useState } from "react";
import type { Translations } from "../../../../locales";
import {
  createUser,
  deleteUser,
  deleteUserAvatar,
  listUsers,
  updateUser,
  uploadUserAvatar,
  type User,
  type UserInput,
  type UserRole,
} from "../services/users.service";
import {
  listDepartments,
  type Department,
} from "../../access/departments/services/departments.service";
import { listRoles, type Role } from "../../access/roles/services/roles.service";
import { listCompanies, type Company } from "../../access/companies/services/companies.service";
import { PaginationFooter } from "../../../../components/pagination-footer";
import { useConfirmDialog } from "../../../../components/confirm-dialog-provider";
import { useErrorToast } from "../../../../components/toast-provider";
import { useAuth } from "../../../auth/hooks/use-auth";
import { ActiveStatusControl } from "../../components/active-status-control";
import { hasPermission } from "../../../auth/permissions";
import { avatarSrc } from "../../../../services/avatar";

const emptyForm = (): UserInput => ({
  email: "",
  firstName: "",
  lastName: "",
  companyId: 0,
  role: "user",
  department: "",
  phone: "",
  avatarUrl: "",
  isActive: true,
  password: "",
});

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function UsersSection({ translations }: { translations: Translations }) {
  const settingsTranslations = translations.features.settingsUser;
  const confirm = useConfirmDialog();
  const { user: authenticatedUser, refreshUser } = useAuth();
  const isAdmin = authenticatedUser?.role.name.trim().toLowerCase() === "admin";
  const canCreate = Boolean(authenticatedUser && hasPermission(authenticatedUser, "สร้างผู้ใช้งาน"));
  const canEdit = Boolean(authenticatedUser && hasPermission(authenticatedUser, "แก้ไขผู้ใช้งาน"));
  const canDelete = Boolean(authenticatedUser && hasPermission(authenticatedUser, "ลบผู้ใช้งาน"));
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [companyFilter, setCompanyFilter] = useState(
    isAdmin ? String(authenticatedUser?.company?.id ?? "all") : "all",
  );
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState<UserInput>(emptyForm);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const usersResponse = await listUsers({ search, status, role: roleFilter, companyId: companyFilter, departmentId: departmentFilter, page, limit: pageSize });
      setUsers(usersResponse.data);
      setTotal(usersResponse.pagination.total);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : settingsTranslations.loadError);
    } finally {
      setLoading(false);
    }
  }, [companyFilter, departmentFilter, page, pageSize, roleFilter, search, status, settingsTranslations.loadError]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (isAdmin && authenticatedUser?.company?.id) {
      setCompanyFilter(String(authenticatedUser.company.id));
    }
  }, [authenticatedUser?.company?.id, isAdmin]);
  useEffect(() => {
    void Promise.all([listRoles(), listDepartments(), listCompanies()])
      .then(([rolesResponse, departmentsResponse, companiesResponse]) => {
        setRoles(rolesResponse.data);
        setDepartments(departmentsResponse.data);
        setCompanies(companiesResponse.data);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : settingsTranslations.loadError);
      });
  }, [settingsTranslations.loadError]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  function openCreate() {
    setEditing(null);
    const defaultRole = roles.find((role) => Boolean(role.isActive))?.name ?? "";
    setForm({
      ...emptyForm(),
      role: defaultRole,
      companyId: isAdmin
        ? authenticatedUser?.company?.id ?? 0
        : companies.find((company) => Boolean(company.isActive))?.id ?? 0,
    });
    setError("");
    setFormOpen(true);
  }

  function openEdit(user: User) {
    setEditing(user);
    setForm({
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      companyId: user.companyId,
      role: user.role,
      department: user.department ?? "",
      phone: user.phone ?? "",
      avatarUrl: user.avatarUrl ?? "",
      isActive: Boolean(user.isActive),
      password: "",
    });
    setError("");
    setFormOpen(true);
  }

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (editing) {
        const payload: Partial<UserInput> = { ...form };
        if (!payload.password) delete payload.password;
        if (payload.role === editing.role) delete payload.role;
        if (payload.companyId === editing.companyId) delete payload.companyId;
        if (payload.department === (editing.department ?? "")) {
          delete payload.department;
        }
        if (payload.avatarUrl === (editing.avatarUrl ?? "")) delete payload.avatarUrl;
        await updateUser(editing.id, payload);
        if (avatarFile) await uploadUserAvatar(editing.id, avatarFile);
        if (editing.id === authenticatedUser?.id) await refreshUser();
        window.dispatchEvent(new Event("dms:user-updated"));
      } else {
        const created = await createUser(form);
        if (avatarFile) await uploadUserAvatar(created.data.id, avatarFile);
        if (created.data.id === authenticatedUser?.id) await refreshUser();
        window.dispatchEvent(new Event("dms:user-updated"));
      }
      setFormOpen(false);
      setAvatarFile(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : settingsTranslations.saveError);
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(user: User) {
    setError("");
    try {
      await updateUser(user.id, { isActive: !Boolean(user.isActive) });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : settingsTranslations.saveError);
    }
  }

  async function remove(user: User) {
    if (!await confirm({ title: `${settingsTranslations.deleteConfirm} “${user.name}” ?`, confirmLabel: translations.common.actions.delete, cancelLabel: translations.common.actions.cancel })) return;
    setError("");
    try {
      await deleteUser(user.id);
      if (users.length === 1 && page > 1) setPage((value) => value - 1);
      else await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : settingsTranslations.deleteError);
    }
  }

  return (
    <div className="management-panel">
      <header className="management-header">
        <div>
          <h1>{settingsTranslations.title}</h1>
          <p>{settingsTranslations.subtitle}</p>
        </div>
        {canCreate && <button className="primary-button" type="button" onClick={openCreate}>
          {settingsTranslations.addUser}
        </button>}
      </header>
      <div className="users-toolbar users-filter-toolbar">
        <input
          className="users-filter-search"
          aria-label={settingsTranslations.searchPlaceholder}
          placeholder={settingsTranslations.searchPlaceholder}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <select
          className="users-filter-status"
          aria-label={settingsTranslations.statusFilter}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="all">{settingsTranslations.allStatuses}</option>
          <option value="active">{settingsTranslations.active}</option>
          <option value="inactive">{settingsTranslations.inactive}</option>
        </select>
        <select className="users-filter-role" aria-label={settingsTranslations.userRoleFilter} value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setPage(1); }}>
          <option value="all">{settingsTranslations.allRoles}</option>
          {roles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
        </select>
        <select className="users-filter-company" aria-label={settingsTranslations.companyFilter} value={companyFilter} disabled={isAdmin} onChange={(event) => {
          const companyId = event.target.value;
          setCompanyFilter(companyId);
          if (departmentFilter !== "all" && !departments.some((department) => String(department.id) === departmentFilter && (companyId === "all" || String(department.companyId) === companyId))) setDepartmentFilter("all");
          setPage(1);
        }}>
          {!isAdmin && <option value="all">{settingsTranslations.allCompanies}</option>}
          {companies.filter((company) => !isAdmin || company.id === authenticatedUser?.company?.id).map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
        </select>
        <select className="users-filter-department" aria-label={settingsTranslations.departmentFilter} value={departmentFilter} onChange={(event) => { setDepartmentFilter(event.target.value); setPage(1); }}>
          <option value="all">{settingsTranslations.allDepartments}</option>
          {departments.filter((department) => companyFilter === "all" || String(department.companyId) === companyFilter).map((department) => (
            <option key={department.id} value={department.id}>{department.name}{companyFilter === "all" ? ` — ${department.company}` : ""}</option>
          ))}
        </select>
        <span className="users-count">
          {total} {settingsTranslations.users}
        </span>
      </div>

      <UsersTable
        users={users}
        companies={companies}
        loading={loading}
        translations={translations}
        canEdit={canEdit}
        canDelete={canDelete}
        onEdit={openEdit}
        onRemove={remove}
        onToggleStatus={toggleStatus}
      />

      <PaginationFooter
        page={page}
        pageSize={pageSize}
        total={total}
        labels={translations.common.pagination}
        onPageChange={setPage}
        onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
      />

      {formOpen && (
        <UserFormModal
          editing={editing}
          form={form}
          roles={roles}
          departments={departments}
          companies={companies}
          saving={saving}
          translations={translations}
          onChange={setForm}
          onClose={() => setFormOpen(false)}
          onSubmit={submit}
          onSubmitRefresh={() => void load()}
          onPickAvatar={setAvatarFile}
          authenticatedUserId={authenticatedUser?.id}
          canEdit={canEdit}
          canEditEmail={isAdmin || editing?.role.trim().toLowerCase() !== "admin"}
          isAdmin={isAdmin}
        />
      )}
    </div>
  );
}

function UsersTable({
  users,
  companies,
  loading,
  translations,
  onEdit,
  onRemove,
  onToggleStatus,
  canEdit,
  canDelete,
}: {
  users: User[];
  companies: Company[];
  loading: boolean;
  translations: Translations;
  onEdit: (user: User) => void;
  onRemove: (user: User) => Promise<void>;
  onToggleStatus: (user: User) => Promise<void>;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const settingsTranslations = translations.features.settingsUser;
  return (
    <div className="users-table-wrap">
      <table className="users-table">
        <thead>
          <tr>
            <th>{settingsTranslations.name}</th>
            <th>{settingsTranslations.company}</th>
            <th>{settingsTranslations.email}</th>
            <th>{settingsTranslations.department}</th>
            <th>{settingsTranslations.role}</th>
            <th>{settingsTranslations.status}</th>
            <th>{settingsTranslations.actions}</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={7} className="table-message">
                {settingsTranslations.loading}
              </td>
            </tr>
          ) : users.length === 0 ? (
            <tr>
              <td colSpan={7} className="table-message">
                {settingsTranslations.empty}
              </td>
            </tr>
          ) : (
            users.map((user) => (
              <tr key={user.id}>
                <td data-label={settingsTranslations.name}>
                  <div className="user-identity">
                    {avatarSrc(user.avatarUrl)
                      ? <img className="user-avatar user-avatar--image" src={avatarSrc(user.avatarUrl)!} alt={user.name} />
                      : <span className="user-avatar">{initials(user.name)}</span>}
                    <strong>{user.name}</strong>
                  </div>
                </td>
                <td data-label={settingsTranslations.company}>{user.company || companies.find((company) => company.id === user.companyId)?.name || "—"}</td>
                <td data-label={settingsTranslations.email}>{user.email}</td>
                <td data-label={settingsTranslations.department}>{user.department || "—"}</td>
                <td data-label={settingsTranslations.role}>
                  <span className="role-badge">{user.role}</span>
                </td>
                <td data-label={settingsTranslations.status}>
                  {canEdit ? <button
                    className={`status-pill ${user.isActive ? "is-active" : ""}`}
                    type="button"
                    onClick={() => void onToggleStatus(user)}
                  >
                    {user.isActive ? settingsTranslations.active : settingsTranslations.inactive}
                  </button> : <span className={`status-pill ${user.isActive ? "is-active" : ""}`}>
                    {user.isActive ? settingsTranslations.active : settingsTranslations.inactive}
                  </span>}
                </td>
                <td data-label={settingsTranslations.actions}>
                  <div className="row-actions">
                    {canEdit && <button type="button" onClick={() => onEdit(user)}>
                      {translations.common.actions.edit}
                    </button>}
                    {canDelete && <button
                      className="danger-link"
                      type="button"
                      onClick={() => void onRemove(user)}
                    >
                      {translations.common.actions.delete}
                    </button>}
                    {!canEdit && !canDelete && <span>—</span>}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function UserFormModal({
  editing,
  form,
  roles,
  departments,
  companies,
  saving,
  translations,
  onChange,
  onClose,
  onSubmit,
  onSubmitRefresh,
  onPickAvatar,
  authenticatedUserId,
  canEdit,
  canEditEmail,
  isAdmin,
}: {
  editing: User | null;
  form: UserInput;
  roles: Role[];
  departments: Department[];
  companies: Company[];
  saving: boolean;
  translations: Translations;
  onChange: (form: UserInput) => void;
  onClose: () => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  onSubmitRefresh: () => void;
  onPickAvatar: (file: File | null) => void;
  authenticatedUserId?: number;
  canEdit: boolean;
  canEditEmail: boolean;
  isAdmin: boolean;
}) {
  const settingsTranslations = translations.features.settingsUser;
  const confirm = useConfirmDialog();
  const [avatarPreview, setAvatarPreview] = useState<string | null>(editing?.avatarUrl ?? null);
  const canRemoveAvatar = Boolean(editing?.avatarUrl) && (authenticatedUserId === editing?.id || canEdit);
  async function removeAvatarFor(id: number) {
    if (!await confirm({ title: settingsTranslations.avatarRemove, confirmLabel: translations.common.actions.delete, cancelLabel: translations.common.actions.cancel })) return;
    try {
      await deleteUserAvatar(id);
      onPickAvatar(null);
      setAvatarPreview(null);
      onSubmitRefresh();
      window.dispatchEvent(new Event("dms:user-updated"));
    } catch {
      /* toast แสดงโดย caller */
    }
  }
  // รูปใหม่ (เลือกไฟล์) — แสดง preview ทันทีแม้ยังไม่บันทึก

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="user-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-form-title"
      >
        <header>
          <div>
            <p className="feature-kicker">{editing ? translations.common.actions.edit : settingsTranslations.addUser}</p>
            <h2 id="user-form-title">{editing ? editing.name : settingsTranslations.newUser}</h2>
          </div>
          <button
            className="modal-close"
            type="button"
            onClick={onClose}
            aria-label={translations.common.actions.cancel}
          >
            ×
          </button>
        </header>
        <form onSubmit={(event) => void onSubmit(event)}>
          <div className="user-avatar-field">
            <span className="user-avatar-field-preview">
              {avatarPreview
                ? <img className="user-avatar user-avatar--image" src={avatarPreview} alt={settingsTranslations.avatar} />
                : <span className="user-avatar">{initials(`${form.firstName} ${form.lastName}`.trim() || '?')}</span>}
            </span>
            <label className="user-avatar-field-input">
              {settingsTranslations.avatar}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  onPickAvatar(file);
                  setAvatarPreview(file ? URL.createObjectURL(file) : editing?.avatarUrl ?? null);
                }}
              />
              {editing?.avatarUrl && !avatarPreview?.startsWith('blob:') && <small>{settingsTranslations.avatarReplace}</small>}
            </label>
            {canRemoveAvatar && (
              <button
                className="danger-link"
                type="button"
                onClick={() => void removeAvatarFor(editing!.id)}
              >
                {settingsTranslations.avatarRemove}
              </button>
            )}
          </div>
          <div className="form-grid">
            <label>{settingsTranslations.firstName}<input required maxLength={150} value={form.firstName} onChange={(event) => onChange({ ...form, firstName: event.target.value })}/></label>
            <label>{settingsTranslations.lastName}<input required maxLength={150} value={form.lastName} onChange={(event) => onChange({ ...form, lastName: event.target.value })}/></label>
          </div>
          <label>
            {settingsTranslations.email}
            <input
              required
              type="email"
              readOnly={!canEditEmail}
              value={form.email}
              onChange={(event) =>
                onChange({ ...form, email: event.target.value })
              }
            />
          </label>
          <label>
            {settingsTranslations.password}
            <input
              required={!editing}
              minLength={8}
              type="password"
              autoComplete="new-password"
              placeholder={editing ? settingsTranslations.passwordOptional : ""}
              value={form.password}
              onChange={(event) =>
                onChange({ ...form, password: event.target.value })
              }
            />
          </label>
          <div className="form-grid">
            <label>
              {settingsTranslations.company}
              <select required disabled={isAdmin} value={form.companyId || ''} onChange={(event) => {
                const companyId = Number(event.target.value);
                const departmentBelongsToCompany = departments.some((department) => department.companyId === companyId && department.name === form.department);
                onChange({ ...form, companyId, department: departmentBelongsToCompany ? form.department : "" });
              }}>
                <option value="">—</option>
                {companies.filter((company) => (Boolean(company.isActive) || company.id === form.companyId) && (!isAdmin || company.id === form.companyId)).map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </select>
            </label>
            <label>
              {settingsTranslations.department}
              <select
                value={form.department}
                onChange={(event) =>
                  onChange({ ...form, department: event.target.value })
                }
              >
                <option value="">—</option>
                {departments
                  .filter(
                    (department) =>
                      department.companyId === form.companyId && (
                        Boolean(department.isActive) || department.name === form.department
                      ),
                  )
                  .map((department) => (
                    <option key={department.id} value={department.name}>
                      {department.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {settingsTranslations.phone}
              <input
                maxLength={30}
                type="tel"
                value={form.phone}
                onChange={(event) =>
                  onChange({ ...form, phone: event.target.value })
                }
              />
            </label>
          </div>
          <label>
            {settingsTranslations.role}
            <select
              required
              value={form.role}
              onChange={(event) =>
                onChange({ ...form, role: event.target.value as UserRole })
              }
            >
              {roles
                .filter((role) => Boolean(role.isActive) || role.name === form.role)
                .map((role) => (
                <option key={role.id} value={role.name}>
                  {role.name}
                </option>
              ))}
            </select>
          </label>
          <ActiveStatusControl
            active={form.isActive}
            statusLabel={settingsTranslations.status}
            activeLabel={settingsTranslations.active}
            inactiveLabel={settingsTranslations.inactive}
            onChange={(isActive) => onChange({ ...form, isActive })}
          />
          <footer>
            <button
              className="secondary-button"
              type="button"
              onClick={onClose}
            >
              {translations.common.actions.cancel}
            </button>
            <button className="primary-button" disabled={saving} type="submit">
              {saving ? settingsTranslations.saving : translations.common.actions.save}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

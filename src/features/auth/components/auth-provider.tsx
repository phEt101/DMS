import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { AuthContext } from "../context/auth-context";
import * as authService from "../services/authService";
import { permissionModulesChangedEvent } from "../../settings/access/modules/services/modules.service";
import type {
  AuthUser,
  LoginCredentials,
} from "../types/auth.types";
import { getManagementCompanyId, setManagementCompanyId } from "../../../services/api";

const MIN_LOGIN_LOADING_MS = 3000
const AUTH_CHECK_TIMEOUT_MS = 15_000

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingCompanyLogoUrl, setLoadingCompanyLogoUrl] = useState<string | null>(null);

  const refreshUser = useCallback(async (preserveUserOnError = false) => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), AUTH_CHECK_TIMEOUT_MS)
    try {
      const response = await authService.getCurrentUser(controller.signal)
      const u = response.data
      setUser((current) => current && JSON.stringify(current) === JSON.stringify(u) ? current : u)
    } catch (error) {
      const status = (error as Error & { status?: number }).status
      if (!preserveUserOnError || status === 401) setUser(null)
      else console.error("Unable to refresh current user", error)
    } finally {
      window.clearTimeout(timeout)
    }
  }, [])

  useEffect(() => {
    let isActive = true
    void refreshUser().finally(() => {
      if (isActive) setIsLoading(false)
    })
    return () => { isActive = false }
  }, [refreshUser])

  const login = useCallback(async (credentials: LoginCredentials) => {
    const startedAt = Date.now()
    const response = await authService.login(credentials);
    const selectedCompanyId = getManagementCompanyId();
    if (selectedCompanyId !== null && !response.data.isSystemAdmin
      && !response.data.availableCompanies?.some((company) => company.id === selectedCompanyId)) {
      setManagementCompanyId(null);
    }
    setLoadingCompanyLogoUrl(response.data.company?.logoUrl ?? null)
    const remainingLoadingMs = MIN_LOGIN_LOADING_MS - (Date.now() - startedAt)
    if (remainingLoadingMs > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remainingLoadingMs))
    }
    setUser(response.data);
    setLoadingCompanyLogoUrl(null)
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
  }, []);

  // เปลี่ยนชื่อหน้าเว็บ (แท็บเบราว์เซอร์) และ favicon ให้เป็นของบริษัทที่ล็อกอิน และคืนค่าเดิมเมื่อออกจากระบบ
  useEffect(() => {
    const baseTitle = "Boswell | On-Site Services"
    document.title = user?.company?.name ? `${user.company.name} | On-Site Services` : baseTitle

    const favicon = document.querySelector<HTMLLinkElement>("link[rel~='icon']")
    if (!favicon) return
    const logoUrl = user?.company?.logoUrl
    if (logoUrl) {
      if (favicon.dataset.baseHref === undefined) favicon.dataset.baseHref = favicon.href
      favicon.href = logoUrl
    } else if (favicon.dataset.baseHref) {
      favicon.href = favicon.dataset.baseHref
    }
  }, [user?.company?.name, user?.company?.logoUrl])

  const value = useMemo(
    () => ({ user, isLoading, loadingCompanyLogoUrl, login, logout, refreshUser }),
    [user, isLoading, loadingCompanyLogoUrl, login, logout, refreshUser],
  );

  // โปรไฟล์ที่ Topbar: เมื่อมีการแก้ไขข้อมูลผู้ใช้ (ชื่อ/รูป/บทบาท ฯลฯ) → ดึงข้อมูลตัวเองใหม่ทันที
  // (ยิงจากหน้าจัดการพนักงาน/ผู้ใช้งาน/แผนก เมื่อบันทึกเสร็จ)
  useEffect(() => {
    const refresh = () => { void refreshUser() }
    window.addEventListener('dms:user-updated', refresh)
    return () => window.removeEventListener('dms:user-updated', refresh)
  }, [refreshUser])

  useEffect(() => {
    const refresh = () => { void refreshUser() }
    window.addEventListener(permissionModulesChangedEvent, refresh)
    return () => window.removeEventListener(permissionModulesChangedEvent, refresh)
  }, [refreshUser])

  useEffect(() => {
    if (!user) return
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshUser(true)
    }
    // No polling: a 5s timer re-ran the full auth+permission resolution for every logged-in
    // client. Profile/module changes already refresh through the events above.
    document.addEventListener("visibilitychange", refreshWhenVisible)
    return () => {
      document.removeEventListener("visibilitychange", refreshWhenVisible)
    }
  }, [refreshUser, user?.id])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export interface LoginCredentials {
  identifier: string;
  password: string;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  isSystemAdmin?: boolean;
  companyUserId?: number | null;
  companyContextType?: 'membership' | 'assignment' | 'system';
  availableCompanies?: Array<{ id: number; name: string; logoUrl: string | null }>;
  avatarUrl?: string | null;
  company?: { id: number; name: string; logoUrl: string | null };
  department?: string | null;
  departmentModules: string[];
  enabledCompanyModules?: string[];
  role: {
    id: number;
    name: string;
  };
  permissions: Array<{
    id: number;
    name: string;
    module: string;
    moduleIconName: string | null;
    moduleSortOrder: number;
  }>;
}

export interface LoginResponse {
  data: AuthUser;
  expiresAt: string;
}

export interface CurrentUserResponse {
  data: AuthUser;
}

export interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  loadingCompanyLogoUrl: string | null;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: (preserveUserOnError?: boolean) => Promise<void>;
}

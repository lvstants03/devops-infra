import { UserRole, UserSession } from "./api";

export const ROUTE_ALLOWED_ROLES: Record<string, UserRole[]> = {
  "/": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
  "/containers": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
  "/logs": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
  "/api-health": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER", "VIEWER"],
  "/database": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"],
  "/cicd": ["SUPER_ADMIN", "OPERATOR", "DEVELOPER"],
  "/traffic": ["SUPER_ADMIN", "OPERATOR"],
  "/tunnel": ["SUPER_ADMIN", "OPERATOR"],
  "/game-access": ["SUPER_ADMIN", "OPERATOR"],
  "/admin": ["SUPER_ADMIN", "OPERATOR"],
};

export function getUserRoles(user: UserSession | null): UserRole[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    return user.roles;
  }
  return user.role ? [user.role] : [];
}

export function hasAnyRole(
  user: UserSession | null,
  allowedRoles: UserRole[]
): boolean {
  const userRoles = getUserRoles(user);
  return userRoles.some((r) => allowedRoles.includes(r));
}

export function canAccessPath(
  user: UserSession | null,
  pathname: string
): boolean {
  if (!user) return true; // Still loading session
  if (pathname === "/") return true;
  const matched = Object.keys(ROUTE_ALLOWED_ROLES)
    .filter((route) => route !== "/")
    .find((route) => pathname.startsWith(route));
  if (!matched) return true;
  return hasAnyRole(user, ROUTE_ALLOWED_ROLES[matched]);
}

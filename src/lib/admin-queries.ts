import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";

export type AdminOverview = {
  shops: number;
  trial_shops: number;
  active_shops: number;
  expired_shops: number;
  suspended_shops: number;
  users: number;
  pending_requests: number;
  admins: number;
};

export type AdminShop = {
  id: string;
  name: string;
  city: string | null;
  phone: string | null;
  plan: string;
  trial_ends_at: string;
  subscription_ends_at: string | null;
  created_at: string;
  owner_id: string;
  owner_email: string | null;
};

export type AdminShopDetail = AdminShop & {
  address: string | null;
  sector: string | null;
  updated_at: string;
  suspended_at: string | null;
  suspended_plan: string | null;
  suspended_trial_ends_at: string | null;
  suspended_subscription_ends_at: string | null;
};

export type AdminUser = {
  id: string;
  email: string | null;
  created_at: string;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
  shop_id: string | null;
  shop_name: string | null;
  is_admin: boolean;
};

export type AdminAction = {
  id: string;
  action: string;
  actor_id: string | null;
  actor_email: string | null;
  target_user_id: string | null;
  target_email: string | null;
  target_shop_id: string | null;
  target_shop_name: string | null;
  reason: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  created_at: string;
};

export type ShopSuspensionResult = {
  status: "updated" | "unchanged" | "requires_review";
  plan: string;
};

export type AdminRoleResult = {
  user_id: string;
  status: "granted" | "already_admin" | "revoked" | "not_admin" | "existing_revoked";
};

export const adminOverviewQuery = queryOptions({
  queryKey: ["admin-overview"],
  queryFn: () => rpc<AdminOverview>("admin_overview", {}),
  staleTime: 15_000,
});

export function adminShopsQuery(search = "") {
  return queryOptions({
    queryKey: ["admin-shops", search],
    queryFn: () => rpc<AdminShop[]>("admin_list_shops", { _search: search.trim() || null }),
    staleTime: 10_000,
  });
}

export function adminShopQuery(shopId: string) {
  return queryOptions({
    queryKey: ["admin-shop", shopId],
    queryFn: () => rpc<AdminShopDetail | null>("admin_get_shop", { _shop_id: shopId }),
    staleTime: 10_000,
  });
}

export function adminUsersQuery(search = "") {
  return queryOptions({
    queryKey: ["admin-users", search],
    queryFn: () => rpc<AdminUser[]>("admin_list_users", { _search: search.trim() || null }),
    staleTime: 10_000,
  });
}

export const adminActionsQuery = queryOptions({
  queryKey: ["admin-actions"],
  queryFn: () => rpc<AdminAction[]>("admin_list_actions", { _limit: 100 }),
  staleTime: 10_000,
});

export function setShopSuspended(input: { shopId: string; suspended: boolean; reason: string }) {
  return rpc<ShopSuspensionResult>("admin_set_shop_suspended", {
    _shop_id: input.shopId,
    _suspended: input.suspended,
    _reason: input.reason,
  });
}

export function grantPlatformAdmin(userId: string, reason: string) {
  return rpc<AdminRoleResult>("grant_platform_admin", { _user_id: userId, _reason: reason });
}

export function revokePlatformAdmin(userId: string, reason: string) {
  return rpc<AdminRoleResult>("revoke_platform_admin", { _user_id: userId, _reason: reason });
}
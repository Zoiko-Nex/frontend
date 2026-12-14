"use client";

/**
 * useAccessControlClient — builds a memoized API client wired to your real
 * session (lib/admin/session.ts), the same source dashboards/page.tsx uses.
 */

import { useMemo } from "react";
import { AccessControlClient } from "./api";
import { getSession } from "@/lib/admin/session";
import { SERVICES, serviceBaseUrl } from "@/lib/admin/services";

// Same resolution as the rest of the admin panel (NEXT_PUBLIC_SVC_IDENTITY, then
// the deployed identity host). NEXT_PUBLIC_IDENTITY_API_URL is still honoured as
// an override for existing setups.
const BASE_URL =
  process.env.NEXT_PUBLIC_IDENTITY_API_URL || serviceBaseUrl(SERVICES.identity);

export function useAccessControlClient(): AccessControlClient {
  return useMemo(
    () =>
      new AccessControlClient({
        baseUrl: BASE_URL,
        getAuth: async () => {
          const session = getSession();
          return {
            accessToken: session?.accessToken ?? "",
            tenantId: session?.tenantId ?? "",
          };
        },
      }),
    []
  );
}

export default useAccessControlClient;
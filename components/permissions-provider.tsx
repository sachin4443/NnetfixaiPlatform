"use client"

import { createContext, useContext, useMemo } from "react"
import type { ReactNode } from "react"
import useSWR from "swr"
import type { PermissionKey } from "@/lib/user-rights-catalog"

type MeResponse = { me: { email: string; isWorkspaceOwner: boolean; role: string | null; permissions: Record<string, PermissionKey[]> } }
type PermissionsValue = { loaded: boolean; isWorkspaceOwner: boolean; can: (surface: string, action: PermissionKey) => boolean }

const PermissionsContext = createContext<PermissionsValue>({ loaded: false, isWorkspaceOwner: false, can: () => true })

const fetchMe = async (url: string): Promise<MeResponse> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error("Unable to load your rights")
  return response.json()
}

/**
 * The signed-in user's rights, for showing or hiding actions (Delete, Export,
 * Import, Print, ...). The server checks every request again, so this is only
 * about not offering buttons that would be refused.
 */
export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { data, error } = useSWR<MeResponse>("/api/user-rights?scope=me", fetchMe, { revalidateOnFocus: true })
  const value = useMemo<PermissionsValue>(() => {
    if (!data) {
      // Until loaded, hide guarded actions; if loading failed, show them and let the server decide.
      return { loaded: false, isWorkspaceOwner: false, can: () => Boolean(error) }
    }
    const { permissions, isWorkspaceOwner } = data.me
    return { loaded: true, isWorkspaceOwner, can: (surface, action) => isWorkspaceOwner || (permissions[surface] ?? []).includes(action) }
  }, [data, error])
  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>
}

export function usePermissions() {
  return useContext(PermissionsContext)
}

/** Renders its children only when the user has the right. */
export function Can({ surface, action, children, fallback = null }: { surface: string; action: PermissionKey; children: ReactNode; fallback?: ReactNode }) {
  const { can } = usePermissions()
  return <>{can(surface, action) ? children : fallback}</>
}

"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import type { FormEvent } from "react"
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  BadgeCheck,
  Printer,
  Check,
  ChevronDown,
  CircleHelp,
  CircleCheck,
  CircleX,
  Clock3,
  Download,
  Filter,
  KeyRound,
  LockKeyhole,
  MoreHorizontal,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import useSWR from "swr"
import { accessCatalog, actionKey, defaultPermissionFor, menuCatalog, moduleCatalog, permissionActions } from "@/lib/user-rights-catalog"
import type { PermissionAction, PermissionState, UserDecision } from "@/lib/user-rights-catalog"

type UserRecord = {
  id: string
  name: string
  email: string
  title: string
  department: string
  company: string
  role: string
  status: "Active" | "Pending" | "Suspended"
  mfa: boolean
  lastSeen: string
  initials: string
}

type AccessRole = { id: string; name: string; category: string; scope: string; users: number; permissions: number; description: string; initials: string; tone: string }
type GrantRecord = { roleId: string; roleName: string; accessSurface: string; surfaceType: "Menu" | "Module"; permission: string; decision: PermissionState }
type MemberGrant = { memberEmail: string; accessSurface: string; permission: string; decision: "Allow" | "Deny" }
type AuditRecord = { id: string; actorEmail: string; action: string; target: string; createdAt: string }
type RightsData = { users: UserRecord[]; roles: AccessRole[]; grants: GrantRecord[]; memberGrants: MemberGrant[]; audit: AuditRecord[]; isAdmin: boolean }

const fetchRights = async (url: string): Promise<RightsData> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error("Unable to load workspace rights")
  return response.json()
}

const matrixKey = (role: string, surface: string, permission: string) => `${role}:${surface}:${permission}`
const permissionKey = (action: PermissionAction) => actionKey(action)
const permissionCaption = (action: PermissionAction) => action


const navigation = ["Overview", "Users", "Roles & permissions", "Access policies", "Audit trail"] as const
type Section = (typeof navigation)[number]
export function UserRightsCenter({ onAction }: { onAction: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<RightsData>("/api/user-rights", fetchRights, { revalidateOnFocus: true })
  const users = data?.users ?? []
  const accessRoles = data?.roles ?? []
  const isAdmin = data?.isAdmin === true
  const savedMatrix = useMemo(() => Object.fromEntries((data?.grants ?? []).map((grant) => [matrixKey(grant.roleName, grant.accessSurface, grant.permission), grant.decision])) as Record<string, PermissionState>, [data?.grants])
  const [section, setSection] = useState<Section>("Overview")
  const [search, setSearch] = useState("")
  const [inviteOpen, setInviteOpen] = useState(false)
  const [roleDialogOpen, setRoleDialogOpen] = useState(false)
  const [statusFilter, setStatusFilter] = useState("All statuses")
  const [roleFilter, setRoleFilter] = useState("All roles")
  const [selectedUser, setSelectedUser] = useState<UserRecord | null>(null)
  const [selectedRole, setSelectedRole] = useState("Administrator")
  const [policyStates, setPolicyStates] = useState([true, true, true, false])
  const [matrixDraft, setMatrixDraft] = useState<Record<string, PermissionState>>({})
  const [savingGrants, setSavingGrants] = useState(false)

  const filteredUsers = useMemo(() => users.filter((user) => {
    const matchesQuery = `${user.id} ${user.name} ${user.email} ${user.department} ${user.role}`.toLowerCase().includes(search.toLowerCase())
    const matchesStatus = statusFilter === "All statuses" || user.status === statusFilter
    const matchesRole = roleFilter === "All roles" || user.role === roleFilter
    return matchesQuery && matchesStatus && matchesRole
  }), [roleFilter, search, statusFilter, users])

  const activeCount = users.filter((user) => user.status === "Active").length
  const pendingCount = users.filter((user) => user.status === "Pending").length
  const privilegedCount = users.filter((user) => ["CEO / Platform Owner", "Super Administrator", "Administrator"].includes(user.role)).length
  const showPlaceholderNotice = (message: string) => onAction(message)

  const cyclePermission = (key: string, initial: PermissionState) => {
    const states: PermissionState[] = ["Allow", "Deny", "Conditional", "Inherit"]
    const current = matrixDraft[key] ?? savedMatrix[key] ?? initial
    const next = states[(states.indexOf(current) + 1) % states.length]
    setMatrixDraft((draft) => ({ ...draft, [key]: next }))
  }

  const grantAllRights = (roleName: string) => {
    setMatrixDraft((draft) => ({
      ...draft,
      ...Object.fromEntries(accessCatalog.flatMap((entry) => permissionActions.map((action) => [
        matrixKey(roleName, entry.name, permissionKey(action)),
        "Allow" as PermissionState,
      ]))),
    }))
    onAction(`All permissions set to Allow for ${roleName}. Save changes to apply.`)
  }

  const savePermissionChanges = async () => {
    const changedGrants = Object.entries(matrixDraft).flatMap(([key, decision]) => {
      if (savedMatrix[key] === decision) return []
      const [roleName, surfaceName, permission] = key.split(":")
      const role = accessRoles.find((item) => item.name === roleName)
      const surface = accessCatalog.find((item) => item.name === surfaceName)
      if (!role || !surface) return []
      return [{ roleId: role.id, accessSurface: surface.name, surfaceType: surface.type, permission, decision }]
    })
    if (changedGrants.length === 0) {
      onAction("There are no unsaved permission changes.")
      return
    }
    setSavingGrants(true)
    try {
      const response = await fetch("/api/user-rights", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grants: changedGrants }) })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        onAction(result?.error ?? "Unable to save permissions. Please retry.")
        return
      }
      setMatrixDraft({})
      await mutate()
      onAction("Role permissions saved. They apply to every user with this role (unless a user has their own Allow / Deny).")
    } catch {
      onAction("Unable to save permissions. Check the connection and retry.")
    } finally {
      setSavingGrants(false)
    }
  }

  const addRole = async (role: { name: string; category: string; scope: string; description: string }) => {
    try {
      const response = await fetch("/api/user-rights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "role", ...role }) })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        onAction(result?.error ?? "Unable to create the custom role.")
        return false
      }
      await mutate()
      setSelectedRole(result.role.name)
      setSection("Roles & permissions")
      setRoleDialogOpen(false)
      onAction(`Custom role “${result.role.name}” created with a deny-by-default permission set.`)
      return true
    } catch {
      onAction("Unable to create the custom role. Check the connection and retry.")
      return false
    }
  }

  const addUser = async (user: Omit<UserRecord, "id" | "initials" | "status" | "mfa" | "lastSeen">) => {
    try {
      const response = await fetch("/api/user-rights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(user) })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        onAction(result?.error ?? "Unable to save the directory record.")
        return false
      }
      await mutate()
      setSearch(user.email)
      setStatusFilter("All statuses")
      setRoleFilter("All roles")
      setSection("Users")
      setSelectedUser(null)
      setInviteOpen(false)
      onAction("User saved as Pending. Open the user and set a password to create their login and activate them.")
      return true
    } catch {
      onAction("Unable to save the directory record. Check the connection and retry.")
      return false
    }
  }

  return (
    <>
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-6 px-4 py-6 sm:px-7 lg:px-9">
      <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
            <ShieldCheck className="size-4" /> Administration <span className="text-muted-foreground">/</span> Access governance
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[30px]">User rights</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">Manage directory records and persist role permissions across the NETFIX AI workspace.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer data-icon="inline-start" /> Print current view
          </Button>
          {isAdmin && <Button variant="outline" onClick={() => showPlaceholderNotice("Directory export can be printed from the current view.")}><Download data-icon="inline-start" /> Export directory</Button>}
          {isAdmin && <Button onClick={() => setInviteOpen(true)}><UserPlus data-icon="inline-start" /> Add user</Button>}
        </div>
      </div>

      <div role="note" className="flex flex-col gap-2 rounded-xl border border-sky-200/70 bg-sky-50/70 px-4 py-3 text-sm text-sky-950 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5"><CircleHelp className="mt-0.5 size-4 shrink-0 text-sky-700" /><span><strong className="font-semibold">{isAdmin ? "Super administrator access." : "View-only access."}</strong> Users you add work on this workspace&apos;s data with only the rights you give them: View, Add, Edit, Delete, Approve, Export, Import, Print and Manage settings, per role or per user.</span></div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-800"><span className={`size-1.5 rounded-full ${error ? "bg-rose-500" : "bg-emerald-500"}`} />{error ? "Connection issue" : isLoading ? "Loading" : "Connected"}</span>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">Workspace data could not be loaded. Refresh the page to retry.</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total users" value={isLoading ? "—" : String(users.length)} detail="In this workspace" icon={UsersRound} change="Live directory" />
        <Metric label="Active users" value={isLoading ? "—" : String(activeCount)} detail={users.length ? `${Math.round((activeCount / users.length) * 100)}% of directory` : "No user records"} icon={Activity} change="Saved status" />
        <Metric label="Privileged accounts" value={isLoading ? "—" : String(privilegedCount)} detail="Owner and admin roles" icon={KeyRound} change="MFA not configured" />
        <Metric label="Pending users" value={isLoading ? "—" : String(pendingCount)} detail="Directory entries" icon={Clock3} change="No email sent" />
      </div>

      <div className="flex flex-col gap-4 border-b border-border sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="User rights sections">
          {navigation.map((item) => (
            <button key={item} type="button" role="tab" aria-selected={section === item} onClick={() => { setSection(item); setSelectedUser(null) }} className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${section === item ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {item}
            </button>
          ))}
        </div>
        <div className="pb-2 text-xs text-muted-foreground">{isLoading ? "Loading" : "Live"} <span className="mx-1.5 text-border">·</span> PostgreSQL</div>
      </div>

      {section === "Overview" && <OverviewSection users={users} roles={accessRoles} onNavigate={setSection} onAction={showPlaceholderNotice} />}
      {section === "Users" && <UsersSection ownerId={users[0]?.id ?? ""} savedMatrix={savedMatrix} memberGrants={data?.memberGrants ?? []} onSaved={async () => { await mutate() }} users={filteredUsers} roles={accessRoles} search={search} setSearch={setSearch} statusFilter={statusFilter} setStatusFilter={setStatusFilter} roleFilter={roleFilter} setRoleFilter={setRoleFilter} selectedUser={selectedUser} setSelectedUser={setSelectedUser} onInvite={() => setInviteOpen(true)} onAction={showPlaceholderNotice} editable={isAdmin} />}
      {section === "Roles & permissions" && <RolesSection roles={accessRoles} selectedRole={selectedRole} setSelectedRole={setSelectedRole} matrixDraft={matrixDraft} savedMatrix={savedMatrix} onCycle={cyclePermission} onSave={savePermissionChanges} saving={savingGrants} onAction={showPlaceholderNotice} onCreateRole={() => setRoleDialogOpen(true)} onGrantAllRights={grantAllRights} editable={isAdmin} />}
      {section === "Access policies" && <PoliciesSection states={policyStates} setStates={setPolicyStates} onAction={showPlaceholderNotice} />}
      {section === "Audit trail" && <AuditSection events={data?.audit ?? []} />}
      {section === "Overview" && <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground"><span className="flex items-center gap-2"><LockKeyhole className="size-4 text-primary" /> Rights are checked on the server for every request: role rights, then each user's own Allow / Deny.</span><button type="button" onClick={() => setSection("Users")} className="font-medium text-primary hover:underline">Set rights for a user <ArrowRight className="ml-1 inline size-3.5" /></button></div>}
    </div>
    <UserInviteDialog open={inviteOpen} users={users} roles={accessRoles} onClose={() => setInviteOpen(false)} onAdd={addUser} />
    <CreateRoleDialog open={roleDialogOpen} onClose={() => setRoleDialogOpen(false)} onCreate={addRole} />
    </>
  )
}

function UserInviteDialog({ open, users, roles, onClose, onAdd }: { open: boolean; users: UserRecord[]; roles: AccessRole[]; onClose: () => void; onAdd: (user: Omit<UserRecord, "id" | "initials" | "status" | "mfa" | "lastSeen">) => Promise<boolean> }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<"directory" | "add">("directory")
  const [query, setQuery] = useState("")
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const visibleUsers = users.filter((user) => `${user.name} ${user.email} ${user.department} ${user.company} ${user.role}`.toLowerCase().includes(query.toLowerCase()))

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get("name") ?? "").trim()
    const email = String(form.get("email") ?? "").trim().toLowerCase()
    if (users.some((user) => user.email.toLowerCase() === email)) {
      const emailInput = event.currentTarget.elements.namedItem("email") as HTMLInputElement
      emailInput.setCustomValidity("A user with this email address is already in the directory.")
      emailInput.reportValidity()
      return
    }
    setSaving(true)
    setSubmitError(null)
    try {
      const saved = await onAdd({
        name,
        email,
        title: String(form.get("title") ?? "").trim() || "Workspace member",
        department: String(form.get("department") ?? "").trim(),
        company: String(form.get("company") ?? "").trim(),
        role: String(form.get("role") ?? "Legal Team"),
      })
      if (saved) setView("directory")
      else setSubmitError("This record could not be saved. Review the details and try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="invite-dialog-title"
      aria-describedby="invite-dialog-description"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className="m-auto max-h-[90dvh] w-[min(100%-1.5rem,58rem)] overflow-hidden rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-slate-950/45"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div>
            <h2 id="invite-dialog-title" className="text-base font-semibold">Invite or add a user</h2>
            <p id="invite-dialog-description" className="mt-1 text-xs leading-5 text-muted-foreground">Review the current directory or add a user profile with a role and organization.</p>
          </div>
          <button type="button" aria-label="Close user dialog" onClick={() => dialogRef.current?.close()} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>
        </header>
<div className="flex gap-1 border-b border-border px-5 sm:px-6" role="group" aria-label="User directory actions">
          {["directory", "add"].map((tab) => (
            <button key={tab} type="button" aria-pressed={view === tab} onClick={() => setView(tab as "directory" | "add")} className={`border-b-2 px-3 py-3 text-sm font-medium capitalize transition-colors ${view === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {tab === "directory" ? `Directory (${users.length})` : "Add user"}
            </button>
          ))}
        </div>
        {view === "directory" ? (
          <section id="invite-panel-directory" className="min-h-0 overflow-y-auto p-5 sm:p-6">
            <label className="relative mb-4 block">
              <span className="sr-only">Search all users</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, email, department, or role" className="h-10 pl-9" />
            </label>
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(120px,0.8fr)_minmax(115px,0.8fr)] gap-3 bg-muted/40 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:grid"><span>User</span><span>Department</span><span>Role / status</span></div>
              {visibleUsers.length > 0 ? visibleUsers.map((user) => (
                <div key={user.id} className="grid grid-cols-1 items-center gap-3 border-t border-border/70 px-4 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(120px,0.8fr)_minmax(115px,0.8fr)]">
                  <div className="flex min-w-0 items-center gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">{user.initials}</span><span className="min-w-0"><span className="block truncate text-xs font-medium">{user.name}</span><span className="block truncate text-[11px] text-muted-foreground">{user.email}</span></span></div>
                  <span className="truncate text-xs text-muted-foreground">{user.department}<span className="block text-[10px]">{user.company}</span></span>
                  <span className="min-w-0"><span className="block truncate text-xs font-medium">{user.role}</span><span className="mt-1 inline-flex rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground">{user.status}</span></span>
                </div>
              )) : <p className="px-4 py-8 text-center text-sm text-muted-foreground">No users match that search.</p>}
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Showing {users.length} live user records for this workspace.</p>
          </section>
        ) : (
          <form id="invite-panel-add" onSubmit={handleSubmit} className="min-h-0 overflow-y-auto p-5 sm:p-6">
            <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2.5 text-xs leading-5 text-sky-950"><strong className="font-semibold">Saved as pending.</strong> The profile is stored in Neon. No invitation email is sent and no sign-in account is created.</div>
            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="sr-only">New user details</legend>
              <label className="grid gap-1.5 text-xs font-medium">Full name <Input name="name" autoComplete="name" placeholder="e.g. Aditi Sharma" required /></label>
              <label className="grid gap-1.5 text-xs font-medium">Work email <Input name="email" type="email" autoComplete="email" placeholder="name@company.com" required onChange={(event) => event.currentTarget.setCustomValidity("")} /></label>
              <label className="grid gap-1.5 text-xs font-medium">Job title <Input name="title" placeholder="e.g. Legal Operations Manager" /></label>
              <label className="grid gap-1.5 text-xs font-medium">Department <Input name="department" placeholder="e.g. Legal Department" required /></label>
              <label className="grid gap-1.5 text-xs font-medium">Company <Input name="company" placeholder="e.g. MARG Group" required /></label>
              <label className="grid gap-1.5 text-xs font-medium">Role<select name="role" defaultValue={roles.find((role) => role.name === "Legal Team")?.name ?? roles[0]?.name ?? ""} required disabled={roles.length === 0} className="h-9 rounded-md border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring">{roles.map((role) => <option key={role.id}>{role.name}</option>)}</select></label>
            </fieldset>
            {submitError && <p className="mt-3 text-sm text-destructive" role="alert">{submitError}</p>}
            <div className="mt-5 flex flex-col-reverse justify-end gap-2 border-t border-border pt-4 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => setView("directory")}>Back to directory</Button>
              <Button type="submit" disabled={saving || roles.length === 0}><UserPlus data-icon="inline-start" /> {saving ? "Saving…" : "Save pending user"}</Button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  )
}

function CreateRoleDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (role: { name: string; category: string; scope: string; description: string }) => Promise<boolean> }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const role = {
      name: String(formData.get("name") ?? "").trim(),
      category: String(formData.get("category") ?? "").trim(),
      scope: String(formData.get("scope") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim(),
    }
    setSaving(true)
    setSubmitError(null)
    try {
      const created = await onCreate(role)
      if (!created) setSubmitError("Role could not be saved. Check the details and try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="create-role-title" aria-describedby="create-role-description" onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }} className="m-auto max-h-[90dvh] w-[min(100%-1.5rem,36rem)] overflow-hidden rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-slate-950/45">
      <form onSubmit={handleSubmit} className="flex max-h-[90dvh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div><h2 id="create-role-title" className="text-base font-semibold">Create custom role</h2><p id="create-role-description" className="mt-1 text-xs leading-5 text-muted-foreground">Create a workspace role, then assign menu and module permissions in its matrix.</p></div>
          <button type="button" aria-label="Close create role dialog" onClick={() => dialogRef.current?.close()} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>
        </header>
        <div className="grid gap-4 overflow-y-auto p-5 sm:grid-cols-2 sm:p-6">
          <label className="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2">Role name<Input name="name" required minLength={2} maxLength={80} placeholder="e.g. Compliance reviewer" autoFocus /></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium">Category<Input name="category" required minLength={2} maxLength={80} placeholder="e.g. Compliance" /></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium">Data scope<Input name="scope" required minLength={2} maxLength={120} placeholder="e.g. Assigned companies" /></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2">Description<textarea name="description" required minLength={2} maxLength={240} rows={3} placeholder="Describe what this role is responsible for." className="resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
          <p className="text-[11px] leading-5 text-muted-foreground sm:col-span-2">New custom roles start with access denied unless explicitly permitted. You can edit individual menu and module grants after saving.</p>
          {submitError && <p className="text-sm text-destructive sm:col-span-2" role="alert">{submitError}</p>}
        </div>
        <footer className="flex flex-col-reverse justify-end gap-2 border-t border-border px-5 py-4 sm:flex-row sm:px-6">
          <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>Cancel</Button>
          <Button type="submit" disabled={saving}><Plus data-icon="inline-start" />{saving ? "Creating…" : "Create role"}</Button>
        </footer>
      </form>
    </dialog>
  )
}

function Metric({ label, value, detail, icon: Icon, change }: { label: string; value: string; detail: string; icon: typeof UsersRound; change: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm shadow-foreground/[0.02]">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">{value}</p></div><span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-[18px]" /></span></div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3"><span className="truncate text-xs text-muted-foreground">{detail}</span><span className="shrink-0 text-[11px] font-medium text-foreground">{change}</span></div>
    </div>
  )
}

function OverviewSection({ users, roles, onNavigate, onAction }: { users: UserRecord[]; roles: AccessRole[]; onNavigate: (section: Section) => void; onAction: (action: string) => void }) {
  return (
    <div className="grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-foreground">Access landscape</h2><p className="mt-1 text-xs text-muted-foreground">A governed view of identity and access across the organization.</p></div><button type="button" onClick={() => onNavigate("Users")} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open user directory <ArrowRight className="size-3.5" /></button></div>
        <div className="divide-y divide-border/70">
          {roles.slice(0, 4).map((role, index) => {
            const colors = ["bg-violet-500", "bg-sky-500", "bg-primary", "bg-amber-500"]
            const width = users.length ? `${Math.max(role.users ? 4 : 0, Math.round((role.users / users.length) * 100))}%` : "0%"
            return <div key={role.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(160px,1fr)_2fr_auto] sm:items-center"><div><p className="text-sm font-medium text-foreground">{role.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{role.scope}</p></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${colors[index % colors.length]}`} style={{ width }} /></div><span className="text-right text-sm font-semibold tabular-nums text-foreground">{role.users}</span></div>
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border bg-muted/30 px-5 py-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" /> Role membership</span><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-muted-foreground/50" /> Scoped access</span><span className="ml-auto">{users.length} live workspace users</span></div>
      </section>
      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h2 className="text-sm font-semibold text-foreground">Workspace status</h2><p className="mt-1 text-xs text-muted-foreground">Current identity and access setup</p></div><span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Protected</span></div>
        <div className="flex flex-col gap-1 p-2">
          <AttentionItem title="Pending directory profiles" detail="Open a user and set a password to create their login." tone="amber" onClick={() => onNavigate("Users")} />
          <AttentionItem title="Multi-factor authentication" detail="Not enabled for this email/password setup." tone="rose" onClick={() => onAction("MFA is not configured for this workspace yet.")} />
          <AttentionItem title="Permission enforcement" detail="Role and per-user rights are enforced by the server APIs." tone="blue" onClick={() => onNavigate("Users")} />
        </div>
        <div className="border-t border-border px-5 py-3"><button type="button" onClick={() => onNavigate("Audit trail")} className="text-xs font-medium text-primary hover:underline">Review audit status <ArrowRight className="ml-1 inline size-3.5" /></button></div>
      </section>
      <section className="rounded-xl border border-border bg-card xl:col-span-2">
        <div className="flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-foreground">Role templates</h2><p className="mt-1 text-xs text-muted-foreground">Starting points only; effective access is determined by policy and record scope.</p></div><button type="button" onClick={() => onNavigate("Roles & permissions")} className="text-xs font-medium text-primary hover:underline">Manage roles <ArrowRight className="ml-1 inline size-3.5" /></button></div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{roles.slice(0, 3).map((role) => <RoleMini key={role.id} role={role} />)}</div>
      </section>
    </div>
  )
}

function AttentionItem({ title, detail, tone, onClick }: { title: string; detail: string; tone: string; onClick: () => void }) {
  const toneClass = tone === "amber" ? "bg-amber-100 text-amber-800" : tone === "blue" ? "bg-sky-100 text-sky-800" : tone === "rose" ? "bg-rose-100 text-rose-800" : "bg-muted text-muted-foreground"
  return <button type="button" onClick={onClick} className="flex items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-muted/70"><span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${toneClass}`}><Shield className="size-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-foreground">{title}</span><span className="mt-1 block truncate text-[11px] text-muted-foreground">{detail}</span></span><ArrowRight className="size-4 shrink-0 text-muted-foreground" /></button>
}

function UsersSection({ ownerId, savedMatrix, memberGrants, onSaved, users, roles, search, setSearch, statusFilter, setStatusFilter, roleFilter, setRoleFilter, selectedUser, setSelectedUser, onInvite, onAction, editable }: { ownerId: string; savedMatrix: Record<string, PermissionState>; memberGrants: MemberGrant[]; onSaved: () => Promise<void>; users: UserRecord[]; roles: AccessRole[]; search: string; setSearch: (value: string) => void; statusFilter: string; setStatusFilter: (value: string) => void; roleFilter: string; setRoleFilter: (value: string) => void; selectedUser: UserRecord | null; setSelectedUser: (user: UserRecord | null) => void; onInvite: () => void; onAction: (action: string) => void; editable: boolean }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-4 border-b border-border p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-sm font-semibold text-foreground">User directory</h2><p className="mt-1 text-xs text-muted-foreground">Review account status, role membership, and identity safeguards.</p></div>{editable && <Button size="sm" onClick={onInvite}><Plus data-icon="inline-start" /> Invite user</Button>}</div>
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Search users</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, ID, department..." className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none transition placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" /></label>
          <div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="user-status-filter">Filter by status</label><select id="user-status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"><option>All statuses</option><option>Active</option><option>Pending</option><option>Suspended</option></select><label className="sr-only" htmlFor="user-role-filter">Filter by role</label><select id="user-role-filter" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="h-9 max-w-48 rounded-md border border-input bg-background px-3 text-sm text-foreground"><option>All roles</option>{roles.map((role) => <option key={role.id}>{role.name}</option>)}</select><Button variant="outline" size="icon" aria-label="More user filters" onClick={() => onAction("Advanced user filters are shown in this demo")}><SlidersHorizontal /></Button></div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead><tr className="border-b border-border bg-muted/40 text-[11px] font-medium text-muted-foreground"><th className="px-5 py-3">User</th><th className="px-3 py-3">Department</th><th className="px-3 py-3">Company</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">MFA</th><th className="px-3 py-3">Last sign-in</th><th className="px-5 py-3"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-border/70">{users.map((user) => <tr key={user.id} className="transition-colors hover:bg-muted/30"><td className="px-5 py-3.5"><button type="button" onClick={() => setSelectedUser(selectedUser?.id === user.id ? null : user)} className="flex items-center gap-3 text-left"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{user.initials}</span><span className="min-w-0"><span className="block font-medium text-foreground">{user.name}</span><span className="mt-0.5 block text-xs text-muted-foreground">{user.email} · {user.id}</span></span></button></td><td className="px-3 py-3.5 text-xs text-foreground">{user.department}</td><td className="px-3 py-3.5 text-xs text-muted-foreground">{user.company}</td><td className="px-3 py-3.5"><span className="rounded-md border border-border bg-muted/40 px-2 py-1 text-[11px] font-medium text-foreground">{user.role}</span></td><td className="px-3 py-3.5"><StatusPill status={user.status} /></td><td className="px-3 py-3.5"><span className={`inline-flex items-center gap-1.5 text-xs ${user.mfa ? "text-foreground" : "text-amber-700"}`}><span className={`size-1.5 rounded-full ${user.mfa ? "bg-emerald-500" : "bg-amber-500"}`} />{user.mfa ? "Enabled" : "Not enabled"}</span></td><td className="px-3 py-3.5 text-xs text-muted-foreground">{user.lastSeen}</td><td className="px-5 py-3.5"><button type="button" aria-label={`More actions for ${user.name}`} onClick={() => onAction(`Account actions for ${user.name} are unavailable until identity provisioning is configured`)} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><MoreHorizontal className="size-4" /></button></td></tr>)}</tbody>
        </table>
        {users.length === 0 && <div className="p-10 text-center"><p className="text-sm font-medium text-foreground">No users match these filters</p><p className="mt-1 text-xs text-muted-foreground">Try another search term or reset the filters.</p><Button variant="outline" size="sm" className="mt-4" onClick={() => { setSearch(""); setStatusFilter("All statuses"); setRoleFilter("All roles") }}>Clear filters</Button></div>}
      </div>
      {selectedUser && <div className="border-t border-border bg-muted/30 p-4 sm:p-5"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{selectedUser.initials}</span><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-foreground">{selectedUser.name}</h3><StatusPill status={selectedUser.status} /></div><p className="mt-1 text-xs text-muted-foreground">{selectedUser.title} · {selectedUser.email}</p><div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground"><span><strong className="font-medium text-foreground">Role:</strong> {selectedUser.role}</span><span><strong className="font-medium text-foreground">Department:</strong> {selectedUser.department}</span><span><strong className="font-medium text-foreground">MFA:</strong> {selectedUser.mfa ? "Enabled" : "Not enabled"}</span><span><strong className="font-medium text-foreground">Data scope:</strong> Assigned records only</span></div></div></div><div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={() => onAction(`Identity profile editing for ${selectedUser.name} requires a connected identity provider`)}>Review profile</Button><Button variant="ghost" size="icon" aria-label="Close user details" onClick={() => setSelectedUser(null)}><X /></Button></div></div>{selectedUser.id !== ownerId ? <MemberAccessPanel key={selectedUser.email} user={selectedUser} savedMatrix={savedMatrix} memberGrants={memberGrants.filter((grant) => grant.memberEmail === selectedUser.email.toLowerCase())} editable={editable} onAction={onAction} onSaved={onSaved} /> : <p className="mt-4 rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground"><LockKeyhole className="mr-1.5 inline size-3.5 text-primary" />Workspace owner: all rights.</p>}</div>}
      <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing {users.length} matching user records from the live workspace directory.</div>
    </section>
  )
}

function StatusPill({ status }: { status: UserRecord["status"] }) {
  const styles = status === "Active" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : status === "Pending" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-600"
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${styles}`}><span className="size-1.5 rounded-full bg-current" />{status}</span>
}

function RoleMini({ role }: { role: AccessRole }) {
  return <div className="flex items-start gap-3 rounded-lg border border-border p-3"><span className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold ${role.tone}`}>{role.initials}</span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><p className="truncate text-xs font-semibold text-foreground">{role.name}</p><span className="shrink-0 text-[10px] text-muted-foreground">{role.users} users</span></div><p className="mt-1 truncate text-[11px] text-muted-foreground">{role.scope} · {role.permissions} permissions</p></div></div>
}

function RolesSection({ roles, selectedRole, setSelectedRole, matrixDraft, savedMatrix, onCycle, onSave, saving, onAction, onCreateRole, onGrantAllRights, editable }: { roles: AccessRole[]; selectedRole: string; setSelectedRole: (role: string) => void; matrixDraft: Record<string, PermissionState>; savedMatrix: Record<string, PermissionState>; onCycle: (key: string, initial: PermissionState) => void; onSave: () => void; saving: boolean; onAction: (action: string) => void; onCreateRole: () => void; onGrantAllRights: (roleName: string) => void; editable: boolean }) {
  const [catalogQuery, setCatalogQuery] = useState("")
  const [catalogType, setCatalogType] = useState("All access surfaces")
  const selected = roles.find((role) => role.name === selectedRole) ?? roles[0]
  if (!selected) return <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Workspace roles are not available yet.</div>
  const permissionFor = (entry: (typeof accessCatalog)[number], action: PermissionAction) => {
    const key = matrixKey(selected.name, entry.name, permissionKey(action))
    return matrixDraft[key] ?? savedMatrix[key] ?? defaultPermissionFor(selected.name, entry, action)
  }
  const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`
  const downloadPermissions = () => {
    const rows = [
      ["Role", "Group", "Surface type", "Menu or module", ...permissionActions.map(permissionCaption)],
      ...accessCatalog.map((entry) => [selected.name, entry.group, entry.type, entry.name, ...permissionActions.map((action) => permissionFor(entry, action))]),
    ]
    const csv = rows.map((row) => row.map((value) => csvCell(String(value))).join(",")).join("\r\n")
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `${selected.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "role"}-permissions.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const printPermissions = () => {
    const printWindow = window.open("", "_blank")
    if (!printWindow) {
      onAction("Allow pop-ups to print this role’s permissions.")
      return
    }
    printWindow.opener = null
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] ?? character)
    const body = accessCatalog.map((entry) => `<tr><td>${escapeHtml(entry.name)}<small>${escapeHtml(entry.group)}</small></td><td>${entry.type}</td>${permissionActions.map((action) => `<td>${permissionFor(entry, action)}</td>`).join("")}</tr>`).join("")
    printWindow.document.write(`<!doctype html><html><head><title>${escapeHtml(selected.name)} permissions</title><style>body{font:13px Arial,sans-serif;color:#172033;padding:28px}h1{font-size:22px;margin:0 0 6px}p{color:#566174;margin:0 0 20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8dee8;padding:8px;text-align:left;font-size:11px}th{background:#f1f4f8}td:not(:first-child){text-align:center}small{display:block;color:#687386;margin-top:4px}@media print{body{padding:0}}</style></head><body><h1>${escapeHtml(selected.name)} permissions</h1><p>${escapeHtml(selected.category)} · Scope: ${escapeHtml(selected.scope)}</p><table><thead><tr><th>Menu / module</th><th>Type</th>${permissionActions.map((action) => `<th>${escapeHtml(permissionCaption(action))}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></body></html>`)
    printWindow.document.close()
    printWindow.focus()
    printWindow.print()
  }
  const visibleAccess = accessCatalog.filter((entry) =>
    (catalogType === "All access surfaces" || entry.type === catalogType) &&
    `${entry.name} ${entry.group}`.toLowerCase().includes(catalogQuery.toLowerCase())
  )
  return (
    <div className="grid gap-5 xl:grid-cols-[310px_minmax(0,1fr)]">
      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-4"><h2 className="text-sm font-semibold text-foreground">Workspace roles</h2><p className="mt-1 text-xs text-muted-foreground">Select a saved role to edit its access grants.</p></div>
        <div className="flex flex-col gap-1 p-2">{roles.map((role) => <button type="button" key={role.id} onClick={() => setSelectedRole(role.name)} className={`flex items-center gap-3 rounded-lg p-3 text-left transition-colors ${selectedRole === role.name ? "bg-primary/10" : "hover:bg-muted/60"}`}><span className={`flex size-8 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold ${role.tone}`}>{role.initials}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-foreground">{role.name}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{role.users} members · {role.category}</span></span><ChevronDown className="size-3.5 -rotate-90 text-muted-foreground" /></button>)}</div>
        {editable && <div className="border-t border-border p-3"><Button variant="outline" className="w-full" onClick={onCreateRole}><Plus data-icon="inline-start" /> Create custom role</Button></div>}
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5"><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-foreground">{selected.name}</h2><span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{selected.category}</span></div><p className="mt-1.5 max-w-xl text-xs leading-5 text-muted-foreground">{selected.description}</p><p className="mt-2 text-[11px] text-muted-foreground">Default data scope: <strong className="font-medium text-foreground">{selected.scope}</strong> · {selected.users} users · {selected.permissions} permissions</p></div><div className="flex shrink-0 flex-wrap gap-2">{editable && selected.name === "Administrator" && <Button variant="outline" size="sm" onClick={() => onGrantAllRights(selected.name)}>Grant all rights</Button>}<Button variant="outline" size="sm" onClick={printPermissions}><Printer data-icon="inline-start" /> Print rights</Button><Button variant="outline" size="sm" onClick={downloadPermissions}><Download data-icon="inline-start" /> Download CSV</Button></div></div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3"><div><p className="text-xs font-semibold text-foreground">Permission matrix</p><p className="mt-0.5 text-[11px] text-muted-foreground">Click a state to cycle it, then save changes to Neon.</p></div><div className="flex flex-wrap gap-2 text-[10px] text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-full bg-emerald-500" />Allow</span><span><i className="mr-1 inline-block size-2 rounded-full bg-rose-500" />Deny</span><span><i className="mr-1 inline-block size-2 rounded-full bg-amber-500" />Conditional</span><span><i className="mr-1 inline-block size-2 rounded-full bg-slate-400" />Inherit</span></div></div>
        <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Search menus and modules</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder="Find a menu or module..." className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
          <label className="sr-only" htmlFor="access-catalog-filter">Filter access surfaces</label><select id="access-catalog-filter" value={catalogType} onChange={(event) => setCatalogType(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm"><option>All access surfaces</option><option>Menu</option><option>Module</option></select>
          <span className="text-[11px] text-muted-foreground">{menuCatalog.length} menus · {moduleCatalog.length} modules</span>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-xs"><thead><tr className="border-b border-border text-[11px] text-muted-foreground"><th className="px-4 py-3 font-medium">Menu / module</th><th className="px-3 py-3 font-medium">Type</th>{permissionActions.map((action) => <th key={action} className="px-3 py-3 text-center font-medium">{permissionCaption(action)}</th>)}</tr></thead><tbody className="divide-y divide-border/70">{visibleAccess.map((entry) => <tr key={`${entry.type}:${entry.name}`} className="hover:bg-muted/20"><td className="px-4 py-3.5"><span className="font-medium text-foreground">{entry.name}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{entry.group}</span></td><td className="px-3 py-3.5"><span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground">{entry.type}</span></td>{permissionActions.map((action) => { const key = matrixKey(selected.name, entry.name, permissionKey(action)); const initial = defaultPermissionFor(selected.name, entry, action); const value = permissionFor(entry, action); return <td key={action} className="px-3 py-2 text-center"><button type="button" disabled={!editable} aria-label={`${entry.name}, ${permissionCaption(action)}: ${value}${editable ? '. Click to change draft permission.' : '. View only.'}`} aria-pressed={value === "Allow"} onClick={() => onCycle(key, initial)} className={`min-w-[82px] rounded-md border px-2 py-1.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${permissionStyle(value)}`}>{value}</button></td> })}</tr>)}</tbody></table>{visibleAccess.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No menus or modules match this filter.</p>}</div>
        <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><span className="text-[11px] text-muted-foreground"><LockKeyhole className="mr-1 inline size-3.5" />Explicit Deny is stored as a grant; application-wide policy enforcement is not connected yet.</span>{editable && <Button size="sm" onClick={onSave} disabled={saving}><Check data-icon="inline-start" /> {saving ? "Saving…" : "Save changes"}</Button>}</div>
      </section>
    </div>
  )
}

function SimulatorSection({ users }: { users: UserRecord[] }) {
  const [userId, setUserId] = useState("")
  const [moduleName, setModuleName] = useState("Legal cases")
  const [action, setAction] = useState("View")
  const [resource, setResource] = useState("Assigned case")
  const [result, setResult] = useState<{ allowed: boolean; reason: string; source: string } | null>(null)
  const user = users.find((item) => item.id === userId) ?? users[0]

  if (!user) return <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">No workspace users are available to simulate.</div>

  const runSimulation = () => {
    const isLegalSurface = ["Legal cases", "Case management", "Advocate workspace", "Client portal", "Legal research", "Drafting studio", "Matter documents", "Evidence records", "Evidence matrix", "Document intelligence"].includes(moduleName)
    const isAdvocate = user.role === "Advocate Workspace"
    const isFinanceRestricted = user.role === "Finance Team" && isLegalSurface
    const isUnassignedMatter = isLegalSurface && resource === "Unassigned case"
    const allowed = !isFinanceRestricted && !isUnassignedMatter && (!isAdvocate || isLegalSurface)
    const reason = isFinanceRestricted
      ? "The selected role does not include legal case access. No applicable grant was found."
      : isUnassignedMatter
        ? "This record is outside the user’s assigned matter scope. Record-level access is denied."
        : isAdvocate && !isLegalSurface
          ? "Advocate access is restricted to assigned legal matters and their authorized documents."
          : `The ${user.role} role includes a matching ${action.toLowerCase()} grant for this demo resource.`
    setResult({ allowed, reason, source: allowed ? `Role: ${user.role} · Scope: ${resource}` : "Deny by default · Scope or role condition not met" })
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4"><div className="flex items-center gap-2"><span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="size-4" /></span><div><h2 className="text-sm font-semibold text-foreground">Permission simulator</h2><p className="mt-1 text-xs text-muted-foreground">Preview how role, resource scope, and policy conditions affect a request.</p></div></div></div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">User<select value={userId} onChange={(event) => { setUserId(event.target.value); setResult(null) }} className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal"><option value="">Choose a workspace user</option>{users.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.role}</option>)}</select><span className="text-[11px] font-normal text-muted-foreground">Role: {user.role} · {user.department}</span></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">Menu or module<select value={moduleName} onChange={(event) => { setModuleName(event.target.value); setResult(null) }} className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal"><optgroup label="Workspace menus">{menuCatalog.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</optgroup><optgroup label="Data and access modules">{moduleCatalog.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</optgroup></select><span className="text-[11px] font-normal text-muted-foreground">Choose from all {menuCatalog.length} menus and {moduleCatalog.length} modules.</span></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">Action<select value={action} onChange={(event) => { setAction(event.target.value); setResult(null) }} className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal"><option>View</option><option>Create</option><option>Edit</option><option>Approve</option><option>Download</option><option>Export</option></select><span className="text-[11px] font-normal text-muted-foreground">Requested operation</span></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">Record scope<select value={resource} onChange={(event) => { setResource(event.target.value); setResult(null) }} className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal"><option>Assigned case</option><option>Unassigned case</option><option>Company record</option><option>Assigned document</option></select><span className="text-[11px] font-normal text-muted-foreground">Resource entitlement is checked separately.</span></label>
        </div>
        <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><p className="max-w-lg text-[11px] leading-5 text-muted-foreground">Demo simulation only. Production decisions must use the same server-side policy engine as protected API requests.</p><Button onClick={runSimulation}><ShieldCheck data-icon="inline-start" /> Run simulation</Button></div>
      </section>
      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4"><h2 className="text-sm font-semibold text-foreground">Decision preview</h2><p className="mt-1 text-xs text-muted-foreground">{result ? "Illustrative policy evaluation" : "Run a request to see its explanation."}</p></div>
        {result ? <div className="p-5"><div className={`flex items-center gap-3 rounded-lg border p-4 ${result.allowed ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}><span className="flex size-9 items-center justify-center rounded-full bg-white/80">{result.allowed ? <CircleCheck className="size-5" /> : <CircleX className="size-5" />}</span><div><p className="text-sm font-semibold">{result.allowed ? "Allow" : "Deny"}</p><p className="mt-0.5 text-[11px]">{user.name} · {action} · {moduleName}</p></div></div><p className="mt-4 text-xs leading-5 text-foreground">{result.reason}</p><div className="mt-4 rounded-lg border border-border bg-muted/30 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Decision source</p><p className="mt-1 text-xs text-foreground">{result.source}</p></div><p className="mt-4 text-[11px] leading-5 text-muted-foreground">No user record, policy, or session was changed by this simulation.</p></div> : <div className="flex min-h-[220px] flex-col items-center justify-center p-6 text-center"><span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><Shield className="size-5" /></span><p className="mt-3 text-sm font-medium text-foreground">Ready to evaluate</p><p className="mt-1 max-w-[230px] text-xs leading-5 text-muted-foreground">Choose a user, resource, and action to inspect a demo decision.</p></div>}
      </section>
    </div>
  )
}

function permissionStyle(state: PermissionState) {
  if (state === "Allow") return "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
  if (state === "Deny") return "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
  if (state === "Conditional") return "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
  return "border-border bg-muted/50 text-muted-foreground hover:bg-muted"
}

function PoliciesSection({ states, setStates, onAction }: { states: boolean[]; setStates: (states: boolean[]) => void; onAction: (action: string) => void }) {
  const policies = [
    { title: "Require MFA for privileged roles", description: "Enforce multi-factor authentication for platform owners and administrators.", label: "Authentication" },
    { title: "Deny access by default", description: "Requests without an explicit matching grant are denied by policy.", label: "Authorization" },
    { title: "Restrict advocates to assigned matters", description: "External advocate access is constrained to case assignments and authorized documents.", label: "Record scope" },
    { title: "Allow external document sharing", description: "Sharing outside the organization requires a scoped policy and an approver.", label: "Data protection" },
  ]
  return <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="border-b border-border px-5 py-4"><h2 className="text-sm font-semibold text-foreground">Access policies</h2><p className="mt-1 text-xs text-muted-foreground">Sample safeguards illustrating policy-based and attribute-based access control.</p></div><div className="divide-y divide-border/70">{policies.map((policy, index) => <div key={policy.title} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div className="flex items-start gap-3"><span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="size-4" /></span><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-medium text-foreground">{policy.title}</h3><span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">{policy.label}</span></div><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">{policy.description}</p></div></div><button type="button" role="switch" aria-checked={states[index]} aria-label={`${policy.title} demo policy`} onClick={() => setStates(states.map((state, i) => i === index ? !state : state))} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${states[index] ? "bg-primary" : "bg-muted-foreground/30"}`}><span className={`inline-block size-4 rounded-full bg-white shadow-sm transition-transform ${states[index] ? "translate-x-6" : "translate-x-1"}`} /></button></div>)}</div><div className="flex flex-col gap-3 border-t border-border bg-muted/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs text-muted-foreground">Policy switches update this preview only; server-side policy deployment is not connected.</span><Button variant="outline" size="sm" onClick={() => onAction("Policy version history opened in demo mode")}>View policy history</Button></div></section>
}

const AUDIT_LABEL: Record<string, string> = {
  role_rights_changed: "changed role rights",
  user_rights_changed: "changed user rights for",
  user_status_changed: "changed status of",
  login_created: "created login for",
  password_reset: "reset password for",
}

function AuditSection({ events }: { events: AuditRecord[] }) {
  const [query, setQuery] = useState("")
  const filtered = events.filter((event) => `${event.actorEmail} ${event.action} ${event.target}`.toLowerCase().includes(query.toLowerCase()))
  return <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="flex flex-col gap-4 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><h2 className="text-sm font-semibold text-foreground">Audit trail</h2><p className="mt-1 text-xs text-muted-foreground">Every change to users, roles and rights in this workspace (latest 200). Passwords are never logged.</p></div></div><div className="flex flex-col gap-2 border-b border-border bg-muted/20 p-4 sm:flex-row"><label className="relative min-w-0 flex-1"><span className="sr-only">Search audit events</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search user, action..." className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label></div><div className="divide-y divide-border/70">{filtered.map((event) => <div key={event.id} className="flex items-center gap-3 px-4 py-4 sm:px-5"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ShieldCheck className="size-4" /></span><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-foreground">{event.actorEmail} <span className="font-normal text-muted-foreground">{AUDIT_LABEL[event.action] ?? event.action}</span></p><p className="mt-1 truncate text-xs text-muted-foreground">{event.target}</p></div><span className="hidden shrink-0 text-[11px] text-muted-foreground md:block">{new Date(event.createdAt).toLocaleString()}</span></div>)}{filtered.length === 0 && <div className="p-10 text-center text-sm text-muted-foreground">No audit events yet.</div>}</div></section>
}

const DECISION_STYLE: Record<string, string> = {
  Allow: "border-emerald-300 bg-emerald-50 text-emerald-800",
  Deny: "border-rose-300 bg-rose-50 text-rose-800",
}

/** Login, status and per-user rights for one directory user. */
function MemberAccessPanel({ user, savedMatrix, memberGrants, editable, onAction, onSaved }: { user: UserRecord; savedMatrix: Record<string, PermissionState>; memberGrants: MemberGrant[]; editable: boolean; onAction: (message: string) => void; onSaved: () => Promise<void> }) {
  const email = user.email.toLowerCase()
  const saved = useMemo(() => Object.fromEntries(memberGrants.map((grant) => [`${grant.accessSurface}:${grant.permission}`, grant.decision])) as Record<string, UserDecision>, [memberGrants])
  const [draft, setDraft] = useState<Record<string, UserDecision>>({})
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<"Modules" | "Menus">("Modules")
  const entries = filter === "Modules" ? moduleCatalog : menuCatalog
  const current = (key: string): UserDecision => draft[key] ?? saved[key] ?? "Inherit"
  const roleValue = (surface: string, permission: string) => savedMatrix[matrixKey(user.role, surface, permission)] ?? "Deny"
  const changes = Object.entries(draft).filter(([key, value]) => (saved[key] ?? "Inherit") !== value)

  const cycle = (key: string) => {
    const order: UserDecision[] = ["Inherit", "Allow", "Deny"]
    setDraft((value) => ({ ...value, [key]: order[(order.indexOf(current(key)) + 1) % order.length] }))
  }
  const setColumn = (permission: string, decision: UserDecision) => {
    setDraft((value) => ({ ...value, ...Object.fromEntries(entries.map((entry) => [`${entry.name}:${permission}`, decision])) }))
  }

  const call = async (body: Record<string, unknown>, method: "POST" | "PATCH", success: string) => {
    setBusy(true)
    try {
      const response = await fetch("/api/user-rights", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const result = await response.json().catch(() => null)
      if (!response.ok) { onAction(result?.error ?? "The change could not be saved."); return false }
      await onSaved()
      onAction(success)
      return true
    } catch {
      onAction("The change could not be saved. Check the connection and retry.")
      return false
    } finally {
      setBusy(false)
    }
  }

  const saveRights = async () => {
    if (changes.length === 0) { onAction("There are no unsaved changes for this user."); return }
    const overrides = changes.map(([key, decision]) => { const index = key.lastIndexOf(":"); return { accessSurface: key.slice(0, index), permission: key.slice(index + 1), decision } })
    if (await call({ memberEmail: email, overrides }, "PATCH", `Rights saved for ${user.name}. They apply from the next request.`)) setDraft({})
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      {editable && <div className="grid gap-3 rounded-lg border border-border bg-background p-3 md:grid-cols-[1fr_auto]">
        <form className="flex flex-col gap-2 sm:flex-row sm:items-center" onSubmit={async (event) => { event.preventDefault(); if (await call({ type: "login", memberEmail: email, password }, "POST", `Login ready for ${user.email}. Status set to Active.`)) setPassword("") }}>
          <label className="text-xs font-medium text-foreground sm:w-40" htmlFor={`pw-${user.id}`}>Login password</label>
          <Input id={`pw-${user.id}`} type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Min. 8 characters" className="h-8 sm:max-w-60" />
          <Button type="submit" size="sm" disabled={busy}><KeyRound data-icon="inline-start" /> Create login / reset password</Button>
        </form>
        <div className="flex items-center gap-2">
          {user.status !== "Active" && <Button size="sm" variant="outline" disabled={busy} onClick={() => call({ memberEmail: email, status: "Active" }, "PATCH", `${user.name} is now Active.`)}><CircleCheck data-icon="inline-start" /> Activate</Button>}
          {user.status === "Active" && <Button size="sm" variant="outline" disabled={busy} onClick={() => call({ memberEmail: email, status: "Suspended" }, "PATCH", `${user.name} is suspended and signed out.`)}><CircleX data-icon="inline-start" /> Suspend</Button>}
        </div>
      </div>}
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h4 className="text-xs font-semibold text-foreground">Rights for {user.name}</h4><p className="mt-0.5 text-[11px] text-muted-foreground">&quot;Role&quot; = from the {user.role} role. Click a cell: Role &rarr; Allow &rarr; Deny. A user&apos;s Allow / Deny wins over the role.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Show modules or menus" value={filter} onChange={(event) => setFilter(event.target.value as "Modules" | "Menus")} className="h-8 rounded-md border border-input bg-background px-2 text-xs"><option>Modules</option><option>Menus</option></select>
            {editable && <Button size="sm" variant="outline" disabled={busy} onClick={() => setDraft(Object.fromEntries(Object.keys(saved).map((key) => [key, "Inherit" as UserDecision])))}>Reset to role</Button>}
            {editable && <Button size="sm" disabled={busy || changes.length === 0} onClick={saveRights}>Save rights{changes.length ? ` (${changes.length})` : ""}</Button>}
          </div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-xs"><thead><tr className="border-b border-border text-[11px] text-muted-foreground"><th className="px-3 py-2 font-medium">{filter === "Modules" ? "Module" : "Menu"}</th>{permissionActions.map((action) => <th key={action} className="px-1 py-2 text-center font-medium"><div>{action}</div>{editable && filter === "Modules" && <div className="mt-1 flex justify-center gap-1"><button type="button" title={`Allow ${action} on every module`} onClick={() => setColumn(permissionKey(action), "Allow")} className="rounded border border-emerald-300 px-1 text-[9px] text-emerald-700">all</button><button type="button" title={`Deny ${action} on every module`} onClick={() => setColumn(permissionKey(action), "Deny")} className="rounded border border-rose-300 px-1 text-[9px] text-rose-700">none</button></div>}</th>)}</tr></thead>
          <tbody className="divide-y divide-border/70">{entries.map((entry) => <tr key={entry.name}><td className="px-3 py-2"><span className="font-medium text-foreground">{entry.name}</span><span className="block text-[10px] text-muted-foreground">{entry.group}</span></td>{permissionActions.map((action) => {
            const permission = permissionKey(action)
            if (entry.type === "Menu" && action !== "View") return <td key={action} className="px-1 py-2 text-center text-muted-foreground">-</td>
            const key = `${entry.name}:${permission}`
            const value = current(key)
            const inherited = roleValue(entry.name, permission)
            const effective = value === "Inherit" ? (inherited === "Allow" || inherited === "Conditional" ? "Allow" : "Deny") : value
            return <td key={action} className="px-1 py-1.5 text-center"><button type="button" disabled={!editable} onClick={() => cycle(key)} aria-label={`${entry.name}, ${action}: ${value === "Inherit" ? `from role (${effective})` : value}`} className={`min-w-[74px] rounded-md border px-1.5 py-1 text-[10px] font-medium disabled:cursor-not-allowed ${value === "Inherit" ? "border-dashed border-border text-muted-foreground" : DECISION_STYLE[value]}`}>{value === "Inherit" ? `Role: ${effective}` : value}</button></td>
          })}</tr>)}</tbody></table></div>
      </div>
    </div>
  )
}

/** The Users page's tabs, in display order. */
export const USERS_TABS = ['management', 'reporting'] as const

/** One of the Users page's tabs, as named in the URL's `tab` search parameter. */
export type UsersTab = (typeof USERS_TABS)[number]

/** Whether `value` names one of the Users page's tabs. */
export const isUsersTab = (value: unknown): value is UsersTab =>
  (USERS_TABS as readonly unknown[]).includes(value)

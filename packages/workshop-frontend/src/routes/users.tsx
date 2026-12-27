import { createFileRoute } from '@tanstack/react-router'
import UsersPage from '../UsersPage'
import { isUsersTab, type UsersTab } from '../usersTab'

type UsersSearch = { tab?: UsersTab }

export const Route = createFileRoute('/users')({
  component: UsersPage,
  validateSearch: (search: Record<string, unknown>): UsersSearch => ({
    tab: isUsersTab(search.tab) ? search.tab : undefined,
  }),
})

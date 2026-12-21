import type { ReactNode } from 'react'
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { Layout } from './components/Layout'
import { Loading } from '@/components/app'
import { minLevelFor } from './lib/nav'
import { can, type Module } from './lib/permissions'
import Home from './pages/Home'
import FinancePage from './pages/finance/Finance'
import { MyPayslips, PayrollPage } from './pages/payroll/Payroll'
import MyAttendance, { AttendanceLayout, LeavePage } from './pages/attendance/Attendance'
import { AttendanceSettingsPage, QrPoster, ReportPage, RequestsPage, TeamToday } from './pages/attendance/AttendanceAdmin'
import { StaffDetail, StaffList } from './pages/staff/Staff'
import { StaffReport } from './pages/staff/StaffReport'
import InventoryPage from './pages/inventory/Inventory'
import MaterialCostPage from './pages/inventory/MaterialCost'
import Login from './pages/Login'
import Customers from './pages/orders/Customers'
import OrdersDashboard from './pages/orders/Dashboard'
import NewOrder from './pages/orders/NewOrder'
import OrderDetail from './pages/orders/OrderDetail'
import OrderList from './pages/orders/OrderList'
import OrdersLayout from './pages/orders/OrdersLayout'
import DisplayPage from './pages/display/DisplayPage'
import { ListsPage } from './pages/settings/Lists'
import { AuditPage, DisplaysPage, PermissionsPage, SchedulePage, SettingsLayout, UsersPage } from './pages/settings/Settings'
import { CalculatorPage, NoAccess, NotFound, ProfilePage } from './pages/Simple'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  return children
}

/** Route guard. The server/database enforces the same rule; this only avoids showing empty pages. */
function Guard({ module, min, owner, children }: { module?: Module; min?: Parameters<typeof can>[2]; owner?: boolean; children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return null
  if (owner && user.profile.role !== 'owner') return <NoAccess />
  if (module && !can(user.permissions, module, min ?? minLevelFor(module))) return <NoAccess />
  return children
}

const Router = import.meta.env.VITE_HASH_ROUTER === '1' ? HashRouter : BrowserRouter

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* TV displays: outside the HUB layout and staff login (device token or Owner preview). */}
          <Route path="/display/:name" element={<DisplayPage />} />
          {/* Print-ready office QR poster (Owner), without the HUB menus. */}
          <Route path="/attendance/qr-poster" element={<RequireAuth><Guard owner><div className="p-6"><QrPoster /></div></Guard></RequireAuth>} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<Home />} />
            <Route path="calculator" element={<Guard module="calculator"><CalculatorPage /></Guard>} />
            <Route path="orders" element={<Guard module="orders"><OrdersLayout /></Guard>}>
              <Route index element={<OrdersDashboard />} />
              <Route path="list/:queue" element={<OrderList />} />
              <Route path="new" element={<Guard module="orders" min="use"><NewOrder /></Guard>} />
              <Route path="customers" element={<Guard module="orders" min="use"><Customers /></Guard>} />
              <Route path=":id" element={<OrderDetail />} />
            </Route>
            <Route path="settings" element={<Guard owner><SettingsLayout /></Guard>}>
              <Route index element={<Navigate to="users" replace />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="permissions" element={<PermissionsPage />} />
              <Route path="displays" element={<DisplaysPage />} />
              <Route path="schedule" element={<SchedulePage />} />
              <Route path="lists" element={<ListsPage />} />
              <Route path="audit" element={<AuditPage />} />
            </Route>
            <Route path="profile" element={<ProfilePage />} />
            <Route path="inventory" element={<Guard module="inventory"><InventoryPage /></Guard>} />
            <Route path="material-cost" element={<Guard module="material_cost" min="full"><MaterialCostPage /></Guard>} />
            <Route path="staff" element={<Guard module="staff"><StaffList /></Guard>} />
            <Route path="staff/:id" element={<Guard module="staff"><StaffDetail /></Guard>} />
            <Route path="staff/:id/report" element={<Guard module="staff"><StaffReport /></Guard>} />
            <Route path="attendance" element={<AttendanceLayout />}>
              <Route index element={<MyAttendance />} />
              <Route path="leave" element={<LeavePage />} />
              <Route path="team" element={<Guard owner><TeamToday /></Guard>} />
              <Route path="requests" element={<Guard owner><RequestsPage /></Guard>} />
              <Route path="report" element={<Guard owner><ReportPage /></Guard>} />
              <Route path="settings" element={<Guard owner><AttendanceSettingsPage /></Guard>} />
            </Route>
            <Route path="finance" element={<Guard module="finance" min="full"><FinancePage /></Guard>} />
            <Route path="payroll" element={<Guard owner><PayrollPage /></Guard>} />
            <Route path="payslips" element={<MyPayslips />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  )
}

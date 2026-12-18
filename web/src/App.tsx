import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/shell/AppShell";
import { AuthGate } from "@/features/auth/AuthGate";
import AdminPage from "@/pages/AdminPage";
import DashboardPage from "@/pages/DashboardPage";
import HomePage from "@/pages/HomePage";
import NotFoundPage from "@/pages/NotFoundPage";
import ReviewPage from "@/pages/ReviewPage";
import SettingsPage from "@/pages/SettingsPage";
import SystemsPage from "@/pages/SystemsPage";
import TopicPage from "@/pages/TopicPage";

/**
 * 客户端路由。深链（如 /topic/20261210-210025-de56）由 Go 静态服务回退到 dist/index.html。
 * /legacy 不走这里，由后端直接提供旧页面。
 */
export default function App() {
  return (
    <BrowserRouter>
      <AuthGate>
        <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="topic/:id" element={<TopicPage />} />
          <Route path="systems" element={<SystemsPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        </Routes>
      </AuthGate>
    </BrowserRouter>
  );
}

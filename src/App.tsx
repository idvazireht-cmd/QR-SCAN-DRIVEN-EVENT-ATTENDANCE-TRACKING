import { Toaster } from "@/frontend/components/ui/toaster";
import { Toaster as Sonner } from "@/frontend/components/ui/sonner";
import { TooltipProvider } from "@/frontend/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./frontend/contexts/AuthContext";
import { Layout } from "./frontend/components/Layout";
import Login from "./frontend/pages/Login";
import SuperAdminLogin from "./frontend/pages/SuperAdminLogin";
import RegisterQR from "./frontend/pages/RegisterQR";
import Dashboard from "./frontend/pages/Dashboard";
import Scanner from "./frontend/pages/Scanner";
import Attendance from "./frontend/pages/Attendance";
import Reports from "./frontend/pages/Reports";
import Students from "./frontend/pages/Students";
import Events from "./frontend/pages/Events";
import MyQRCode from "./frontend/pages/MyQRCode";
import UserManagement from "./frontend/pages/UserManagement";
import DailyPinManagement from "./frontend/pages/DailyPinManagement";
import NotFound from "./frontend/pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/admin" element={<SuperAdminLogin />} />
            <Route path="/admin/login" element={<SuperAdminLogin />} />
            <Route path="/register-qr" element={<RegisterQR />} />
            <Route path="/dashboard" element={<Layout><Dashboard /></Layout>} />
            <Route path="/scanner" element={<Layout><Scanner /></Layout>} />
            <Route path="/attendance" element={<Layout><Attendance /></Layout>} />
            <Route path="/reports" element={<Layout><Reports /></Layout>} />
            <Route path="/students" element={<Layout><Students /></Layout>} />
            <Route path="/events" element={<Layout><Events /></Layout>} />
            <Route path="/my-qr" element={<Layout><MyQRCode /></Layout>} />
            <Route path="/user-management" element={<Layout><UserManagement /></Layout>} />
            <Route path="/pin-management" element={<Layout><DailyPinManagement /></Layout>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

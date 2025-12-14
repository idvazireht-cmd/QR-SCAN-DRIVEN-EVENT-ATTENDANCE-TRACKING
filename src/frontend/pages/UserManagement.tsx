import { useState, useEffect, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { UserPlus, Shield, Users, Mail, Lock, User, AlertCircle, CheckCircle, Eye, EyeOff, Calendar, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/frontend/components/ui/alert-dialog";
import { toast } from "sonner";
import { supabase } from "@/backend/integrations/supabase/client";
import { useAuth } from "@/frontend/contexts/AuthContext";
import { format } from "date-fns";
import { mergeSort } from "@/shared/utils/algorithms/Sorting";

interface OfficerAccount {
  email: string;
  name: string;
  role: "rotc_officer" | "usc_officer";
  password: string;
}

interface Officer {
  id: string;
  email: string;
  name: string;
  role: "rotc_officer" | "usc_officer";
  created_at: string;
}

const UserManagement = () => {
  const { userRole, refreshRole, user, loading: authLoading, setSkipRoleFetch } = useAuth();
  const [activeTab, setActiveTab] = useState("create");

  // Ref to track if we're creating an officer (synchronous, prevents Access Denied flash)
  const isCreatingOfficerRef = useRef(false);

  // Create Form State
  const [createLoading, setCreateLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [formData, setFormData] = useState<OfficerAccount>({
    email: "",
    name: "",
    role: "rotc_officer",
    password: "",
  });
  const [showPassword, setShowPassword] = useState(false);

  // Officers List State
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "rotc_officer" | "usc_officer">("all");
  const [refreshing, setRefreshing] = useState(false);

  // Fetch Officers Effect
  useEffect(() => {
    if (userRole === "super_admin" && activeTab === "list") {
      fetchOfficers();
    }
  }, [filter, userRole, activeTab]);

  const fetchOfficers = async () => {
    try {
      setListLoading(true);

      const { data: rpcData, error: rpcError } = await supabase.rpc("get_officers", {
        _filter_role: filter === "all" ? null : filter
      });

      if (!rpcError && rpcData) {
        setOfficers(rpcData);
        setListLoading(false);
        return;
      }

      // Fallback Logic
      console.log("RPC fallback for officers list");
      let query = supabase
        .from("user_roles")
        .select(`user_id, role, created_at`)
        .in("role", ["rotc_officer", "usc_officer"]);

      if (filter !== "all") query = query.eq("role", filter);

      const { data: rolesData, error: rolesError } = await query;
      if (rolesError) throw rolesError;

      if (!rolesData?.length) {
        setOfficers([]);
        setListLoading(false);
        return;
      }

      const userIds = rolesData.map((r) => r.user_id);
      const { data: profilesData } = await supabase.from("profiles").select("id, name").in("id", userIds);

      const profilesMap = new Map((profilesData || []).map(p => [p.id, p]));

      const officersList: Officer[] = rolesData.map((r) => ({
        id: r.user_id,
        email: "Run SQL Migration to fix emails", // Placeholder if RPC fails
        name: profilesMap.get(r.user_id)?.name || "Unknown",
        role: r.role as "rotc_officer" | "usc_officer",
        created_at: r.created_at,
      }));

      setOfficers(officersList);
    } catch (err) {
      console.error("Error fetching officers:", err);
    } finally {
      setListLoading(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess(false);
    setCreateLoading(true);
    isCreatingOfficerRef.current = true; // Synchronously prevent Access Denied flash
    setSkipRoleFetch(true); // Tell AuthContext to skip role fetching during officer creation

    // Store the admin session at the very start
    let adminSession: any = null;

    try {
      if (!formData.email.includes("@")) throw new Error("Invalid email");
      if (formData.name.trim().length < 2) throw new Error("Name too short");
      if (formData.password.length < 6) throw new Error("Password too short");

      const normalizedEmail = formData.email.toLowerCase().trim();

      // STEP 1: Store the current admin session BEFORE signUp
      const { data: currentSession } = await supabase.auth.getSession();
      adminSession = currentSession?.session;

      if (!adminSession) {
        throw new Error("Admin session not found. Please log in again.");
      }

      // STEP 2: Create the new user (this will switch session to the new user!)
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: normalizedEmail,
        password: formData.password,
        options: { data: { name: formData.name } },
      });

      // STEP 3: IMMEDIATELY restore admin session after signUp
      // This MUST happen before any other database operations
      await supabase.auth.setSession({
        access_token: adminSession.access_token,
        refresh_token: adminSession.refresh_token,
      });

      let userId = authData?.user?.id;
      let isRestored = false;

      // Now all subsequent operations will use admin session
      if (authError && authError.message.includes("already registered")) {
        const { data: restoreResult, error: restoreError } = await supabase.rpc("restore_officer_account", {
          _email: normalizedEmail,
          _name: formData.name,
          _role: formData.role
        });

        if (restoreError) throw new Error("Could not restore account");
        const result = Array.isArray(restoreResult) ? restoreResult[0] : restoreResult;

        if (result?.success) {
          userId = result.restored_user_id;
          isRestored = true;
        } else {
          throw new Error(result?.message || "Failed to restore");
        }
      } else if (authError) {
        throw new Error(authError.message);
      }

      if (!userId) throw new Error("User creation failed");

      if (!isRestored) {
        // These operations now run with admin session
        // Insert profile directly instead of using RPC that may not exist
        await supabase.from("profiles").upsert({
          id: userId,
          name: formData.name
        }, { onConflict: 'id' });

        // Remove any existing student role
        await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", "student");

        // Insert the officer role
        const { error: roleError } = await supabase.from("user_roles").insert({
          user_id: userId,
          role: formData.role
        });
        if (roleError) throw new Error("Failed to assign role: " + roleError.message);
      }

      toast.success(isRestored ? "Officer restored!" : "Officer created!");
      setSuccess(true);
      setFormData({ email: "", name: "", role: "rotc_officer", password: "" });
      setTimeout(() => setSuccess(false), 5000);

      // Refresh list if we switch tabs
      if (activeTab === "list") fetchOfficers();

    } catch (err: any) {
      setError(err.message || "Failed to create account");
      toast.error(err.message || "Failed to create account");

      // Try to restore admin session on error
      if (adminSession) {
        try {
          await supabase.auth.setSession({
            access_token: adminSession.access_token,
            refresh_token: adminSession.refresh_token,
          });
        } catch {
          // If restoration fails, user needs to re-login
          toast.error("Session lost. Please log in again.");
        }
      }
    } finally {
      setCreateLoading(false);
      isCreatingOfficerRef.current = false; // Clear the ref after creation completes
      setSkipRoleFetch(false); // Re-enable role fetching
    }
  };

  const handleDeleteOfficer = async (officerId: string, officerName: string, officerRole: string) => {
    try {
      // 1. Delete Role
      const { data: deleteResult, error: roleError } = await supabase.rpc("delete_officer_role", {
        _user_id: officerId,
        _role: officerRole
      });

      if (roleError) throw roleError;

      const result = Array.isArray(deleteResult) ? deleteResult[0] : deleteResult;
      if (!result?.success) throw new Error(result?.message || "Delete failed");

      // 2. Delete Profile (Optional cleanup)
      await supabase.rpc("delete_officer_profile", { _user_id: officerId });

      // 3. UI Update
      setOfficers(prev => prev.filter(o => o.id !== officerId));
      toast.success(`${officerName} removed successfully`);

    } catch (error: any) {
      console.error("Delete error:", error);
      toast.error(error.message || "Failed to delete");
    }
  };

  const sortedOfficers = useMemo(() => {
    return mergeSort([...officers], (a, b) => {
      const nameCompare = a.name.localeCompare(b.name);
      return nameCompare !== 0 ? nameCompare : a.role.localeCompare(b.role);
    });
  }, [officers]);

  const filteredOfficers = useMemo(() => {
    return sortedOfficers.filter(o => filter === "all" || o.role === filter);
  }, [sortedOfficers, filter]);

  // Show loading while auth is loading OR while user is logged in but role hasn't been fetched yet
  // Also show loading during officer creation since session temporarily switches
  // Use ref + state to prevent Access Denied flash (ref is synchronous)
  if (authLoading || (user && userRole === null) || createLoading || isCreatingOfficerRef.current) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-4">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground">
            {(createLoading || isCreatingOfficerRef.current) ? "Creating officer account..." : "Checking permissions..."}
          </p>
        </div>
      </div>
    );
  }

  if (userRole !== "super_admin") {
    const handleRefresh = async () => {
      setRefreshing(true);
      await refreshRole();
      setTimeout(() => setRefreshing(false), 1000);
    };

    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Alert variant="destructive" className="max-w-md">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <div className="space-y-4">
              <p className="font-semibold">Access Denied. Super Admin only.</p>
              <Button onClick={handleRefresh} disabled={refreshing} variant="outline" size="sm">
                {refreshing ? "Refreshing..." : "Refresh Role"}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <h1 className="text-3xl font-bold text-primary flex items-center gap-2">
          <Shield className="h-8 w-8 text-accent" />
          User Management
        </h1>
        <p className="text-muted-foreground">Manage ROTC Staff and USC Council accounts</p>
      </motion.div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 max-w-md">
          <TabsTrigger value="create" className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" /> Create Account
          </TabsTrigger>
          <TabsTrigger value="list" className="flex items-center gap-2">
            <Users className="h-4 w-4" /> Officers List
          </TabsTrigger>
        </TabsList>

        <TabsContent value="create">
          <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}>
            <Card className="border-2 border-accent/20">
              <CardHeader className="bg-accent/5">
                <CardTitle>Create Officer Account</CardTitle>
                <CardDescription>Create new access credentials for officers</CardDescription>
              </CardHeader>
              <CardContent className="pt-6">
                <form onSubmit={handleCreateSubmit} className="space-y-4 max-w-2xl">
                  {success && (
                    <Alert className="bg-success/10 border-success text-success">
                      <CheckCircle className="h-4 w-4" />
                      <AlertDescription>Account created successfully!</AlertDescription>
                    </Alert>
                  )}
                  {error && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Full Name</Label>
                      <div className="relative">
                        <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder="John Doe"
                          className="pl-10"
                          value={formData.name}
                          onChange={e => setFormData({ ...formData, name: e.target.value })}
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Email</Label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input
                          type="email"
                          placeholder="officer@email.com"
                          className="pl-10"
                          value={formData.email}
                          onChange={e => setFormData({ ...formData, email: e.target.value })}
                          required
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Role</Label>
                      <Select
                        value={formData.role}
                        onValueChange={(v: any) => setFormData({ ...formData, role: v })}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="rotc_officer">ROTC Staff</SelectItem>
                          <SelectItem value="usc_officer">USC Council</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Password</Label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Input
                          type={showPassword ? "text" : "password"}
                          placeholder="Min 6 chars"
                          className="pl-10 pr-10"
                          value={formData.password}
                          onChange={e => setFormData({ ...formData, password: e.target.value })}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <Button type="submit" className="w-full mt-4" disabled={createLoading}>
                    {createLoading ? "Creating..." : "Create Account"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </motion.div>
        </TabsContent>

        <TabsContent value="list">
          <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Registered Officers</CardTitle>
                    <CardDescription>Manage existing officer accounts</CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button variant={filter === "all" ? "default" : "outline"} size="sm" onClick={() => setFilter("all")}>All</Button>
                    <Button variant={filter === "rotc_officer" ? "default" : "outline"} size="sm" onClick={() => setFilter("rotc_officer")}>ROTC</Button>
                    <Button variant={filter === "usc_officer" ? "default" : "outline"} size="sm" onClick={() => setFilter("usc_officer")}>USC</Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {listLoading ? (
                  <div className="text-center py-8 text-muted-foreground">Loading officers...</div>
                ) : !filteredOfficers.length ? (
                  <div className="text-center py-8 text-muted-foreground">No officers found.</div>
                ) : (
                  <div className="space-y-3">
                    {filteredOfficers.map((officer) => (
                      <div key={officer.id} className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                            <User className="h-5 w-5 text-primary" />
                          </div>
                          <div>
                            <p className="font-semibold text-sm">{officer.name}</p>
                            <div className="flex gap-3 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1"><Mail className="h-3 w-3" /> {officer.email}</span>
                              <span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> {format(new Date(officer.created_at), "MMM d, yyyy")}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={`px-2 py-1 rounded text-xs font-semibold ${officer.role === "rotc_officer" ? "bg-blue-100 text-blue-800" : "bg-purple-100 text-purple-800"
                            }`}>
                            {officer.role === "rotc_officer" ? "ROTC" : "USC"}
                          </span>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-destructive hover:text-destructive/90 hover:bg-destructive/10">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Officer?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This will permanently remove access for <strong>{officer.name}</strong>.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeleteOfficer(officer.id, officer.name, officer.role)} className="bg-destructive text-destructive-foreground">
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default UserManagement;







